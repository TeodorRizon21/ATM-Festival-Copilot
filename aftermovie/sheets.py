"""Contact sheets: one 4x2 grid of timestamped frames per clip (HDR already tone-mapped).
The vision step reads these instead of whole videos, and they're the quickest way for a person to pick moments too.

Usage:  python sheets.py [--clips DIR] [--frames 8] [--only IMG_4849.MOV ...]
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from common import ASSETS, CLIPS_DIR, FFMPEG, OUT, list_clips, probe, run, to_sdr

TW, TH = 240, 426  # one tile, 9:16


def sheet(clip: Path, frames: int, dst_dir: Path) -> Path:
    info = probe(clip)
    dur = info["duration"]
    step = max(dur - 1.0, 0.5) / frames
    dst = dst_dir / (clip.stem + ".jpg")
    # fps picks one frame every `step` s starting ~0.5 s in; the label is the source time in seconds.
    vf = (f"fps=1/{step:.4f}:start_time=0.5,scale={TW}:{TH}:force_original_aspect_ratio=increase,crop={TW}:{TH},{to_sdr(info)},"
          f"drawtext=fontfile=assets/Inter-Bold.ttf:text='%{{pts\\:hms}}':x=8:y=8:fontsize=22:fontcolor=white:"
          f"box=1:boxcolor=black@0.6:boxborderw=4,"
          f"tile=4x{(frames + 3) // 4}:padding=4:color=0x050505")
    run([FFMPEG, "-v", "error", "-y", "-i", str(clip), "-vf", vf, "-frames:v", "1", "-q:v", "4", str(dst)], cwd=ASSETS.parent)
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
            i = probe(clip)
            print(f"{clip.name:44s} {i['duration']:5.1f}s {i['fps']:5.1f}fps {'HDR' if i['hdr'] else 'SDR'}  -> {dst.relative_to(OUT.parent)}")


if __name__ == "__main__":
    main()
