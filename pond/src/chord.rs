//! The still chord under the bowls: D and A, and two notes of the hour. The water sings it: each quarter of the pond
//! holds some of the voices, and the faster it flows, the louder and the brighter they are.

use std::f32::consts::TAU;

const POINTS: usize = 2048;
/// Of one voice among eighteen.
const LEVEL: f32 = 0.032;
/// Hz, D2
const ROOT: f32 = 73.42;

struct Voice {
    phase: f32,
    /// log2 of Hz
    pitch: f32,
    level: f32,
    quarter: usize,
    pan: f32,
}

pub struct Chord {
    rate: f32,
    voices: Vec<Voice>,
    /// One turn of a dull and of a bright voice.
    dull: Vec<f32>,
    bright: Vec<f32>,
    /// How each quarter flows, smoothed: 0 still, 1 fast.
    flow: [f32; 4],
}

impl Chord {
    pub fn new(rate: f32) -> Self {
        let turn = |slope: f32| {
            let mut t: Vec<f32> = (0..=POINTS)
                .map(|i| {
                    let x = TAU * i as f32 / POINTS as f32;
                    (1..9)
                        .map(|h| {
                            (h as f32).powf(slope) * (h as f32 * x + 1.7 * (h * h) as f32).sin()
                        })
                        .sum()
                })
                .collect();
            t[POINTS] = t[0];
            t
        };
        let mut voices = Vec::new();
        for (note, level) in [
            (0.0, 0.9),
            (0.585, 0.8),
            (1.0, 0.8),
            (1.585, 0.35),
            (1.0, 0.5),
            (1.0, 0.45),
        ] {
            for side in [-1.0, 0.0, 1.0f32] {
                let k = voices.len() as f32;
                voices.push(Voice {
                    phase: (0.618 * k).fract(),
                    pitch: ROOT.log2() + note + (5.0 * side + (2.4 * k).sin()) / 1200.0,
                    level,
                    quarter: voices.len() % 4,
                    pan: 0.5 + 0.4 * side,
                });
            }
        }
        Self {
            rate,
            voices,
            dull: turn(-2.4),
            bright: turn(-1.4),
            flow: [0.0; 4],
        }
    }

    /// Adds its sound. colours: Hz, its two free notes; flow: of each quarter, from 0 to 1.
    pub fn sound(
        &mut self,
        colours: [f32; 2],
        flow: [f32; 4],
        left: &mut [f32],
        right: &mut [f32],
    ) {
        let seconds = left.len() as f32 / self.rate;
        for (smoothed, flow) in self.flow.iter_mut().zip(flow) {
            *smoothed += (1.0 - (-seconds / 3.0).exp()) * (flow - *smoothed);
        }
        for (k, voice) in self.voices.iter_mut().enumerate() {
            if k >= 12 {
                let goal = colours[k / 3 - 4].log2() + (5.0 * (k as f32 % 3.0 - 1.0)) / 1200.0;
                voice.pitch += (1.0 - (-seconds / 1.5).exp()) * (goal - voice.pitch);
            }
            let flow = self.flow[voice.quarter];
            let step = voice.pitch.exp2() / self.rate;
            let level = LEVEL * voice.level * flow;
            let (l, r) = (level * (1.0 - voice.pan), level * voice.pan);
            for (left, right) in left.iter_mut().zip(right.iter_mut()) {
                voice.phase += step;
                voice.phase -= voice.phase.floor();
                let at = voice.phase * POINTS as f32;
                let (i, f) = (at as usize, at.fract());
                let read = |turn: &[f32]| turn[i] + f * (turn[i + 1] - turn[i]);
                let dull = read(&self.dull);
                let x = dull + flow * (read(&self.bright) - dull);
                *left += l * x;
                *right += r * x;
            }
        }
    }
}
