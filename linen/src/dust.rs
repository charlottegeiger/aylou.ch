//! What all the airborne dust shares: its chance, its shapes, and the current that carries it.
//!
//! The dust fills the air up to the lens, where it is calmer: the current u fades as c(z). Fading alone
//! would pile the dust up; the flow is close to its own curl, curl u = k u, so  c u + (∇c × u)/k,
//! which is curl(c u)/k, stays nearly free of divergence. Inertia still drives the dust slowly towards
//! the calm; so each speck has a life, fades out, and is born again anywhere: the dust stays even for ever.

use std::f32::consts::TAU;

use crate::fluid::Fluid;
use crate::vector::Vector;

/// The most dust one can ask for, as a setting.
pub const MOST: f32 = 3.0;
/// s, mean life
const LIFE: f32 = 24.0;
/// Speed left far away.
const CALM: f32 = 0.12;
/// m, how far the current goes
const REACH: f32 = 2.4;
/// 1/m
const K: f32 = TAU / 4.6;

/// Numbers that look random (xorshift, Marsaglia 2003).
pub struct Random(u32);

impl Random {
    pub fn new(seed: u32) -> Self {
        Self(seed.wrapping_mul(0x9E37_79B9) | 1)
    }

    /// Evenly between 0 and 1, which it never reaches.
    pub fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        (self.0 >> 8) as f32 / (1 << 24) as f32
    }

    /// Evenly between −1 and 1.
    pub fn side(&mut self) -> f32 {
        2.0 * self.next() - 1.0
    }

    /// Half length and half width of a speck, in m. About one in five is a bit of thread.
    pub fn shape(&mut self) -> [f32; 2] {
        let normal = (-2.0 * (1.0 - self.next()).ln()).sqrt() * (TAU * self.next()).cos();
        let size = (0.0022 * (0.5 * normal).exp()).min(0.008);
        let elongation = if self.next() < 0.18 {
            3.0 + 4.0 * self.next()
        } else {
            1.0 + 0.9 * self.next()
        };
        [size * elongation.sqrt(), size / elongation.sqrt()]
    }

    /// s
    pub fn life(&mut self) -> f32 {
        LIFE * (0.6 + 0.8 * self.next())
    }
}

/// Velocity of the air carrying the dust.
pub fn current(fluid: &Fluid, point: Vector) -> Vector {
    let [x, y, z] = fluid.sample(point);
    let far = point[2] / REACH;
    let q = 1.0 / (1.0 + far.powi(4));
    let c = CALM + (1.0 - CALM) * q;
    let g = -(1.0 - CALM) * 4.0 * far.powi(3) / REACH * q * q / K;
    [c * x - g * y, c * y + g * x, c * z]
}

/// How much of the speed of the air a speck takes in a time dt: longer ones are slower to follow.
pub fn follow(half_length: f32, dt: f32) -> f32 {
    1.0 - (-dt / (0.5 + 90.0 * half_length)).exp()
}
