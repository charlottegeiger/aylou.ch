//! Airborne dust for the finest scene: flakes, crumbs and bits of thread.
//! Each one is a small rigid triangle whose three corners are dragged by the air with a lag τ that
//! grows with size:  dv/dt = (u − v)/τ.  Larger ones glide slowly, and all of them tumble, because
//! the air does not move at the same speed everywhere.

use crate::dust::{MOST, Random, current, follow};
use crate::fluid::{BOX, Fluid};
use crate::vector::{Vector, add, dot, sub};

/// m, side of the triangle: large enough to feel the vortices
const SIDE: f32 = 0.06;
/// m, whole periods of the air
const SPAN: Vector = [BOX[0], BOX[1], 3.0 * BOX[2]];
/// For a dust setting of 1.
const FLAKES: f32 = 3000.0;
/// s, to appear or to vanish
const FADE: f32 = 3.0;

/// As the graphics card reads it.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Flake {
    corners: [Vector; 3],
    /// Half length and half width, smaller while it appears or vanishes.
    shown: [f32; 2],
    seed: f32,
}

struct Motion {
    velocity: [Vector; 3],
    shape: [f32; 2],
    age: f32,
    life: f32,
}

pub struct Flakes {
    pub all: Vec<Flake>,
    motions: Vec<Motion>,
}

/// Number of flakes for a dust setting.
pub fn count(setting: f32) -> usize {
    (FLAKES * setting.min(MOST)).round() as usize
}

impl Flakes {
    pub fn new(random: &mut Random) -> Self {
        let (all, mut motions): (_, Vec<_>) = (0..count(MOST)).map(|_| born(random)).unzip();
        for motion in &mut motions {
            motion.age = random.next() * motion.life;
        }
        Self { all, motions }
    }

    pub fn advance(&mut self, dt: f32, fluid: &Fluid, setting: f32, random: &mut Random) {
        for (flake, motion) in self
            .all
            .iter_mut()
            .zip(&mut self.motions)
            .take(count(setting))
        {
            motion.age += dt;
            if motion.age > motion.life {
                (*flake, *motion) = born(random);
            }
            let presence = (motion.age.min(motion.life - motion.age) / FADE)
                .min(1.0)
                .sqrt();
            flake.shown = motion.shape.map(|s| presence * s);
            let blend = follow(motion.shape[0], dt);
            let before = flake.corners;
            for (corner, v) in flake.corners.iter_mut().zip(&mut motion.velocity) {
                let air = current(fluid, *corner);
                let late = sub(air, *v);
                add(v, blend, late);
                add(corner, dt, *v);
            }
            for (a, b) in [(0, 1), (1, 2), (2, 0)] {
                let x = sub(flake.corners[b], flake.corners[a]);
                let length = dot(x, x).sqrt() + 1e-9;
                let f = 0.5 * (length - SIDE) / length;
                add(&mut flake.corners[a], f, x);
                add(&mut flake.corners[b], -f, x);
            }
            for ((v, &p), &q) in motion.velocity.iter_mut().zip(&flake.corners).zip(&before) {
                *v = sub(p, q).map(|x| x / dt);
            }
            // The air is periodic: what leaves on one side comes back on the other.
            for d in 0..3 {
                let shift = SPAN[d] * (flake.corners[0][d] / SPAN[d]).round();
                for corner in &mut flake.corners {
                    corner[d] -= shift;
                }
            }
        }
    }
}

fn born(random: &mut Random) -> (Flake, Motion) {
    let centre = SPAN.map(|s| s / 2.0 * random.side());
    let flake = Flake {
        corners: std::array::from_fn(|_| centre.map(|c| c + SIDE / 2.0 * random.side())),
        shown: [0.0; 2],
        seed: random.next(),
    };
    let motion = Motion {
        velocity: [[0.0; 3]; 3],
        shape: random.shape(),
        age: 0.0,
        life: random.life(),
    };
    (flake, motion)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flakes_keep_their_size_and_stay_in_the_box() {
        let (mut air, mut random) = (Fluid::new([32, 16, 16], 1.0 / 60.0), Random::new(1));
        let mut dust = Flakes::new(&mut random);
        for _ in 0..240 {
            air.advance(0.9);
            dust.advance(1.0 / 60.0, &air, 0.1, &mut random);
        }
        for (flake, motion) in dust.all.iter().zip(&dust.motions).take(count(0.1)) {
            assert!((0..3).all(|d| flake.corners[0][d].abs() <= SPAN[d] / 2.0 + 1e-3));
            if motion.age > 1.0 {
                let x = sub(flake.corners[1], flake.corners[0]);
                assert!((dot(x, x).sqrt() - SIDE).abs() < 0.1 * SIDE);
            }
        }
    }
}
