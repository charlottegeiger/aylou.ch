//! The air: incompressible Navier-Stokes in a periodic box.
//!
//!   ∂t u + (u·∇)u = −∇p + ν ∇²u + (w − u)/τ,   ∇·u = 0
//!
//! Semi-Lagrangian advection, then a Fourier step where the pressure is exact:
//! each mode keeps only its part orthogonal to k (Stam, 1999).
//! A fan pulls the air towards a current w, the Arnold-Beltrami-Childress flow: three families of
//! crossed vortices with no preferred direction. The pattern drifts slowly along the three axes
//! at incommensurable speeds, so it never repeats.
//! Nothing is random: the disorder comes from the equations.

use std::f32::consts::{SQRT_2, TAU};

use crate::fourier::Fourier;
use crate::vector::{Vector, dot};

/// m
pub const BOX: Vector = [5.6, 3.8, 3.2];
/// m²/s, of the eddies too small for the grid
const VISCOSITY: f32 = 0.0025;
/// s, how long the fan takes to restore the current
const RESTORE: f32 = 1.2;
const SQRT_5: f32 = 2.236_068;
/// rad/s, drift of the pattern
const DRIFT: Vector = [0.4, 0.4 * SQRT_2, 0.2 * (1.0 + SQRT_5)];

/// The three components of a velocity, cell by cell.
type Field = [Vec<f32>; 3];

/// The unit wave vector of a mode, and what viscosity leaves of it after one step.
struct Mode {
    direction: Vector,
    kept: f32,
}

pub struct Fluid {
    grid: [usize; 3],
    dt: f32,
    velocity: Field,
    next: Field,
    imaginary: Field,
    phase: Vector,
    fourier: Fourier,
    modes: Vec<Mode>,
}

impl Fluid {
    /// grid: number of cells along each axis, powers of two; dt: s, one step.
    pub fn new(grid: [usize; 3], dt: f32) -> Self {
        let n = grid.iter().product();
        let still = || [vec![0.0; n], vec![0.0; n], vec![0.0; n]];
        let wavenumber = |i: usize, d: usize| {
            let signed = if i <= grid[d] / 2 {
                i as f32
            } else {
                i as f32 - grid[d] as f32
            };
            TAU * signed / BOX[d]
        };
        let modes = (0..n)
            .map(|p| {
                let [a, b, c] = cell(grid, p);
                let k = [wavenumber(a, 0), wavenumber(b, 1), wavenumber(c, 2)];
                let square = dot(k, k);
                let length = if square > 0.0 { square.sqrt() } else { 1.0 };
                Mode {
                    direction: k.map(|x| x / length),
                    kept: (-VISCOSITY * square * dt).exp() / n as f32,
                }
            })
            .collect();
        Self {
            grid,
            dt,
            velocity: still(),
            next: still(),
            imaginary: still(),
            phase: [0.0; 3],
            fourier: Fourier::new(grid),
            modes,
        }
    }

    /// m³
    pub fn cell_volume(&self) -> f32 {
        BOX.iter().product::<f32>() / self.modes.len() as f32
    }

    /// Where a cell is, in m from the middle of the box.
    fn position(&self, p: usize) -> Vector {
        let at = cell(self.grid, p);
        std::array::from_fn(|d| (at[d] as f32 / self.grid[d] as f32 - 0.5) * BOX[d])
    }

    /// The 8 cells around a point and their weights.
    #[inline(always)]
    fn locate(&self, point: Vector) -> ([usize; 8], [f32; 8]) {
        let (mut low, mut high, mut f) = ([0; 3], [0; 3], [0.0; 3]);
        for d in 0..3 {
            let x = (point[d] / BOX[d] + 0.5) * self.grid[d] as f32;
            let floor = x.floor();
            let i = floor as i32 as usize;
            f[d] = x - floor;
            low[d] = i & (self.grid[d] - 1);
            high[d] = i.wrapping_add(1) & (self.grid[d] - 1);
        }
        let row = self.grid[0];
        let slice = row * self.grid[1];
        let (x, y, z) = (
            [low[0], high[0]],
            [low[1] * row, high[1] * row],
            [low[2] * slice, high[2] * slice],
        );
        let [fx, fy, fz] = f.map(|f| [1.0 - f, f]);
        (
            std::array::from_fn(|k| x[k & 1] + y[k >> 1 & 1] + z[k >> 2]),
            std::array::from_fn(|k| fx[k & 1] * fy[k >> 1 & 1] * fz[k >> 2]),
        )
    }

    /// Velocity of the air at a point.
    #[inline(always)]
    pub fn sample(&self, point: Vector) -> Vector {
        let (cells, weights) = self.locate(point);
        std::array::from_fn(|d| {
            let u = &self.velocity[d][..];
            cells.iter().zip(weights).map(|(&i, w)| w * u[i]).sum()
        })
    }

    #[inline(always)]
    pub fn add_velocity(&mut self, point: Vector, velocity: Vector) {
        let (cells, weights) = self.locate(point);
        for (u, v) in self.velocity.iter_mut().zip(velocity) {
            for (&i, w) in cells.iter().zip(weights) {
                u[i] += w * v;
            }
        }
    }

    /// The hand drags the air it crosses, over a column of a given radius perpendicular to the screen, for a time dt.
    pub fn stir(
        &mut self,
        [x, y]: [f32; 2],
        [vx, vy]: [f32; 2],
        radius: f32,
        strength: f32,
        dt: f32,
    ) {
        let goal = [vx, vy, -0.45 * vx.hypot(vy)];
        for p in 0..self.modes.len() {
            let at = self.position(p);
            let (dx, dy) = (at[0] - x, at[1] - y);
            let near = (-(dx * dx + dy * dy) / (radius * radius) - at[2] * at[2] / 0.9).exp();
            if near < 0.01 {
                continue;
            }
            let blend = 1.0 - (-14.0 * dt * near * strength).exp();
            for (u, goal) in self.velocity.iter_mut().zip(goal) {
                u[p] += blend * (goal - u[p]);
            }
        }
    }

    /// wind: mean speed of the current w, in m/s.
    pub fn advance(&mut self, wind: f32) {
        let dt = self.dt;
        let mut waves: [Vec<(f32, f32)>; 3] = Default::default();
        for d in 0..3 {
            self.phase[d] = (self.phase[d] + dt * DRIFT[d]) % TAU;
            let angle = |i| TAU * i as f32 / self.grid[d] as f32 + self.phase[d];
            waves[d] = (0..self.grid[d]).map(|i| angle(i).sin_cos()).collect();
        }
        // 1. Advection: each cell takes the velocity of the air arriving there.
        let blend = 1.0 - (-dt / RESTORE).exp();
        let strength = wind / 3f32.sqrt();
        for p in 0..self.modes.len() {
            let at = self.position(p);
            let carried = self.sample(std::array::from_fn(|d| at[d] - dt * self.velocity[d][p]));
            let [a, b, c] = cell(self.grid, p);
            let [(sx, cx), (sy, cy), (sz, cz)] = [waves[0][a], waves[1][b], waves[2][c]];
            let current = [sz + cy, sx + cz, sy + cx];
            for d in 0..3 {
                self.next[d][p] = carried[d] + blend * (strength * current[d] - carried[d]);
            }
        }
        // 2. In Fourier space: viscosity, then projection onto divergence-free fields.
        for (re, im) in self.next.iter_mut().zip(&mut self.imaginary) {
            im.fill(0.0);
            self.fourier.transform(re, im, -1.0);
        }
        for [x, y, z] in [&mut self.next, &mut self.imaginary] {
            for (((x, y), z), mode) in x.iter_mut().zip(y).zip(z).zip(&self.modes) {
                let k = mode.direction;
                let along = dot(k, [*x, *y, *z]);
                *x = mode.kept * (*x - along * k[0]);
                *y = mode.kept * (*y - along * k[1]);
                *z = mode.kept * (*z - along * k[2]);
            }
        }
        for (re, im) in self.next.iter_mut().zip(&mut self.imaginary) {
            self.fourier.transform(re, im, 1.0);
        }
        std::mem::swap(&mut self.velocity, &mut self.next);
    }
}

/// Coordinates of the cell of index p.
#[inline(always)]
fn cell([nx, ny, _]: [usize; 3], p: usize) -> [usize; 3] {
    [p % nx, p / nx % ny, p / (nx * ny)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_air_moves_and_never_piles_up() {
        let mut air = Fluid::new([16, 8, 8], 0.1);
        for _ in 0..200 {
            air.advance(0.9);
        }
        // Without divergence, no mode moves along its own wave vector.
        let mut im = [vec![0.0; 1024], vec![0.0; 1024], vec![0.0; 1024]];
        let mut re = air.velocity.clone();
        for (re, im) in re.iter_mut().zip(&mut im) {
            air.fourier.transform(re, im, -1.0);
        }
        let (mut along, mut whole) = (0.0, 0.0);
        for (p, mode) in air.modes.iter().enumerate() {
            // The highest frequencies of an even grid have no opposite: they are their own.
            if cell(air.grid, p)
                .iter()
                .zip(air.grid)
                .any(|(&i, n)| i == n / 2)
            {
                continue;
            }
            for part in [&re, &im] {
                let u = [part[0][p], part[1][p], part[2][p]];
                along += dot(mode.direction, u).powi(2);
                whole += dot(u, u);
            }
        }
        assert!(whole > 1.0, "still air");
        assert!(along < 1e-9 * whole, "{along} of {whole}");
    }

    #[test]
    fn what_a_point_gives_is_found_around_it() {
        let mut air = Fluid::new([16, 8, 8], 0.1);
        air.add_velocity([-2.79, 1.89, 0.3], [1.0, 2.0, 3.0]); // across the borders of the box
        let total = air.velocity.each_ref().map(|u| u.iter().sum::<f32>());
        for (total, given) in total.iter().zip([1.0, 2.0, 3.0]) {
            assert!((total - given).abs() < 1e-5);
        }
        assert!(air.sample([-2.79, 1.89, 0.3])[2] > 0.3);
    }
}
