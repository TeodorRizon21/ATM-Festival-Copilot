"""Render laptop service for the live aftermovie. Polls Supabase every 2 s:
- a new clip in `clips` (status 'uploaded'): download it, contact sheet + signal analysis (no AI) -> status 'ready'.
- after a finished aftermovie, the clips it used are deleted (storage, rows, local copies); only the video stays.
- a queued `aftermovie_jobs` row (someone pressed "Make our aftermovie"): Claude tags the squad's clips (only now: AI runs
  on a button press), the director picks the moments on the squad's song (15 s template for small pools), render, upload to the
  `aftermovies` bucket + row, and progress lines along the way so the app can show them.

Usage:  python worker.py            (Ctrl+C to stop; needs app/.env or EXPO_PUBLIC_SUPABASE_URL / _KEY)
"""
import json
import os
import subprocess
import sys
import time
import traceback
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import analyze
import sheets
import tag
from datetime import datetime, timezone

from common import FFMPEG, FFPROBE, HERE, OUT, probe, to_sdr

LIVE = OUT / "live"
POLL_S = 2.0
MIN_CLIPS = 3
URL, KEY = tag.supabase()
HEADERS = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}


# ---------- tiny Supabase REST / Storage client (stdlib only) ----------
def rest(method: str, path: str, body=None, prefer: str | None = None):
    h = {**HEADERS, "Content-Type": "application/json"}
    if prefer:
        h["Prefer"] = prefer
    req = urllib.request.Request(f"{URL}/rest/v1/{path}", method=method, headers=h,
                                 data=None if body is None else json.dumps(body).encode())
    with urllib.request.urlopen(req, timeout=30, context=tag.SSL) as r:
        raw = r.read()
    return json.loads(raw) if raw else None


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def patch(table: str, row_id: str, **fields):
    rest("PATCH", f"{table}?id=eq.{row_id}", fields)


def download(bucket: str, path: str, dst: Path):
    url = f"{URL}/storage/v1/object/public/{bucket}/{urllib.parse.quote(path)}"
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=300, context=tag.SSL) as r, open(dst, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)


def remove(bucket: str, paths: list[str]):
    """Deletes storage objects; never raises (cleanup must not fail a finished aftermovie)."""
    paths = [p for p in paths if p]
    if not paths:
        return
    try:
        req = urllib.request.Request(f"{URL}/storage/v1/object/{bucket}", method="DELETE", data=json.dumps({"prefixes": paths}).encode(),
                                     headers={**HEADERS, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=60, context=tag.SSL) as r:
            r.read()
    except Exception as e:
        print(f"  cleanup of {len(paths)} {bucket} files failed: {e}")


def upload(bucket: str, path: str, src: Path, content_type: str):
    req = urllib.request.Request(f"{URL}/storage/v1/object/{bucket}/{urllib.parse.quote(path)}", method="POST",
                                 data=src.read_bytes(), headers={**HEADERS, "Content-Type": content_type, "x-upsert": "true"})
    with urllib.request.urlopen(req, timeout=300, context=tag.SSL) as r:
        r.read()


# ---------- clips: pre-analyse on upload (no AI) ----------
def squad_dir(squad_id: str) -> Path:
    d = LIVE / squad_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def local_clip(row: dict) -> Path:
    ext = Path(row["storage_path"]).suffix or ".mp4"
    return squad_dir(row["squad_id"]) / f"{row['id']}{ext.lower()}"


def prepare_clip(row: dict) -> dict | None:
    """Download + contact sheet + signal analysis. Returns the analysis (cached by file) or None on failure."""
    t0 = time.time()
    patch("clips", row["id"], status="analyzing")
    try:
        dst = local_clip(row)
        if not dst.exists():
            download("clips", row["storage_path"], dst)
        (OUT / "sheets").mkdir(parents=True, exist_ok=True)
        (OUT / "analysis").mkdir(parents=True, exist_ok=True)
        sheets.sheet(dst, 8, OUT / "sheets")
        info = analyze.cached(dst, OUT / "analysis")
        thumb = thumbnail(dst, row)
        patch("clips", row["id"], status="ready", duration=round(info["duration"], 2), thumb_path=thumb)
        print(f"  clip {row['id'][:8]} ready ({info['duration']:.1f} s) in {time.time() - t0:.0f} s")
        return info
    except Exception as e:  # a bad file must not stop the worker
        print(f"  clip {row['id'][:8]} failed: {e}")
        patch("clips", row["id"], status="failed")
        return None


def thumbnail(clip: Path, row: dict) -> str | None:
    """Small 9:16 first-second frame (HDR tone-mapped), next to the clip in the bucket, so the app can tell clips apart."""
    try:
        info = probe(clip)
        jpg = clip.with_name(f"{clip.stem}_thumb.jpg")
        subprocess.run([FFMPEG, "-v", "error", "-y", "-ss", f"{min(1.0, info['duration'] / 3):.2f}", "-i", str(clip), "-frames:v", "1",
                        "-vf", f"scale=144:256:force_original_aspect_ratio=increase,crop=144:256,{to_sdr(info)}", "-q:v", "5", str(jpg)],
                       check=True, capture_output=True)
        path = f"{row['squad_id']}/{row['id']}_thumb.jpg"
        upload("clips", path, jpg, "image/jpeg")
        return path
    except Exception as e:
        print(f"  thumbnail for {row['id'][:8]} failed: {e}")
        return None


def cleanup(rows: list[dict]):
    """After a finished aftermovie: delete the clips it used (storage files, thumbnails, rows) and the laptop's copies.
    Only the finished video stays, so storage grows with aftermovies, not with every raw clip people upload."""
    remove("clips", [r["storage_path"] for r in rows] + [r.get("thumb_path") for r in rows])
    ids = ",".join(r["id"] for r in rows)
    try:
        rest("DELETE", f"clips?id=in.({ids})")
    except Exception as e:
        print(f"  deleting clip rows failed: {e}")
    for r in rows:
        f = local_clip(r)
        for p in (f, f.with_name(f"{f.stem}_thumb.jpg"), OUT / "sheets" / f"{f.stem}.jpg", OUT / "sheets" / f"{f.stem}.json",
                  OUT / "analysis" / f"{f.stem}.json", OUT / "tags" / f"{f.stem}.json"):
            p.unlink(missing_ok=True)
    print(f"  cleaned up {len(rows)} clips")


def pending_clips(squad_id: str | None = None) -> list[dict]:
    q = "clips?select=*&status=in.(uploaded,analyzing)&order=created_at"
    if squad_id:
        q += f"&squad_id=eq.{squad_id}"
    return rest("GET", q) or []


# ---------- jobs: tag (AI), direct, render, upload ----------
def run_job(job: dict):
    t0 = time.time()
    jid, squad_id = job["id"], job["squad_id"]
    print(f"job {jid[:8]} for squad {squad_id[:8]}")

    def step(text: str, **extra):
        patch("aftermovie_jobs", jid, step=text, updated_at=now(), **extra)
        print(f"  {text}")

    step("Getting your clips ready", status="working")
    for row in pending_clips(squad_id):  # clips uploaded a moment ago: finish them first
        prepare_clip(row)
    rows = rest("GET", f"clips?select=*&squad_id=eq.{squad_id}&status=eq.ready&order=created_at") or []
    rows = [r for r in rows if local_clip(r).exists() or prepare_clip(r)]
    if len(rows) < MIN_CLIPS:
        raise RuntimeError(f"Add at least {MIN_CLIPS} clips first ({len(rows)} ready)")
    files = [local_clip(r) for r in rows]
    minutes = sum(probe(f)["duration"] for f in files) / 60

    step(f"Claude is watching {len(files)} clips")
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda f: tag.tag(OUT / "sheets" / f"{f.stem}.jpg", URL, KEY, False, "haiku", OUT / "tags"), files))
    analyses = [analyze.cached(f, OUT / "analysis") for f in files]
    d = squad_dir(squad_id)
    (d / "clips.json").write_text(json.dumps({"clips": analyses}))

    squad = (rest("GET", f"squads?select=name&id=eq.{squad_id}") or [{}])[0]
    hook = (squad.get("name") or "SUMMER '26")[:22]
    env = {**os.environ, "AFTERMOVIE_CLIPS": str(d)}
    timeline, video = d / f"job_{jid}.json", d / f"job_{jid}.mp4"

    # The song the squad picked in the app; an unknown or missing id (old app) lets the director choose.
    track = job.get("track")
    if track and not (HERE / "tracks" / f"{track}.json").exists():
        print(f"  unknown track {track!r}: the director picks one")
        track = None

    step("Picking the best moments")
    subprocess.run([sys.executable, str(HERE / "director.py"), "--clips", str(d / "clips.json"), "--template", "auto",
                    "--hook-text", hook, "--out", str(timeline), *(["--track", track] if track else [])],
                   env=env, cwd=HERE, check=True, capture_output=True, text=True)
    tl = json.loads(timeline.read_text())

    step(f"Cutting {len(tl['segments'])} moments to the beat")
    subprocess.run([sys.executable, str(HERE / "render.py"), str(timeline), "--out", str(video)],
                   env=env, cwd=HERE, check=True, capture_output=True, text=True)

    step("Uploading")
    aid = str(uuid.uuid4())
    path = f"{squad_id}/{aid}.mp4"
    upload("aftermovies", path, video, "video/mp4")
    rest("POST", "aftermovies", {"id": aid, "squad_id": squad_id, "storage_path": path, "track": tl["track"],
                                 "caption": f"{hook} · made live with Festival Buddy #FestivalBuddy"})
    secs = float(json.loads(subprocess.run(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(video)],
        capture_output=True, text=True).stdout)["format"]["duration"])
    stats = {"clips": len(files), "minutes": round(minutes, 1), "moments": len(tl["segments"]),
             "seconds": round(secs, 1), "render_s": round(time.time() - t0)}
    patch("aftermovie_jobs", jid, status="done", step="Ready", aftermovie_id=aid, stats=stats, updated_at=now())
    print(f"  done in {time.time() - t0:.0f} s: {stats}")
    cleanup(rows)
    for p in (timeline, video, d / "clips.json"):
        p.unlink(missing_ok=True)


def main():
    print(f"aftermovie worker: polling {URL} every {POLL_S:.0f} s (Ctrl+C to stop)")
    # A job left 'working' by a crash would hang the app's progress line: run it again.
    rest("PATCH", "aftermovie_jobs?status=eq.working", {"status": "queued", "step": "Restarting"})
    while True:
        try:
            for job in rest("GET", "aftermovie_jobs?select=*&status=eq.queued&order=created_at&limit=1") or []:
                try:
                    run_job(job)
                except Exception as e:
                    msg = e.stderr[-300:] if isinstance(e, subprocess.CalledProcessError) and e.stderr else str(e)
                    print(f"  job failed: {msg}")
                    traceback.print_exc()
                    patch("aftermovie_jobs", job["id"], status="failed", step="Something went wrong",
                          error=str(msg)[:500], updated_at=now())
            for row in pending_clips()[:2]:
                prepare_clip(row)
        except Exception as e:  # network blips: keep going
            print(f"poll error: {e}")
        time.sleep(POLL_S)


if __name__ == "__main__":
    main()
