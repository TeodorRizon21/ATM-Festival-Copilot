"""Live queue counter for one bar: YOLO11n person detection + a polygon zone over the queue area.

A few times per second: count the people standing inside the zone, smooth the count (median over a
few seconds), turn it into a wait time and upsert it into Supabase `poi_status`, which the app shows live.

    python detect.py --source ~/Documents/Screenshots/queue.mov --zone zones/dev_queue.json --loop
    python detect.py --source 0 --zone zones/bar_nord.json             # webcam, live demo

Wait time = people in queue x seconds per person / open tills (Little's law, default 40 s per person).
Privacy: frames are processed in memory and never stored or uploaded; only the numbers leave the laptop.
"""
import argparse
import statistics
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np
import requests
import supervision as sv
from ultralytics import YOLO

from common import HERE, fit, load_zone, open_source, supabase_config

GREEN = (80, 255, 57)  # app accent #39FF88, BGR
GREY = (150, 150, 150)
ANCHORS = {"bottom": sv.Position.BOTTOM_CENTER, "center": sv.Position.CENTER}


class Pusher:
    """Upserts the POI's status row in a background thread, so a slow network never stalls detection."""

    def __init__(self, poi: str, enabled: bool):
        self.poi = poi
        self.cfg = supabase_config() if enabled else None
        if enabled and not self.cfg:
            print("! No Supabase URL/key (app/.env or queue/.env). Running without pushing.")
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.pending = None
        self.last_ok: bool | None = None
        self.has_source_column = True  # false until migration *_poi_status_source.sql is applied

    def push(self, count: int, wait_min: float, predicted_15: float) -> None:
        if not self.cfg or (self.pending and not self.pending.done()):
            return  # skip this round instead of queueing stale numbers
        row = {
            "poi_id": self.poi,
            "occupancy": count,
            "queue_min": wait_min,
            "predicted_15": predicted_15,
            "source": "camera",  # the simulator leaves this POI alone while we keep reporting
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
            if r.status_code == 400 and "source" in r.text and self.has_source_column:
                print("! poi_status has no 'source' column yet (migration not applied): pushing without it, "
                      "so the simulator will overwrite this POI while the demo clock plays.")
                self.has_source_column = False
                r = self._post(row)
            ok = r.status_code < 300
            if not ok or self.last_ok is not True:
                print(f"  push {'ok' if ok else f'FAILED {r.status_code}: {r.text[:200]}'}")
            self.last_ok = ok
        except requests.RequestException as e:
            if self.last_ok is not False:
                print(f"  push FAILED: {e}")
            self.last_ok = False


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", required=True, help="video path, or webcam index (0, 1, ...)")
    ap.add_argument("--zone", required=True, help="zone JSON from draw_zone.py")
    ap.add_argument("--poi", default="bar_nord", help="poi id in Supabase (default: bar_nord)")
    ap.add_argument("--model", default=str(HERE / "yolo11n.pt"))
    ap.add_argument("--device", default="mps", help="mps (M1 GPU), cpu, or cuda")
    ap.add_argument("--imgsz", type=int, default=640, help="1280 if people are small in the frame")
    ap.add_argument("--conf", type=float, default=0.3)
    ap.add_argument("--anchor", choices=ANCHORS, default="bottom", help="box point that must be inside the zone")
    ap.add_argument("--rate", type=float, default=5, help="detections per second")
    ap.add_argument("--smooth", type=float, default=6, help="median window in seconds")
    ap.add_argument("--service-sec", type=float, default=40, help="seconds to serve one person at one till")
    ap.add_argument("--tills", type=int, default=1, help="open tills / bartenders")
    ap.add_argument("--push-every", type=float, default=2.5, help="seconds between Supabase updates")
    ap.add_argument("--no-push", action="store_true", help="don't write to Supabase")
    ap.add_argument("--no-show", action="store_true", help="no preview window")
    ap.add_argument("--loop", action="store_true", help="restart the video at the end (backup demo)")
    ap.add_argument("--fast", action="store_true", help="process files as fast as possible, not in real time")
    args = ap.parse_args()

    cap, is_file = open_source(args.source)
    fw, fh = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30
    zone_path = Path(args.zone) if Path(args.zone).is_absolute() else HERE / args.zone
    polygon = load_zone(zone_path, (fw, fh))
    zone = sv.PolygonZone(polygon=polygon, triggering_anchors=(ANCHORS[args.anchor],))

    model = YOLO(args.model)
    pusher = Pusher(args.poi, enabled=not args.no_push)
    step = max(1, round(src_fps / args.rate))  # decode every frame, run YOLO on every `step`-th
    print(f"{fw}x{fh} @ {src_fps:.0f} fps, YOLO every {step} frames on {args.device}, imgsz {args.imgsz}, poi {args.poi}")

    history: deque[tuple[float, int]] = deque()
    t_start = time.monotonic()
    loop_offset = 0.0
    last_push = -1e9
    infer_times: deque[float] = deque(maxlen=20)
    paused = False

    while True:
        if not paused:
            for _ in range(step - 1):
                cap.grab()
            ok, frame = cap.read()
            if not ok:
                if is_file and args.loop:
                    loop_offset += cap.get(cv2.CAP_PROP_FRAME_COUNT) / src_fps
                    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    continue
                break

            # clock: video time for files (looped videos keep counting up), wall time for webcams
            now = (loop_offset + cap.get(cv2.CAP_PROP_POS_MSEC) / 1000) if is_file else time.monotonic() - t_start
            if is_file and not args.fast:
                ahead = now - (time.monotonic() - t_start)
                if ahead > 0:
                    time.sleep(ahead)

            t0 = time.perf_counter()
            result = model.predict(frame, imgsz=args.imgsz, conf=args.conf, classes=[0],
                                   device=args.device, verbose=False)[0]
            infer_times.append(time.perf_counter() - t0)
            det = sv.Detections.from_ultralytics(result)
            inside = zone.trigger(det) if len(det) else np.zeros(0, dtype=bool)
            count = int(inside.sum())

            history.append((now, count))
            while history and history[0][0] < now - args.smooth:
                history.popleft()
            queue_len = int(round(statistics.median(c for _, c in history)))
            wait_min = round(queue_len * args.service_sec / 60 / max(1, args.tills), 1)
            predicted_15 = wait_min  # TODO: add line-up rush (crowd.ts) + trend once the sim integration lands

            if now - last_push >= args.push_every:
                last_push = now
                pusher.push(queue_len, wait_min, predicted_15)
                ms = 1000 * sum(infer_times) / len(infer_times)
                print(f"{datetime.now():%H:%M:%S}  t={now:6.1f}s  raw={count:2d}  queue={queue_len:2d}  "
                      f"wait={wait_min:4.1f} min  yolo={ms:.0f} ms")

        if args.no_show:
            continue
        view = frame.copy()
        cv2.polylines(view, [polygon], True, GREEN, 3)
        for (x1, y1, x2, y2), hit in zip(det.xyxy.astype(int), inside):
            cv2.rectangle(view, (x1, y1), (x2, y2), GREEN if hit else GREY, 2 if hit else 1)
        view, _ = fit(view)
        panel = f"{args.poi}  queue {queue_len}  (raw {count})  wait ~{wait_min:.0f} min"
        cv2.rectangle(view, (0, 0), (view.shape[1], 44), (0, 0, 0), -1)
        cv2.putText(view, panel, (12, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, GREEN, 2)
        cv2.imshow("queue detection", view)
        key = cv2.waitKey(1) & 0xFF
        if key in (ord("q"), 27):
            break
        if key == ord(" "):
            paused = not paused
            if not paused:  # don't let real-time pacing try to catch up after a pause
                t_start = time.monotonic() - now

    cap.release()
    cv2.destroyAllWindows()
    pusher.pool.shutdown(wait=True)


if __name__ == "__main__":
    main()
