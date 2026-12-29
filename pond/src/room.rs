//! A large, warm room: eight echoes that feed each other (Jot, 1991). High notes die first.

const PATHS: usize = 8;
/// s, of lengths with no common measure
const LENGTHS: [f32; PATHS] = [
    0.0431, 0.0523, 0.0617, 0.0709, 0.0811, 0.0907, 0.1013, 0.1129,
];
/// s, for a sound to fade by 60 dB
const FADE: f32 = 5.6;
/// Hz, above which it fades faster
const WARMTH: f32 = 2600.0;
/// s, of the small echoes that blur a sound before it enters
const BLUR: [f32; 4] = [0.0047, 0.0113, 0.0197, 0.0311];

struct Line {
    samples: Vec<f32>,
    at: usize,
}

impl Line {
    fn new(seconds: f32, rate: f32) -> Self {
        Self {
            samples: vec![0.0; (seconds * rate) as usize],
            at: 0,
        }
    }

    fn read(&self) -> f32 {
        self.samples[self.at]
    }

    fn write(&mut self, x: f32) {
        self.samples[self.at] = x;
        self.at = (self.at + 1) % self.samples.len();
    }
}

pub struct Room {
    paths: [Line; PATHS],
    kept: [f32; PATHS],
    dull: [f32; PATHS],
    warmth: f32,
    blur: [[Line; 4]; 2],
}

impl Room {
    pub fn new(rate: f32) -> Self {
        Self {
            paths: LENGTHS.map(|l| Line::new(l, rate)),
            kept: LENGTHS.map(|l| 10f32.powf(-3.0 * l / FADE)),
            dull: [0.0; PATHS],
            warmth: 1.0 - (-std::f32::consts::TAU * WARMTH / rate).exp(),
            blur: [1.0, 1.07].map(|side| BLUR.map(|l| Line::new(side * l, rate))),
        }
    }

    /// The echo of a sample, on each side.
    pub fn echo(&mut self, input: [f32; 2]) -> [f32; 2] {
        let mut entering = input;
        for (x, lines) in entering.iter_mut().zip(&mut self.blur) {
            for line in lines {
                let old = line.read();
                let new = *x + 0.62 * old;
                line.write(new);
                *x = old - 0.62 * new;
            }
        }
        let mut heard = [0.0; PATHS];
        for ((heard, line), (dull, kept)) in heard
            .iter_mut()
            .zip(&self.paths)
            .zip(self.dull.iter_mut().zip(self.kept))
        {
            *dull += self.warmth * (line.read() - *dull);
            *heard = kept * *dull;
        }
        let shared = heard.iter().sum::<f32>() * 2.0 / PATHS as f32;
        for (i, line) in self.paths.iter_mut().enumerate() {
            line.write(entering[i % 2] + heard[i] - shared);
        }
        let side =
            |first: usize| heard[first] - heard[first + 2] + heard[first + 4] - heard[first + 6];
        [side(0), side(1)]
    }
}
