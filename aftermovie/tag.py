"""Sends each contact sheet to the tag-clips Edge Function (Claude, key stays in Supabase) and saves the tags.
Costs credits, so it runs only when someone runs this script, and each sheet is tagged once (cached by its hash).

Usage:  python tag.py [--only IMG_4849.MOV ...] [--force] [--jobs 4]      -> out/tags/<clip>.json
Needs EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY (publishable key), read from app/.env if not set.
"""
import argparse
import base64
import hashlib
import json
import os
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from common import HERE, OUT, probe, CLIPS_DIR


def supabase() -> tuple[str, str]:
    env = dict(os.environ)
    dotenv = HERE.parent / "app" / ".env"
    if dotenv.exists():
        for line in dotenv.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env.setdefault(k.strip(), v.strip().strip('"'))
    url, key = env.get("EXPO_PUBLIC_SUPABASE_URL"), env.get("EXPO_PUBLIC_SUPABASE_KEY")
    if not url or not key:
        raise SystemExit("Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY (or fill app/.env)")
    return url.rstrip("/"), key


def tag(sheet: Path, url: str, key: str, force: bool) -> tuple[str, dict, bool]:
    meta = json.loads(sheet.with_suffix(".json").read_text())
    img = sheet.read_bytes()
    digest = hashlib.sha256(img).hexdigest()[:16]
    dst = OUT / "tags" / f"{sheet.stem}.json"
    if dst.exists() and not force:
        old = json.loads(dst.read_text())
        if old.get("sheet_sha") == digest and old.get("ai"):
            return meta["file"], old, True
    info = probe(CLIPS_DIR / meta["file"])
    body = json.dumps({"sheet": base64.b64encode(img).decode(), "times": meta["times"],
                       "duration": meta["duration"], "fps": info["fps"]}).encode()
    req = urllib.request.Request(f"{url}/functions/v1/tag-clips", data=body, method="POST", headers={
        "Content-Type": "application/json", "apikey": key, "Authorization": f"Bearer {key}"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                res = json.loads(r.read())
            break
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt == 2:
                res = {"ai": False, "error": str(e)}
            time.sleep(2 ** attempt)
    res.update({"file": meta["file"], "times": meta["times"], "sheet_sha": digest})
    if res.get("ai"):
        dst.write_text(json.dumps(res, indent=1))
    return meta["file"], res, False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--force", action="store_true", help="re-tag even if cached (costs credits)")
    ap.add_argument("--jobs", type=int, default=4)
    a = ap.parse_args()
    url, key = supabase()
    (OUT / "tags").mkdir(parents=True, exist_ok=True)
    sheets = sorted((OUT / "sheets").glob("*.jpg"))
    sheets = [s for s in sheets if s.with_suffix(".json").exists()]
    if a.only:
        sheets = [s for s in sheets if json.loads(s.with_suffix(".json").read_text())["file"] in a.only]
    if not sheets:
        raise SystemExit("No contact sheets: run sheets.py first")
    t0, new, failed = time.time(), 0, 0
    with ThreadPoolExecutor(a.jobs) as ex:
        for name, res, was_cached in ex.map(lambda s: tag(s, url, key, a.force), sheets):
            if not res.get("ai"):
                failed += 1
                print(f"{name:44s} no AI answer ({res.get('error', 'fallback')}), director uses its own signals")
                continue
            new += not was_cached
            best = next((f for f in res["frames"] if f["index"] == res["best_frame"]), None)
            tags = ", ".join(best["tags"]) if best else ""
            print(f"{name:44s} {'cached' if was_cached else 'tagged'}  {res['light']:8s} best #{res['best_frame']} [{tags}]  {res['summary']}")
    print(f"{len(sheets) - failed}/{len(sheets)} clips tagged ({new} new Claude calls) in {time.time() - t0:.0f} s -> out/tags/")


if __name__ == "__main__":
    main()
