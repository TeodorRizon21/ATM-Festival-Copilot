"""Shared helpers for the queue scripts: opening a video source, the zone file, and the Supabase config."""
import json
import os
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent


def open_source(source: str) -> tuple[cv2.VideoCapture, bool]:
    """A digit opens that webcam index (0 = built-in, 1 = iPhone/Continuity). Anything else is a file path.
    Returns (capture, is_file)."""
    if source.isdigit():
        return cv2.VideoCapture(int(source)), False
    path = Path(source).expanduser()
    if not path.exists():
        raise SystemExit(f"Video not found: {path}")
    return cv2.VideoCapture(str(path)), True


def fit(frame: np.ndarray, max_w: int = 1280) -> tuple[np.ndarray, float]:
    """Downscale a frame for display. Returns (frame, scale) where display = original * scale."""
    h, w = frame.shape[:2]
    scale = min(1.0, max_w / w)
    if scale == 1.0:
        return frame, 1.0
    return cv2.resize(frame, (int(w * scale), int(h * scale))), scale


def save_zone(path: Path, polygon: list[list[int]], frame_wh: tuple[int, int], source: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"source": source, "frame_size": list(frame_wh), "polygon": polygon}, indent=2))


def load_zone(path: Path, frame_wh: tuple[int, int]) -> np.ndarray:
    """Polygon in pixel coordinates, rescaled if the source resolution differs from the one it was drawn on."""
    data = json.loads(Path(path).read_text())
    poly = np.array(data["polygon"], dtype=np.float64)
    zw, zh = data["frame_size"]
    fw, fh = frame_wh
    if (zw, zh) != (fw, fh):
        if abs(zw / zh - fw / fh) > 0.02:
            print(f"! Zone was drawn on {zw}x{zh} but the source is {fw}x{fh} (different shape). Redraw it.")
        poly *= [fw / zw, fh / zh]
    return poly.round().astype(np.int32)


def _read_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def supabase_config() -> tuple[str, str] | None:
    """URL + publishable key from the environment, queue/.env or app/.env (the same values the app uses)."""
    env = {**_read_env_file(HERE.parent / "app" / ".env"), **_read_env_file(HERE / ".env"), **os.environ}
    url = env.get("SUPABASE_URL") or env.get("EXPO_PUBLIC_SUPABASE_URL")
    key = env.get("SUPABASE_KEY") or env.get("EXPO_PUBLIC_SUPABASE_KEY")
    if not url or not key or "YOUR-PROJECT" in url:
        return None
    return url.rstrip("/"), key
