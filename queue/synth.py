"""Synthetic camera data: how many people would stand in each bar / toilet / food queue, minute by minute,
for the whole festival night. One CSV per POI in queue/traces/, replayed by replay.py.

Built from the same timetable model as the app (crowd_model.py), but with random arrivals and service
(Poisson), so queues are bumpy like real ones and two bars never move in lockstep. The files hold the true
number of people; replay.py adds the camera's errors (people hidden behind others, false detections).

    python synth.py                       # every bar, toilet and food point
    python synth.py --poi bar_nord --plot # one POI, plus traces/overview.png
    python synth.py --seed 7              # a different night (same seed = same files)

Reads the line-up and POIs from Supabase (read-only, the app's publishable key). Stage delays set by the
organizer at the time you run it are baked in; re-run after changing the line-up.
"""
import argparse
import csv
import zlib

import numpy as np

from common import HERE, supabase_config
from crowd_model import BALK_MIN, MAX_QUEUE_FACTOR, NIGHT_END_MIN, World, fmt, load_world

TRACES = HERE / "traces"


def simulate(world: World, poi: dict, rng: np.random.Generator) -> list[int]:
    """People in the queue at the end of every festival minute 0..NIGHT_END_MIN (18:00 → 04:00)."""
    service = max(0.1, poi["service_per_min"])
    cap = max(1.0, poi["capacity"]) * MAX_QUEUE_FACTOR
    occ, out = 0, []
    for minute in range(NIGHT_END_MIN + 1):
        arriving = world.inflow_per_min(poi["id"], minute) / (1 + occ / service / BALK_MIN)  # some balk
        occ += rng.poisson(arriving)
        occ -= min(occ, rng.poisson(service))
        occ = int(min(occ, cap))
        out.append(occ)
    return out


def write(poi: dict, people: list[int], seed: int) -> None:
    TRACES.mkdir(exist_ok=True)
    with open(TRACES / f"{poi['id']}.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["festival_min", "time", "people"])
        for minute, n in enumerate(people):
            w.writerow([minute, fmt(minute), n])
    peak = int(np.argmax(people))
    print(f"  {poi['id']:12s} {poi['type']:6s} peak {people[peak]:3d} people at {fmt(peak)}"
          f"  (~{people[peak] / poi['service_per_min']:.0f} min wait)  seed {seed}")


def plot(series: dict[str, list[int]], pois: dict[str, dict]) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, axes = plt.subplots(3, 1, figsize=(11, 9), sharex=True, facecolor="#050505")
    ticks = list(range(0, NIGHT_END_MIN + 1, 60))
    for ax, kind in zip(axes, ["bar", "toilet", "food"]):
        ax.set_facecolor("#050505")
        for pid, ys in series.items():
            if pois[pid]["type"] == kind:
                waits = [n / pois[pid]["service_per_min"] for n in ys]
                ax.plot(waits, lw=1.2, label=pois[pid]["name"])
        ax.set_ylabel(f"{kind} wait (min)", color="white")
        ax.tick_params(colors="white")
        ax.legend(loc="upper left", fontsize=7, ncol=4, frameon=False, labelcolor="white")
        for side in ax.spines.values():
            side.set_color("#FFFFFF40")
    axes[-1].set_xticks(ticks, [fmt(t) for t in ticks])
    fig.suptitle("Synthetic queue traces (timetable model + random arrivals)", color="white")
    fig.tight_layout()
    fig.savefig(TRACES / "overview.png", dpi=120)
    print(f"  plot → {TRACES / 'overview.png'}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--poi", action="append", help="POI id (repeat for several). Default: all bars, toilets, food")
    ap.add_argument("--seed", type=int, default=12, help="random seed: same seed, same files")
    ap.add_argument("--plot", action="store_true", help="also save traces/overview.png")
    args = ap.parse_args()

    cfg = supabase_config()
    if not cfg:
        raise SystemExit("No Supabase URL/key (app/.env or queue/.env): the line-up comes from the database.")
    world = load_world(cfg)
    pois = {p["id"]: p for p in world.pois if p["type"] != "meet"}
    ids = args.poi or sorted(pois, key=lambda i: (pois[i]["type"], i))
    missing = [i for i in ids if i not in pois]
    if missing:
        raise SystemExit(f"Unknown POI(s): {', '.join(missing)}. Known: {', '.join(sorted(pois))}")

    print(f"{len(world.sets)} sets on {len(world.stages)} stages → traces for {len(ids)} POIs in {TRACES}")
    series = {}
    for pid in ids:
        rng = np.random.default_rng([args.seed, zlib.crc32(pid.encode())])  # per POI: adding one doesn't reshuffle the rest
        series[pid] = simulate(world, pois[pid], rng)
        write(pois[pid], series[pid], args.seed)
    if args.plot:
        plot(series, pois)


if __name__ == "__main__":
    main()
