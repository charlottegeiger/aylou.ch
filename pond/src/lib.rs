//! Bowls drift on a pond and ring when they touch. Few laws, and no chance: the water flows, what floats follows it and
//! pushes it back, what meets bounces, and every blow rings. Where and when the first drop falls decides the rest.
//!
//! The clock is the sound card: the browser asks for samples (`render`), and the world advances as they are made.
//! `static/bassin/` draws it. For the ear alone: cargo run --release -p pond --example record -- pond.wav

mod bronze;
mod chord;
mod floating;
mod flute;
mod room;
mod tuning;
mod water;

use bronze::{BOWL, Bronze, GONG};
use chord::Chord;
use floating::{Blow, Floating};
use flute::{Flute, smooth};
use room::Room;
use water::{CELLS, Vector, Water};

/// Moves of what floats, per second, and how many of them for one step of the water.
const MOVES: f32 = 240.0;
const EVERY: usize = 8;
/// The most bowls there can be; the flower comes after them.
pub const BOWLS: usize = 16;
const FLOWER: usize = BOWLS;
/// m/s, the change of speed of a frank blow
const FRANK: f32 = 0.09;
/// m
const FLOWER_SIZE: f32 = 0.085;
/// Samples made at once, as browsers ask for them.
pub const BLOCK: usize = 128;
/// The loudest sample, before the ceiling.
const LOUDEST: f32 = 0.7;
/// Numbers for each thing that floats, for the picture: x, y, radius, angle, loudness.
const SEEN: usize = 5;

/// What one may change, from 0 to 1. See tuning.rs for the last two.
#[derive(Clone, Copy)]
pub struct Settings {
    /// How hard the springs push the water.
    pub current: f32,
    /// How many bowls.
    pub bowls: f32,
    /// From wide and low to small and clear.
    pub voice: f32,
    /// From dawn to night.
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

/// A bubble that a drop leaves under water: it rises in pitch as it dies (Minnaert, 1933).
struct Bubble {
    phase: f32,
    pitch: f32,
    level: f32,
}

pub struct Pond {
    rate: f32,
    settings: Settings,
    water: Water,
    floating: Floating,
    hand: Hand,
    /// Samples before the next move, and moves before the next step of the water.
    wait: f32,
    moves: usize,
    bowls: Vec<Bronze>,
    gong: Bronze,
    flute: Flute,
    /// Whether the flower is open, and what it does with the flute.
    pub open: bool,
    singing: Option<usize>,
    breath: f32,
    exhales: bool,
    blow: f32,
    chord: Chord,
    /// How each quarter of the pond flows: 0 still, 1 fast.
    flow: [f32; 4],
    room: Room,
    bubble: Bubble,
    /// Removes what is too low to be heard.
    still: [f32; 2],
    volume: f32,
    left: [f32; BLOCK],
    right: [f32; BLOCK],
    seen: [[f32; SEEN]; BOWLS + 1],
    /// Speeds of the blows since the last look, in m/s.
    pub blows: Vec<f32>,
}

impl Pond {
    pub fn new(rate: f32) -> Self {
        let mut pond = Self {
            rate,
            settings: Settings::default(),
            water: Water::new(EVERY as f32 / MOVES),
            floating: Floating::new(BOWLS + 1),
            hand: Hand {
                at: [0.0; 2],
                velocity: [0.0; 2],
                left: 0,
            },
            wait: 0.0,
            moves: 0,
            bowls: (0..BOWLS)
                .map(|_| Bronze::new(BOWL, 440.0, 2.6, rate))
                .collect(),
            gong: Bronze::new(GONG, 146.83, 6.5, rate),
            flute: Flute::new(rate),
            open: true,
            singing: None,
            breath: 1.0,
            exhales: true,
            blow: 0.0,
            chord: Chord::new(rate),
            flow: [0.0; 4],
            room: Room::new(rate),
            bubble: Bubble {
                phase: 0.0,
                pitch: 0.0,
                level: 0.0,
            },
            still: [0.0; 2],
            volume: 1.0,
            left: [0.0; BLOCK],
            right: [0.0; BLOCK],
            seen: [[0.0; SEEN]; BOWLS + 1],
            blows: Vec::new(),
        };
        pond.floating.sizes[FLOWER] = FLOWER_SIZE;
        pond.set(pond.settings);
        pond.floating.settle();
        // Side by side, they take their places before anything is heard.
        for _ in 0..480 {
            pond.floating.advance(1.0 / MOVES, |_| ());
        }
        pond
    }

    pub fn set(&mut self, settings: Settings) {
        self.settings = settings;
        let count = 4 + (settings.bowls * (BOWLS - 4) as f32).round() as usize;
        for i in 0..BOWLS {
            self.floating.sizes[i] = if i < count {
                tuning::radius(self.pitch(i))
            } else {
                0.0
            };
        }
    }

    /// Hz
    fn pitch(&self, bowl: usize) -> f32 {
        tuning::pitch(tuning::step(bowl, self.settings.voice), self.settings.light)
    }

    pub fn strike_gong(&mut self) {
        self.gong.strike(1.0, self.rate);
    }

    /// A finger touches the pond: a bowl rings, the flower opens or closes, and water ripples.
    pub fn touch(&mut self, point: Vector) {
        match self.floating.under(point) {
            Some(FLOWER) => self.open = !self.open,
            Some(bowl) => self.ring(Blow {
                who: bowl,
                speed: FRANK,
            }),
            None => {
                let size = point[0].hypot(point[1]).min(1.0);
                self.bubble = Bubble {
                    phase: 0.0,
                    pitch: 520.0 + 260.0 * size,
                    level: 1.0,
                };
            }
        }
        self.floating.push_from(point, 0.10);
    }

    /// The finger moves over the water, in m and m/s.
    pub fn stir(&mut self, at: Vector, velocity: Vector) {
        let fast = velocity[0].hypot(velocity[1]).max(1e-6);
        self.hand = Hand {
            at,
            velocity: velocity.map(|v| v * (0.9 / fast).min(1.0)),
            left: 3,
        };
    }

    fn ring(&mut self, Blow { who, speed }: Blow) {
        if who == FLOWER {
            return;
        }
        // Under a hundredth of a frank blow, a touch makes no sound.
        let blow = speed / FRANK;
        if blow > 0.01 {
            let pitch = self.pitch(who);
            self.bowls[who].tune(pitch, self.rate);
            self.bowls[who].strike(blow.powf(0.7).min(1.4), self.rate);
            self.blows.push(speed);
        }
    }

    fn advance(&mut self) {
        if self.moves.is_multiple_of(EVERY) {
            if self.hand.left > 0 {
                self.hand.left -= 1;
                self.water.stir(self.hand.at, self.hand.velocity, 0.16);
            }
            self.floating.follow(&mut self.water);
            self.water
                .advance(0.035 * 2.6f32.powf(self.settings.current));
            self.flow = self.water.agitation().map(|a| a / (a + 0.0025));
            self.play_flute(EVERY as f32 / MOVES);
        }
        self.moves += 1;
        let mut blows = Vec::new();
        self.floating.advance(1.0 / MOVES, |blow| blows.push(blow));
        for blow in blows {
            self.ring(blow);
        }
    }

    /// The flower turns with the water and sings the note of the bowl it faces, louder when it is close, as long as
    /// it has air; then it breathes in.
    fn play_flute(&mut self, dt: f32) {
        let flower = &self.floating.discs[FLOWER];
        let (s, c) = self.floating.angles[FLOWER].sin_cos();
        let towards = |i: usize| {
            let at = self.floating.discs[i].centre;
            let [x, y] = [at[0] - flower.centre[0], at[1] - flower.centre[1]];
            (x.hypot(y), (c * y - s * x).atan2(c * x + s * y).abs())
        };
        // Of two bowls in the same direction, it sees the closer one.
        let aside = |i: usize| {
            let (distance, angle) = towards(i);
            angle + 0.6 * distance
        };
        let there = (0..BOWLS).filter(|&i| self.floating.is_there(i));
        let faced = there.min_by(|&a, &b| aside(a).total_cmp(&aside(b)));
        let changes = match (self.singing, faced) {
            (Some(now), Some(next)) => {
                !self.floating.is_there(now) || aside(next) < aside(now) - 0.12
            }
            _ => true,
        };
        if changes {
            self.singing = faced;
        }
        let close = self
            .singing
            .map_or(0.0, |i| 0.35 + 0.65 * smooth(1.6 - 1.4 * towards(i).0));
        if let Some(bowl) = self.singing {
            // In the middle of its range, wherever the bowl is.
            let mut pitch = self.pitch(bowl);
            while pitch < 290.0 {
                pitch *= 2.0;
            }
            while pitch > 890.0 {
                pitch /= 2.0;
            }
            self.flute.finger(pitch);
        }
        // The louder it sings, the sooner it runs out.
        self.breath += dt * if self.exhales { -0.17 * close } else { 0.13 };
        if self.breath < 0.0 || self.breath > 1.0 {
            self.exhales = !self.exhales;
            self.breath = self.breath.clamp(0.0, 1.0);
        }
        self.blow = if self.open && self.exhales {
            close * smooth(4.0 * self.breath)
        } else {
            0.0
        };
    }

    /// Makes the next samples.
    pub fn render(&mut self) -> (&[f32; BLOCK], &[f32; BLOCK]) {
        let (mut dry, mut far) = ([[0.0; BLOCK]; 2], [[0.0; BLOCK]; 2]);
        let mut from = 0;
        while from < BLOCK {
            if self.wait < 1.0 {
                self.advance();
                self.wait += self.rate / MOVES;
            }
            let count = (self.wait as usize).min(BLOCK - from);
            self.wait -= count as f32;
            self.mix(&mut dry, &mut far, from..from + count);
            from += count;
        }
        for i in 0..BLOCK {
            let echo = self
                .room
                .echo([0, 1].map(|s| 0.35 * dry[s][i] + 0.8 * far[s][i]));
            for (s, out) in [&mut self.left, &mut self.right].into_iter().enumerate() {
                let x = 1.0 * dry[s][i] + 0.56 * far[s][i] + 0.38 * echo[s];
                self.still[s] += 0.004 * (x - self.still[s]);
                out[i] = x - self.still[s];
            }
        }
        self.hold();
        (&self.left, &self.right)
    }

    /// Turns the sound down when it gets loud, at once, and up again little by little.
    fn hold(&mut self) {
        let loudest = self
            .left
            .iter()
            .chain(&self.right)
            .fold(0.0, |m: f32, x| m.max(x.abs()));
        let goal = (LOUDEST / loudest.max(LOUDEST)).min(1.0);
        let from = self.volume;
        self.volume = if goal < from {
            goal
        } else {
            from + 0.004 * (goal - from)
        };
        for i in 0..BLOCK {
            let volume = from + (self.volume - from) * ((i + 1) as f32 / 16.0).min(1.0);
            self.left[i] = (volume * self.left[i]).tanh();
            self.right[i] = (volume * self.right[i]).tanh();
        }
    }

    /// Everything that sounds. dry: close to the ear; far: across the room.
    fn mix(
        &mut self,
        dry: &mut [[f32; BLOCK]; 2],
        far: &mut [[f32; BLOCK]; 2],
        range: std::ops::Range<usize>,
    ) {
        let mut sound = [0.0; BLOCK];
        let count = range.len();
        for (bowl, disc) in self.bowls.iter_mut().zip(&self.floating.discs) {
            sound[..count].fill(0.0);
            bowl.sound(&mut sound[..count]);
            // One hears each bowl where it is, and low ones as loud as the others.
            let angle = (0.5 + 0.38 * disc.centre[0]) * std::f32::consts::FRAC_PI_2;
            let (r, l) = angle.sin_cos();
            for (k, x) in range.clone().zip(sound) {
                dry[0][k] += 0.50 * l * x;
                dry[1][k] += 0.50 * r * x;
                far[0][k] += 0.17 * l * x;
                far[1][k] += 0.17 * r * x;
            }
        }
        sound[..count].fill(0.0);
        self.gong.sound(&mut sound[..count]);
        for (k, x) in range.clone().zip(sound) {
            dry[0][k] += 0.07 * x;
            dry[1][k] += 0.07 * x;
        }
        sound[..count].fill(0.0);
        self.flute.sound(self.blow, &mut sound[..count]);
        let angle =
            (0.5 + 0.3 * self.floating.discs[FLOWER].centre[0]) * std::f32::consts::FRAC_PI_2;
        let (r, l) = angle.sin_cos();
        for (k, x) in range.clone().zip(sound) {
            far[0][k] += 0.18 * l * x;
            far[1][k] += 0.18 * r * x;
        }
        if self.bubble.level > 1e-4 {
            for k in range.clone() {
                let dt = 1.0 / self.rate;
                self.bubble.phase = (self.bubble.phase + dt * self.bubble.pitch) % 1.0;
                self.bubble.pitch *= 1.0 + 7.0 * dt;
                self.bubble.level *= 1.0 - 26.0 * dt;
                let x =
                    0.10 * self.bubble.level * (std::f32::consts::TAU * self.bubble.phase).sin();
                far[0][k] += x;
                far[1][k] += x;
            }
        }
        let [left, right] = dry;
        let colours = tuning::colours(self.settings.light);
        self.chord.sound(
            colours,
            self.flow,
            &mut left[range.clone()],
            &mut right[range],
        );
    }

    /// What the picture needs of each thing that floats; see SEEN.
    fn look(&mut self) -> &[[f32; SEEN]] {
        for (i, seen) in self.seen.iter_mut().enumerate() {
            let disc = &self.floating.discs[i];
            let loudness = if i == FLOWER {
                self.flute.force
            } else {
                self.bowls[i].loudness
            };
            let open = if i == FLOWER && !self.open { -1.0 } else { 1.0 };
            *seen = [
                disc.centre[0],
                disc.centre[1],
                open * disc.radius,
                self.floating.angles[i],
                loudness,
            ];
        }
        &self.seen
    }
}

/// Creates a pond that lives as long as the page. rate: samples per second.
#[unsafe(no_mangle)]
pub extern "C" fn create(rate: f32) -> &'static mut Pond {
    Box::leak(Box::new(Pond::new(rate)))
}

/// See Settings.
#[unsafe(no_mangle)]
pub extern "C" fn set(pond: &mut Pond, current: f32, bowls: f32, voice: f32, light: f32) {
    pond.set(Settings {
        current,
        bowls,
        voice,
        light,
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn touch(pond: &mut Pond, x: f32, y: f32) {
    pond.touch([x, y]);
}

#[unsafe(no_mangle)]
pub extern "C" fn stir(pond: &mut Pond, x: f32, y: f32, vx: f32, vy: f32) {
    pond.stir([x, y], [vx, vy]);
}

#[unsafe(no_mangle)]
pub extern "C" fn strike_gong(pond: &mut Pond) {
    pond.strike_gong();
}

/// Makes the next 128 samples; the left ones are at this address, and the right ones follow.
#[unsafe(no_mangle)]
pub extern "C" fn render(pond: &mut Pond) -> *const f32 {
    pond.render();
    pond.left.as_ptr()
}

/// Where the right samples are.
#[unsafe(no_mangle)]
pub extern "C" fn right(pond: &Pond) -> *const f32 {
    pond.right.as_ptr()
}

/// How many things float, and where the five numbers of each are: x, y, radius, angle, loudness. The last one is the
/// flower; its radius is negative when it is closed.
#[unsafe(no_mangle)]
pub extern "C" fn floating_count() -> usize {
    BOWLS + 1
}

#[unsafe(no_mangle)]
pub extern "C" fn floating(pond: &mut Pond) -> *const [f32; SEEN] {
    pond.look().as_ptr()
}

/// The velocity of the water, a square of cells: first along x, then along y.
#[unsafe(no_mangle)]
pub extern "C" fn cells() -> usize {
    CELLS
}

#[unsafe(no_mangle)]
pub extern "C" fn water_x(pond: &Pond) -> *const f32 {
    pond.water.velocity().0.as_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn water_y(pond: &Pond) -> *const f32 {
    pond.water.velocity().1.as_ptr()
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48000.0;

    fn listen(first: Vector, seconds: f32, settings: Settings) -> (Pond, Vec<f32>) {
        let mut pond = Pond::new(RATE);
        pond.set(settings);
        pond.touch(first);
        let blocks = (seconds * RATE) as usize / BLOCK;
        let mut sound = Vec::new();
        for _ in 0..blocks {
            sound.extend_from_slice(pond.render().0);
        }
        (pond, sound)
    }

    #[test]
    fn the_same_drop_gives_the_same_music_and_a_hair_away_another() {
        let lively = Settings {
            current: 0.7,
            ..Settings::default()
        };
        let (_, one) = listen([0.02, 0.01], 60.0, lively);
        let (_, same) = listen([0.02, 0.01], 60.0, lively);
        let (_, other) = listen([0.02001, 0.01], 60.0, lively);
        assert!(one == same);
        let gap = |from: usize, to: usize| {
            let (a, b) = (&one[from..to], &other[from..to]);
            let difference = a.iter().zip(b).map(|(x, y)| (x - y).powi(2)).sum::<f32>();
            difference / a.iter().map(|x| x * x).sum::<f32>()
        };
        let second = RATE as usize;
        assert!(gap(0, 2 * second) < 0.01, "{}", gap(0, 2 * second));
        assert!(
            gap(50 * second, 60 * second) > 0.1,
            "{}",
            gap(50 * second, 60 * second)
        );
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
            for disc in pond.floating.discs.iter().filter(|d| d.radius > 0.01) {
                assert!(
                    disc.centre[0].hypot(disc.centre[1]) + disc.radius < 1.01,
                    "corner {corner}"
                );
            }
        }
    }
}
