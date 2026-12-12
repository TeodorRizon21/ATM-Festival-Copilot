"""Replay a synthetic camera trace (from synth.py) as if a queue camera were watching that POI.

It follows the festival clock in Supabase, so the queue moves when the organizer plays the clock. A few times
per second it turns the trace's true head count into what YOLO would report (people hidden behind others in a
dense queue, the odd false detection, someone walking in front of the lens), then runs the same smoothing,
wait, timetable forecast and push as detect.py. Rows carry source = 'replay', so the app labels them
"Camera replay", never "Live camera".

    python replay.py --trace traces/wc_center.csv               # any POI, no camera or video needed
    python replay.py --trace traces/bar_nord.csv --no-push      # just print, don't touch the database

Uses: a camera backup that needs no video file, and testing the pipeline without a webcam. While it runs it
owns the POI (the simulator yields to it), so the organizer's "End set now" no longer bumps that POI.
"""
import argparse
import csv
import time
from pathlib import Path

import numpy as np

from common import HERE
from pipeline import QueueReporter


def load_trace(path: Path) -> list[int]:
    with open(path, newline="") as f:
        rows = sorted((int(r["festival_min"]), int(r["people"])) for r in csv.DictReader(f))
    if not rows:
        raise SystemExit(f"Empty trace: {path}")
    return [n for _, n in rows]


def people_at(trace: list[int], minute: float) -> int:
    return trace[max(0, min(len(trace) - 1, round(minute)))]


def yolo_like(people: int, rng: np.random.Generator) -> int:
    """What a person detector over the queue zone would count, given `people` really standing there."""
    p_seen = 0.95 - 0.30 * min(1.0, people / 80)  # the denser the queue, the more people hide behind others
    seen = rng.binomial(people, p_seen)
    if rng.random() < 0.03:  # someone walks in front of the camera for a frame
        seen = rng.binomial(seen, 0.5)
    return int(seen + rng.poisson(0.2))  # a coat on a chair, a poster: the odd false detection


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--trace", required=True, help="CSV from synth.py (festival_min, time, people)")
    ap.add_argument("--poi", help="POI id in Supabase (default: the trace's file name)")
    ap.add_argument("--rate", type=float, default=5, help="simulated detections per second")
    ap.add_argument("--smooth", type=float, default=6, help="median window in seconds")
    ap.add_argument("--service-sec", type=float, default=40, help="seconds to serve one person at one till")
    ap.add_argument("--tills", type=int, default=None, help="open tills (default: from the database)")
    ap.add_argument("--push-every", type=float, default=2.5, help="seconds between Supabase updates")
    ap.add_argument("--seed", type=int, default=None, help="detector noise seed (default: random)")
    ap.add_argument("--no-push", action="store_true", help="don't write to Supabase")
    args = ap.parse_args()

    path = Path(args.trace) if Path(args.trace).is_absolute() else HERE / args.trace
    if not path.exists():
        raise SystemExit(f"Trace not found: {path} (run synth.py first)")
    trace = load_trace(path)
    poi = args.poi or path.stem
    rng = np.random.default_rng(args.seed)

    reporter = QueueReporter(poi, push=not args.no_push, source="replay", smooth_sec=args.smooth,
                             push_every=args.push_every, tills=args.tills, service_sec=args.service_sec)
    if not reporter.timetable.ok:
        print("! No festival clock (no Supabase config or no network): replaying from 21:30, paused.")
    print(f"Replaying {path.name} as {poi}. Ctrl+C to stop; the simulator takes the POI back 30 s later.")

    t0 = time.monotonic()
    try:
        while True:
            t = time.monotonic() - t0
            truth = people_at(trace, reporter.timetable.now_min)
            reporter.update(t, yolo_like(truth, rng), extra=f"  true={truth}")
            time.sleep(max(0.0, 1 / args.rate - ((time.monotonic() - t0) - t)))
    except KeyboardInterrupt:
        pass
    finally:
        reporter.close()


if __name__ == "__main__":
    main()
