//! A large, warm room: sixteen echoes that feed each other (Jot, 1991). High notes die first. The air is never still, so
//! that each path slowly breathes: without it, the room would ring at its own notes like a metal box.

use std::f32::consts::TAU;

use crate::orchestra::{BLOCK, Stereo};

const PATHS: usize = 16;
/// s, of lengths with no common measure
const LENGTHS: [f32; PATHS] = [
    0.0313, 0.0371, 0.0411, 0.0437, 0.0531, 0.0617, 0.0677, 0.0719, //
    0.0797, 0.0861, 0.0907, 0.0971, 0.1031, 0.1093, 0.1151, 0.1213,
];
/// s, for a sound to fade by 60 dB
const FADE: f32 = 5.6;
/// Hz, above which it fades faster
const WARMTH: f32 = 2600.0;
/// s, by which a path is now longer, now shorter; and Hz, how often, from the first path to the last one
const BREATH: f32 = 0.000_17;
const BREATHS: [f32; 2] = [0.5, 1.5];
/// s, of the small echoes that blur a sound before it enters, and how much of it each one holds back
const BLUR: [f32; 4] = [0.0047, 0.0113, 0.0197, 0.0311];
const HELD: f32 = 0.62;

struct Line {
    samples: Vec<f32>,
    at: usize,
}

impl Line {
    fn new(samples: f32) -> Self {
        Self {
            samples: vec![0.0; samples as usize],
            at: 0,
        }
    }

    fn oldest(&self) -> f32 {
        self.samples[self.at]
    }

    /// back: how many samples ago, in between two of them too.
    fn read(&self, back: f32) -> f32 {
        let count = self.samples.len();
        let at = (self.at + count) as f32 - back;
        let (i, f) = (at as usize, at.fract());
        let (a, b) = (self.samples[i % count], self.samples[(i + 1) % count]);
        a + f * (b - a)
    }

    fn write(&mut self, x: f32) {
        self.samples[self.at] = x;
        self.at += 1;
        if self.at == self.samples.len() {
            self.at = 0;
        }
    }
}

struct Path {
    line: Line,
    /// Samples, now, and where it is in its breath, in turns.
    length: f32,
    breath: f32,
    /// What it returns, without the highest notes.
    dull: f32,
}

pub struct Room {
    rate: f32,
    paths: [Path; PATHS],
    blur: [[Line; BLUR.len()]; 2],
}

impl Room {
    /// rate: samples per second.
    pub fn new(rate: f32) -> Self {
        let mut breath = 0.0;
        Self {
            rate,
            paths: LENGTHS.map(|seconds| {
                breath = (breath + 0.618_034) % 1.0;
                Path {
                    line: Line::new((seconds + BREATH) * rate + 3.0),
                    length: seconds * rate,
                    breath,
                    dull: 0.0,
                }
            }),
            blur: [1.0, 1.07].map(|side| BLUR.map(|seconds| Line::new(side * seconds * rate))),
        }
    }

    /// The echo of a block.
    pub fn echo(&mut self, mut sound: Stereo) -> Stereo {
        for (samples, lines) in sound.iter_mut().zip(&mut self.blur) {
            for x in samples {
                for line in lines.iter_mut() {
                    let old = line.oldest();
                    let new = *x + HELD * old;
                    line.write(new);
                    *x = old - HELD * new;
                }
            }
        }
        let warmth = 1.0 - (-TAU * WARMTH / self.rate).exp();
        let mut stretches = [0.0; PATHS];
        for (i, (path, stretch)) in self.paths.iter_mut().zip(&mut stretches).enumerate() {
            let often = BREATHS[0] + (BREATHS[1] - BREATHS[0]) * i as f32 / PATHS as f32;
            path.breath = (path.breath + often * BLOCK as f32 / self.rate) % 1.0;
            let goal = self.rate * (LENGTHS[i] + BREATH * (TAU * path.breath).sin());
            *stretch = (goal - path.length) / BLOCK as f32;
        }
        let kept = LENGTHS.map(|seconds| 10f32.powf(-3.0 * seconds / FADE));
        let mut heard = [[0.0; BLOCK]; 2];
        for k in 0..BLOCK {
            let mut sum = 0.0;
            for (i, path) in self.paths.iter_mut().enumerate() {
                path.length += stretches[i];
                path.dull += warmth * (kept[i] * path.line.read(path.length) - path.dull);
                // One path in two for each side, with alternate signs, all together as loud as a single one.
                let sign = if i % 4 < 2 { 1.0 } else { -1.0 };
                heard[i % 2][k] += sign * path.dull / (PATHS as f32 / 2.0).sqrt();
                sum += path.dull;
            }
            // Each path gives to all of them, and none of the sound is lost on the way (Householder).
            for (i, path) in self.paths.iter_mut().enumerate() {
                path.line
                    .write(sound[i % 2][k] + path.dull - sum * 2.0 / PATHS as f32);
            }
        }
        heard
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_clap_fades_by_sixty_decibels_in_the_time_said() {
        let rate = 48000.0;
        let mut room = Room::new(rate);
        let mut clap = [[0.0; BLOCK]; 2];
        (clap[0][0], clap[1][0]) = (1.0, 1.0);
        room.echo(clap);
        // Energy of a second of echo, that starts after so many.
        let mut energies = [0.0f32; 6];
        for energy in &mut energies {
            for _ in 0..rate as usize / BLOCK {
                let heard = room.echo([[0.0; BLOCK]; 2]);
                *energy += heard.as_flattened().iter().map(|x| x * x).sum::<f32>();
            }
        }
        let fall = 10.0 * (energies[1] / energies[5]).log10() / 4.0;
        assert!((fall - 60.0 / FADE).abs() < 1.5, "{fall} dB per second");
    }
}
