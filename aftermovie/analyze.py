"""Per-clip signals every 0.25 s (sharpness, brightness, shake, motion, pyro, faces, crowd loudness) + time of day.
The director scores moments from these; Claude's contact-sheet tags get added on top later. Cached per clip.

Usage:  python analyze.py [--clips DIR] [--jobs 3]     -> out/clips.json
"""
import argparse
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np

from common import CLIPS_DIR, FFMPEG, OUT, list_clips, probe, to_sdr

RATE = 4            # samples per second
AW, AH = 180, 320   # analysis size (9:16)
FACE = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
VERSION = 1         # bump to invalidate the cache when the signals change


def frames(clip: Path, info: dict):
    vf = f"fps={RATE},scale={AW}:{AH}:force_original_aspect_ratio=increase,crop={AW}:{AH},{to_sdr(info)},format=rgb24"
    p = subprocess.Popen([FFMPEG, "-v", "error", "-i", str(clip), "-vf", vf, "-f", "rawvideo", "-"],
                         stdout=subprocess.PIPE)
    size = AW * AH * 3
    while True:
        buf = p.stdout.read(size)
        if len(buf) < size:
            break
        yield np.frombuffer(buf, np.uint8).reshape(AH, AW, 3)
    p.wait()


def loudness(clip: Path, n: int) -> list[float]:
    """Crowd/stage loudness per sample (dBFS). Screams and drops in the original audio mark highlights."""
    sr = 8000
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", str(clip), "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
                         capture_output=True).stdout
    a = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
    hop = sr // RATE
    out = []
    for i in range(n):
        seg = a[i * hop:(i + 1) * hop]
        out.append(float(20 * np.log10(np.sqrt((seg ** 2).mean()) + 1e-6)) if len(seg) else -60.0)
    return out


def local_time_of_day(created: str | None) -> float | None:
    """Minutes after midnight in the phone's local time (iPhone dates carry the offset)."""
    if not created:
        return None
    s = re.sub(r"([+-]\d{2})(\d{2})$", r"\1:\2", created.replace("Z", "+00:00"))  # "+0200" -> "+02:00" (py3.10)
    try:
        dt = datetime.fromisoformat(s)
        return dt.hour * 60 + dt.minute + dt.second / 60
    except ValueError:
        return None


def analyze(clip: Path) -> dict:
    info = probe(clip)
    sig = {k: [] for k in ("luma", "sharp", "motion", "shake", "warm", "sat", "faces", "face_area")}
    prev = None
    for i, rgb in enumerate(frames(clip, info)):
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        g = gray.astype(np.float32) / 255
        sig["luma"].append(float(g.mean()))
        sig["sharp"].append(float(cv2.Laplacian(gray, cv2.CV_64F).var()))
        hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
        sig["sat"].append(float(hsv[..., 1].mean() / 255))
        r, gg, b = rgb[..., 0].astype(int), rgb[..., 1].astype(int), rgb[..., 2].astype(int)
        sig["warm"].append(float(((r > 200) & (gg > 110) & (b < 140)).mean()))  # flames, sparks, gold light
        if prev is None:
            sig["motion"].append(0.0)
            sig["shake"].append(0.0)
        else:
            sig["motion"].append(float(np.abs(g - prev).mean()))
            (dx, dy), _ = cv2.phaseCorrelate(prev, g)
            sig["shake"].append(float(min(np.hypot(dx, dy), 40)))
        prev = g
        if i % 2 == 0:  # faces at 2 Hz is plenty
            eq = cv2.equalizeHist(gray)
            found = FACE.detectMultiScale(eq, scaleFactor=1.1, minNeighbors=6, minSize=(22, 22))
            n = len(found)
            area = float(sum(w * h for (_, _, w, h) in found) / (AW * AH))
        sig["faces"].append(int(n))
        sig["face_area"].append(round(area, 4))
    n = len(sig["luma"])
    sig["loud"] = loudness(clip, n) if info["audio"] else [-60.0] * n
    return {
        **info,
        "version": VERSION,
        "rate": RATE,
        "tod": local_time_of_day(info["created"]),
        "signals": {k: [round(v, 4) for v in vals] for k, vals in sig.items()},
    }


def cached(clip: Path, cache_dir: Path) -> dict:
    st = clip.stat()
    key = f"{st.st_size}-{int(st.st_mtime)}-{VERSION}"
    f = cache_dir / f"{clip.stem}.json"
    if f.exists():
        d = json.loads(f.read_text())
        if d.get("cache_key") == key:
            d["tod"] = local_time_of_day(d.get("created"))  # cheap; lets parser fixes apply without re-analysis
            return d
    d = analyze(clip)
    d["cache_key"] = key
    f.write_text(json.dumps(d))
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clips", type=Path, default=CLIPS_DIR)
    ap.add_argument("--jobs", type=int, default=3)
    ap.add_argument("--out", type=Path, default=OUT / "clips.json")
    a = ap.parse_args()
    cache_dir = OUT / "analysis"
    cache_dir.mkdir(parents=True, exist_ok=True)
    clips = list_clips(a.clips)
    results = []
    with ThreadPoolExecutor(a.jobs) as ex:
        for d in ex.map(lambda c: cached(c, cache_dir), clips):
            s = d["signals"]
            tod = f"{int(d['tod'] // 60):02d}:{int(d['tod'] % 60):02d}" if d["tod"] is not None else "--:--"
            print(f"{d['file']:44s} {tod} {d['duration']:5.1f}s luma {np.mean(s['luma']):.2f} "
                  f"faces {max(s['faces'])} warm {max(s['warm']):.3f} loud {max(s['loud']):5.1f} dB")
            results.append(d)
    a.out.write_text(json.dumps({"clips": results}))
    print(f"{len(results)} clips, {sum(d['duration'] for d in results) / 60:.1f} min -> {a.out}")


if __name__ == "__main__":
    main()
