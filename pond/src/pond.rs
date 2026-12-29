//! The world: the water, what floats on it, and who plays when.

use crate::floating::{Blow, Floating};
use crate::flower::Flower;
use crate::orchestra::{BLOCK, Orchestra, Score};
use crate::tuning;
use crate::water::{Vector, Water};

/// Moves of what floats, per second, and how many of them for one step of the water.
const MOVES: f32 = 240.0;
const EVERY: usize = 8;
/// The fewest and the most bowls; the flower comes after them.
const FEWEST: usize = 4;
const BOWLS: usize = 16;
const FLOWER: usize = BOWLS;
pub const FLOATING: usize = BOWLS + 1;
/// m
const FLOWER_SIZE: f32 = 0.085;
/// m/s, the change of speed of a frank blow
const FRANK: f32 = 0.09;
/// m/s, that a drop gives to what floats close to it
const WAVE: f32 = 0.1;
/// m, and m/s: the reach of a hand, and the fastest it may move the water
const HAND: f32 = 0.16;
const FASTEST: f32 = 0.9;
/// Numbers for each thing that floats, for the picture: x, y, radius, angle, loudness.
const SEEN: usize = 5;

/// What one may change, from 0 to 1.
#[derive(Clone, Copy)]
pub struct Settings {
    /// How hard the springs push the water.
    pub current: f32,
    /// How many bowls.
    pub bowls: f32,
    /// From wide and low to small and clear.
    pub voice: f32,
    /// From dawn to night: the scale.
    pub light: f32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            current: 0.45,
            bowls: 0.5,
            voice: 0.35,
            light: 0.62,
        }
    }
}

struct Hand {
    at: Vector,
    velocity: Vector,
    /// Steps of the water it still moves.
    left: usize,
}

pub struct Pond {
    rate: f32,
    settings: Settings,
    water: Water,
    floating: Floating,
    flower: Flower,
    hand: Hand,
    orchestra: Orchestra,
    /// Samples before the next move, and moves since the beginning.
    wait: f32,
    moves: usize,
    begun: bool,
    /// How hard the flower blows, and how each quarter of the pond flows: 0 still, 1 fast.
    blow: f32,
    flow: [f32; 4],
    seen: [[f32; SEEN]; FLOATING],
}

impl Pond {
    /// rate: samples per second.
    pub fn new(rate: f32) -> Self {
        let mut pond = Self {
            rate,
            settings: Settings::default(),
            water: Water::new(EVERY as f32 / MOVES),
            floating: Floating::new(Vec::new()),
            flower: Flower::new(),
            hand: Hand {
                at: [0.0; 2],
                velocity: [0.0; 2],
                left: 0,
            },
            orchestra: Orchestra::new(BOWLS, rate),
            wait: 0.0,
            moves: 0,
            begun: false,
            blow: 0.0,
            flow: [0.0; 4],
            seen: [[0.0; SEEN]; FLOATING],
        };
        pond.set(pond.settings);
        pond
    }

    /// Before the first sample, everything takes its size and its place at once; later, it grows or shrinks.
    pub fn set(&mut self, settings: Settings) {
        self.settings = settings;
        let count = FEWEST + (settings.bowls * (BOWLS - FEWEST) as f32).round() as usize;
        let mut sizes = vec![0.0; FLOATING];
        for (i, size) in sizes.iter_mut().enumerate().take(count) {
            *size = tuning::radius(self.pitch(i));
        }
        sizes[FLOWER] = FLOWER_SIZE;
        if self.begun {
            self.floating.sizes = sizes;
        } else {
            self.floating = Floating::new(sizes);
        }
    }

    /// Hz
    fn pitch(&self, bowl: usize) -> f32 {
        tuning::pitch(bowl, self.settings.voice, self.settings.light)
    }

    pub fn strike_gong(&mut self) {
        self.orchestra.strike_gong();
    }

    /// A finger touches the pond: a bowl rings, the flower opens or closes, a drop falls. All around, things drift away.
    pub fn touch(&mut self, point: Vector) {
        match self.floating.under(point) {
            Some(FLOWER) => self.flower.open = !self.flower.open,
            Some(bowl) => self.orchestra.ring(bowl, self.pitch(bowl), 1.0),
            None => self.orchestra.drip(point[0].hypot(point[1])),
        }
        self.floating.push_from(point, WAVE);
    }

    /// The finger moves over the water, in m and m/s.
    pub fn stir(&mut self, at: Vector, velocity: Vector) {
        let slower = (FASTEST / velocity[0].hypot(velocity[1]).max(FASTEST)).min(1.0);
        self.hand = Hand {
            at,
            velocity: velocity.map(|v| slower * v),
            left: 3,
        };
    }

    fn advance(&mut self) {
        if self.moves.is_multiple_of(EVERY) {
            if self.hand.left > 0 {
                self.hand.left -= 1;
                self.water.stir(self.hand.at, self.hand.velocity, HAND);
            }
            self.floating.follow(&mut self.water);
            self.water
                .advance(0.035 * 2.6f32.powf(self.settings.current));
            self.flow = self.water.agitation().map(|a| a / (a + 0.0025));
            self.blow = self
                .flower
                .advance(EVERY as f32 / MOVES, FLOWER, &self.floating);
        }
        self.moves += 1;
        let (settings, orchestra) = (self.settings, &mut self.orchestra);
        self.floating.advance(1.0 / MOVES, |Blow { who, speed }| {
            if who != FLOWER {
                let pitch = tuning::pitch(who, settings.voice, settings.light);
                orchestra.ring(who, pitch, speed / FRANK);
            }
        });
    }

    /// Makes the next samples, on each side.
    pub fn render(&mut self) -> &[[f32; BLOCK]; 2] {
        self.begun = true;
        let mut from = 0;
        while from < BLOCK {
            if self.wait < 1.0 {
                self.advance();
                self.wait += self.rate / MOVES;
            }
            let count = (self.wait as usize).min(BLOCK - from);
            self.wait -= count as f32;
            let score = Score {
                bowls: &self.floating.discs[..BOWLS],
                flower: &self.floating.discs[FLOWER],
                note: self.flower.facing.map(|bowl| self.pitch(bowl)),
                blow: self.blow,
                flow: self.flow,
                colours: tuning::colours(self.settings.light),
            };
            self.orchestra.play(from..from + count, &score);
            from += count;
        }
        self.orchestra.finish()
    }

    /// Blows since the beginning.
    pub fn blows(&self) -> usize {
        self.orchestra.blows
    }

    pub fn bloom(&self) -> f32 {
        self.flower.bloom
    }

    pub fn water(&self) -> (&[f32], &[f32]) {
        self.water.velocity()
    }

    /// What the picture needs of each thing that floats; see SEEN.
    pub fn look(&mut self) -> &[[f32; SEEN]] {
        for (i, seen) in self.seen.iter_mut().enumerate() {
            let disc = &self.floating.discs[i];
            let loudness = if i == FLOWER {
                self.orchestra.flute_loudness()
            } else {
                self.orchestra.bowl_loudness(i)
            };
            *seen = [
                disc.centre[0],
                disc.centre[1],
                disc.radius,
                self.floating.angles[i],
                loudness,
            ];
        }
        &self.seen
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48000.0;

    fn listen(first: Vector, seconds: f32, settings: Settings) -> (Pond, Vec<f32>) {
        let mut pond = Pond::new(RATE);
        pond.set(settings);
        pond.touch(first);
        let mut sound = Vec::new();
        for _ in 0..(seconds * RATE) as usize / BLOCK {
            sound.extend_from_slice(&pond.render()[0]);
        }
        (pond, sound)
    }

    #[test]
    fn the_same_drop_gives_the_same_music_and_a_hair_away_another() {
        let lively = Settings {
            current: 0.7,
            ..Settings::default()
        };
        let sounds = [0.02, 0.02, 0.0201].map(|x| listen([x, 0.01], 60.0, lively).1);
        let [one, same, other] = &sounds;
        assert!(one == same);
        let gap = |from: usize, to: usize| {
            let (a, b) = (&one[from..to], &other[from..to]);
            let difference = a.iter().zip(b).map(|(x, y)| (x - y).powi(2)).sum::<f32>();
            difference / a.iter().map(|x| x * x).sum::<f32>()
        };
        let second = RATE as usize;
        let (early, late) = (gap(0, 2 * second), gap(50 * second, 60 * second));
        assert!(early < 0.01 && late > 0.1, "{early} then {late}");
    }

    #[test]
    fn every_corner_of_the_settings_stays_calm() {
        for corner in 0..16 {
            let side = |bit: usize| (corner >> bit & 1) as f32;
            let settings = Settings {
                current: side(0),
                bowls: side(1),
                voice: side(2),
                light: side(3),
            };
            let (pond, sound) = listen([0.3, 0.2], 40.0, settings);
            assert!(sound.iter().all(|x| x.abs() < 0.98), "corner {corner}");
            for disc in &pond.floating.discs {
                let reach = disc.centre[0].hypot(disc.centre[1]) + disc.radius;
                assert!(reach < 1.01, "corner {corner}: {reach}");
            }
        }
    }

    #[test]
    fn what_one_sees_before_the_first_drop_is_what_begins() {
        let (few, many) = (
            Settings::default(),
            Settings {
                bowls: 1.0,
                voice: 0.0,
                ..Settings::default()
            },
        );
        let (mut hesitant, mut sure) = (Pond::new(RATE), Pond::new(RATE));
        for settings in [few, many, few, many] {
            hesitant.set(settings);
        }
        sure.set(many);
        assert!(hesitant.look() == sure.look());
        let seen = sure.look();
        for (i, a) in seen.iter().enumerate() {
            for b in &seen[..i] {
                let gap = (a[0] - b[0]).hypot(a[1] - b[1]) - a[2] - b[2];
                assert!(gap > -1e-3, "{gap}");
            }
        }
    }
}
