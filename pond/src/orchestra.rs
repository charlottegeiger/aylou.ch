//! Everything that sounds, and how loud. The pond decides who plays; here it is only heard.

use std::f32::consts::{FRAC_PI_2, TAU};
use std::ops::Range;

use crate::bronze::{BOWL, Bronze, GONG};
use crate::chord::Chord;
use crate::flute::Flute;
use crate::room::Room;
use crate::tuning;
use crate::water::Disc;

/// Samples made at once, as browsers ask for them.
pub const BLOCK: usize = 128;
/// The loudest sample, before the ceiling.
const LOUDEST: f32 = 0.7;

/// A block of sound, on the left and on the right.
pub type Stereo = [[f32; BLOCK]; 2];

/// What the orchestra follows for a moment.
pub struct Score<'a> {
    pub bowls: &'a [Disc],
    pub flower: &'a Disc,
    /// Hz, of the flute, and how hard it is blown, from 0 to 1
    pub note: Option<f32>,
    pub blow: f32,
    /// How each quarter of the pond flows, from 0 to 1: it sings the chord.
    pub flow: [f32; 4],
    /// Hz, the two free notes of the chord
    pub colours: [f32; 2],
}

/// A bubble that a drop leaves under water: it rises in pitch as it dies (Minnaert, 1933).
struct Bubble {
    phase: f32,
    pitch: f32,
    level: f32,
}

pub struct Orchestra {
    rate: f32,
    bowls: Vec<Bronze>,
    gong: Bronze,
    flute: Flute,
    chord: Chord,
    bubble: Bubble,
    /// Close to the ear, and across the room.
    near: Stereo,
    far: Stereo,
    room: Room,
    /// What is too low to be heard, and is removed.
    slow: [f32; 2],
    volume: f32,
    out: Stereo,
    /// Since the beginning.
    pub blows: usize,
}

impl Orchestra {
    pub fn new(bowls: usize, rate: f32) -> Self {
        let mut gong = Bronze::new(&GONG, rate);
        gong.tune(tuning::LOW, 1.0);
        Self {
            rate,
            bowls: (0..bowls).map(|_| Bronze::new(&BOWL, rate)).collect(),
            gong,
            flute: Flute::new(rate),
            chord: Chord::new(rate),
            bubble: Bubble {
                phase: 0.0,
                pitch: 0.0,
                level: 0.0,
            },
            near: [[0.0; BLOCK]; 2],
            far: [[0.0; BLOCK]; 2],
            room: Room::new(rate),
            slow: [0.0; 2],
            volume: 1.0,
            out: [[0.0; BLOCK]; 2],
            blows: 0,
        }
    }

    /// blow: 1 for a frank one. The ear hears a wide range of blows; the bowls answer with a narrower one.
    pub fn ring(&mut self, bowl: usize, pitch: f32, blow: f32) {
        self.bowls[bowl].tune(pitch, tuning::size(pitch));
        self.bowls[bowl].strike(blow.powf(0.7).min(1.4));
        self.blows += 1;
    }

    pub fn strike_gong(&mut self) {
        self.gong.strike(1.0);
    }

    /// A drop falls in the water. away: m, from the middle; the shallower, the higher.
    pub fn drip(&mut self, away: f32) {
        self.bubble = Bubble {
            phase: 0.0,
            pitch: 520.0 + 260.0 * away.min(1.0),
            level: 1.0,
        };
    }

    pub fn bowl_loudness(&self, bowl: usize) -> f32 {
        self.bowls[bowl].loudness
    }

    pub fn flute_loudness(&self) -> f32 {
        self.flute.force
    }

    /// Plays some samples of the block.
    pub fn play(&mut self, range: Range<usize>, score: &Score) {
        let mut sound = [0.0; BLOCK];
        let sound = &mut sound[..range.len()];
        let Self {
            near, far, bubble, ..
        } = self;
        for (bowl, disc) in self.bowls.iter_mut().zip(score.bowls) {
            sound.fill(0.0);
            bowl.sound(sound);
            let across = 0.76 * disc.centre[0];
            mix(near, &range, sound, across, BOWLS_NEAR);
            mix(far, &range, sound, across, BOWLS_FAR);
        }
        sound.fill(0.0);
        self.gong.sound(sound);
        mix(near, &range, sound, 0.0, GONG_NEAR);
        sound.fill(0.0);
        if let Some(note) = score.note {
            self.flute.finger(note);
        }
        self.flute.sound(score.blow, sound);
        mix(far, &range, sound, 0.6 * score.flower.centre[0], FLUTE_FAR);
        if bubble.level > 1e-4 {
            let dt = 1.0 / self.rate;
            for x in sound.iter_mut() {
                bubble.phase = (bubble.phase + dt * bubble.pitch) % 1.0;
                bubble.pitch *= 1.0 + 7.0 * dt;
                bubble.level *= 1.0 - 26.0 * dt;
                *x = bubble.level * (TAU * bubble.phase).sin();
            }
            mix(far, &range, sound, 0.0, DROP_FAR);
        }
        let [left, right] = near;
        self.chord.sound(
            score.colours,
            score.flow,
            &mut left[range.clone()],
            &mut right[range],
        );
    }

    /// Adds the room to the block, keeps the whole under a ceiling, and leaves room for the next one.
    pub fn finish(&mut self) -> &Stereo {
        let part = |near: f32, far: f32| -> Stereo {
            std::array::from_fn(|side| {
                std::array::from_fn(|i| near * self.near[side][i] + far * self.far[side][i])
            })
        };
        let (direct, sent) = (part(1.0, 0.56), part(0.35, 0.8));
        let echo = self.room.echo(sent);
        for side in 0..2 {
            for i in 0..BLOCK {
                let x = direct[side][i] + ECHO * echo[side][i];
                self.slow[side] += 0.004 * (x - self.slow[side]);
                self.out[side][i] = x - self.slow[side];
            }
        }
        self.near = [[0.0; BLOCK]; 2];
        self.far = [[0.0; BLOCK]; 2];
        self.hold();
        &self.out
    }

    /// Turns the sound down when it gets loud, at once, and up again little by little.
    fn hold(&mut self) {
        let samples = self.out.as_flattened().iter();
        let loudest = samples.fold(LOUDEST, |most, x| most.max(x.abs()));
        let (from, goal) = (self.volume, LOUDEST / loudest);
        self.volume = if goal < from {
            goal
        } else {
            from + 0.004 * (goal - from)
        };
        for side in &mut self.out {
            for (i, x) in side.iter_mut().enumerate() {
                let volume = from + (self.volume - from) * ((i + 1) as f32 / 16.0).min(1.0);
                *x = (volume * *x).tanh();
            }
        }
    }
}

/// How loud each one is, close to the ear and across the room.
const BOWLS_NEAR: f32 = 0.32;
const BOWLS_FAR: f32 = 0.12;
const GONG_NEAR: f32 = 0.07;
const FLUTE_FAR: f32 = 0.16;
const DROP_FAR: f32 = 0.14;
const ECHO: f32 = 0.76;

/// Adds a sound to a part of a bus. across: from −1 on the left to 1 on the right, at constant power.
fn mix(bus: &mut Stereo, range: &Range<usize>, sound: &[f32], across: f32, gain: f32) {
    let (right, left) = ((0.5 + 0.5 * across) * FRAC_PI_2).sin_cos();
    for (side, share) in bus.iter_mut().zip([left, right]) {
        for (out, x) in side[range.clone()].iter_mut().zip(sound) {
            *out += gain * share * x;
        }
    }
}
