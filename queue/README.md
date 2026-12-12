# Queue detection

A camera counts the people in a bar's queue and writes the wait time to Supabase `poi_status`. The app shows it live, on the map and in the "best right now" picks. Demo bar: **Bar Nord** (`bar_nord`).

How it works: YOLO11n finds people, and only the people standing inside a zone drawn over the queue area count. The count is smoothed (median over the last 6 s).

**Wait = people in queue × 40 s per person ÷ open tills.** That's 6–7 min for 10 people at one till.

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

## Camera tips

Mount it high, angled about 30–45° down, or film from the side so the line runs diagonally away from the camera. Never film straight down or straight from behind. Draw the zone where people's feet are, including the part of the line that runs off the bottom of the frame.

## Camera and simulator together

Rows the camera writes carry `source = 'camera'`. The demo simulator (`app/src/lib/sim.ts`) leaves a POI alone while a camera or sensor has updated it in the last 30 s. If the camera stops, the simulator takes the POI back after 30 s, so the map never freezes on stale numbers.

This needs migration `supabase/migrations/20261212220000_poi_status_source.sql`. Until it's applied, `detect.py` pushes without `source` and warns, and the simulator overwrites Bar Nord while the clock plays.

## Known gaps (next)

- `predicted_15` is the current wait for now. Next: the line-up rush model from `crowd.ts` plus the queue trend.
- Service rate is a fixed default. Next: the bar staff's "ready" taps in the vendor view.

Video files (`*.mov`, `*.mp4`) and model weights are gitignored. The dev clip is a watermarked stock preview: use it for testing only, never in the demo.
