"""What happens to a people count once we have it, shared by detect.py (live camera) and replay.py (synthetic
counts): smooth it, turn it into a wait, forecast 15 min ahead from the timetable, push it to Supabase.

Keeping one path means the replay exercises exactly the code the real camera runs.
"""
import statistics
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import requests

from common import supabase_config
from crowd_model import FORECAST_MIN, World, fmt, load_world, read_clock

SOURCE_MIGRATION = "supabase/migrations/20261213020000_poi_status_replay_source.sql"


class Smoother:
    """Median of the raw counts over the last `window` seconds: one person walking past, or one frame
    where YOLO misses half the queue, doesn't move the number."""

    def __init__(self, window_sec: float):
        self.window = window_sec
        self.history: deque[tuple[float, int]] = deque()

    def add(self, t: float, raw: int) -> int:
        self.history.append((t, raw))
        while self.history and self.history[0][0] < t - self.window:
            self.history.popleft()
        return int(round(statistics.median(c for _, c in self.history)))


class Timetable:
    """The line-up, the POIs and the festival clock, refreshed in a background thread so a slow network
    never stalls detection. Without Supabase it stays empty and forecasts fall back to "same as now"."""

    def __init__(self, cfg: tuple[str, str] | None, clock_every: float = 2.0, lineup_every: float = 30.0):
        self.cfg = cfg
        self.world: World | None = None
        self.clock = {"now_min": 210.0, "running": False, "speed": 1.0}
        self.ok = False
        if not cfg:
            return
        self._refresh(lineup=True)  # first load inline: we need the POI's service rate before starting
        threading.Thread(target=self._loop, args=(clock_every, lineup_every), daemon=True).start()

    def _refresh(self, lineup: bool) -> None:
        try:
            if lineup:
                self.world = load_world(self.cfg)  # also picks up stage delays from the organizer
            self.clock = read_clock(self.cfg)
            self.ok = True
        except requests.RequestException as e:
            if self.ok:
                print(f"  timetable refresh FAILED: {e} (keeping the last one)")
            self.ok = False

    def _loop(self, clock_every: float, lineup_every: float) -> None:
        last_lineup = time.monotonic()
        while True:
            time.sleep(clock_every)
            due = time.monotonic() - last_lineup >= lineup_every
            if due:
                last_lineup = time.monotonic()
            self._refresh(lineup=due)

    @property
    def now_min(self) -> float:
        return self.clock["now_min"]

    def poi(self, poi_id: str) -> dict | None:
        return self.world.poi(poi_id) if self.world else None

    def predicted_people(self, poi_id: str, people: float, service_per_min: float) -> float:
        """People in the queue in 15 min: the measured queue now, plus who the timetable sends here, minus
        who the tills serve."""
        if not self.world:
            return people
        return self.world.forecast(poi_id, people, self.now_min, FORECAST_MIN, service_per_min)

    def describe(self, poi_id: str) -> str:
        if not self.world:
            return ""
        rush = self.world.next_rush(poi_id, self.now_min)
        when = fmt(self.now_min)
        return f"{when}  next rush {fmt(rush[0])} ({rush[1]})" if rush else when


def resolve_service(timetable: Timetable, poi_id: str, tills: int | None, service_sec: float) -> tuple[float, int]:
    """People served per minute at this POI. Default: as many tills as the POI's capacity in the database
    (so the camera and the map agree); --tills overrides it, e.g. one table at the demo stand."""
    poi = timetable.poi(poi_id)
    if tills is None:
        tills = max(1, round(poi["service_per_min"] * service_sec / 60)) if poi else 1
    return tills * 60 / service_sec, tills


class Pusher:
    """Upserts the POI's status row in a background thread, so a slow network never stalls detection."""

    def __init__(self, poi: str, enabled: bool, source: str = "camera"):
        self.poi = poi
        self.source = source
        self.cfg = supabase_config() if enabled else None
        if enabled and not self.cfg:
            print("! No Supabase URL/key (app/.env or queue/.env). Running without pushing.")
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.pending = None
        self.last_ok: bool | None = None
        self.has_source_column = True  # false on a database without migration *_poi_status_source.sql

    def push(self, people: int, wait_min: float, predicted_15: float) -> None:
        if not self.cfg or (self.pending and not self.pending.done()):
            return  # skip this round instead of queueing stale numbers
        row = {
            "poi_id": self.poi,
            "occupancy": people,
            "queue_min": wait_min,
            "predicted_15": predicted_15,
            "source": self.source,  # the simulator leaves this POI alone while we keep reporting
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        self.pending = self.pool.submit(self._send, row)

    def _post(self, row: dict) -> requests.Response:
        url, key = self.cfg
        if not self.has_source_column:
            row = {k: v for k, v in row.items() if k != "source"}
        return requests.post(
            f"{url}/rest/v1/poi_status?on_conflict=poi_id",
            json=row,
            headers={"apikey": key, "Content-Type": "application/json",
                     "Prefer": "resolution=merge-duplicates,return=minimal"},
            timeout=5,
        )

    def _send(self, row: dict) -> None:
        try:
            r = self._post(row)
            if r.status_code == 400 and "column" in r.text and "source" in r.text and self.has_source_column:
                print("! poi_status has no 'source' column yet (migration not applied): pushing without it, "
                      "so the simulator will overwrite this POI while the demo clock plays.")
                self.has_source_column = False
                r = self._post(row)
            ok = r.status_code < 300
            if ok and self.last_ok is not True:
                print("  push ok")
            elif not ok and self.last_ok is not False:  # say it once, not every 2.5 s
                if "poi_status_source_check" in r.text:
                    print(f"! The database doesn't accept source '{self.source}' yet: apply {SOURCE_MIGRATION} "
                          "(npx supabase db push).")
                else:
                    print(f"  push FAILED {r.status_code}: {r.text[:200]}")
            self.last_ok = ok
        except requests.RequestException as e:
            if self.last_ok is not False:
                print(f"  push FAILED: {e}")
            self.last_ok = False

    def close(self) -> None:
        self.pool.shutdown(wait=True)


class QueueReporter:
    """count → smoothed queue → wait now and in 15 min → Supabase, every `push_every` seconds."""

    def __init__(self, poi: str, *, push: bool, source: str, smooth_sec: float, push_every: float,
                 tills: int | None, service_sec: float):
        self.poi = poi
        self.timetable = Timetable(supabase_config())
        self.service, self.tills = resolve_service(self.timetable, poi, tills, service_sec)
        self.smoother = Smoother(smooth_sec)
        self.pusher = Pusher(poi, enabled=push, source=source)
        self.push_every = push_every
        self.last_push = -1e9
        name = (self.timetable.poi(poi) or {}).get("name", poi)
        forecast = "timetable forecast on" if self.timetable.world else "no timetable (forecast = wait now)"
        print(f"{name}: {self.tills} till(s) x {service_sec:.0f} s per person = {self.service:.1f} people/min, {forecast}")
        if self.timetable.cfg and not self.timetable.poi(poi):
            print(f"! '{poi}' is not a POI in the database. Pushes will fail.")

    def update(self, t: float, raw: int, extra: str = "") -> tuple[int, float, float]:
        people = self.smoother.add(t, raw)
        wait = round(people / self.service, 1)
        predicted = round(self.timetable.predicted_people(self.poi, people, self.service) / self.service, 1)
        if t - self.last_push >= self.push_every:
            self.last_push = t
            self.pusher.push(people, wait, predicted)
            print(f"{datetime.now():%H:%M:%S}  fest {self.timetable.describe(self.poi):32s}  raw={raw:3d}  "
                  f"queue={people:3d}  wait={wait:4.1f} → {predicted:4.1f} min in 15'{extra}")
        return people, wait, predicted

    def close(self) -> None:
        self.pusher.close()
