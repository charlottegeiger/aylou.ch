//! Fast Fourier transform of a periodic box, in place, whose sides are powers of two.

use std::f32::consts::TAU;

/// The unit circle cut into as many parts as there are cells along one axis; half of it is enough.
struct Circle {
    cos: Vec<f32>,
    sin: Vec<f32>,
}

impl Circle {
    fn new(n: usize) -> Self {
        assert!(n.is_power_of_two());
        let angles = (0..n / 2).map(|k| TAU * k as f32 / n as f32);
        Self {
            cos: angles.clone().map(f32::cos).collect(),
            sin: angles.map(f32::sin).collect(),
        }
    }
}

pub struct Fourier {
    grid: [usize; 3],
    circles: [Circle; 3],
}

impl Fourier {
    pub fn new(grid: [usize; 3]) -> Self {
        Self {
            grid,
            circles: grid.map(Circle::new),
        }
    }

    /// sign: −1 towards the modes, 1 back to space. Both ways multiply by the number of cells.
    pub fn transform(&self, re: &mut [f32], im: &mut [f32], sign: f32) {
        let [nx, ny, nz] = self.grid;
        let [x, y, z] = &self.circles;
        for row in 0..ny * nz {
            line(re, im, row * nx, 1, x, sign);
        }
        for slice in 0..nz {
            for column in 0..nx {
                line(re, im, slice * ny * nx + column, nx, y, sign);
            }
        }
        for pile in 0..nx * ny {
            line(re, im, pile, nx * ny, z, sign);
        }
    }
}

/// Transforms the points `start`, `start + stride`, `start + 2 stride`…
fn line(re: &mut [f32], im: &mut [f32], start: usize, stride: usize, circle: &Circle, sign: f32) {
    let n = 2 * circle.cos.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n / 2;
        while j & bit != 0 {
            j ^= bit;
            bit /= 2;
        }
        j ^= bit;
        if i < j {
            re.swap(start + i * stride, start + j * stride);
            im.swap(start + i * stride, start + j * stride);
        }
    }
    let mut length = 2;
    while length <= n {
        let half = length / 2;
        for k in 0..half {
            let turn = k * n / length;
            let (c, s) = (circle.cos[turn], sign * circle.sin[turn]);
            for i in (k..n).step_by(length) {
                let p = start + i * stride;
                let q = p + half * stride;
                let x = re[q] * c - im[q] * s;
                let y = re[q] * s + im[q] * c;
                re[q] = re[p] - x;
                im[q] = im[p] - y;
                re[p] += x;
                im[p] += y;
            }
        }
        length *= 2;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wave_is_one_mode_and_comes_back() {
        let grid = [16, 8, 8];
        let fourier = Fourier::new(grid);
        let wave =
            |p: usize| (TAU * (3 * (p % 16)) as f32 / 16.0 + TAU * (p / 128) as f32 / 8.0).cos();
        let mut re: Vec<f32> = (0..1024).map(wave).collect();
        let mut im = vec![0.0; 1024];
        fourier.transform(&mut re, &mut im, -1.0);
        for (p, (x, y)) in re.iter().zip(&im).enumerate() {
            let expected = if p == 3 + 128 || p == 13 + 7 * 128 {
                512.0
            } else {
                0.0
            };
            assert!(
                (x - expected).abs() < 1e-2 && y.abs() < 1e-2,
                "mode {p}: {x} + {y}i"
            );
        }
        fourier.transform(&mut re, &mut im, 1.0);
        for (p, x) in re.iter().enumerate() {
            assert!((x / 1024.0 - wave(p)).abs() < 1e-5);
        }
    }
}
