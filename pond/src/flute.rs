//! The flute, after music/flute.py: a few harmonics, air that the tube colours around them, a vibrato that opens on
//! held notes. The flower blows it.

use std::f32::consts::{SQRT_2, TAU};

/// Levels of the harmonics.
const TONE: [f32; 6] = [1.0, 0.34, 0.24, 0.12, 0.09, 0.03];
/// Levels of the air around the first ones; how far from each it spreads, in Hz times its number; and how loud it all is.
const AIR: [f32; 3] = [1.6, 1.3, 0.8];
const SPREAD: f32 = 60.0;
const BREATH: f32 = 0.55;
/// Hz, between which the rest of the air hisses, and how loud
const HISS: [f32; 2] = [1800.0, 6500.0];
const HISSES: f32 = 0.025;
/// s, for a breath to swell, to fade, and for a finger to slide
const SWELL: f32 = 0.32;
const FADE: f32 = 0.7;
const SLIDE: f32 = 0.07;
/// Hz, and cents
const VIBRATO: f32 = 4.6;
const DEPTH: f32 = 13.0;
/// Hz, of what a hand and a breath never hold quite still
const WAVERS: [f32; 2] = [0.21, 0.35];

/// Numbers that sound like noise, of variance one (xorshift, Marsaglia 2003): always the same ones.
struct Noise(u32);

impl Noise {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        3f32.sqrt() * (self.0 as f32 / (1u32 << 31) as f32 - 1.0)
    }
}

pub struct Flute {
    rate: f32,
    noise: Noise,
    /// log2 of Hz: where the pitch is, and where it slides to
    pitch: f32,
    goal: f32,
    /// Turns.
    phase: f32,
    /// How hard one blows, from 0 to 1.
    pub force: f32,
    /// What the hand and the breath add to it.
    shake: f32,
    /// s, since the note and since the breath
    held: f32,
    blown: f32,
    /// Turns, of the vibrato and of the two wavers.
    turns: [f32; 3],
    /// The air around each harmonic, smoothed twice, and the hiss.
    air: [[f32; 2]; AIR.len()],
    hiss: [f32; 2],
}

impl Flute {
    pub fn new(rate: f32) -> Self {
        Self {
            rate,
            noise: Noise(0x9E37_79B9),
            pitch: 8.0,
            goal: 8.0,
            phase: 0.0,
            force: 0.0,
            shake: 1.0,
            held: 0.0,
            blown: 0.0,
            turns: [0.0, 0.0, 0.16],
            air: [[0.0; 2]; AIR.len()],
            hiss: [0.0; 2],
        }
    }

    /// pitch: Hz, brought into its range by octaves. A flute at rest takes the note at once; one that sings slides to it.
    pub fn finger(&mut self, pitch: f32) {
        let mut goal = pitch.log2();
        while goal < 290f32.log2() {
            goal += 1.0;
        }
        while goal > 890f32.log2() {
            goal -= 1.0;
        }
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
        let blend = |hz: f32| 1.0 - (-TAU * hz * dt).exp();
        let swell = dt / if blow > self.force { SWELL } else { FADE };
        let slide = dt / SLIDE;
        // Two of these in a row let through as much noise as the filters of music/flute.py, which are sharper.
        let spread = [1.0, 2.0, 3.0].map(|h| blend(SQRT_2 * SPREAD * h));
        let [above, below] = HISS.map(blend);

        let seconds = out.len() as f32 * dt;
        self.held += seconds;
        self.blown += seconds;
        for (turn, hz) in self.turns.iter_mut().zip([VIBRATO, WAVERS[0], WAVERS[1]]) {
            *turn = (*turn + hz * seconds) % 1.0;
        }
        let [wave, a, b] = self.turns.map(|turn| TAU * turn);
        let waver = 0.5 * (a.sin() + b.sin());
        let vibrato = smooth((self.held - 0.7) / 1.4);
        let wave = (wave + 0.8 * waver).sin();
        let cents = DEPTH * vibrato * wave + 3.5 * waver - 45.0 * (-self.blown / 0.05).exp();
        // The breath gives a little when the fingers move.
        let moving = (-self.held / 0.09).exp();
        let shake = (1.0 - 0.22 * moving) * (1.0 + 0.10 * vibrato * wave + 0.05 * waver);
        let shaking = (shake - self.shake) / out.len() as f32;
        let chiff = 1.0 + 2.2 * (-self.blown / 0.09).exp() + 0.7 * moving;

        for sample in out.iter_mut() {
            self.force += swell * (blow - self.force);
            self.shake += shaking;
            self.pitch += slide * (self.goal - self.pitch);
            self.phase += dt * (self.pitch + cents / 1200.0).exp2();
            self.phase -= self.phase.floor();
            let force = self.force * self.shake;
            let noise = self.noise.next();

            // Harmonic after harmonic, by turning. A stronger breath is also a brighter one.
            let (s, c) = (TAU * self.phase).sin_cos();
            let (mut x, mut y) = (c, s);
            let brighter = force.powf(0.2);
            let mut bright = force;
            let (mut tone, mut air) = (0.0, 0.0);
            for (h, level) in TONE.iter().enumerate() {
                tone += level * bright * y;
                if let Some([first, second]) = self.air.get_mut(h) {
                    *first += spread[h] * (noise - *first);
                    *second += spread[h] * (*first - *second);
                    air += AIR[h] * *second * y;
                }
                (x, y) = (x * c - y * s, x * s + y * c);
                bright *= brighter;
            }
            let [lows, hiss] = &mut self.hiss;
            *lows += above * (noise - *lows);
            *hiss += below * (noise - *lows - *hiss);
            *sample += tone + force * chiff * (BREATH * air + HISSES * *hiss);
        }
    }
}

pub fn smooth(x: f32) -> f32 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}
