"""Beat map for one song: tempo, beats, bar starts and the drop, so the director cuts on the music.
Writes tracks/<name>.json (the template's window: drop on beat `drop_beat`) and a preview mp3 with a click on the drop to check by ear.

Usage:  python beats.py /path/to/song.mp3 [--drop-beat 24] [--beats 64] [--drop 41.5]
        --drop overrides the detected drop (seconds), after you've listened.
"""
import argparse
import json
import subprocess
from pathlib import Path

import librosa
import numpy as np

from common import FFMPEG, HERE

SR = 22050


def bar_phase(beat_frames, onset_env, bass_env):
    """Which of every 4 beats is the downbeat: the phase whose beats carry the most bass + onset."""
    score = []
    for p in range(4):
        idx = beat_frames[p::4]
        score.append(onset_env[idx].mean() + bass_env[idx].mean())
    return int(np.argmax(score))


def find_drop(beat_times, beat_frames, bass_env, rms_env, phase, min_lead):
    """Drop = downbeat with the biggest jump in bass+loudness from the 4 bars before to the 4 bars after."""
    energy = bass_env / (bass_env.max() + 1e-9) + rms_env / (rms_env.max() + 1e-9)
    per_beat = np.array([energy[f:f2].mean() if f2 > f else energy[f]
                         for f, f2 in zip(beat_frames, list(beat_frames[1:]) + [len(energy)])])
    best, best_i = -1e9, None
    for i in range(phase, len(per_beat), 4):
        if i < max(16, min_lead) or i + 16 > len(per_beat):
            continue
        jump = per_beat[i:i + 16].mean() - per_beat[i - 16:i].mean()
        if jump > best:
            best, best_i = jump, i
    return best_i, float(best)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("song", type=Path)
    ap.add_argument("--drop-beat", type=int, default=24, help="beat of the window the drop lands on (Hype template: 24)")
    ap.add_argument("--beats", type=int, default=64, help="window length in beats (Hype 30 s: 64)")
    ap.add_argument("--drop", type=float, help="drop time in seconds, if you've marked it by ear")
    ap.add_argument("--ffmpeg", default=FFMPEG)
    a = ap.parse_args()

    y, _ = librosa.load(a.song, sr=SR, mono=True)
    onset_env = librosa.onset.onset_strength(y=y, sr=SR)
    tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=SR, tightness=400)
    tempo = float(np.atleast_1d(tempo)[0])
    beat_times = librosa.frames_to_time(beat_frames, sr=SR)

    mel = librosa.feature.melspectrogram(y=y, sr=SR, n_mels=64, fmax=8000)
    mel_f = librosa.mel_frequencies(n_mels=64, fmax=8000)
    bass_env = mel[mel_f < 150].mean(axis=0)
    rms_env = librosa.feature.rms(y=y)[0]
    n = min(len(onset_env), len(bass_env), len(rms_env))
    onset_env, bass_env, rms_env = onset_env[:n], bass_env[:n], rms_env[:n]
    beat_frames = np.clip(beat_frames, 0, n - 1)

    phase = bar_phase(beat_frames, onset_env, bass_env)
    if a.drop is not None:
        drop_i = int(np.argmin(np.abs(beat_times - a.drop)))
        jump = None
    else:
        drop_i, jump = find_drop(beat_times, beat_frames, bass_env, rms_env, phase, a.drop_beat)
    if drop_i is None:
        raise SystemExit("No drop found: pass --drop SECONDS")

    start_i = drop_i - a.drop_beat
    end_i = start_i + a.beats
    if start_i < 0 or end_i > len(beat_times):
        raise SystemExit(f"Window doesn't fit: drop at beat {drop_i} of {len(beat_times)}; try another --drop")
    window = beat_times[start_i:end_i + 1]  # +1: the end of the last beat
    out = {
        "file": a.song.name,
        "bpm": round(tempo, 2),
        "duration": round(len(y) / SR, 3),
        "window_start": round(float(window[0]), 3),
        "window_end": round(float(window[-1]), 3),
        "drop_beat": a.drop_beat,
        "drop_time": round(float(beat_times[drop_i]), 3),
        "drop_source": "ear" if a.drop is not None else "auto",
        "drop_jump": None if jump is None else round(jump, 3),
        "beats": [round(float(t), 3) for t in window],
        "all_beats": [round(float(t), 3) for t in beat_times],
        "downbeat_phase": phase,
    }
    (HERE / "tracks").mkdir(exist_ok=True)
    dst = HERE / "tracks" / (a.song.stem + ".json")
    dst.write_text(json.dumps(out, indent=1))

    # Preview: the window with a short click on every bar and a loud one on the drop.
    (HERE / "out").mkdir(exist_ok=True)
    prev = HERE / "out" / (a.song.stem + "_window_preview.mp3")
    t0 = out["window_start"]
    clicks = []
    for k in range(0, a.beats + 1, 4):
        t = out["beats"][k] - t0
        vol = 1.0 if k == a.drop_beat else 0.25
        clicks.append(f"between(t,{t:.3f},{t + 0.04:.3f})*{vol}")
    click = f"aevalsrc='sin(2*PI*1760*t)*({'+'.join(clicks)})':s=44100:d={out['window_end'] - t0:.3f}"
    subprocess.run([a.ffmpeg, "-v", "error", "-y", "-ss", str(t0), "-to", str(out["window_end"]), "-i", str(a.song),
                    "-f", "lavfi", "-i", click,
                    "-filter_complex", "[0:a]aresample=44100,volume=0.8[m];[m][1:a]amix=inputs=2:duration=first:normalize=0",
                    "-b:a", "192k", str(prev)], check=True)

    print(f"{a.song.name}: {tempo:.1f} BPM, {len(beat_times)} beats, {out['duration']:.0f} s")
    print(f"  drop ({out['drop_source']}) at {out['drop_time']:.2f} s  ->  window {out['window_start']:.2f}-{out['window_end']:.2f} s "
          f"({out['window_end'] - out['window_start']:.1f} s)")
    print(f"  wrote {dst.relative_to(HERE)} and {prev.relative_to(HERE)}")


if __name__ == "__main__":
    main()
