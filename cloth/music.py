# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy"]
# ///
"""Composes and plays the ten minutes of music of the film into a WAV file.

    uv run music.py music.wav

A slow walk through twelve chords of D major. Over it, a felt piano plays four short loops whose
lengths are incommensurable, like the drifts of the wind in fluid.js: simple rules that never line up
twice. A bowed voice sings three times. Everything is synthesised here, then goes through a large
room and a slightly unsteady tape.
"""
import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, oaconvolve, sosfilt

RATE, LENGTH = 48000, 600
N = RATE * LENGTH
rng = np.random.default_rng(12)
NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}

# Each chord: its low note, the pad, and the notes the piano may take, from low to high.
CHORDS = {
    "D": ("D2", "A2 F#3 A3 C#4 E4", "D3 A3 C#4 E4 F#4 A4 C#5 E5 F#5"),
    "G": ("G1", "D3 F#3 B3 D4 A4", "G3 B3 D4 F#4 A4 B4 D5 F#5 A5"),
    "Bm": ("B1", "F#2 D3 A3 C#4 E4", "B3 D4 E4 F#4 A4 C#5 D5 E5 F#5"),
    "Em": ("E2", "B2 G3 B3 D4 F#4", "E3 B3 D4 F#4 G4 B4 D5 E5 F#5"),
    "A": ("A1", "E3 A3 B3 D4 E4", "A3 B3 D4 E4 F#4 A4 B4 D5 E5"),
    "F#m": ("F#1", "C#3 E3 A3 C#4 E4", "F#3 A3 C#4 E4 F#4 A4 C#5 E5 A5"),
}
WALK = "D G Bm Em A D F#m G Em Bm G D".split()
SPAN = LENGTH / len(WALK)


def hertz(name):
    return 440 * 2 ** ((NOTE[name[0]] + ("#" in name) + 12 * (int(name[-1]) + 1) - 69) / 12)


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def add(bus, start, sound, pan, gain):
    """Mixes a mono sound at a time in seconds; pan from −1 to 1, at constant power."""
    i = max(int(start * RATE), 0)
    sound = sound[: N - i]
    angle = (pan + 1) * np.pi / 4
    bus[0, i : i + len(sound)] += gain * np.cos(angle) * sound
    bus[1, i : i + len(sound)] += gain * np.sin(angle) * sound


def swell(t, length, attack, release):
    return ease(t / attack) * ease((length - t) / release)


def pad(bus):
    for k, chord in enumerate(WALK):
        low, notes, _ = CHORDS[chord]
        start, length = max(k * SPAN - 8, 0), SPAN + 16
        t = np.arange(int(length * RATE), dtype=np.float32) / RATE
        envelope = swell(t, length, 13, 13)
        for j, name in enumerate(notes.split()):
            f = hertz(name)
            for side in (-1, 0, 1):  # three players per note, a few cents apart
                g = f * 2 ** ((side * 4.5 + rng.normal(0, 1)) / 1200)
                breath = 0.62 + 0.38 * np.sin(2 * np.pi * t / rng.uniform(9, 23) + rng.uniform(0, 6.28))
                bright = 0.5 + 0.5 * np.sin(2 * np.pi * t / rng.uniform(17, 37) + rng.uniform(0, 6.28))
                sound = np.zeros_like(t)
                for h in range(1, 8):
                    if g * h < 3200:
                        sound += h**-1.7 * (bright ** (0.45 * (h - 1))) * np.sin(2 * np.pi * g * h * t + rng.uniform(0, 6.28))
                add(bus, start, sound * envelope * breath, 0.75 * side + 0.2 * np.sin(j), 0.021 * (220 / f) ** 0.35)
        f = hertz(low)
        throb = 0.8 + 0.2 * np.sin(2 * np.pi * t / 13.7 + k)
        sound = np.sin(2 * np.pi * f * t) + 0.42 * np.sin(4 * np.pi * f * t + 1) + 0.13 * np.sin(6 * np.pi * f * t + 2)
        add(bus, start, sound * envelope * throb, 0, 0.055)


def felt(f, strength):
    """A piano string struck through felt: stiff, so slightly inharmonic; two strings beat together."""
    length = min(11.0, 5 + 900 / f)
    t = np.arange(int(length * RATE), dtype=np.float32) / RATE
    sound = np.zeros_like(t)
    for h in range(1, 14):
        g = h * f * np.sqrt(1 + 0.00035 * h * h)
        if g > 6000:
            break
        level = h**-1.25 * np.exp(-(h - 1) * (0.62 - 0.30 * strength)) * abs(np.sin(np.pi * h * 0.13)) / np.sin(np.pi * 0.13)
        decay = 0.33 + 0.16 * h * (f / 260) ** 0.5
        for cents, share in ((0.0, 0.6), (0.9, 0.4)):
            sound += share * level * np.exp(-decay * t) * np.sin(2 * np.pi * g * 2 ** (cents / 1200) * t + rng.uniform(0, 0.4))
    sound *= 1 - np.exp(-t / 0.006)
    knock = sosfilt(butter(2, [90, 420], "band", fs=RATE, output="sos"), rng.standard_normal(4800)) * np.exp(-np.arange(4800) / 700)
    sound[:4800] += 0.10 * knock * (1 - np.exp(-np.arange(4800) / 60))
    return sound * ease((length - t) / 1.5)


def piano(bus):
    """Four loops: period in seconds, first entry, and steps (time, place in the chord)."""
    golden = (1 + np.sqrt(5)) / 2
    loops = [
        (19.0, 14.0, [(0, 4), (1.7, 6), (4.1, 5)]),
        (19.0 * np.sqrt(2), 33.0, [(0, 1), (2.6, 3)]),
        (19.0 * golden, 71.0, [(0, 7), (0.9, 8), (3.4, 6), (6.3, 4)]),
        (19.0 * np.sqrt(3), 118.0, [(0, 2), (0.35, 5)]),
    ]
    for l, (period, first, steps) in enumerate(loops):
        n = 0
        while (base := first + n * period) < LENGTH - 24:
            n += 1
            # The piano falls silent now and then, and leaves the room to the pad.
            if rng.random() < (0.12 if 150 < base < 460 else 0.28):
                continue
            for when, place in steps:
                at = base + when * rng.normal(1, 0.03) + rng.normal(0, 0.02)
                name = CHORDS[WALK[min(int((at + 1) / SPAN), len(WALK) - 1)]][2].split()[place]
                strength = np.clip(rng.normal(0.42, 0.12), 0.15, 0.75)
                add(bus, at, felt(hertz(name), strength), 0.55 * np.sin(2.4 * l + 0.3 * place), 0.115 * (0.55 + strength))
    add(bus, 578, felt(hertz("D3"), 0.35), -0.1, 0.10)
    add(bus, 579.4, felt(hertz("A3"), 0.30), 0.1, 0.09)
    add(bus, 581.6, felt(hertz("F#4"), 0.25), 0.2, 0.08)


def voice(bus):
    """A bowed line, low in the mix. Each phrase starts on a chord; notes carry their length in seconds."""
    phrases = [
        (152, "F#3:7 G3:5 B3:9 A3:6 F#3:11"),
        (302, "E3:6 A3:8 C#4:9 B3:7 D4:12 A3:10"),
        (452, "D4:8 C#4:6 A3:9 F#3:7 E3:5 F#3:13"),
    ]
    for start, line in phrases:
        for word in line.split():
            name, length = word.split(":")
            length = float(length)
            t = np.arange(int((length + 3) * RATE), dtype=np.float32) / RATE
            depth = 0.0032 * ease((t - 1.5) / 3)
            phase = 2 * np.pi * hertz(name) * (t - depth / (2 * np.pi * 4.7) * np.cos(2 * np.pi * 4.7 * t))
            envelope = swell(t, length + 3, 2.4, 3.6)
            sound = sum(h**-1.35 * envelope ** (1 + 0.35 * h) * np.sin(h * phase + h) for h in range(1, 9))
            add(bus, start, sound, -0.25, 0.040)
            start += length


def glints(bus):
    """Dust in the sun: tiny glass tones, far away."""
    at = 40.0
    while at < LENGTH - 30:
        f = hertz(rng.choice("A5 C#6 E6 F#6 A6 B5".split()))
        t = np.arange(int(3.5 * RATE), dtype=np.float32) / RATE
        sound = (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-6 * t)) * np.exp(-1.9 * t) * (1 - np.exp(-t / 0.012))
        add(bus, at, sound * ease((3.5 - t) / 0.5), rng.uniform(-0.9, 0.9), 0.0075 * rng.uniform(0.4, 1))
        at += rng.exponential(6.5) + 1.2


def air(bus):
    """The wind, swelling at the rates at which its pattern drifts in the picture."""
    t = np.arange(N, dtype=np.float32) / RATE
    drift = (0.4, 0.4 * np.sqrt(2), 0.2 * (1 + np.sqrt(5)))
    for c in range(2):
        noise = rng.standard_normal(N).astype(np.float32)
        low = sosfilt(butter(1, [160, 520], "band", fs=RATE, output="sos"), noise)
        high = sosfilt(butter(1, [700, 1900], "band", fs=RATE, output="sos"), noise)
        gust = 0.5 + sum(np.sin(w * t / 2 + c * 0.7 + i) for i, w in enumerate(drift)) / 6
        bus[c] += (0.011 * low * (0.4 + gust) + 0.006 * high * gust**2).astype(np.float32)


def room():
    """Impulse response of a large, warm room: high notes die first, and low ones reach both ears alike."""
    t = np.arange(int(8 * RATE)) / RATE
    out = np.zeros((2, len(t)))
    both, left, right = rng.standard_normal((3, len(t)))
    for c, own in enumerate((left, right)):
        for band, decay, shared in (([80, 400], 6.0, 0.95), ([400, 1500], 5.0, 0.6), ([1500, 4500], 3.0, 0.4), ([4500, 9000], 1.3, 0.3)):
            noise = shared * both + np.sqrt(1 - shared**2) * own
            out[c] += sosfilt(butter(2, band, "band", fs=RATE, output="sos"), noise) * 10 ** (-3 * t / decay)
        out[c] *= ease(t / 0.05)
    return (out / np.sqrt((out**2).sum(1, keepdims=True))).astype(np.float32)


def tape(x):
    """Speed that wavers by a few hundredths of a percent, soft saturation, a breath of hiss."""
    t = np.arange(N) / RATE
    delay = 0.004 + 0.00055 * np.sin(2 * np.pi * 0.43 * t) + 0.00002 * np.sin(2 * np.pi * 6.1 * t)
    at = np.clip(np.arange(N) - delay * RATE, 0, N - 1)
    x = np.stack([np.interp(at, np.arange(N), c) for c in x])
    x = np.tanh(1.3 * x) / 1.3
    hiss = sosfilt(butter(1, 5000, "low", fs=RATE, output="sos"), rng.standard_normal(x.shape), axis=1)
    return x + 0.00035 * hiss


def main():
    dry, far = np.zeros((2, N), np.float32), np.zeros((2, N), np.float32)
    pad(dry), voice(dry), air(dry)
    piano(far)
    dry += 0.6 * far
    glints(far)
    send = 0.55 * dry + 0.7 * far
    wet = np.stack([oaconvolve(send[c], ir)[:N] for c, ir in enumerate(room())])
    mix = tape(0.8 * dry + 0.62 * wet)
    mix = sosfilt(butter(2, 32, "high", fs=RATE, output="sos"), mix, axis=1)
    mix = sosfilt(butter(1, 9000, "low", fs=RATE, output="sos"), mix, axis=1)
    t = np.arange(N) / RATE
    mix *= ease(t / 6) * ease((LENGTH - t) / 11)
    peak = abs(mix).max()
    print(f"peak {20 * np.log10(peak):.1f} dBFS before normalising")
    wavfile.write(sys.argv[1], RATE, (mix.T * 0.7 / peak).astype(np.float32))


if __name__ == "__main__":
    main()
