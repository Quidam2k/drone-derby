# Sound Credits

All sound effects are from [Kenney](https://kenney.nl) asset packs,
licensed **CC0 1.0 Universal** (public domain — no attribution required,
provided with thanks).

Phase 25 treatment: every clip is trimmed to a short length budget, given
a 10ms fade-in / 60ms fade-out, loudness-normalized to −23 LUFS
(true peak ≤ −2 dBFS; very short clips land quieter where the peak cap
binds), and encoded mono MP3 with ffmpeg for size + Safari compatibility.

| File | Source pack | Original clip |
| --- | --- | --- |
| card-flip.mp3 | Casino Audio | card-place-2.ogg |
| card-deal.mp3 | Casino Audio | card-fan-1.ogg |
| move.mp3 | UI Audio | rollover1.ogg |
| bump.mp3 | Interface Sounds | drop_002.ogg |
| thud.mp3 | Interface Sounds | minimize_006.ogg |
| servo.mp3 | Interface Sounds | scratch_001.ogg |
| belt.mp3 | Interface Sounds | scroll_002.ogg |
| gear.mp3 | Interface Sounds | toggle_002.ogg |
| laser.mp3 | Digital Audio | zap1.ogg |
| hit.mp3 | Digital Audio | lowRandom.ogg |
| lock.mp3 | Digital Audio | lowDown.ogg |
| explosion.mp3 | Digital Audio | spaceTrash1.ogg |
| life-lost.mp3 | Digital Audio | phaserDown1.ogg |
| eliminated.mp3 | Digital Audio | zapThreeToneDown.ogg |
| respawn.mp3 | Digital Audio | phaseJump1.ogg |
| checkpoint.mp3 | Interface Sounds | confirmation_001.ogg |
| fanfare.mp3 | Music Jingles | jingles_NES13.ogg |
| click.mp3 | Interface Sounds | click_001.ogg |

## Hedgerow Hustle woodland set (hh-*)

Original, synthesized with ffmpeg (no third-party audio) by
`scripts/audio/woodland_sfx.py`: noise, sine chirps and envelopes, shaped
with simple filters, 10ms fade-in / 60ms fade-out, matched to the classic
clips by mean level (-23 dB; most are shorter than LUFS's 400ms block),
peak <= -3 dBFS, mono MP3. Rerun the script to regenerate.

| File | Plays on (hex only) |
| --- | --- |
| hh-scamper.mp3 | a racer steps (a leap plays it lower) |
| hh-rustle.mp3 | the ant column carries a racer (faster column: higher) |
| hh-splash.mp3 | a water current carries a racer |
| hh-missile.mp3 | magic missiles fire |
| hh-puff.mp3 | a racer's blowgun fires |
| hh-squeak.mp3 | a racer takes damage |
| hh-snap.mp3 | a racer falls into a pit (the trapdoor spider) |
| hh-fall.mp3 | a racer tumbles off the course or is knocked out |