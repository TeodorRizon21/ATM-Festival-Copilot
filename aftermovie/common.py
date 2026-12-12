"""Shared bits for the aftermovie scripts: which ffmpeg to run (HDR tone mapping needs zscale), clip probing,
the normalize filter (rotation, HDR->SDR, constant 30 fps) and the encoder per machine.
Paths come from env vars so the same code runs on the Mac and on the Windows render laptop."""
import json
import os
import platform
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "out"
ASSETS = HERE / "assets"

# Originals stay outside the repo (2.5 GB, personal); override per machine.
CLIPS_DIR = Path(os.environ.get("AFTERMOVIE_CLIPS", Path.home() / "Downloads" / "videos"))
MUSIC_DIR = Path(os.environ.get("AFTERMOVIE_MUSIC", Path.home() / "Downloads" / "music"))

W, H, FPS = 1080, 1920, 30
VIDEO_EXT = {".mov", ".mp4", ".m4v"}


def _find(tool: str) -> str:
    """Prefer an ffmpeg build with zscale (Homebrew ffmpeg-full on Mac); env var wins; else whatever is on PATH."""
    env = os.environ.get(f"AFTERMOVIE_{tool.upper()}")
    if env:
        return env
    for p in (f"/opt/homebrew/opt/ffmpeg-full/bin/{tool}", f"/usr/local/opt/ffmpeg-full/bin/{tool}", f"/opt/homebrew/bin/{tool}"):
        if Path(p).exists():
            return p
    return shutil.which(tool) or tool


FFMPEG = _find("ffmpeg")
FFPROBE = _find("ffprobe")


def list_clips(folder: Path = None) -> list[Path]:
    folder = folder or CLIPS_DIR
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in VIDEO_EXT and not p.name.startswith("."))


@lru_cache(maxsize=None)
def probe(path: Path) -> dict:
    """Size after rotation, fps, duration, HDR (HLG/PQ), audio, creation time."""
    j = json.loads(subprocess.run([FFPROBE, "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)],
                                  capture_output=True, text=True, check=True).stdout)
    v = next(s for s in j["streams"] if s["codec_type"] == "video")
    rot = v.get("tags", {}).get("rotate")
    if rot is None:
        rot = next((x.get("rotation") for x in v.get("side_data_list", []) if "rotation" in x), 0)
    rot = abs(int(float(rot))) % 180
    w, h = (v["height"], v["width"]) if rot == 90 else (v["width"], v["height"])
    num, den = v["avg_frame_rate"].split("/")
    fps = float(num) / float(den) if float(den) else 30.0
    tags = j["format"].get("tags", {})
    return {
        "file": path.name,
        "w": w, "h": h,
        "vertical": h > w,
        "fps": round(fps, 2),
        "duration": float(j["format"]["duration"]),
        "transfer": v.get("color_transfer", "unknown"),
        "hdr": v.get("color_transfer") in ("arib-std-b67", "smpte2084"),
        "audio": any(s["codec_type"] == "audio" for s in j["streams"]),
        "created": tags.get("com.apple.quicktime.creationdate") or tags.get("creation_time"),
    }


def to_sdr(info: dict) -> str:
    """HDR (iPhone HLG / PQ) -> SDR bt709. Without this, HDR clips look grey and washed out.
    Linearize, tone-map with Hable (keeps highlights like stage lights), back to bt709 limited range."""
    if not info["hdr"]:
        return "format=yuv420p"
    tin = "arib-std-b67" if info["transfer"] == "arib-std-b67" else "smpte2084"
    return (f"zscale=tin={tin}:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100,format=gbrpf32le,"
            "zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p")


def encoder_args(name: str = "auto") -> list[str]:
    """Same settings for every segment so the concat step can stream-copy them.
    10 Mbit/s keeps a 30 s video near 38 MB, under the Supabase Free 50 MB per-file limit."""
    if name == "auto":
        # Windows render laptop: set AFTERMOVIE_ENCODER=nvenc once the NVIDIA GPU is confirmed.
        name = os.environ.get("AFTERMOVIE_ENCODER") or ("videotoolbox" if platform.system() == "Darwin" else "x264")
    common = ["-pix_fmt", "yuv420p", "-r", str(FPS), "-colorspace", "bt709", "-color_primaries", "bt709",
              "-color_trc", "bt709", "-color_range", "tv", "-video_track_timescale", "15360"]
    if name == "videotoolbox":
        return ["-c:v", "h264_videotoolbox", "-b:v", "10M", "-profile:v", "high", "-allow_sw", "1"] + common
    if name == "nvenc":
        return ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "19", "-b:v", "10M", "-profile:v", "high"] + common
    return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-profile:v", "high"] + common


def run(cmd: list[str], cwd: Path = None):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"ffmpeg failed ({r.returncode}):\n{' '.join(cmd)}\n{r.stderr[-2000:]}")
    return r
