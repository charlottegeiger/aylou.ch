//! What rings: a bowl or a gong is a few damped modes. A blow is a force that a soft contact spreads over a moment; the
//! harder the blow, the shorter the contact, the brighter the sound (Hertz, 1882). Every time grows with the size.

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

/// What something of bronze is, whatever its size.
pub struct Shape {
    partials: &'static [Partial],
    /// s, for the first mode to fade to a third
    ring: f32,
    /// s, that a frank blow lasts
    contact: f32,
}

/// A bowl: its modes grow nearly as the square of their number. Each beats slowly with its twin.
pub const BOWL: Shape = Shape {
    partials: &[
        Partial(1.0, 0.62, 1.0),
        Partial(1.0021, 0.38, 0.93),
        Partial(2.76, 0.30, 0.52),
        Partial(2.768, 0.18, 0.48),
        Partial(5.21, 0.17, 0.26),
        Partial(8.18, 0.07, 0.14),
    ],
    ring: 5.2,
    contact: 0.000_28,
};

/// The gong of the home page.
pub const GONG: Shape = Shape {
    partials: &[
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
    ],
    ring: 6.5,
    contact: 0.000_15,
};

pub struct Bronze {
    shape: &'static Shape,
    rate: f32,
    modes: Vec<Mode>,
    /// Hz, and size over one of its kind tuned to D3
    pitch: f32,
    size: f32,
    /// The force of the blow, smoothed twice by the contact.
    force: [f32; 2],
    softness: f32,
    /// How loud it rings, for the eye and to know when to rest.
    pub loudness: f32,
}

impl Bronze {
    /// rate: samples per second.
    pub fn new(shape: &'static Shape, rate: f32) -> Self {
        Self {
            shape,
            rate,
            modes: vec![Mode::default(); shape.partials.len()],
            pitch: 0.0,
            size: 1.0,
            force: [0.0; 2],
            softness: 1.0,
            loudness: 0.0,
        }
    }

    /// Takes a new pitch, in Hz, and a new size; what rings already goes on from where it is.
    pub fn tune(&mut self, pitch: f32, size: f32) {
        if (pitch, size) == (self.pitch, self.size) {
            return;
        }
        (self.pitch, self.size) = (pitch, size);
        for (mode, &Partial(ratio, level, length)) in self.modes.iter_mut().zip(self.shape.partials)
        {
            let f = pitch * ratio;
            let kept = (-1.0 / (self.shape.ring * size * length * self.rate)).exp();
            let (s, c) = (TAU * f / self.rate).sin_cos();
            mode.turn = [kept * c, kept * s];
            mode.gain = if f < 0.4 * self.rate { level } else { 0.0 };
        }
    }

    /// blow: 1 for a frank one.
    pub fn strike(&mut self, blow: f32) {
        let contact = self.shape.contact * self.size * blow.powf(-0.2);
        self.softness = 1.0 - (-1.0 / (contact * self.rate)).exp();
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
