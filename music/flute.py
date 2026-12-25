# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy"]
# ///
"""Composes and plays the three minutes of music of the home page: a gong, then a bamboo flute over a still, low chord.

    uv run music/flute.py static/son/flute.m4a

The flute has eight breaths, in D minor. It climbs a little higher at each one until the sixth, then comes home; between
two breaths there is only the chord and the room. The piece starts from silence and ends in it, so it can loop.
"""

import subprocess
import sys

import numpy as np

from studio import RATE, add, band, ease, hertz, reverberate, swell

LENGTH = 184
N = RATE * LENGTH
rng = np.random.default_rng(7)

# Where each breath starts, in seconds, then its notes and how long each lasts. The flute slides from one to the next.
BREATHS = [
    (10, "A3:.7 D4:3.8 E4:.3 F4:1.3 E4:.5 D4:4.4"),
    (28, "D4:.6 F4:.7 G4:1.1 A4:4.8 G4:.5 F4:.9 G4:3.8"),
    (48, "A4:1.3 C5:1.0 A4:.4 G4:1.5 F4:.6 E4:.5 D4:5.0"),
    (67, "F4:.5 G4:.5 A4:1.2 C5:.7 D5:5.2 C5:.5 A4:3.8"),
    (88, "D5:1.6 E5:.3 F5:2.7 E5:.4 D5:1.0 C5:.6 A4:1.2 C5:.5 D5:4.6"),
    (110, "A4:.6 D5:.8 F5:.6 G5:3.4 F5:.5 E5:.4 D5:1.7 C5:.5 A4:4.6"),
    (131, "G4:.6 A4:2.4 G4:.5 F4:1.3 E4:.4 F4:.4 D4:5.2"),
    (150, "C4:.7 D4:1.7 F4:.6 E4:.5 D4:.6 C4:1.1 A3:1.1 D4:6.8"),
]
# The chord under it: always D and A; only what floats above them changes. Start, then the notes.
CHORDS = [
    (3, "F3 E4"),
    (28, "F3 C4"),
    (48, "G3 C4"),
    (67, "F3 A3 E4"),
    (88, "F3 C4 E4"),
    (110, "G3 D4"),
    (131, "F3 C4"),
    (150, "F3 E4"),
]


def drift(n, hz):
    """Slow randomness around zero, of variance one, whose fastest wobble is hz."""
    knots = rng.standard_normal(int(n / RATE * hz * 2) + 4)
    x = np.arange(n) / RATE * hz * 2
    i = x.astype(int)
    return knots[i] + (knots[i + 1] - knots[i]) * ease(x - i)


def flute(line):
    """One breath in a bamboo flute."""
    words = [word.split(":") for word in line.split()]
    lengths = np.array([float(length) for _, length in words])
    starts = np.concatenate([[0], np.cumsum(lengths)])
    n = int((starts[-1] + 0.6) * RATE)
    t = np.arange(n) / RATE

    # The pitch slides between notes. A held note first stays bare, then the vibrato opens.
    pitch, vibrato, touch = np.full(n, np.log2(hertz(words[0][0]))), np.zeros(n), np.zeros(n)
    for k, ((name, _), start, length) in enumerate(zip(words, starts, lengths)):
        if k:
            slide = min(0.24, 0.45 * min(length, lengths[k - 1]))
            pitch += (np.log2(hertz(name)) - np.log2(hertz(words[k - 1][0]))) * ease((t - start) / slide + 0.5)
            touch += np.exp(-(((t - start) / 0.05) ** 2))  # the breath gives a little when the fingers move
        if length > 1:
            vibrato += ease((t - start - 0.7) / 1.4) * ease((start + length - t) / 0.4)
    wave = np.sin(2 * np.pi * np.cumsum(4.6 + 0.35 * drift(n, 0.6)) / RATE)
    pitch += (
        vibrato * 13 * wave + 3.5 * drift(n, 1.5) - 45 * np.exp(-t / 0.05)
    ) / 1200  # cents; it speaks from slightly below
    phase = 2 * np.pi * np.cumsum(2**pitch) / RATE

    # Louder in the middle of the breath; a stronger breath is also a brighter one.
    force = (
        ease(t / 0.22)
        * ease((starts[-1] + 0.6 - t) / 1.5)
        * (0.80 + 0.20 * np.sin(np.pi * np.clip(t / starts[-1], 0, 1)))
    )
    force *= (1 - 0.22 * touch) * (1 + 0.10 * vibrato * wave + 0.05 * drift(n, 2.5))
    tone = sum(
        level * force ** (0.8 + 0.2 * h) * np.sin(h * phase + 0.7 * h)
        for h, level in enumerate((1, 0.34, 0.24, 0.12, 0.09, 0.03), 1)
    )
    # Air: noise that the tube colours around the note and its octave, over a plain hiss.
    colour = sum(
        level * band("low", 60 * h, rng.standard_normal(n)) * np.sin(h * phase)
        for h, level in ((1, 1.6), (2, 1.3), (3, 0.8))
    )
    hiss = band("band", [1800, 6500], rng.standard_normal(n))
    chiff = 1 + 2.2 * np.exp(-t / 0.09) + 0.7 * touch
    return tone + force * chiff * (0.55 * colour + 0.020 * hiss)


def gong():
    """A small bronze disc struck softly: the low modes answer at once, the high ones bloom a moment later, and each beats with its twin."""
    length = 24
    t = np.arange(length * RATE) / RATE
    sound = np.zeros_like(t)
    #        ratio  level  bloom  decay (s)
    modes = [
        (0.50, 0.45, 0.010, 7.5),
        (1.00, 1.00, 0.004, 6.5),
        (1.49, 0.55, 0.006, 5.5),
        (2.00, 0.70, 0.010, 5.0),
        (2.52, 0.40, 0.03, 4.2),
        (3.01, 0.45, 0.05, 3.8),
        (3.72, 0.30, 0.10, 3.2),
        (4.36, 0.28, 0.16, 2.8),
        (5.23, 0.22, 0.22, 2.4),
        (6.31, 0.17, 0.28, 2.0),
        (7.58, 0.12, 0.34, 1.6),
        (9.14, 0.08, 0.40, 1.3),
    ]
    for ratio, level, bloom, decay in modes:
        f = hertz("D3") * ratio * (1 + 0.012 * np.exp(-t / 0.5))  # it sinks as it calms down
        ring = 0.55 * np.exp(-t / decay) + 0.45 * np.exp(-t / (0.12 * decay))  # the stroke, then the long tail
        start = rng.uniform(0, 6.28)  # the twins leave together: the stroke is the loudest moment
        for split, share in ((-0.0011, 0.6), (0.0013, 0.4)):
            sound += (
                share
                * level
                * (1 - np.exp(-t / bloom))
                * ring
                * np.sin(2 * np.pi * np.cumsum(f * (1 + split)) / RATE + start)
            )
    mallet = band("band", [120, 900], rng.standard_normal(len(t))) * np.exp(-t / 0.035)
    return (sound + 0.8 * mallet) * ease(t / 0.004) * ease((length - t) / 6)


def chord(bus):
    """Many quiet voices a few cents apart, that breathe out of step."""
    held = [
        ("D2", 2, LENGTH - 6, 0.9),
        ("A2", 2, LENGTH - 6, 0.8),
        ("D3", 2, LENGTH - 6, 0.9),
        ("A3", 6, LENGTH - 10, 0.35),
    ]
    ends = [start for start, _ in CHORDS[1:]] + [LENGTH - 14]
    held += [(name, start - 3, end + 5, 0.5) for (start, names), end in zip(CHORDS, ends) for name in names.split()]
    for name, start, end, level in held:
        t = np.arange(int((end - start) * RATE), dtype=np.float32) / RATE
        for side in (-1, 0, 1):
            f = hertz(name) * 2 ** ((5 * side + rng.normal(0, 1)) / 1200)
            breath, bright = (
                0.65 + 0.35 * np.sin(2 * np.pi * t / rng.uniform(*span) + rng.uniform(0, 6.28))
                for span in ((9, 21), (17, 37))
            )
            sound = sum(
                h**-1.5 * bright ** (0.6 * (h - 1)) * np.sin(2 * np.pi * f * h * t + rng.uniform(0, 6.28))
                for h in range(1, 9)
                if f * h < 2600
            )
            add(bus, start, sound * breath * swell(t, end - start, 7, 7), 0.8 * side, 0.030 * level)


def main():
    dry, far = np.zeros((2, N)), np.zeros((2, N))
    chord(dry)
    add(dry, 0, gong(), 0, 0.17)
    for start, line in BREATHS:
        add(far, start, flute(line), 0.08, 0.15)
    mix = 0.8 * dry + 0.62 * far + reverberate(0.35 * dry + 0.52 * far, rng)
    mix = band("low", 11000, band("high", 40, mix), 1)
    t = np.arange(N) / RATE
    mix *= ease((LENGTH - t) / 9)
    mix = np.tanh(mix * 0.8 / abs(mix).max()) * 0.9
    encode = [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "f32le",
        "-ar",
        str(RATE),
        "-ac",
        "2",
        "-i",
        "-",
        "-c:a",
        "aac",
        "-b:a",
        "112k",
        "-movflags",
        "+faststart",
        sys.argv[1],
    ]
    subprocess.run(encode, input=mix.T.astype("<f4").tobytes(), check=True)


if __name__ == "__main__":
    main()
