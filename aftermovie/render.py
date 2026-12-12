"""timeline.json -> 9:16 aftermovie mp4. Every segment is cut to land exactly on the song's beats.
Each segment becomes its own 1080x1920 30 fps file (tone-map, scale or blur-fill, grade, speed, fx, text),
then they're stream-copied together and the song window is laid under them in one last pass.

Usage:  python render.py timelines/first_cut.json [--encoder auto|videotoolbox|nvenc|x264] [--jobs 2]

Timeline format (beats, not seconds; the track's beat map turns them into frames):
{
  "track": "sub_clair-no-copyright-music-620331",       # tracks/<name>.json from beats.py
  "segments": [
    {"clip": "IMG_4849.MOV", "in": 12.0, "beats": 4,     # source second where the shot starts
     "speed": 1.0, "layout": "auto",                     # auto = scale if vertical, blurfill if horizontal
     "fx": "flash" | "fade_out" | null, "text": "SUMMER '26"}
  ],
  "end_card": {"beats": 4, "title": "#FESTIVALBUDDY", "line": "Edited by AI"}
}
"""
import argparse
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from common import ASSETS, CLIPS_DIR, FFMPEG, MUSIC_DIR, FPS, H, HERE, OUT, W, encoder_args, probe, run, to_sdr

GRADE = "eq=contrast=1.06:saturation=1.18:gamma=0.98"  # one look for every clip; swap for lut3d=assets/look.cube


def frame_grid(track: dict, total_beats: int) -> list[int]:
    """Frame number of every beat in the window, from the beat map. Cutting on these keeps the video in sync."""
    beats = track["beats"]
    if total_beats >= len(beats):
        raise SystemExit(f"Timeline is {total_beats} beats, the track window only has {len(beats) - 1}")
    t0 = beats[0]
    return [round((t - t0) * FPS) for t in beats[: total_beats + 1]]


def text_filter(seg_dir: Path, idx: int, text: str, frames: int) -> str:
    """Big Anton text in the safe zone (upper-middle, clear of the TikTok/IG buttons), fading in over 4 frames."""
    tf = seg_dir / f"{idx:02d}.txt"
    tf.write_text(text.upper(), encoding="utf-8")
    rel = tf.relative_to(HERE).as_posix()
    hold = max(frames / FPS - 0.15, 0.2)
    return (f"drawtext=fontfile=assets/Anton-Regular.ttf:textfile={rel}:fontsize=150:fontcolor=white:"
            f"x=(w-text_w)/2:y=h*0.36:shadowcolor=black@0.55:shadowx=0:shadowy=8:"
            f"alpha='if(lt(t,0.13),t/0.13,if(gt(t,{hold:.3f}),max(0,1-(t-{hold:.3f})/0.15),1))'")


def segment_cmd(seg: dict, idx: int, frames: int, seg_dir: Path, enc: list[str]) -> tuple[list[str], str]:
    clip = Path(seg["clip"]) if Path(seg["clip"]).is_absolute() else CLIPS_DIR / seg["clip"]
    info = probe(clip)
    speed = float(seg.get("speed", 1.0))
    if speed < 1 and info["fps"] < 50:
        speed = 1.0  # slow-mo from 30 fps stutters; only slow down 60 fps sources
    need = frames / FPS * speed  # source seconds this shot uses
    start = float(seg.get("in", 0.0))
    warn = ""
    if start + need > info["duration"] - 0.05:
        start = max(0.0, info["duration"] - need - 0.05)
        warn = f"in moved to {start:.2f}s (clip too short)"

    layout = seg.get("layout", "auto")
    if layout == "auto":
        layout = "scale" if info["vertical"] else "blurfill"

    pre = f"{to_sdr(info)},setpts=(PTS-STARTPTS)/{speed},fps={FPS}"
    if layout == "scale":
        body = f"[0:v]{pre},scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos,crop={W}:{H},{GRADE}[v0]"
    else:  # blur-fill: full frame centered over a blurred, zoomed copy of itself; nobody gets cropped out
        body = (f"[0:v]{pre},split[a][b];"
                f"[a]scale={W // 4}:{H // 4}:force_original_aspect_ratio=increase,crop={W // 4}:{H // 4},gblur=sigma=12,"
                f"scale={W}:{H},eq=brightness=-0.08[bg];"
                f"[b]scale={W}:-2:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,{GRADE}[v0]")

    post = []
    fx = seg.get("fx")
    if fx == "flash":
        post.append("fade=t=in:st=0:d=0.2:color=white")
    if fx == "fade_out":
        post.append(f"fade=t=out:st={max(frames / FPS - 0.6, 0):.3f}:d=0.6")
    if seg.get("text"):
        post.append(text_filter(seg_dir, idx, seg["text"], frames))
    # Clone the last frame if the source runs out, so every segment has exactly `frames` frames.
    post.append("tpad=stop_mode=clone:stop_duration=1,format=yuv420p")
    graph = body + ";[v0]" + ",".join(post) + "[v]"

    dst = seg_dir / f"{idx:02d}.mp4"
    cmd = [FFMPEG, "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{need + 0.5:.3f}", "-i", str(clip),
           "-filter_complex", graph, "-map", "[v]", "-an", "-frames:v", str(frames), *enc, str(dst)]
    return cmd, warn


def end_card_cmd(card: dict, idx: int, frames: int, seg_dir: Path, enc: list[str]) -> list[str]:
    """Black card, small logo, hashtag, and an honest 'Edited by AI' line. Short so it doesn't feel like an ad."""
    dur = frames / FPS
    title = seg_dir / "end_title.txt"
    title.write_text(card.get("title", "#FESTIVALBUDDY"), encoding="utf-8")
    line = seg_dir / "end_line.txt"
    line.write_text(card.get("line", "Edited by AI"), encoding="utf-8")
    graph = (f"color=c=0x050505:s={W}x{H}:r={FPS}:d={dur:.3f}[bg];"
             f"[0:v]scale=520:-1[logo];[bg][logo]overlay=(W-w)/2:H*0.30[c];"
             f"[c]drawtext=fontfile=assets/Anton-Regular.ttf:textfile={title.relative_to(HERE).as_posix()}:fontsize=96:"
             f"fontcolor=0x39FF88:x=(w-text_w)/2:y=h*0.62,"
             f"drawtext=fontfile=assets/Inter-Bold.ttf:textfile={line.relative_to(HERE).as_posix()}:fontsize=40:"
             f"fontcolor=white@0.7:x=(w-text_w)/2:y=h*0.62+140,"
             f"fade=t=in:st=0:d=0.25,format=yuv420p[v]")
    dst = seg_dir / f"{idx:02d}.mp4"
    return [FFMPEG, "-v", "error", "-y", "-loop", "1", "-i", str(ASSETS / "logo-stacked.png"),
            "-filter_complex", graph, "-map", "[v]", "-an", "-frames:v", str(frames), *enc, str(dst)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("timeline", type=Path)
    ap.add_argument("--encoder", default="auto")
    ap.add_argument("--jobs", type=int, default=2, help="segments rendered in parallel (2 is safe on an 8 GB M1)")
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()

    tl = json.loads(a.timeline.read_text())
    track = json.loads((HERE / "tracks" / f"{tl['track']}.json").read_text())
    segs = tl["segments"]
    card = tl.get("end_card")
    beats_used = [int(s["beats"]) for s in segs] + ([int(card["beats"])] if card else [])
    grid = frame_grid(track, sum(beats_used))
    edges, b = [], 0
    for n in beats_used:
        edges.append((grid[b], grid[b + n]))
        b += n

    name = a.out.stem if a.out else a.timeline.stem
    seg_dir = OUT / "segments" / name
    seg_dir.mkdir(parents=True, exist_ok=True)
    for old in seg_dir.glob("*"):
        old.unlink()
    enc = encoder_args(a.encoder)

    jobs = []
    for i, seg in enumerate(segs):
        frames = edges[i][1] - edges[i][0]
        cmd, warn = segment_cmd(seg, i, frames, seg_dir, enc)
        jobs.append((i, seg["clip"], frames, cmd, warn))
    if card:
        i = len(segs)
        jobs.append((i, "end card", edges[i][1] - edges[i][0], end_card_cmd(card, i, edges[i][1] - edges[i][0], seg_dir, enc), ""))

    t_start = time.time()

    def do(job):
        i, label, frames, cmd, warn = job
        t = time.time()
        run(cmd, cwd=HERE)
        return f"  {i:02d} {label:28s} {frames:3d} fr  {time.time() - t:4.1f}s {warn}"

    with ThreadPoolExecutor(a.jobs) as ex:
        for line in ex.map(do, jobs):
            print(line)

    lst = seg_dir / "list.txt"
    lst.write_text("".join(f"file '{seg_dir / f'{j[0]:02d}.mp4'}'\n".replace("\\", "/") for j in jobs))
    silent = seg_dir / "video.mp4"
    run([FFMPEG, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(silent)])

    total = grid[sum(beats_used)] / FPS
    dst = a.out or OUT / f"{name}.mp4"
    fade_at = max(total - 1.5, 0)
    run([FFMPEG, "-v", "error", "-y", "-i", str(silent), "-ss", f"{track['window_start']:.3f}", "-t", f"{total:.3f}", "-i", str(MUSIC_DIR / track["file"]),
         "-filter_complex", f"[1:a]afade=t=out:st={fade_at:.3f}:d=1.5,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]",
         "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(dst)])
    print(f"{dst.relative_to(HERE) if dst.is_relative_to(HERE) else dst}: {total:.2f} s, {len(jobs)} shots, "
          f"{track['bpm']} BPM, rendered in {time.time() - t_start:.0f} s")


if __name__ == "__main__":
    main()
