"""Python mirror of the app's crowd model (app/src/lib/crowd.ts): how many people head to each bar, toilet
and food point at a given festival minute, from the timetable (sets playing drift in, sets ending rush in).

The queue scripts use it to forecast a camera-fed queue ("the headliner ends in 8 min, go now") and to
generate synthetic camera traces. Keep the constants in step with crowd.ts, or the map and the camera disagree.
Time: festival minutes after 18:00 (like the app). Map units ~ metres.
"""
import math
from dataclasses import dataclass, field

import requests

WALK_UNITS_PER_MIN = 70
BACKGROUND_RATE = {"bar": 0.0007, "toilet": 0.0005, "food": 0.0002, "meet": 0.0}
END_SPIKE_SHARE = {"bar": 0.015, "toilet": 0.012, "food": 0.006, "meet": 0.0}
SPIKE_WINDOW_MIN = 10
SPREAD_EXPONENT = 0.8
BALK_MIN = 15
MAX_QUEUE_FACTOR = 3
FORECAST_MIN = 15
NIGHT_END_MIN = 600


def num(v, fallback: float = 0.0) -> float:
    """Postgres numeric columns arrive as strings over REST."""
    try:
        f = float(v)
        return f if math.isfinite(f) else fallback
    except (TypeError, ValueError):
        return fallback


def fmt(minute: float) -> str:
    total = round(minute) + 18 * 60
    return f"{(total // 60) % 24:02d}:{total % 60:02d}"


def service_rate(poi: dict) -> float:
    return max(0.1, num(poi.get("service_per_min")))


def advance(occ: float, inflow: float, service: float, max_queue: float) -> float:
    """One minute of queue: arrivals (minus those who balk at a long line) minus people served."""
    nxt = occ + inflow / (1 + occ / service / BALK_MIN) - service
    return max(0.0, min(nxt, max_queue))


@dataclass
class World:
    stages: list[dict]
    sets: list[dict]
    pois: list[dict]
    _shares: dict = field(default_factory=dict, repr=False)

    def __post_init__(self) -> None:
        # share[stage][poi]: fraction of that stage's audience going to that POI, per POI type
        for st in self.stages:
            weight = {p["id"]: service_rate(p) / (math.dist((st["x"], st["y"]), (p["x"], p["y"])) + 150) ** SPREAD_EXPONENT
                      for p in self.pois}
            totals: dict[str, float] = {}
            for p in self.pois:
                totals[p["type"]] = totals.get(p["type"], 0) + weight[p["id"]]
            self._shares[st["id"]] = {p["id"]: weight[p["id"]] / (totals[p["type"]] or 1) for p in self.pois}

    def poi(self, poi_id: str) -> dict | None:
        return next((p for p in self.pois if p["id"] == poi_id), None)

    def inflow_per_min(self, poi_id: str, minute: float) -> float:
        """People arriving at a POI per minute at festival minute `minute`."""
        poi = self.poi(poi_id)
        if not poi or poi["type"] == "meet":
            return 0.0
        inflow = 0.0
        for s in self.sets:
            share = self._shares.get(s["stage_id"], {}).get(poi_id)
            if not share:
                continue
            start, end, crowd = s["start"], s["end"], max(0.0, s["expected_crowd"])
            if start <= minute < end:
                inflow += crowd * BACKGROUND_RATE[poi["type"]] * share
            elif end <= minute < end + SPIKE_WINDOW_MIN:
                inflow += crowd * END_SPIKE_SHARE[poi["type"]] * share / SPIKE_WINDOW_MIN
        return inflow

    def forecast(self, poi_id: str, occupancy: float, minute: float, minutes: int = FORECAST_MIN,
                 service: float | None = None) -> float:
        """People in the queue `minutes` from now, starting from a measured `occupancy`.
        `service` overrides the POI's people-served-per-minute (the camera knows its open tills)."""
        poi = self.poi(poi_id)
        if not poi:
            return occupancy
        rate = service or service_rate(poi)
        cap = max(1.0, num(poi.get("capacity"))) * MAX_QUEUE_FACTOR
        occ = occupancy
        for t in range(minutes):
            occ = advance(occ, self.inflow_per_min(poi_id, minute + t), rate, cap)
        return occ

    def next_rush(self, poi_id: str, minute: float, within: int = 60) -> tuple[float, str] | None:
        """The next set ending whose crowd reaches this POI: (end minute, artist). For the console log."""
        best = None
        for s in self.sets:
            if minute <= s["end"] < minute + within and self._shares.get(s["stage_id"], {}).get(poi_id, 0) > 0.15:
                if best is None or s["end"] < best[0]:
                    best = (s["end"], s["artist"])
        return best


# ---------- loading from Supabase (read-only, publishable key) ----------

def _get(cfg: tuple[str, str], table: str, query: str = "select=*") -> list[dict]:
    url, key = cfg
    r = requests.get(f"{url}/rest/v1/{table}?{query}", headers={"apikey": key, "Accept": "application/json"}, timeout=8)
    r.raise_for_status()
    return r.json()


def load_world(cfg: tuple[str, str]) -> World:
    stages = [{**s, "x": num(s["x"]), "y": num(s["y"])} for s in _get(cfg, "stages")]
    sets = []
    for s in _get(cfg, "sets"):
        delay = num(s.get("delay_min"))
        sets.append({"stage_id": s["stage_id"], "artist": s.get("artist", ""), "start": num(s["start_min"]) + delay,
                     "end": num(s["end_min"]) + delay, "expected_crowd": num(s.get("expected_crowd"))})
    pois = [{**p, "x": num(p["x"]), "y": num(p["y"]), "capacity": num(p.get("capacity"), 100),
             "service_per_min": num(p.get("service_per_min"), 4)} for p in _get(cfg, "pois")]
    return World(stages, sets, pois)


def read_clock(cfg: tuple[str, str]) -> dict:
    rows = _get(cfg, "festival_clock", "select=now_min,running,speed&id=eq.1")
    row = rows[0] if rows else {}
    return {"now_min": num(row.get("now_min"), 210), "running": bool(row.get("running")), "speed": num(row.get("speed"), 1)}
