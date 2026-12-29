//! The water, seen from above: incompressible Navier-Stokes in the plane.
//!
//!   ∂t u + (u·∇)u = −∇p + ν ∇²u − u/τ + springs + what floats or stands in it,   ∇·u = 0
//!
//! Semi-Lagrangian advection, then a Fourier step where the pressure is exact (Stam, 1999). The two components travel
//! together as one complex number, u + iv, so that a step costs two transforms. Springs at the bottom turn the water in
//! alternate directions; their pattern itself turns slowly. Whatever is solid drags the water along, and is dragged
//! as much: the shore, which never moves, and the bowls.

use std::f32::consts::{SQRT_2, TAU};

use fourier::Fourier;

pub type Vector = [f32; 2];

/// Cells along a side of the periodic square that holds the pond.
pub const CELLS: usize = 64;
/// m, that side; the pond is a disc of radius 1 in its middle.
pub const SIDE: f32 = 2.4;
/// m
const CELL: f32 = SIDE / CELLS as f32;
/// m²/s, of the eddies too small for the grid
const VISCOSITY: f32 = 2e-5;
/// s, how long the bottom takes to stop the water
const REST: f32 = 14.0;
/// s, how long the water takes to follow what is solid
const GRIP: f32 = 0.12;
/// Springs, on a circle around the middle; one in two turns the other way.
const SPRINGS: usize = 6;
/// rad/s, of their pattern
const PRECESSION: f32 = 0.05 * SQRT_2;

struct Mode {
    direction: Vector,
    kept: f32,
}

/// Something round and solid in the water.
pub struct Disc {
    pub centre: Vector,
    pub velocity: Vector,
    /// rad/s
    pub spin: f32,
    pub radius: f32,
    /// Its mass per area, over that of the water.
    pub density: f32,
}

pub struct Water {
    dt: f32,
    u: Vec<f32>,
    v: Vec<f32>,
    next_u: Vec<f32>,
    next_v: Vec<f32>,
    /// How much of each cell the shore covers.
    shore: Vec<f32>,
    modes: Vec<Mode>,
    fourier: Fourier,
    angle: f32,
}

impl Water {
    /// dt: s, one step.
    pub fn new(dt: f32) -> Self {
        let n = CELLS * CELLS;
        let wavenumber = |i: usize| {
            let signed = if i <= CELLS / 2 {
                i as f32
            } else {
                i as f32 - CELLS as f32
            };
            TAU * signed / SIDE
        };
        let modes = (0..n)
            .map(|p| {
                let k = [wavenumber(p % CELLS), wavenumber(p / CELLS)];
                let square = k[0] * k[0] + k[1] * k[1];
                let length = if square > 0.0 { square.sqrt() } else { 1.0 };
                // The highest frequencies have no opposite, so no direction.
                let whole = p % CELLS != CELLS / 2 && p / CELLS != CELLS / 2;
                let kept = (-(VISCOSITY * square + 1.0 / REST) * dt).exp() / n as f32;
                Mode {
                    direction: k.map(|x| x / length),
                    kept: if whole { kept } else { 0.0 },
                }
            })
            .collect();
        let shore = (0..n)
            .map(|p| {
                let [x, y] = position(p);
                coverage(1.0 - x.hypot(y))
            })
            .map(|inside| 1.0 - inside)
            .collect();
        Self {
            dt,
            u: vec![0.0; n],
            v: vec![0.0; n],
            next_u: vec![0.0; n],
            next_v: vec![0.0; n],
            shore,
            modes,
            fourier: Fourier::new([CELLS, CELLS, 1]),
            angle: 0.0,
        }
    }

    pub fn velocity(&self) -> (&[f32], &[f32]) {
        (&self.u, &self.v)
    }

    /// Velocity of the water at a point.
    pub fn sample(&self, point: Vector) -> Vector {
        let (cells, weights) = locate(point);
        let mut sum = [0.0; 2];
        for (&i, w) in cells.iter().zip(weights) {
            sum[0] += w * self.u[i];
            sum[1] += w * self.v[i];
        }
        sum
    }

    /// Mean square speed in each quarter of the pond, in m²/s².
    pub fn agitation(&self) -> [f32; 4] {
        let mut sum = [0.0; 4];
        for (p, (u, v)) in self.u.iter().zip(&self.v).enumerate() {
            let quarter =
                usize::from(p % CELLS >= CELLS / 2) + 2 * usize::from(p / CELLS >= CELLS / 2);
            sum[quarter] += u * u + v * v;
        }
        sum.map(|s| s * 4.0 * CELL * CELL / std::f32::consts::PI)
    }

    /// A hand moves the water around a point, for one step.
    pub fn stir(&mut self, [x, y]: Vector, velocity: Vector, radius: f32) {
        for p in 0..self.u.len() {
            let at = position(p);
            let near = (-((at[0] - x).powi(2) + (at[1] - y).powi(2)) / (radius * radius)).exp();
            if near > 0.01 {
                let blend = 1.0 - (-12.0 * self.dt * near).exp();
                self.u[p] += blend * (velocity[0] - self.u[p]);
                self.v[p] += blend * (velocity[1] - self.v[p]);
            }
        }
    }

    /// Water and disc drag each other for one step. What one gains, the other loses.
    pub fn carry(&mut self, disc: &mut Disc) {
        let grip = 1.0 - (-self.dt / GRIP).exp();
        let reach = (disc.radius / CELL).ceil() as i32 + 1;
        let middle = disc
            .centre
            .map(|x| ((x / SIDE + 0.5) * CELLS as f32).round() as i32);
        let (mut push, mut twist, mut area, mut inertia) = ([0.0; 2], 0.0, 0.0, 0.0);
        for j in -reach..=reach {
            for i in -reach..=reach {
                let (a, b) = (wrap(middle[0] + i), wrap(middle[1] + j));
                let p = b * CELLS + a;
                let at = position(p);
                let [x, y] = [at[0] - disc.centre[0], at[1] - disc.centre[1]];
                let covered = coverage(disc.radius - x.hypot(y));
                let slip = [
                    disc.velocity[0] - disc.spin * y - self.u[p],
                    disc.velocity[1] + disc.spin * x - self.v[p],
                ]
                .map(|s| grip * covered * s);
                self.u[p] += disc.density * slip[0];
                self.v[p] += disc.density * slip[1];
                push[0] -= slip[0];
                push[1] -= slip[1];
                twist -= x * slip[1] - y * slip[0];
                area += covered;
                inertia += covered * (x * x + y * y);
            }
        }
        if area > 0.0 {
            disc.velocity[0] += push[0] / area;
            disc.velocity[1] += push[1] / area;
            disc.spin += twist / inertia.max(1e-9);
        }
    }

    /// springs: m/s², how hard they turn the water.
    pub fn advance(&mut self, springs: f32) {
        let dt = self.dt;
        self.angle = (self.angle + dt * PRECESSION) % TAU;
        let centres: [(Vector, f32); SPRINGS] = std::array::from_fn(|i| {
            let (s, c) = (self.angle + TAU * i as f32 / SPRINGS as f32).sin_cos();
            // The circle is a little off the middle, or its symmetry would last for ever.
            (
                [0.55 * c + 0.07, 0.55 * s - 0.04],
                if i % 2 == 0 { 1.0 } else { -1.0 },
            )
        });
        for p in 0..self.u.len() {
            let [x, y] = position(p);
            // Each cell takes the velocity of the water arriving there.
            let [mut u, mut v] = self.sample([x - dt * self.u[p], y - dt * self.v[p]]);
            for ([a, b], side) in centres {
                let (dx, dy) = ((x - a) / 0.26, (y - b) / 0.26);
                let turn = side * springs * dt * (-(dx * dx + dy * dy)).exp();
                u -= turn * dy;
                v += turn * dx;
            }
            let free = 1.0 - self.shore[p];
            self.next_u[p] = free * u;
            self.next_v[p] = free * v;
        }
        self.fourier
            .transform(&mut self.next_u, &mut self.next_v, -1.0);
        self.project();
        self.fourier
            .transform(&mut self.next_u, &mut self.next_v, 1.0);
        std::mem::swap(&mut self.u, &mut self.next_u);
        std::mem::swap(&mut self.v, &mut self.next_v);
    }

    /// Viscosity, and the pressure, which removes from each mode its part along its own wave vector.
    fn project(&mut self) {
        let (re, im) = (&mut self.next_u, &mut self.next_v);
        for p in 0..self.modes.len() {
            let q = (CELLS - p / CELLS) % CELLS * CELLS + (CELLS - p % CELLS) % CELLS;
            if q < p {
                continue;
            }
            // A mode of u + iv and its opposite hold those of u and v, which are real.
            let (a, b) = ([re[p], im[p]], [re[q], -im[q]]);
            let u = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
            let v = [(a[1] - b[1]) / 2.0, (b[0] - a[0]) / 2.0];
            let Mode {
                direction: [x, y],
                kept,
            } = self.modes[p];
            let along = [x * u[0] + y * v[0], x * u[1] + y * v[1]];
            let u = [kept * (u[0] - x * along[0]), kept * (u[1] - x * along[1])];
            let v = [kept * (v[0] - y * along[0]), kept * (v[1] - y * along[1])];
            (re[p], im[p]) = (u[0] - v[1], u[1] + v[0]);
            (re[q], im[q]) = (u[0] + v[1], v[0] - u[1]);
        }
    }
}

/// Where a cell is, in m from the middle of the pond.
fn position(p: usize) -> Vector {
    [p % CELLS, p / CELLS].map(|i| (i as f32 / CELLS as f32 - 0.5) * SIDE)
}

/// How much of a cell is covered, from its depth inside a border, in m.
fn coverage(depth: f32) -> f32 {
    (0.5 + depth / (1.5 * CELL)).clamp(0.0, 1.0)
}

fn wrap(i: i32) -> usize {
    i.rem_euclid(CELLS as i32) as usize
}

/// The 4 cells around a point and their weights.
fn locate(point: Vector) -> ([usize; 4], [f32; 4]) {
    let [x, y] = point.map(|x| (x / SIDE + 0.5) * CELLS as f32);
    let (a, b) = (x.floor(), y.floor());
    let (fx, fy) = (x - a, y - b);
    let (i, j) = (a as i32, b as i32);
    let (left, right, up, down) = (wrap(i), wrap(i + 1), wrap(j) * CELLS, wrap(j + 1) * CELLS);
    (
        [up + left, up + right, down + left, down + right],
        [
            (1.0 - fx) * (1.0 - fy),
            fx * (1.0 - fy),
            (1.0 - fx) * fy,
            fx * fy,
        ],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_water_turns_and_never_piles_up() {
        let mut water = Water::new(1.0 / 30.0);
        for _ in 0..900 {
            water.advance(0.1);
        }
        assert!(
            water.agitation().iter().all(|a| (1e-5..1.0).contains(a)),
            "{:?}",
            water.agitation()
        );
        let (u, v) = water.velocity();
        let slope = |f: &[f32], p: usize, q: usize| (f[p] - f[q]) / (2.0 * CELL);
        let (mut divergence, mut shear) = (0.0, 0.0);
        for j in 1..CELLS - 1 {
            for i in 1..CELLS - 1 {
                let p = j * CELLS + i;
                divergence += (slope(u, p + 1, p - 1) + slope(v, p + CELLS, p - CELLS)).powi(2);
                shear += (slope(v, p + 1, p - 1) - slope(u, p + CELLS, p - CELLS)).powi(2);
            }
        }
        assert!(divergence < 2e-2 * shear, "{divergence} for {shear}");
    }

    #[test]
    fn what_the_disc_loses_the_water_gains() {
        let mut water = Water::new(1.0 / 30.0);
        let mut disc = Disc {
            centre: [0.3, -0.2],
            velocity: [0.2, 0.1],
            spin: 0.0,
            radius: 0.15,
            density: 0.5,
        };
        let mass = {
            let cells = (0..CELLS * CELLS).map(position);
            cells
                .map(|[x, y]| coverage(0.15 - (x - 0.3).hypot(y + 0.2)))
                .sum::<f32>()
        };
        water.carry(&mut disc);
        let gained = water.u.iter().sum::<f32>();
        assert!(gained > 0.0);
        assert!(
            (gained - 0.5 * mass * (0.2 - disc.velocity[0])).abs() < 1e-3 * gained,
            "{gained}"
        );
    }
}
