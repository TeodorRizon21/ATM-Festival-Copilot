"""Contact sheets: one 4x2 grid of numbered, timestamped frames per clip (HDR already tone-mapped), plus a .json with
the exact frame times. Claude tags these instead of whole videos; they're also the quickest way for a person to pick moments.
Each frame is a direct seek, so a sheet takes about a second instead of decoding the whole clip.

Usage:  python sheets.py [--clips DIR] [--frames 8] [--only IMG_4849.MOV ...]
"""
import argparse
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

from common import CLIPS_DIR, FFMPEG, OUT, list_clips, probe, to_sdr

TW, TH = 200, 356   # one tile, 9:16; 4x2 tiles = 812x720, ~100 KB JPEG: small enough to send to the tagging function
PAD = 4


def grab(clip: Path, info: dict, t: float) -> np.ndarray:
    vf = f"scale={TW}:{TH}:force_original_aspect_ratio=increase,crop={TW}:{TH},{to_sdr(info)},format=bgr24"
    raw = subprocess.run([FFMPEG, "-v", "error", "-ss", f"{t:.3f}", "-i", str(clip), "-frames:v", "1", "-vf", vf,
                          "-f", "rawvideo", "-"], capture_output=True).stdout
    if len(raw) < TW * TH * 3:
        return np.zeros((TH, TW, 3), np.uint8)
    return np.frombuffer(raw[:TW * TH * 3], np.uint8).reshape(TH, TW, 3).copy()


def label(img: np.ndarray, text: str):
    (w, h), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
    cv2.rectangle(img, (4, 4), (12 + w, 12 + h), (0, 0, 0), -1)
    cv2.putText(img, text, (8, 8 + h), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)


def sheet(clip: Path, frames: int, dst_dir: Path) -> Path:
    info = probe(clip)
    dur = info["duration"]
    # Evenly spaced, centred in each slice, away from the very first/last frames.
    times = [round(0.25 + (i + 0.5) * (dur - 0.5) / frames, 2) for i in range(frames)]
    cols, rows = 4, (frames + 3) // 4
    canvas = np.full((rows * TH + (rows + 1) * PAD, cols * TW + (cols + 1) * PAD, 3), 5, np.uint8)
    for i, t in enumerate(times):
        tile = grab(clip, info, t)
        label(tile, f"{i + 1}  {t:.1f}s")
        r, c = divmod(i, cols)
        y, x = PAD + r * (TH + PAD), PAD + c * (TW + PAD)
        canvas[y:y + TH, x:x + TW] = tile
    dst = dst_dir / f"{clip.stem}.jpg"
    cv2.imwrite(str(dst), canvas, [cv2.IMWRITE_JPEG_QUALITY, 82])
    (dst_dir / f"{clip.stem}.json").write_text(json.dumps({"file": clip.name, "times": times, "duration": dur, "fps": info["fps"]}))
    return dst


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clips", type=Path, default=CLIPS_DIR)
    ap.add_argument("--frames", type=int, default=8)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--jobs", type=int, default=3)
    a = ap.parse_args()
    dst_dir = OUT / "sheets"
    dst_dir.mkdir(parents=True, exist_ok=True)
    clips = [c for c in list_clips(a.clips) if not a.only or c.name in a.only]
    with ThreadPoolExecutor(a.jobs) as ex:
        for clip, dst in zip(clips, ex.map(lambda c: sheet(c, a.frames, dst_dir), clips)):
            print(f"{clip.name:44s} -> {dst.relative_to(OUT.parent)} ({dst.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
