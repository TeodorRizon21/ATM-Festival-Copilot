# Aftermovie

Squad clips + one song → a 9:16 aftermovie cut on the beat. Plan and editing rules: `Hackstage 2026 - Aftermovie Plan.md`.

```
beats.py   song.mp3        -> tracks/<song>.json      tempo, beats, drop, 30 s window (+ out/*_window_preview.mp3 to check by ear)
sheets.py  clips folder    -> out/sheets/<clip>.jpg   4x2 numbered frames per clip, HDR tone-mapped, + .json with the frame times
tag.py     contact sheets  -> out/tags/<clip>.json    Claude tags + scores every frame via the tag-clips Edge Function (costs credits; cached)
analyze.py clips folder    -> out/clips.json          per-clip signals every 0.25 s (sharpness, light, shake, motion, pyro, faces, loudness) + time of day; cached
director.py clips.json + template + beat map -> timelines/auto_<song>.json   fills each slot with the best moment (deterministic, `why` per pick)
render.py  timeline.json   -> out/<timeline>.mp4      1080x1920, 30 fps, H.264 10 Mbit/s + AAC, cuts on the beat grid
                                                      titles/end card from textfx.py (app fonts + colours, pop-in animation)
```

The director blends Claude's per-frame scores (highlight, energy, faces, pyro, wide) into its own signals near each tagged frame; untagged clips use the signals alone.

Tagging cost, measured 12 Dec 2026 on one 8-frame sheet (2,197 input + ~565 output tokens): **Haiku 5.5 $0.0005 per clip** (default),
Opus 5.5 $0.020 (40x) with near-identical tags. A 20-clip aftermovie ≈ $0.01 with Haiku; each clip is tagged once, even when a squad shares it.
`python tag.py --model opus --out out/tags_opus` re-runs a comparison.

## Setup

```bash
cd aftermovie
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
brew install ffmpeg-full          # Mac: zscale (HDR -> SDR) and drawtext; plain `ffmpeg` lacks both
```

Windows render laptop: `py -m venv .venv`, `.venv\Scripts\pip install -r requirements.txt`, install a full ffmpeg build, then
`set AFTERMOVIE_FFMPEG=C:\ffmpeg\bin\ffmpeg.exe`, `set AFTERMOVIE_FFPROBE=C:\ffmpeg\bin\ffprobe.exe`, `set AFTERMOVIE_ENCODER=nvenc`.

Footage and songs never go in git. Defaults are `~/Downloads/videos` and `~/Downloads/music`; override with `AFTERMOVIE_CLIPS` and `AFTERMOVIE_MUSIC`.

## Run

```bash
.venv/bin/python beats.py ~/Downloads/music/sub_clair-no-copyright-music-620331.mp3   # add --drop 59.6 to fix the drop by ear
.venv/bin/python sheets.py                               # ~45 s for 28 clips
.venv/bin/python tag.py                                  # one Claude call per new sheet (needs app/.env)
.venv/bin/python analyze.py                              # ~3.5 min for 13 min of footage, once (cached)
.venv/bin/python director.py                             # ~1 s -> timelines/auto_sub_clair.json
.venv/bin/python render.py timelines/auto_sub_clair.json # ~25 s on an M1 for 30 s of video
```

## Live aftermovie (demo)

The app's Relive screen uploads clips to the `clips` bucket and asks for a render in `aftermovie_jobs`. Keep this running on
the render laptop during the demo:

```bash
.venv/bin/python worker.py      # needs app/.env (URL + publishable key); Ctrl+C to stop
```

- New clip: download, contact sheet, signal analysis (no AI) -> "Ready" in the app, ~5 s per clip.
- "Make our aftermovie": Claude (Haiku) tags the squad's clips, director (`--template auto`: 30 s with 12+ clips and 90+ s of
  footage, else the 15 s `hype_15`), render, upload to `aftermovies` + row. Measured: 4 clips -> 15.6 s video in 28 s.
- The squad name is the opening title.
- The squad picks the song in the app (Dance = Sub Clair, 123 BPM; Funk = The Mountain, 112 BPM); the job's `track` goes to
  `director.py --track` and is saved on the aftermovie. A new song needs `beats.py`, then an entry in `SONGS` in `relive.tsx`.
- After a finished aftermovie the worker deletes the clips it used (storage files, thumbnails, rows, laptop copies): storage
  grows with finished aftermovies, not with every raw clip. A failed render keeps the clips so it can be retried.
- Each clip gets a 144x256 thumbnail (~6 KB) when it's analysed, so the squad can tell clips apart.
