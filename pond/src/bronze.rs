//! What rings: a bowl or a gong is a few damped modes. A blow is a force that a soft contact spreads over a moment;
//! the harder the blow, the shorter the contact, the brighter the sound (Hertz).

use std::f32::consts::TAU;

/// One damped oscillation, as a number that turns and shrinks in the complex plane.
#[derive(Clone, Copy, Default)]
struct Mode {
    state: [f32; 2],
    turn: [f32; 2],
    gain: f32,
}

/// Frequency over the first one, level, and how long it lasts over the first one.
pub struct Partial(pub f32, pub f32, pub f32);

/// A bowl: its modes grow nearly as the square of their number. Each beats slowly with its twin.
pub const BOWL: &[Partial] = &[
    Partial(1.0, 0.62, 1.0),
    Partial(1.0021, 0.38, 0.93),
    Partial(2.76, 0.30, 0.52),
    Partial(2.768, 0.18, 0.48),
    Partial(5.21, 0.17, 0.26),
    Partial(8.18, 0.07, 0.14),
];

/// The gong of the home page.
pub const GONG: &[Partial] = &[
    Partial(0.4995, 0.27, 1.15),
    Partial(0.5006, 0.18, 1.15),
    Partial(0.9989, 0.60, 1.0),
    Partial(1.0013, 0.40, 1.0),
    Partial(1.49, 0.55, 0.85),
    Partial(1.998, 0.42, 0.77),
    Partial(2.003, 0.28, 0.77),
    Partial(2.52, 0.40, 0.65),
    Partial(3.01, 0.45, 0.58),
    Partial(3.72, 0.30, 0.49),
    Partial(4.36, 0.28, 0.43),
    Partial(5.23, 0.22, 0.37),
    Partial(6.31, 0.17, 0.31),
];

pub struct Bronze {
    partials: &'static [Partial],
    modes: Vec<Mode>,
    /// The force of the blow, smoothed twice by the contact.
    force: [f32; 2],
    softness: f32,
    /// How loud it rings, for the eye and to know when to rest.
    pub loudness: f32,
    pitch: f32,
    seconds: f32,
}

impl Bronze {
    /// rate: samples per second; seconds: how long its first mode takes to fade to a third.
    pub fn new(partials: &'static [Partial], pitch: f32, seconds: f32, rate: f32) -> Self {
        let mut bronze = Self {
            partials,
            modes: vec![Mode::default(); partials.len()],
            force: [0.0; 2],
            softness: 0.1,
            loudness: 0.0,
            pitch: 0.0,
            seconds,
        };
        bronze.tune(pitch, rate);
        bronze
    }

    /// Takes a new pitch, in Hz; what rings already goes on from where it is.
    pub fn tune(&mut self, pitch: f32, rate: f32) {
        if pitch == self.pitch {
            return;
        }
        self.pitch = pitch;
        for (mode, &Partial(ratio, level, length)) in self.modes.iter_mut().zip(self.partials) {
            let f = pitch * ratio;
            let kept = (-1.0 / (self.seconds * length * rate)).exp();
            let (s, c) = (TAU * f / rate).sin_cos();
            mode.turn = [kept * c, kept * s];
            mode.gain = if f < 0.4 * rate { level } else { 0.0 };
        }
    }

    /// blow: 1 for a frank one.
    pub fn strike(&mut self, blow: f32, rate: f32) {
        let contact = 0.00042 * (blow + 1e-4).powf(-0.2); // s
        self.softness = 1.0 - (-1.0 / (contact * rate)).exp();
        self.force[0] += blow;
        self.loudness += blow;
    }

    /// Adds its sound to a buffer.
    pub fn sound(&mut self, out: &mut [f32]) {
        if self.loudness < 1e-5 {
            return;
        }
        for sample in out.iter_mut() {
            self.force[0] -= self.softness * self.force[0];
            self.force[1] += self.softness * (self.force[0] - self.force[1]);
            let force = self.force[1] * self.softness;
            let mut sum = 0.0;
            for Mode { state, turn, gain } in &mut self.modes {
                let [x, y] = *state;
                *state = [
                    turn[0] * x - turn[1] * y + *gain * force,
                    turn[1] * x + turn[0] * y,
                ];
                sum += state[1];
            }
            *sample += sum;
        }
        self.loudness = self.force[0].abs().max(self.force[1].abs()) * self.softness
            + self
                .modes
                .iter()
                .map(|m| m.state[0].hypot(m.state[1]))
                .sum::<f32>();
    }
}
