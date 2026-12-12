"""Draw the queue area on a frame of a video or webcam and save it as JSON.

    python draw_zone.py --source ~/Documents/Screenshots/queue.mov --out zones/dev_queue.json
    python draw_zone.py --source 0 --out zones/bar_nord.json        # webcam

Click to add corners. Keys: z = undo, n = next frame, s / Enter = save, q / Esc = quit.
Draw around where people STAND in line (their feet), not the bar counter. If the line runs off the
frame, take the zone to that edge: clicks near an edge snap onto it.
"""
import argparse
from pathlib import Path

import cv2
import numpy as np

from common import HERE, fit, open_source, save_zone

SNAP = 0.03  # clicks within 3% of a frame edge land exactly on it


def snap(p: list[int], w: int, h: int) -> list[int]:
    """People cut off by the frame have their box bottom on the edge, so the zone must reach the edge exactly."""
    x, y = p
    x = 0 if x < w * SNAP else (w - 1 if x > w * (1 - SNAP) else x)
    y = 0 if y < h * SNAP else (h - 1 if y > h * (1 - SNAP) else y)
    return [x, y]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", required=True, help="video path, or webcam index (0, 1, ...)")
    ap.add_argument("--out", required=True, help="zone file to write, e.g. zones/bar_nord.json")
    ap.add_argument("--at", type=float, default=0.0, help="seconds into the video to grab the frame from")
    args = ap.parse_args()

    cap, is_file = open_source(args.source)
    if is_file and args.at > 0:
        cap.set(cv2.CAP_PROP_POS_MSEC, args.at * 1000)
    # webcams need a few frames to settle exposure
    frame = None
    for _ in range(1 if is_file else 15):
        ok, f = cap.read()
        if ok:
            frame = f
    if frame is None:
        raise SystemExit("Could not read a frame from the source.")

    h, w = frame.shape[:2]
    points: list[list[int]] = []
    win = "draw queue zone"
    state = {"scale": 1.0}

    def on_click(event, x, y, *_):
        if event == cv2.EVENT_LBUTTONDOWN:
            s = state["scale"]
            p = snap([int(x / s), int(y / s)], w, h)
            if not points or p != points[-1]:
                points.append(p)

    cv2.namedWindow(win)
    cv2.setMouseCallback(win, on_click)
    while True:
        view, scale = fit(frame.copy())
        state["scale"] = scale
        pts = (np.array(points) * scale).astype(np.int32) if points else None
        if pts is not None:
            if len(pts) >= 3:
                overlay = view.copy()
                cv2.fillPoly(overlay, [pts], (80, 255, 57))
                view = cv2.addWeighted(overlay, 0.25, view, 0.75, 0)
            cv2.polylines(view, [pts], len(pts) >= 3, (80, 255, 57), 2)
            for p in pts:
                cv2.circle(view, tuple(int(c) for c in p), 5, (80, 255, 57), -1)
        cv2.putText(view, f"{len(points)} pts | click=add  z=undo  n=next frame  s=save  q=quit",
                    (12, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        cv2.imshow(win, view)
        key = cv2.waitKey(30) & 0xFF
        if key in (ord("q"), 27):
            print("Quit without saving.")
            break
        if key == ord("z") and points:
            points.pop()
        if key == ord("n"):
            ok, f = cap.read()
            if ok:
                frame = f
        if key in (ord("s"), 13):
            if len(points) < 3:
                print("Need at least 3 points.")
                continue
            out = Path(args.out)
            out = out if out.is_absolute() else HERE / out
            save_zone(out, points, (w, h), args.source if not is_file else Path(args.source).name)
            print(f"Saved {len(points)}-point zone on {w}x{h} to {out}")
            break
    cap.release()
    cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
