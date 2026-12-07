"""Synthesize Hedgerow Hustle's woodland sound set with ffmpeg (CPU only).

Every clip is original: built from ffmpeg's aevalsrc (noise, sine chirps,
exponential envelopes), shaped with plain filters, then given the Phase 25
treatment the classic clips got, adapted for very short clips: 10 ms fade-in / 60 ms fade-out, loudness
normalized to -23 LUFS (true peak <= -2 dBFS), mono MP3.

    python scripts/audio/woodland_sfx.py            # writes public/sounds/hh-*.mp3

Rerunning is deterministic apart from the noise seed of aevalsrc's random(),
so a tweak to one recipe below and a rerun is the whole edit loop.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "public" / "sounds"
RATE = 44100
# Needs an ffmpeg built with libmp3lame (Chocolatey's build lacks it; Gyan's full build has it).
FFMPEG = os.environ.get("FFMPEG", "ffmpeg")
NOISE = "(2*random(0)-1)"
# Most clips are shorter than LUFS's 400 ms gating block, so loudness is matched
# by mean level instead: about where the classic -23 LUFS clips sit (-19..-31 dB).
TARGET_MEAN_DB = -23.0
PEAK_CAP_DB = -3.0  # leaves room for MP3 overshoot under the -2 dBFS cap

# name: (seconds, aevalsrc expression in t, extra filter chain)
CLIPS: dict[str, tuple[float, str, str]] = {
    # Four soft paw patters, alternating weight.
    "hh-scamper": (
        0.26,
        f"{NOISE}*exp(-mod(t,0.06)*90)*lt(t,0.24)*(1-0.35*mod(floor(t/0.06),2))",
        "highpass=f=700,lowpass=f=3800",
    ),
    # A wet slap and two rising bubbles: the stream carries a racer.
    "hh-splash": (
        0.5,
        f"0.7*{NOISE}*(1-exp(-t*300))*exp(-t*9)"
        "+0.35*sin(2*PI*t*(380+1100*t))*exp(-t*14)"
        "+0.25*gt(t,0.16)*sin(2*PI*(t-0.16)*(520+1500*(t-0.16)))*exp(-(t-0.16)*18)",
        "lowpass=f=3200,highpass=f=150",
    ),
    # Sparse dry crackle swelling and fading: an ant column on the move.
    "hh-rustle": (
        0.4,
        "(2*random(0)-1)*gt(random(1),0.985)*sin(PI*t/0.4)",
        "highpass=f=2200,lowpass=f=7500",
    ),
    # Two shimmering upward chirps with a flutter: the magic missile.
    "hh-missile": (
        0.45,
        "(1-exp(-t*60))*exp(-t*5)*(0.6+0.4*sin(2*PI*28*t))"
        "*(0.5*sin(2*PI*t*(760+1500*t))+0.25*sin(2*PI*t*(1520+3000*t)))"
        f"+0.12*{NOISE}*exp(-t*8)",
        "highpass=f=300,lowpass=f=7000",
    ),
    # A short breathy puff with a tiny pop: the blowgun.
    "hh-puff": (
        0.18,
        f"{NOISE}*(1-exp(-t*400))*exp(-t*35)+0.4*sin(2*PI*120*t)*exp(-t*40)",
        "bandpass=f=900:width_type=h:w=1400",
    ),
    # Two quick clicks (the silk lid) over a low thump: the trapdoor spider.
    "hh-snap": (
        0.3,
        f"{NOISE}*exp(-t*300)+0.7*gt(t,0.03)*{NOISE}*exp(-(t-0.03)*260)"
        "+0.8*sin(2*PI*t*(95-60*t))*exp(-t*16)",
        "lowpass=f=6000",
    ),
    # A small rising squeak with a soft knock: a critter takes a hit.
    "hh-squeak": (
        0.22,
        "(1-exp(-t*80))*exp(-t*12)*(sin(2*PI*t*(1700+2400*t))+0.2*sin(2*PI*t*(3400+4800*t)))"
        f"+0.3*{NOISE}*exp(-t*60)",
        "lowpass=f=6500",
    ),
    # A falling whistle, then a soft landing thump.
    "hh-fall": (
        0.75,
        "0.45*lt(t,0.55)*min(1,(0.55-t)*25)*sin(2*PI*1300*(1-exp(-2.6*t))/2.6)*(1-exp(-t*40))"
        "+gt(t,0.55)*(1-exp(-(t-0.55)*250))*sin(2*PI*70*(t-0.55))*exp(-(t-0.55)*15)",
        "lowpass=f=4000",
    ),
}


def levels(path: Path) -> tuple[float, float]:
    """(mean dB, peak dB) from ffmpeg's volumedetect."""
    res = subprocess.run(
        [FFMPEG, "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )
    mean = float(re.search(r"mean_volume: (-?[\d.]+) dB", res.stderr).group(1))
    peak = float(re.search(r"max_volume: (-?[\d.]+) dB", res.stderr).group(1))
    return mean, peak


def render(name: str, seconds: float, expr: str, chain: str, scratch: Path) -> Path:
    shaped = scratch / f"{name}.wav"
    fade_out = max(0.0, seconds - 0.06)
    filters = f"{chain},afade=t=in:d=0.01,afade=t=out:st={fade_out:.3f}:d=0.06"
    subprocess.run(
        [
            FFMPEG, "-hide_banner", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", f"aevalsrc='{expr}':s={RATE}:d={seconds}",
            "-af", filters, "-ac", "1", str(shaped),
        ],
        check=True,
    )
    mean, peak = levels(shaped)
    # Hit the target mean, but never let the peak past the cap.
    gain = min(TARGET_MEAN_DB - mean, PEAK_CAP_DB - peak)
    out = OUT / f"{name}.mp3"
    subprocess.run(
        [
            FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(shaped),
            "-af", f"volume={gain:.2f}dB", "-ac", "1", "-c:a", "libmp3lame", "-q:a", "4",
            str(out),
        ],
        check=True,
    )
    return out


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for name, (seconds, expr, chain) in CLIPS.items():
            path = render(name, seconds, expr, chain, Path(tmp))
            mean, peak = levels(path)
            print(f"{path.name}: {path.stat().st_size} bytes, mean {mean} dB, peak {peak} dB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
