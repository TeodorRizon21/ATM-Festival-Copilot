# Aftermovie

Squad clips + one song → a 9:16 aftermovie cut on the beat. Plan and editing rules: `Hackstage 2026 - Aftermovie Plan.md`.

```
beats.py   song.mp3        -> tracks/<song>.json      tempo, beats, drop, 30 s window (+ out/*_window_preview.mp3 to check by ear)
sheets.py  clips folder    -> out/sheets/<clip>.jpg   contact sheet per clip, HDR tone-mapped (for picking moments / the vision step)
render.py  timeline.json   -> out/<timeline>.mp4      1080x1920, 30 fps, H.264 10 Mbit/s + AAC, cuts on the beat grid
```

Next: `director.py` (fills the Hype template from clip scores → timeline.json) and Claude tagging of the contact sheets.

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
.venv/bin/python sheets.py
.venv/bin/python render.py timelines/first_cut.json      # ~25 s on an M1 for 30 s of video
```
