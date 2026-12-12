# Queue detection

A camera counts the people in a bar's queue and writes the wait time to Supabase `poi_status`. The app shows it live, on the map and in the "best right now" picks. Demo bar: **Bar Nord** (`bar_nord`).

How it works: YOLO11n finds people, and only the people standing inside a zone drawn over the queue area count. The count is smoothed (median over the last 6 s).

**Wait = people in queue × 40 s per person ÷ open tills.** Open tills default to the POI's service rate in the database (Bar Nord: 5 people/min ≈ 3 tills, so 10 people ≈ 2 min), so the camera and the map agree. `--tills 1` for a one-person stand: 10 people ≈ 7 min.

**In 15 min = the queue the camera sees now + who the timetable sends here − who the tills serve.** The timetable part is `crowd_model.py`, a Python copy of the app's `crowd.ts` (checked to give the same numbers). A set ending nearby means a rush, so the app says "Getting busier · go now" before the queue is there. Stage delays from the organizer are picked up within 30 s.

Privacy: frames stay in memory. No image is stored or uploaded, only the numbers.

## Setup (Mac, once)

```bash
cd queue
python3.10 -m venv .venv
.venv/bin/pip install -r requirements.txt   # yolo11n.pt downloads on first run
```

Supabase: the script reads the URL and key from `app/.env` (the same values the app uses), or from `queue/.env`. Without them it still runs, but doesn't push.

## Run

```bash
# 1. draw the queue area once per camera position (click corners, s = save)
.venv/bin/python draw_zone.py --source 0 --out zones/bar_nord.json

# 2. count and push (0 = built-in webcam, 1 = usually the iPhone via Continuity Camera)
.venv/bin/python detect.py --source 0 --zone zones/bar_nord.json

# backup demo: a recorded queue video, looped in real time
.venv/bin/python detect.py --source queue_backup.mp4 --zone zones/backup.json --loop
```

Useful flags:

- `--tills 2`: two bartenders, so the wait halves.
- `--service-sec 30`: faster service.
- `--imgsz 1280`: when people look small in the frame.
- `--no-push`: test without touching the DB.
- `--no-show`: no preview window.
- In the preview: `space` pauses, `q` quits.

## Synthetic data: every bar and toilet as if it had a camera

```bash
.venv/bin/python synth.py --plot                         # traces/<poi>.csv for all 18 bars, toilets, food points
.venv/bin/python replay.py --trace traces/wc_center.csv  # play one as a camera would, following the festival clock
```

- `synth.py` simulates the whole night (18:00 → 04:00) minute by minute from the line-up, with random arrivals and service, so queues are bumpy and no two bars move together. Each CSV is `festival_min, time, people` (the true number in the queue). `traces/overview.png` plots them all.
- `replay.py` reads the festival clock, takes the true count for that minute and turns it into what YOLO would report: people hidden behind others in a dense queue (up to 30 % missed), the odd false detection, someone walking in front of the lens. Then it runs **the same smoothing, wait, forecast and push as `detect.py`**. No camera, video or GPU needed.
- Replay rows say `source = 'replay'`, and the app tags them **"Camera replay"**, never "Live camera". Needs migration `supabase/migrations/20261213020000_poi_status_replay_source.sql`; without it the push fails with a message saying so.
- Use it as the camera backup in the demo (no watermarked clip needed), or to test the pipeline without a webcam. Re-run `synth.py` after the line-up changes (delays are baked into the files).
- The simulator still drives every POI nobody replays. That's on purpose: it reacts to the organizer's scenarios ("End set now", delays), and a replayed POI doesn't.

## Camera tips

Mount it high, angled about 30–45° down, or film from the side so the line runs diagonally away from the camera. Never film straight down or straight from behind. Draw the zone where people's feet are, including the part of the line that runs off the bottom of the frame.

## Camera and simulator together

Rows the camera writes carry `source = 'camera'` (replays: `'replay'`). The app shows a **Live camera** tag on the map, the POI card and the organizer's queue list while that source keeps reporting. The demo simulator (`app/src/lib/sim.ts`) leaves a POI alone while a camera or sensor has updated it in the last 30 s. If the camera stops, the simulator takes the POI back after 30 s, so the map never freezes on stale numbers.

This needs migration `supabase/migrations/20261212235000_poi_status_source.sql` (applied to the shared DB on 12 Dec). On a database without it, `detect.py` pushes without `source` and warns, and the simulator overwrites the POI while the clock plays.

## Known gaps (next)

- The camera undercounts dense queues (people hide behind each other) and nothing corrects for it yet. Next: a density correction calibrated on a filmed queue.
- Service rate is a fixed default. Next: the bar staff's "ready" taps in the vendor view.

Video files (`*.mov`, `*.mp4`) and model weights are gitignored. The dev clip is a watermarked stock preview: use it for testing only, never in the demo.
