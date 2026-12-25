//! Airborne dust: each grain is one point drifting with the air, and the graphics card makes it tumble.
//! Only what the lens can see exists: a grain that leaves the view comes back on the other side. Grains take turns to
//! feel the air, a few times a second; in between they coast, which the graphics card computes too.
//!
//! The dust fills the air up to the lens, where it is calmer: the current u fades as c(z). Fading alone
//! would pile the dust up; the flow is close to its own curl, curl u = k u, so  c u + (∇c × u)/k,
//! which is curl(c u)/k, stays nearly free of divergence. Inertia still drives the dust slowly towards
//! the calm; so each grain has a life, fades out, and is born again anywhere: the dust stays even for ever.

use std::f32::consts::TAU;

use crate::fluid::Fluid;
use crate::random::Random;
use crate::vector::{Vector, add, sub};

/// The most dust one can ask for, as a setting.
const MOST: f32 = 3.0;
/// s, mean life
const LIFE: f32 = 24.0;
/// Speed left far away.
const CALM: f32 = 0.12;
/// m, how far the current goes
const REACH: f32 = 2.4;
/// 1/m
const K: f32 = TAU / 4.6;
/// Steps between two moments when a grain feels the air.
const TURNS: usize = 4;
/// Per m³, for a dust setting of 1.
const DENSITY: f32 = 14.7;
/// m, from the lens
const NEAR: f32 = 1.4;
/// s, after which time starts again from zero, to stay precise
const EPOCH: f32 = 4096.0;

/// As the graphics card reads it.
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct Grain {
    position: Vector,
    /// When it was there.
    time: f32,
    velocity: Vector,
    seed: f32,
    /// Half length and half width.
    shape: [f32; 2],
    birth: f32,
    death: f32,
}

/// What the lens sees.
#[derive(Clone, Copy, PartialEq)]
pub struct View {
    /// Half tangents of the field of view.
    pub field: [f32; 2],
    /// m, from the lens to the middle of the air and to the back wall
    pub eye: f32,
    pub wall: f32,
}

impl View {
    /// Half width of the air kept alive at a distance from the lens: the view and a margin for the blur.
    fn half(&self, axis: usize, distance: f32) -> f32 {
        self.field[axis] * distance + 0.1
    }

    /// m², of a slice of that air
    fn slice(&self, distance: f32) -> f32 {
        4.0 * self.half(0, distance) * self.half(1, distance)
    }

    /// m³, of all that air: Simpson's rule, exact for a slice that grows as a square.
    fn volume(&self) -> f32 {
        let middle = (NEAR + self.wall) / 2.0;
        (self.wall - NEAR) / 6.0
            * (self.slice(NEAR) + 4.0 * self.slice(middle) + self.slice(self.wall))
    }

    fn sees(&self, grain: &Grain) -> bool {
        let distance = self.eye - grain.position[2];
        (0..2).all(|a| grain.position[a].abs() < self.half(a, distance))
    }
}

#[derive(Default)]
pub struct Dust {
    view: Option<View>,
    pub grains: Vec<Grain>,
    pub time: f32,
    turn: usize,
}

impl Dust {
    /// Fills a view with dust. What was already in it stays, and new grains fill only what comes into view.
    pub fn look(&mut self, view: View, random: &mut Random) {
        let Some(before) = self.view.replace(view) else {
            self.grains = (0..count(&view, MOST))
                .map(|_| self.anywhere(&view, random))
                .collect();
            return;
        };
        if view == before {
            return;
        }
        let common = View {
            field: std::array::from_fn(|a| view.field[a].min(before.field[a])),
            ..view
        };
        let kept = common.volume() / view.volume();
        let mut old = std::mem::take(&mut self.grains)
            .into_iter()
            .filter(|g| view.sees(g));
        self.grains = (0..count(&view, MOST))
            .map(|_| {
                if random.next() < kept {
                    return old.next().unwrap_or_else(|| self.anywhere(&view, random));
                }
                loop {
                    let grain = self.anywhere(&view, random);
                    if !before.sees(&grain) {
                        return grain;
                    }
                }
            })
            .collect();
    }

    /// Number of grains for a dust setting.
    pub fn count(&self, setting: f32) -> usize {
        self.view
            .map_or(0, |view| count(&view, setting).min(self.grains.len()))
    }

    /// A grain at any moment of its life.
    fn anywhere(&self, view: &View, random: &mut Random) -> Grain {
        let mut grain = born(view, self.time, random);
        let gone = random.next() * (grain.death - grain.birth);
        grain.birth -= gone;
        grain.death -= gone;
        grain
    }

    pub fn advance(&mut self, dt: f32, fluid: &Fluid, setting: f32, random: &mut Random) {
        let Some(view) = self.view else { return };
        self.time += dt;
        if self.time > EPOCH {
            self.time -= EPOCH;
            for grain in &mut self.grains {
                grain.time -= EPOCH;
                grain.birth -= EPOCH;
                grain.death -= EPOCH;
            }
        }
        self.turn = (self.turn + 1) % TURNS;
        let (time, shown) = (self.time, self.count(setting));
        for grain in self.grains[..shown]
            .iter_mut()
            .skip(self.turn)
            .step_by(TURNS)
        {
            let coasted = time - grain.time;
            add(&mut grain.position, coasted, grain.velocity);
            grain.time = time;
            let distance = view.eye - grain.position[2];
            if time > grain.death || !(NEAR..=view.wall).contains(&distance) {
                *grain = born(&view, time, random);
                continue;
            }
            for a in 0..2 {
                let half = view.half(a, distance);
                if grain.position[a].abs() > half {
                    grain.position[a] -= 2.0 * half.copysign(grain.position[a]);
                }
            }
            let air = current(fluid, grain.position);
            let blend = follow(grain.shape[0], coasted);
            let late = sub(air, grain.velocity);
            add(&mut grain.velocity, blend, late);
        }
    }
}

fn count(view: &View, setting: f32) -> usize {
    (DENSITY * view.volume() * setting).round() as usize
}

/// A new grain, evenly in the volume.
fn born(view: &View, time: f32, random: &mut Random) -> Grain {
    let distance = loop {
        let d = NEAR + (view.wall - NEAR) * random.next();
        if random.next() * view.slice(view.wall) <= view.slice(d) {
            break d;
        }
    };
    Grain {
        position: [
            random.side() * view.half(0, distance),
            random.side() * view.half(1, distance),
            view.eye - distance,
        ],
        time,
        velocity: [0.0; 3],
        seed: random.next(),
        shape: shape(random),
        birth: time,
        death: time + LIFE * (0.6 + 0.8 * random.next()),
    }
}

/// Half length and half width of a grain, in m. About one in five is a bit of thread.
fn shape(random: &mut Random) -> [f32; 2] {
    let normal = (-2.0 * (1.0 - random.next()).ln()).sqrt() * (TAU * random.next()).cos();
    let size = (0.0022 * (0.5 * normal).exp()).min(0.008);
    let elongation = if random.next() < 0.18 {
        3.0 + 4.0 * random.next()
    } else {
        1.0 + 0.9 * random.next()
    };
    [size * elongation.sqrt(), size / elongation.sqrt()]
}

/// Velocity of the air carrying the dust.
fn current(fluid: &Fluid, point: Vector) -> Vector {
    let [x, y, z] = fluid.sample(point);
    let far = point[2] / REACH;
    let q = 1.0 / (1.0 + far.powi(4));
    let c = CALM + (1.0 - CALM) * q;
    let g = -(1.0 - CALM) * 4.0 * far.powi(3) / REACH * q * q / K;
    [c * x - g * y, c * y + g * x, c * z]
}

/// How much of the speed of the air a grain takes in a time dt: longer ones are slower to follow.
fn follow(half_length: f32, dt: f32) -> f32 {
    1.0 - (-dt / (0.5 + 90.0 * half_length)).exp()
}

#[cfg(test)]
mod tests {
    use super::*;

    const TALL: View = View {
        field: [0.1, 0.2],
        eye: 6.2,
        wall: 8.3,
    };

    #[test]
    fn dust_stays_in_view_when_time_passes_and_the_window_changes() {
        let (mut air, mut random, mut dust) =
            (Fluid::new([16, 8, 8], 0.1), Random::new(1), Dust::default());
        assert_eq!(dust.count(1.0), 0);
        let wide = View {
            field: [0.2, 0.1],
            ..TALL
        };
        for view in [TALL, wide, TALL] {
            dust.look(view, &mut random);
            assert_eq!(dust.grains.len(), count(&view, MOST));
            for i in 0..600 {
                if i % 3 == 0 {
                    air.advance(0.9);
                }
                dust.advance(1.0 / 30.0, &air, MOST, &mut random);
            }
            // Between two turns, a grain coasts a little out of view.
            let loose = View {
                field: view.field.map(|f| f + 0.05),
                ..view
            };
            assert!(
                dust.grains
                    .iter()
                    .all(|g| loose.sees(g) && g.death > dust.time - 0.2)
            );
        }
    }
}
