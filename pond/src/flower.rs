//! The flower turns with the water and sings the note of the bowl it faces, louder when it is close, as long as it has
//! air; then it breathes in. Its flute is in flute.rs.

use crate::floating::Floating;
use crate::flute::smooth;

/// 1/s, how fast it opens and closes
const OPENING: f32 = 2.5;
/// Of the air it holds, how much it sings away in a second when it sings loud, and how much it breathes in.
const SINGS: f32 = 0.17;
const BREATHES: f32 = 0.13;
/// rad per m: of two bowls in the same direction, it sees the closer one
const NEAR: f32 = 0.6;
/// rad, by which another bowl must be better placed before it turns its attention
const FAITHFUL: f32 = 0.12;

pub struct Flower {
    pub open: bool,
    /// How open it looks and sounds, from 0 to 1.
    pub bloom: f32,
    /// The bowl it faces.
    pub facing: Option<usize>,
    /// The air it holds, from 0 to 1.
    air: f32,
    sings: bool,
}

impl Flower {
    pub fn new() -> Self {
        Self {
            open: true,
            bloom: 1.0,
            facing: None,
            air: 1.0,
            sings: true,
        }
    }

    /// Lives for dt seconds, and tells how hard it blows, from 0 to 1. me: which of the floating things it is.
    pub fn advance(&mut self, dt: f32, me: usize, floating: &Floating) -> f32 {
        let goal = if self.open { 1.0 } else { 0.0 };
        self.bloom += (1.0 - (-OPENING * dt).exp()) * (goal - self.bloom);

        let here = floating.discs[me].centre;
        let (s, c) = floating.angles[me].sin_cos();
        // Distance, and angle from where it looks.
        let towards = |i: usize| {
            let at = floating.discs[i].centre;
            let [x, y] = [at[0] - here[0], at[1] - here[1]];
            (x.hypot(y), (c * y - s * x).atan2(c * x + s * y).abs())
        };
        let aside = |i: usize| {
            let (distance, angle) = towards(i);
            angle + NEAR * distance
        };
        let others = (0..floating.discs.len()).filter(|&i| i != me && floating.is_there(i));
        let best = others.min_by(|&a, &b| aside(a).total_cmp(&aside(b)));
        self.facing = match (self.facing, best) {
            (Some(now), Some(best))
                if floating.is_there(now) && aside(best) > aside(now) - FAITHFUL =>
            {
                Some(now)
            }
            _ => best,
        };

        let force = self
            .facing
            .map_or(0.0, |i| 0.35 + 0.65 * smooth(1.6 - 1.4 * towards(i).0));
        self.air += dt * if self.sings { -SINGS * force } else { BREATHES };
        if self.air < 0.0 || self.air > 1.0 {
            self.sings = !self.sings;
            self.air = self.air.clamp(0.0, 1.0);
        }
        if self.sings && self.bloom > 0.01 {
            self.bloom * force * smooth(4.0 * self.air)
        } else {
            0.0
        }
    }
}
