//! The flute, after music/flute.py: a few harmonics, air that the tube colours around them, a vibrato that opens on
//! held notes. It is blown by the flower: see Pond.

use std::f32::consts::TAU;

/// Levels of the harmonics.
const TONE: [f32; 6] = [1.0, 0.34, 0.24, 0.12, 0.09, 0.03];

/// Numbers that look like noise (xorshift, Marsaglia 2003): always the same ones.
struct Hiss(u32);

impl Hiss {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / (1u32 << 31) as f32 - 1.0
    }
}

pub struct Flute {
    rate: f32,
    hiss: Hiss,
    /// log2 of Hz: where the pitch is, and where it slides to.
    pitch: f32,
    goal: f32,
    phase: f32,
    /// How hard one blows, from 0 to 1, and how hard one means to.
    pub force: f32,
    /// s, since the note and since the breath began
    held: f32,
    blown: f32,
    /// s
    time: f32,
    air: [f32; 3],
    high: [f32; 2],
}

impl Flute {
    pub fn new(rate: f32) -> Self {
        Self {
            rate,
            hiss: Hiss(0x9E37_79B9),
            pitch: 8.0,
            goal: 8.0,
            phase: 0.0,
            force: 0.0,
            held: 0.0,
            blown: 0.0,
            time: 0.0,
            air: [0.0; 3],
            high: [0.0; 2],
        }
    }

    /// pitch: Hz. A flute at rest takes the note at once; one that sings slides to it.
    pub fn finger(&mut self, pitch: f32) {
        let goal = pitch.log2();
        if goal == self.goal {
            return;
        }
        self.goal = goal;
        self.held = 0.0;
        if self.force < 0.02 {
            self.pitch = goal;
        }
    }

    /// Adds its sound to a buffer. blow: how hard one means to blow, from 0 to 1.
    pub fn sound(&mut self, blow: f32, out: &mut [f32]) {
        if blow == 0.0 && self.force < 1e-4 {
            self.force = 0.0;
            self.blown = 0.0;
            return;
        }
        let dt = 1.0 / self.rate;
        let (swell, slide) = (dt / if blow > self.force { 0.32 } else { 0.7 }, dt / 0.07);
        let low = [60.0, 120.0, 180.0].map(|f| 1.0 - (-TAU * f * dt).exp());
        let (above, below) = (
            1.0 - (-TAU * 1800.0 * dt).exp(),
            1.0 - (-TAU * 6500.0 * dt).exp(),
        );
        let seconds = out.len() as f32 * dt;
        self.held += seconds;
        self.blown += seconds;
        self.time = (self.time + seconds) % 3600.0;
        // What a hand and a breath never hold quite still.
        let t = self.time;
        let waver = 0.5 * ((1.31 * t).sin() + (2.17 * t + 1.0).sin());
        let vibrato = smooth((self.held - 0.7) / 1.4);
        let wave = (TAU * (4.6 * t) + 0.8 * waver).sin();
        let cents = 13.0 * vibrato * wave + 3.5 * waver - 45.0 * (-self.blown / 0.05).exp();
        let moving = (-self.held / 0.09).exp();
        let shake = (1.0 - 0.22 * moving) * (1.0 + 0.10 * vibrato * wave + 0.05 * waver);
        let chiff = 1.0 + 2.2 * (-self.blown / 0.09).exp() + 0.7 * moving;
        for sample in out.iter_mut() {
            self.force += swell * (blow - self.force);
            self.pitch += slide * (self.goal - self.pitch);
            self.phase += dt * (self.pitch + cents / 1200.0).exp2();
            self.phase -= self.phase.floor();
            let force = self.force * shake;
            let noise = self.hiss.next();
            let (s, c) = (TAU * self.phase).sin_cos();
            let (mut x, mut y, mut bright) = (c, s, force.max(0.0).powf(0.2));
            let step = bright;
            bright *= force.max(0.0).powf(0.8);
            let (mut tone, mut coloured) = (0.0, 0.0);
            for (h, level) in TONE.iter().enumerate() {
                tone += level * bright * y;
                if h < 3 {
                    self.air[h] += low[h] * (noise - self.air[h]);
                    coloured += [9.0, 5.2, 2.6][h] * self.air[h] * y;
                }
                (x, y) = (x * c - y * s, x * s + y * c);
                bright *= step;
            }
            self.high[0] += above * (noise - self.high[0]);
            self.high[1] += below * (noise - self.high[0] - self.high[1]);
            *sample += tone + force * chiff * (0.55 * coloured + 0.03 * self.high[1]);
        }
    }
}

pub fn smooth(x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}
