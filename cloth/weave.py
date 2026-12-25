# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow"]
# ///
"""Spins then weaves a square of linen into linen.webp: tint on the left, height on the right.
Also makes the linen.webp of the site, in static/lin/: the tint alone, at half the size.

    uv run weave.py

1. Spinning. A yarn is a bundle of fibres of finite length laid at random (Martindale, 1945).
   Its thickness and tint therefore vary along the yarn over the length of a fibre: no streak
   crosses the whole cloth. A few clumps of short fibres make the slubs of linen.
2. Weaving. A plain weave: warp and weft pass over each other. Thick yarns push their neighbours
   aside, which is the elastic equilibrium  u'' − κ²u = e'  of the excess thickness e.

Everything is periodic: the square tiles seamlessly. The unit of length is the yarn spacing.
"""
from pathlib import Path

import numpy as np
from PIL import Image

YARNS = 512         # warp yarns, and as many weft yarns
PIXELS = 4          # per yarn, in the image
SUPERSAMPLING = 3   # subpixels per pixel, while computing
N = YARNS * PIXELS
rng = np.random.default_rng(7)


def smooth(a, along, across):
    """Periodic Gaussian blur of a [yarn, position] field, standard deviations in yarns."""
    k0 = np.fft.fftfreq(a.shape[0]) * 2 * np.pi
    k1 = np.fft.rfftfreq(a.shape[1]) * 2 * np.pi * PIXELS
    g = np.exp(-0.5 * ((k0[:, None] * across) ** 2 + (k1[None] * along) ** 2))
    return np.fft.irfft2(np.fft.rfft2(a) * g, a.shape)


def standardize(a):
    return (a - a.mean()) / a.std()


def lay_fibres(count, lengths, weights):
    """Sum, along each yarn, of fibres with tapered ends laid at random."""
    total = np.zeros((len(weights), YARNS, N))
    yarn, start = rng.integers(0, YARNS, count), rng.integers(0, N, count)
    group = rng.integers(0, len(lengths), count)
    s = np.arange(N)
    for c, length in enumerate(lengths):
        l = length * PIXELS
        fibre = np.clip(np.minimum(s, l - s) / (0.3 * l), 0, 1)
        fibre = np.fft.rfft(fibre * fibre * (3 - 2 * fibre))
        m = group == c
        for q, p in enumerate(weights):
            impulses = np.zeros((YARNS, N))
            np.add.at(impulses, (yarn[m], start[m]), p[m])
            total[q] += np.fft.irfft(np.fft.rfft(impulses) * fibre, N)
    return total


def spin(fibres_per_section, length, slubs):
    """Relative radius and tint of each yarn [yarn, position]."""
    lengths = length * np.exp(0.55 * np.linspace(-1.6, 1.6, 9))
    count = int(fibres_per_section * YARNS * YARNS / (0.7 * lengths.mean()))
    coarseness = np.exp(0.6 * rng.standard_normal(count))
    mass, color = lay_fibres(count, lengths, [coarseness, coarseness * rng.standard_normal(count)])
    tint = color / mass
    mass /= mass.mean()
    count = int(slubs * YARNS)
    clumps = lay_fibres(count, [7, 11, 18, 30], [0.5 + rng.exponential(0.55, count)])[0]
    return np.sqrt(mass + clumps), standardize(tint) + 0.5 * np.minimum(clumps, 1.5) + 0.25 * rng.standard_normal((YARNS, 1))


def displace(radius, kappa=0.35):
    """Sideways shift of the yarns: push from thick neighbours, and slack in the loom."""
    k = np.fft.fftfreq(YARNS)[:, None] * 2 * np.pi
    e = np.fft.fft(smooth(radius - radius.mean(), 2.0, 0.01), axis=0)
    push = np.fft.ifft(-1j * k / (k * k + kappa * kappa) * e, axis=0).real
    slack = standardize(smooth(rng.standard_normal(radius.shape), 14, 2.5)) + 0.6 * standardize(smooth(rng.standard_normal(radius.shape), 5, 0.6))
    return 0.55 * push + 0.10 * slack


def layer(radius, tint, shift, across, along, thickness, sign):
    """Height and tint of one set of yarns at the points (across, along), in yarns."""
    s = (along * PIXELS).astype(int) % N
    top, shade = np.full(across.shape, -9.0), np.zeros(across.shape)
    base = np.floor(across).astype(int)
    for d in (-1, 0, 1):
        i = (base + d) % YARNS
        r = thickness * radius[i, s]
        t = (across - (base + d + 0.5) - shift[i, s]) / r
        inside = np.abs(t) < 1
        dome = np.sqrt(np.clip(1 - t * t, 0, 1))
        # A yarn rises over one crossing and dives under the next: this is the crimp.
        z = sign * np.where(i % 2, -1, 1) * 0.30 * np.sin(np.pi * along) + r * dome
        # Twist: the fibres climb in a helix, tighter where the yarn is thin.
        helix = np.sin(2 * np.pi * (along * 0.62 / radius[i, s] + 0.42 * t + 0.618 * i))
        c = tint[i, s] + 0.55 * helix * dome
        visible = inside & (z > top)
        top, shade = np.where(visible, z, top), np.where(visible, c, shade)
    return top, shade


def weave():
    warp, weft = spin(34, 34, 0.9), spin(24, 28, 1.7)  # the weft, less twisted, is more irregular
    warp_shift, weft_shift = displace(warp[0]), displace(weft[0])
    tint, height = np.zeros((N, N)), np.zeros((N, N))
    step = 1 / (PIXELS * SUPERSAMPLING)
    x = (np.arange(N * SUPERSAMPLING) + 0.5) * step
    for y0 in range(0, N, 128):
        y = (np.arange(y0 * SUPERSAMPLING, (y0 + 128) * SUPERSAMPLING) + 0.5) * step
        X, Y = np.meshgrid(x, y)
        warp_height, warp_tint = layer(*warp, warp_shift, X, Y, 0.42, 1)
        weft_height, weft_tint = layer(*weft, weft_shift, Y, X, 0.45, -1)
        h = np.maximum(np.maximum(warp_height, weft_height), -0.45)
        t = np.where(warp_height > weft_height, warp_tint, weft_tint)
        gap = np.maximum(warp_height, weft_height) < -0.45
        # The tint darkens in the hollows of the crossings, where light does not enter.
        c = (0.60 + 0.085 * t) * (0.62 + 0.38 * np.clip((h + 0.35) / 0.95, 0, 1)) * np.where(gap, 0.55, 1)
        average = lambda a: a.reshape(128, SUPERSAMPLING, N, SUPERSAMPLING).mean((1, 3))
        tint[y0:y0 + 128], height[y0:y0 + 128] = average(c), average(h)
    return tint, height


def add_fuzz(tint, height, count=9000):
    """Fibres that escaped the yarns: thin pale loops lying on the cloth."""
    for _ in range(count):
        l = rng.integers(10, 46)
        a = rng.uniform(0, 2 * np.pi) + np.cumsum(rng.normal(0, 0.10, l)) + rng.normal(0, 0.035) * np.arange(l)
        x = (rng.uniform(0, N) + np.cumsum(np.cos(a))).astype(int) % N
        y = (rng.uniform(0, N) + np.cumsum(np.sin(a))).astype(int) % N
        f = np.sin(np.linspace(0, np.pi, l)) * rng.uniform(0.02, 0.10)
        tint[y, x] += f
        height[y, x] += f


def save(name, a, quality):
    image = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    output = Path(__file__).parent / name
    image.save(output, quality=quality, method=6)
    print(f"{name}: {image.width} × {image.height}, {output.stat().st_size / 1024:.0f} kB, mean {a.mean():.3f} ± {a.std():.3f}")


if __name__ == "__main__":
    tint, height = weave()
    add_fuzz(tint, height)
    save("linen.webp", np.hstack([tint, (height + 0.45) / 1.45]), quality=72)
    save("../static/lin/linen.webp", tint.reshape(N // 2, 2, N // 2, 2).mean((1, 3)), quality=50)  # from further away the relief averages out
