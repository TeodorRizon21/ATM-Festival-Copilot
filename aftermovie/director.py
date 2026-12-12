"""clips.json + template + beat map -> timeline.json. Deterministic: scores every candidate moment for every slot,
fills the important slots first, keeps clips from repeating, and tells the story from early evening to late night.
No LLM decides the timeline (that's what makes it reliable); Claude's tags only add to the scores.

Usage:  python director.py [--template templates/hype_30.json] [--track sub_clair-no-copyright-music-620331] [--out timelines/auto.json]
"""
import argparse
import json
from pathlib import Path

import numpy as np

from common import HERE, OUT

STEP = 0.25            # candidate start every 0.25 s
EDGE = 0.3             # skip the first/last 0.3 s of a clip (shaky start, thumb on the button)
MIN_GAP = 3.0          # two shots from one clip must be at least 3 s apart in the source
WANT_WEIGHT = 0.8      # how much the slot's `want` matters next to plain quality
PICK_WEIGHT = 1.3      # stronger for the hero slots (hook, drop hit, group)
STORY_WEIGHT = 0.3     # bonus for clips whose time of day matches the slot's place in the video
class NotEnoughFootage(SystemExit):
    pass


PRIORITY = ["hook", "drop_hit", "group", "last", "breather", "setting", "build", "drop_tail", "drop_fast"]


def norm(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    return np.clip((x - lo) / (hi - lo + 1e-9), 0, 1)


class Pool:
    """All clips' signals turned into 0..1 features with one global scale, so clips are comparable."""

    def __init__(self, clips: list[dict]):
        self.clips = clips
        cat = {k: np.concatenate([np.array(c["signals"][k], float) for c in clips]) for k in clips[0]["signals"]}
        cat["sharp"] = np.log1p(cat["sharp"])
        self.scale = {k: (np.percentile(v, 5), np.percentile(v, 95)) for k, v in cat.items()}
        # Story order: rank clips by time of day (after-midnight counts as late night).
        tods = [((c["tod"] if c["tod"] is not None else 21 * 60) + (24 * 60 if (c["tod"] or 0) < 6 * 60 else 0)) for c in clips]
        order = np.argsort(np.argsort(tods))
        self.rank = {c["file"]: float(order[i]) / max(len(clips) - 1, 1) for i, c in enumerate(clips)}
        self.feat = {c["file"]: self._features(c) for c in clips}

    def _features(self, c: dict) -> dict:
        s = {k: np.array(v, float) for k, v in c["signals"].items()}
        s["sharp"] = np.log1p(s["sharp"])
        n = {k: norm(v, *self.scale[k]) for k, v in s.items()}
        luma = s["luma"]
        bright_ok = np.clip((luma - 0.03) / 0.15, 0, 1) * (1 - np.clip((luma - 0.75) / 0.2, 0, 1))
        stable = 1 - n["shake"]
        energy = 0.4 * n["loud"] + 0.35 * n["motion"] + 0.25 * n["warm"]
        faces = np.maximum(np.clip(s["face_area"] / 0.05, 0, 1), np.clip(s["faces"] / 3, 0, 1))
        f = {
            "quality": 0.35 * n["sharp"] + 0.30 * bright_ok + 0.20 * stable + 0.15 * energy,
            "bright_ok": bright_ok,
            "energy": energy,
            "motion": n["motion"],
            # Pyro = a jump in warm bright light above this clip's usual level (flames, sparks), not warm clothes or lighting.
            "pyro": np.clip((s["warm"] - np.median(s["warm"])) / 0.05, 0, 1),
            "faces": faces,
            "wide": (1 - faces) * stable,
            "calm": stable * (1 - n["motion"]),
            "bright": n["luma"] * bright_ok,
        }
        r = self.rank[c["file"]]
        n_s = len(luma)
        f["early"] = np.full(n_s, 1 - r)
        f["late"] = np.full(n_s, r)

        # Claude's tags (tag.py) win near the frames it saw; far from a tagged frame the signals above decide.
        ai = ai_curves(c, n_s)
        w = ai.pop("weight")
        f["ai"] = w
        f["quality"] = (1 - 0.5 * w) * f["quality"] + 0.5 * w * ai["quality"]
        for key, share in (("energy", 0.6), ("faces", 0.7), ("pyro", 0.7), ("wide", 0.6)):
            f[key] = (1 - share * w) * f[key] + share * w * ai[key]
        return f


PYRO = {"pyro", "fireworks", "confetti", "sparks"}
WIDE = {"wide", "stage_wide", "crowd", "light_show", "phone_lights", "sky"}


def ai_curves(c: dict, n_s: int) -> dict:
    """Per-sample AI scores from the nearest tagged frame, with a weight that fades over ~1.5 s from it."""
    f = OUT / "tags" / f"{Path(c['file']).stem}.json"
    zero = {k: np.zeros(n_s) for k in ("weight", "quality", "energy", "faces", "pyro", "wide")}
    if not f.exists():
        return zero
    tags = json.loads(f.read_text())
    if not tags.get("ai") or not tags.get("frames"):
        return zero
    times = tags["times"]
    frames = {fr["index"]: fr for fr in tags["frames"]}
    t = np.arange(n_s) / c["rate"]
    out = {k: np.zeros(n_s) for k in zero}
    for i, ti in enumerate(t):
        j = int(np.argmin([abs(ti - x) for x in times]))
        fr = frames.get(j + 1)
        if fr is None:
            continue
        tg = set(fr["tags"])
        out["weight"][i] = float(np.exp(-((ti - times[j]) / 1.5) ** 2))
        out["quality"][i] = fr["highlight"] / 10 * (1.0 if fr["usable"] else 0.3) + (0.15 if fr["index"] == tags.get("best_frame") else 0)
        out["energy"][i] = fr["energy"] / 10
        out["faces"][i] = fr["faces"] / 10
        out["pyro"][i] = 1.0 if tg & PYRO else 0.0
        out["wide"][i] = (1.0 if tg & WIDE else 0.0) * (1 - fr["faces"] / 10)
    return out


def window(f: dict, key: str, t: float, need: float, rate: int) -> float:
    i0 = int(np.ceil(t * rate))
    i1 = max(i0 + 1, int(np.floor((t + need) * rate)))
    v = f[key][i0:i1]
    return float(v.mean()) if len(v) else 0.0


def candidates(pool: Pool, slot: dict, beat: float, position: float, used: dict, max_uses: int = 2, min_gap: float = MIN_GAP):
    speed = float(slot.get("speed", 1.0))
    need_out = slot["beats"] * beat
    weight = PICK_WEIGHT if slot.get("pick") else WANT_WEIGHT
    for c in pool.clips:
        name, f, rate = c["file"], pool.feat[c["file"]], c["rate"]
        sp = speed if (speed >= 1 or c["fps"] >= 50) else 1.0
        need = need_out * sp
        uses = used.get(name, [])
        if len(uses) >= max_uses:
            continue
        t = EDGE
        while t + need <= c["duration"] - EDGE:
            if all(t + need + min_gap <= a or t >= b + min_gap for a, b in uses):
                q = 0.7 * window(f, "quality", t, need, rate) + 0.3 * float(f["bright_ok"][int(t * rate):int((t + need) * rate) + 1].min())
                want = slot.get("want", [])
                w = np.mean([window(f, k, t, need, rate) for k in want]) if want else 0.0
                story = 1 - abs(pool.rank[name] - position) if slot["id"] != "hook" else 0.5
                score = q + weight * w + STORY_WEIGHT * story
                if uses:
                    score -= 0.25          # prefer a new clip over a second shot from the same one
                if speed < 1 and sp >= 1:
                    score -= 0.3           # slow-mo slot, but this clip is too low fps for smooth slow-mo
                yield score, name, round(t, 2), sp, {"quality": round(q, 2), "want": round(float(w), 2), "story": round(story, 2),
                                                     "ai": round(window(f, "ai", t, need, rate), 2)}
            t += STEP


def direct(pool: Pool, template: dict, track: dict, hook_text: str | None = None) -> dict:
    beats = template["slots"]
    slots = []
    for s in beats:
        for _ in range(s.get("repeat", 1)):
            slots.append(dict(s))
    total = sum(s["beats"] for s in slots)
    beat = (track["beats"][-1] - track["beats"][0]) / (len(track["beats"]) - 1)
    pos, b = [], 0
    for s in slots:
        pos.append(b / total)
        b += s["beats"]

    used: dict[str, list] = {}
    chosen: dict[int, dict] = {}
    order = sorted((i for i, s in enumerate(slots) if s.get("type") != "end_card"),
                   key=lambda i: (PRIORITY.index(slots[i]["id"]) if slots[i]["id"] in PRIORITY else 99, i))
    for i in order:
        s = slots[i]
        max_uses = template.get("max_segments_per_clip", 2)
        best = max(candidates(pool, s, beat, pos[i], used, max_uses), default=None, key=lambda x: x[0])
        if best is None:  # small pool: allow more shots per clip, closer together, before giving up
            best = max(candidates(pool, s, beat, pos[i], used, max_uses + 2, 0.5), default=None, key=lambda x: x[0])
        if best is None:  # tiny pool (3 short clips): shots may overlap in the source, but start 0.3 s apart
            need = s["beats"] * beat
            best = max(candidates(pool, s, beat, pos[i], used, 99, 0.3 - need), default=None, key=lambda x: x[0])
        if best is None:
            raise NotEnoughFootage(f"Not enough footage to fill slot {s['id']} of {template['name']}")
        score, name, t, sp, why = best
        need = s["beats"] * beat * sp
        used.setdefault(name, []).append((t, t + need))
        seg = {"slot": s["id"], "clip": name, "in": t, "beats": s["beats"]}
        if sp != 1.0:
            seg["speed"] = sp
        for k in ("fx", "text"):
            if s.get(k):
                seg[k] = s[k]
        if s["id"] == "hook" and hook_text:
            seg["text"] = hook_text
        seg["why"] = {"score": round(score, 2), **why}
        chosen[i] = seg

    # Inside each section, play shots in time-of-day order; then split up any clip that lands twice in a row.
    segs = [chosen[i] for i in range(len(slots)) if i in chosen]
    out, k = [], 0
    while k < len(segs):
        j = k
        while j < len(segs) and segs[j]["slot"] == segs[k]["slot"]:
            j += 1
        section = segs[k:j]
        if len(section) > 1:
            section.sort(key=lambda g: (pool.rank[g["clip"]], g["in"]))
        out.extend(section)
        k = j
    for i in range(1, len(out)):
        if out[i]["clip"] == out[i - 1]["clip"]:
            for j in range(i + 1, len(out)):
                if out[j]["slot"] == out[i]["slot"] and out[j]["clip"] != out[i]["clip"] and (j + 1 >= len(out) or out[j + 1]["clip"] != out[i]["clip"]):
                    for key in ("clip", "in", "why", "speed"):
                        out[i][key], out[j][key] = out[j].get(key), out[i].get(key)
                    break
    for g in out:
        if g.get("speed") is None:
            g.pop("speed", None)

    card = next((s for s in slots if s.get("type") == "end_card"), None)
    return {
        "_note": f"Written by director.py from {template['name']}; `why` = score parts (quality, want, story).",
        "track": Path(track["file"]).stem,
        "template": template["name"],
        "offset_beats": template.get("offset_beats", 0),
        "segments": out,
        "end_card": {k: card[k] for k in ("beats", "title", "line") if k in card} if card else None,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--template", default=str(HERE / "templates" / "hype_30.json"),
                    help="template file, or 'auto': 30 s when there's enough footage, else the 15 s version")
    ap.add_argument("--hook-text", help="title on the first shot (e.g. the squad name) instead of the template's")
    ap.add_argument("--track", help="tracks/<name>.json; default: first track inside the template's BPM range")
    ap.add_argument("--clips", type=Path, default=OUT / "clips.json")
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()

    clips = json.loads(a.clips.read_text())["clips"]
    if a.template == "auto":
        footage = sum(c["duration"] for c in clips)
        names = ["hype_30", "hype_15"] if len(clips) >= 12 and footage >= 90 else ["hype_15"]
    else:
        names = [a.template]
    tracks = {p.stem: json.loads(p.read_text()) for p in sorted((HERE / "tracks").glob("*.json"))}
    pool = Pool(clips)
    tl = None
    for name in names:
        path = Path(name) if name.endswith(".json") else HERE / "templates" / f"{name}.json"
        template = json.loads(path.read_text())
        if a.track:
            track = tracks[a.track]
        else:
            lo, hi = template["bpm_range"]
            track = next((t for t in tracks.values() if lo <= t["bpm"] <= hi), next(iter(tracks.values())))
        try:
            tl = direct(pool, template, track, a.hook_text)
            break
        except NotEnoughFootage as e:
            print(f"{e}; trying a shorter template")
    if tl is None:
        raise SystemExit("Not enough footage for any template: add more clips")

    dst = a.out or HERE / "timelines" / f"auto_{Path(track['file']).stem.split('-')[0]}.json"
    dst.parent.mkdir(exist_ok=True)
    dst.write_text(json.dumps(tl, indent=1))
    used = {g["clip"] for g in tl["segments"]}
    minutes = sum(c["duration"] for c in clips) / 60
    tagged = sum(1 for c in clips if (OUT / "tags" / f"{Path(c['file']).stem}.json").exists())
    print(f"Watched {len(clips)} clips / {minutes:.1f} min ({tagged} tagged by Claude), picked {len(tl['segments'])} moments "
          f"from {len(used)} clips on {track['file']} ({track['bpm']} BPM, {tl['template']})")
    for g in tl["segments"]:
        w = g["why"]
        print(f"  {g['slot']:9s} {g['clip'][:14]:14s} @{g['in']:5.2f}s x{g.get('speed', 1)}  "
              f"score {w['score']:.2f} (q {w['quality']:.2f} want {w['want']:.2f} story {w['story']:.2f} ai {w['ai']:.2f})")
    d, h = dst.resolve(), HERE.resolve()
    print(f"-> {d.relative_to(h) if d.is_relative_to(h) else d}")


if __name__ == "__main__":
    main()
