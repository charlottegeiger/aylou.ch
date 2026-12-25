"""What every piece of music needs: notes, envelopes, a mixing desk and a large room."""

import numpy as np
from scipy.signal import butter, oaconvolve, sosfilt

RATE = 48000
NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def hertz(name):
    return 440 * 2 ** ((NOTE[name[0]] + ("#" in name) + 12 * (int(name[-1]) + 1) - 69) / 12)


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def swell(t, length, attack, release):
    return ease(t / attack) * ease((length - t) / release)


def band(kind, edges, sound, order=2):
    return sosfilt(butter(order, edges, kind, fs=RATE, output="sos"), sound, axis=-1)


def add(bus, start, sound, pan, gain):
    """Mixes a mono sound at a time in seconds; pan from −1 to 1, at constant power."""
    i = max(int(start * RATE), 0)
    sound = sound[: bus.shape[1] - i]
    angle = (pan + 1) * np.pi / 4
    bus[0, i : i + len(sound)] += gain * np.cos(angle) * sound
    bus[1, i : i + len(sound)] += gain * np.sin(angle) * sound


def room(rng):
    """Impulse response of a large, warm room: high notes die first, and low ones reach both ears alike."""
    t = np.arange(int(8 * RATE)) / RATE
    out = np.zeros((2, len(t)))
    both, left, right = rng.standard_normal((3, len(t)))
    for c, own in enumerate((left, right)):
        for edges, decay, shared in (
            ([80, 400], 6.0, 0.95),
            ([400, 1500], 5.0, 0.6),
            ([1500, 4500], 3.0, 0.4),
            ([4500, 9000], 1.3, 0.3),
        ):
            noise = shared * both + np.sqrt(1 - shared**2) * own
            out[c] += band("band", edges, noise) * 10 ** (-3 * t / decay)
        out[c] *= ease(t / 0.05)
    return (out / np.sqrt((out**2).sum(1, keepdims=True))).astype(np.float32)


def reverberate(sound, rng):
    return np.stack([oaconvolve(sound[c], ir)[: sound.shape[1]] for c, ir in enumerate(room(rng))])
