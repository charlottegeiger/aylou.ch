# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "scipy"]
# ///
"""An album for the waiting room: the music of the home page, then nine longer pieces for the same flute, gong and chord.

    uv run music/album.py folder        # everything
    uv run music/album.py folder 4 6    # only these tracks

Each piece has its own scale and its own breaths. They are played once, then return in another order, never quite alike.
The tracks are 44.1 kHz WAV files, ready for an audio CD, all at the same loudness.
"""

import re
import subprocess
import sys
from pathlib import Path

import numpy as np

import flute as original
from studio import RATE, add, band, ease, hertz, reverberate, swell

ALBUM, LOUDNESS = "Souffle de lin", -21  # LUFS: background music

# drone: the notes held all along. colours: what floats above, for two breaths each. gap: silence between breaths, in s.
# again: the order in which the breaths return. pace: 1 as written, more is slower.
PIECES = [
    dict(title="Le gong"),  # the piece of the home page, untouched
    dict(
        title="Premier souffle",
        drone="A1 E2 A2 E3",
        colours=["C3 G3", "D3 G3", "C3 E3 B3", "G2 D3"],
        gong="A2",
        gap=8.5,
        pace=1.08,
        breaths=[
            "E4:.8 A4:4.6 G4:.5 E4:4.2",
            "A3:.6 C4:.6 D4:1.2 E4:5.4 D4:.5 C4:3.4",
            "E4:.5 G4:.8 A4:3.2 C5:.6 A4:.6 G4:4.4",
            "A4:.6 C5:1.4 D5:4.6 C5:.6 A4:4.0",
            "C5:.5 D5:.7 E5:4.8 D5:.5 C5:.9 A4:3.8",
            "G4:.7 A4:2.6 G4:.5 E4:1.2 D4:.6 E4:4.2",
            "D4:.8 E4:1.4 D4:.5 C4:1.0 A3:5.8",
        ],
        again=[1, 0, 2, 4, 3, 5, 6],
    ),
    dict(
        title="Lumière du matin",
        drone="G1 D2 G2 D3",
        colours=["B2 A3", "E3 B3", "C3 G3 B3", "B2 F#3"],
        bowls="G4 D5 B4",
        gap=8,
        pace=1.0,
        breaths=[
            "D4:.7 G4:1.2 A4:.6 B4:5.0 A4:.5 G4:3.6",
            "B4:.8 D5:4.4 B4:.6 A4:4.2",
            "G4:.5 A4:.6 B4:1.0 D5:1.0 E5:4.6 D5:.6 B4:3.2",
            "A4:.9 B4:.5 A4:.5 G4:1.4 E4:.6 G4:4.6",
            "D5:.7 E5:1.2 G5:3.6 E5:.6 D5:4.2",
            "B4:.6 A4:1.6 G4:.6 E4:1.2 D4:5.4",
            "E4:.6 G4:.7 A4:2.2 G4:.5 E4:.6 G4:5.4",
        ],
        again=[3, 0, 1, 4, 2, 5, 6],
    ),
    dict(
        title="Les bols",
        drone="F1 C2 F2 C3",
        colours=["A2 G3", "D3 A3", "G2 C3 E3", "A2 E3"],
        bowls="F3 C4 A3 G4 F4 D4 C5 A4",
        ringing=5.5,
        gap=0,
        minutes=5.5,
        breaths=[],
        again=[],
    ),
    dict(
        title="Deux flûtes",
        drone="E2 B2 E3",
        colours=["G2 D3", "A2 D3 F#3", "G2 B2 F#3", "C3 G3"],
        gap=9,
        pace=1.0,
        duet=True,
        breaths=[
            "B3:.7 E4:4.4 D4:.5 E4:4.0",
            "E4:.6 G4:1.0 A4:4.6 G4:.6 E4:3.6",
            "A4:.7 B4:4.8 A4:.5 G4:.9 E4:3.4",
            "G4:.6 A4:.6 B4:1.1 D5:4.4 B4:.7 A4:3.6",
            "B4:.6 D5:.8 E5:4.4 D5:.6 B4:4.2",
            "A4:.8 G4:1.6 E4:.6 D4:1.2 E4:5.0",
        ],
        again=[1, 3, 2, 4, 0, 5],
    ),
    dict(
        title="Le Léman",
        drone="C2 G2 C3",
        colours=["E3 B3", "D3 A3", "F3 A3 E4", "E3 G3 D4"],
        waves=True,
        gap=11,
        pace=1.12,
        breaths=[
            "G3:.8 C4:4.6 D4:.6 E4:4.4",
            "E4:.6 G4:4.8 E4:.6 D4:4.0",
            "C4:.6 D4:.6 E4:1.2 A4:4.4 G4:4.0",
            "G4:.7 A4:1.4 C5:4.6 A4:.6 G4:3.8",
            "E4:1.6 D4:.6 C4:1.4 A3:.7 C4:5.2",
        ],
        again=[1, 2, 0, 3, 4],
    ),
    dict(
        title="La sieste",
        drone="B1 F#2 B2",
        colours=["D3 A3", "E3 A3", "G2 D3 F#3", "D3 C#4"],
        gap=10,
        pace=1.18,
        breaths=[
            "F#3:.8 B3:5.0 A3:.6 F#3:4.0",
            "B3:.6 D4:1.0 E4:5.0 D4:3.6",
            "D4:.6 E4:.6 F#4:5.2 E4:.6 D4:1.0 B3:3.4",
            "F#4:.9 A4:4.2 F#4:.7 E4:4.0",
            "E4:1.2 D4:.7 B3:1.6 A3:.7 B3:5.2",
        ],
        again=[2, 1, 3, 0, 4],
    ),
    dict(
        title="Le jardin",
        drone="F2 C3 F3",
        colours=["A2 E3", "D3 A3", "A#2 D3 A3", "C3 G3 E4"],
        bowls="F4 C5 A4 G4",
        gap=7.5,
        pace=0.94,
        breaths=[
            "C4:.5 F4:.6 G4:.6 A4:4.6 G4:.5 F4:3.6",
            "A4:.6 C5:1.0 D5:4.0 C5:.6 A4:3.8",
            "D5:.5 C5:.5 A4:.6 G4:1.4 A4:.5 C5:4.8",
            "F4:.5 A4:.6 C5:.9 F5:4.0 D5:.6 C5:3.8",
            "C5:.6 D5:.5 C5:.5 A4:1.2 G4:.6 F4:1.0 G4:4.6",
            "G4:.6 A4:1.8 G4:.5 F4:.9 D4:.7 C4:4.8",
            "D4:.6 F4:1.4 G4:.6 A4:.8 G4:.6 F4:5.4",
        ],
        again=[1, 0, 3, 2, 4, 5, 6],
    ),
    dict(
        title="Crépuscule",
        drone="E2 B2 E3",
        colours=["A2 D3", "F2 A2 E3", "G2 D3", "A2 B3"],
        gong="E3",
        gap=10,
        pace=1.08,
        breaths=[
            "B3:.7 D4:.6 E4:5.2 D4:.6 B3:3.8",
            "E4:.6 A4:4.6 G4:.6 E4:4.2",
            "A4:.6 B4:5.0 A4:.7 F4:1.0 E4:3.8",
            "B4:.7 D5:1.4 E5:4.4 D5:.6 B4:3.8",
            "A4:1.2 G4:.6 E4:1.4 D4:.6 E4:5.2",
        ],
        again=[1, 0, 3, 2, 4],
    ),
    dict(
        title="Retour au silence",
        drone="D2 A2 D3",
        colours=["F3 E4", "F3 C4", "G3 C4", "F3 A3 E4"],
        gong="D3",
        bowls="D4 A4 F4",
        gap=11,
        pace=1.2,
        # The first, third and last ones come from the home page.
        breaths=[
            "A3:.7 D4:3.8 E4:.3 F4:1.3 E4:.5 D4:4.4",
            "F4:.7 G4:.7 A4:5.0 G4:.6 F4:3.6",
            "A4:1.3 C5:1.0 A4:.4 G4:1.5 F4:.6 E4:.5 D4:5.0",
            "D4:.6 F4:.7 A4:1.2 D5:4.6 C5:.6 A4:3.6",
            "C4:.7 D4:1.7 F4:.6 E4:.5 D4:.6 C4:1.1 A3:1.1 D4:6.0",
        ],
        again=[0, 3, 1, 4],
    ),
]


def once_more(line, pace, rng):
    """The same breath, a little longer or shorter here and there."""
    words = [word.split(":") for word in line.split()]
    return " ".join(f"{name}:{float(length) * pace * rng.uniform(0.92, 1.1):.3f}" for name, length in words)


def lasts(line):
    return sum(float(length) for length in re.findall(r":([\d.]+)", line))


def chord(bus, length, drone, colours, rng):
    """As in flute.py: many quiet voices a few cents apart, that breathe out of step. colours: start, end, notes."""
    held = [(name, 1, length - 4, 0.9 if i < 3 else 0.4) for i, name in enumerate(drone.split())]
    held += [(name, start, end, 0.5) for start, end, names in colours for name in names.split()]
    for name, start, end, level in held:
        t = np.arange(int((end - start) * RATE), dtype=np.float32) / RATE
        for side in (-1, 0, 1):
            f = hertz(name) * 2 ** ((5 * side + rng.normal(0, 1)) / 1200)
            breath, bright = (
                0.65 + 0.35 * np.sin(2 * np.pi * t / rng.uniform(*span) + rng.uniform(0, 6.28))
                for span in ((9, 21), (17, 37))
            )
            sound = np.zeros_like(t)
            for h in range(1, 9):
                if f * h < 2600:
                    turn = np.arange(len(t)) * (f * h / RATE) % 1  # in double precision: the pieces are long
                    wave = np.sin((2 * np.pi * turn + rng.uniform(0, 6.28)).astype(np.float32))
                    sound += h**-1.5 * bright ** (0.6 * (h - 1)) * wave
            # Very low notes are felt more than heard: small loudspeakers would only rattle.
            add(bus, start, sound * breath * swell(t, end - start, 7, 7), 0.8 * side, 0.030 * level * min(1, f / 70))


def gong(name):
    """The gong of the home page, at another pitch."""
    sound, ratio = original.gong(), hertz(name) / hertz("D3")
    return np.interp(np.arange(0, len(sound), ratio), np.arange(len(sound)), sound)


def bowl(name, rng):
    """A singing bowl touched with felt: few partials, each slowly beating with its twin."""
    t = np.arange(16 * RATE) / RATE
    sound = np.zeros_like(t)
    for ratio, level, decay in ((1, 1, 5.5), (2.74, 0.22, 3.0), (5.2, 0.05, 1.4)):
        for split in (-0.35, 0.35):  # Hz
            sound += (
                level * np.exp(-t / decay) * np.sin(2 * np.pi * (hertz(name) * ratio + split) * t + rng.uniform(0, 1))
            )
    return sound * ease(t / 0.03) * ease((16 - t) / 5)


def waves(length, rng):
    """Small waves on the shore, about one every nine seconds."""
    n, out = int(length * RATE), np.zeros((2, int(length * RATE)))
    start = 2.0
    while start < length - 14:
        t = np.arange(int(11 * RATE)) / RATE
        shape = ease(t / 3.8) * np.exp(-np.maximum(t - 3.8, 0) / 2.2) * ease((11 - t) / 2)
        noise = rng.standard_normal((2, len(t)))
        body, foam = band("band", [180, 900], noise), band("band", [900, 4200], noise)
        level, pan = rng.uniform(0.6, 1.0), rng.uniform(-0.5, 0.5)
        for side in (0, 1):
            add(
                out,
                start,
                shape * (body[side] + 0.35 * shape * foam[side]),
                np.clip(pan + 1.2 * side - 0.6, -1, 1),
                level,
            )
        start += rng.uniform(7.5, 11)
    return out[:, :n]


def compose(number, piece):
    rng = original.rng = np.random.default_rng(100 + number)
    pace, gap = piece.get("pace", 1), piece["gap"]
    lines = [once_more(piece["breaths"][k], pace, rng) for k in [*range(len(piece["breaths"])), *piece["again"]]]
    starts, now = [], 11.0
    for line in lines:
        starts.append(now)
        now += lasts(line) + gap * rng.uniform(0.85, 1.2)
    length = int(now + 14) if lines else int(60 * piece["minutes"])

    # A new colour every two breaths, or every forty seconds without a flute.
    turns = [3.0, *(s - 2 for s in starts[2::2])] if lines else list(np.arange(3.0, length - 40, 40))
    ends = [*(turn + 5 for turn in turns[1:]), length - 9]
    names = [piece["colours"][i % len(piece["colours"])] for i in range(len(turns))]
    names[-1] = piece["colours"][0]  # home

    n = length * RATE
    dry, far = np.zeros((2, n)), np.zeros((2, n))
    chord(dry, length, piece["drone"], list(zip(turns, ends, names)), rng)
    if "gong" in piece:
        add(dry, 0, gong(piece["gong"]), 0, 0.13)
        add(dry, starts[len(piece["breaths"])] - 6, gong(piece["gong"]), 0, 0.07)
    if "bowls" in piece:
        notes = piece["bowls"].split()
        if "ringing" in piece:
            now, k = 4.0, 0
            while now < length - 22:
                # They wander among neighbours rather than turn in a circle.
                k = (k + rng.choice([1, 1, 2, 3, len(notes) - 1])) % len(notes)
                add(far, now, bowl(notes[k], rng), rng.uniform(-0.6, 0.6), 0.085 * rng.uniform(0.6, 1))
                now += piece["ringing"] * rng.uniform(0.6, 1.6)
        else:  # between two breaths, not each time
            for k, (start, line) in enumerate(zip(starts, lines)):
                if k % 2 == 0:
                    at = start + lasts(line) + 1.5
                    add(far, at, bowl(notes[k // 2 % len(notes)], rng), rng.choice([-0.5, 0.5]), 0.05)
    if piece.get("waves"):
        dry += 0.05 * waves(length, rng)
    for k, (start, line) in enumerate(zip(starts, lines)):
        side = 0.08
        if piece.get("duet"):
            side = -0.35 if k % 2 == 0 else 0.35
            # The other flute answers from afar, with the end of the breath, before it is over.
            answer = " ".join(line.split()[-3:])
            add(far, start + lasts(line) - 1.2, original.flute(answer), -1.6 * side, 0.06)
        add(far, start, original.flute(line), side, 0.13)

    mix = 0.8 * dry + 0.62 * far + reverberate(0.35 * dry + 0.52 * far, rng)
    mix = band("low", 11000, band("high", 40, mix), 1)
    return mix * ease((length - np.arange(n) / RATE) / 10)


def loudness(path):
    said = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", path, "-af", "ebur128", "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=True,
    ).stderr
    return float(re.findall(r"I:\s+(-[\d.]+) LUFS", said)[-1])


def write(path, number, title, mix):
    """At the loudness of the album, 44.1 kHz and 16 bits, as on a CD."""
    raw = path.with_suffix(".raw.wav")
    command = [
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
        "pcm_f32le",
    ]
    subprocess.run([*command, raw], input=(0.5 * mix / abs(mix).max()).T.astype("<f4").tobytes(), check=True)
    gain = LOUDNESS - loudness(raw)
    tags = [f"title={title}", f"album={ALBUM}", "artist=Espace Aylou", f"track={number}/{len(PIECES)}"]
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", raw]
        + ["-af", f"volume={gain}dB,alimiter=limit=0.85:level=false,aresample=44100:dither_method=triangular"]
        + [x for tag in tags for x in ("-metadata", tag)]
        + ["-c:a", "pcm_s16le", path],
        check=True,
    )
    raw.unlink()


def main():
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    for number in [int(x) for x in sys.argv[2:]] or range(1, len(PIECES) + 1):
        piece = PIECES[number - 1]
        if number == 1:
            home = Path(__file__).parent.parent / "static/son/flute.m4a"
            said = subprocess.run(
                ["ffmpeg", "-loglevel", "error", "-i", home, "-f", "f32le", "-ar", str(RATE), "-"],
                capture_output=True,
                check=True,
            ).stdout
            mix = np.frombuffer(said, "<f4").reshape(-1, 2).T
        else:
            mix = compose(number, piece)
        write(folder / f"{number:02} {piece['title']}.wav", number, piece["title"], mix)
        print(number, piece["title"], f"{mix.shape[1] / RATE / 60:.2f} min", flush=True)


if __name__ == "__main__":
    main()
