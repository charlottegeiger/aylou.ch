//! Airborne dust for slow machines: each grain is one point drifting with the air, and the graphics card makes it tumble.
//! Only what the lens can see exists: a grain that leaves the view comes back on the other side. Grains take turns to
//! feel the air, a few times a second; in between they coast, which the graphics card computes too.

use crate::dust::{MOST, Random, current, follow};
use crate::fluid::Fluid;
use crate::vector::{Vector, add, sub};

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
pub struct Grains {
    view: Option<View>,
    pub all: Vec<Grain>,
    pub time: f32,
    turn: usize,
}

impl Grains {
    /// Fills a view with dust. What was already in it stays, and new grains fill only what comes into view.
    pub fn look(&mut self, view: View, random: &mut Random) {
        let Some(before) = self.view.replace(view) else {
            self.all = (0..count(&view, MOST))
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
        let mut old = std::mem::take(&mut self.all)
            .into_iter()
            .filter(|g| view.sees(g));
        self.all = (0..count(&view, MOST))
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
            .map_or(0, |view| count(&view, setting).min(self.all.len()))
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
            for grain in &mut self.all {
                grain.time -= EPOCH;
                grain.birth -= EPOCH;
                grain.death -= EPOCH;
            }
        }
        self.turn = (self.turn + 1) % TURNS;
        let (time, shown) = (self.time, self.count(setting));
        for grain in self.all[..shown].iter_mut().skip(self.turn).step_by(TURNS) {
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
        shape: random.shape(),
        birth: time,
        death: time + random.life(),
    }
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
        let (mut air, mut random, mut dust) = (
            Fluid::new([16, 8, 8], 0.1),
            Random::new(1),
            Grains::default(),
        );
        assert_eq!(dust.count(1.0), 0);
        let wide = View {
            field: [0.2, 0.1],
            ..TALL
        };
        for view in [TALL, wide, TALL] {
            dust.look(view, &mut random);
            assert_eq!(dust.all.len(), count(&view, MOST));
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
                dust.all
                    .iter()
                    .all(|g| loose.sees(g) && g.death > dust.time - 0.2)
            );
        }
    }
}
