//! What floats: bowls, and one flower. The water carries them, they bounce off each other and off the shore, and each
//! blow is told to whoever listens.

use crate::water::{Disc, Vector, Water};

/// Share of the speed that a blow gives back.
const BOUNCE: f32 = 0.86;
/// m/s, that the film of water between two things takes from their meeting: slow ones touch without a blow.
const FILM: f32 = 0.02;
/// Mass per area, over that of the water.
const DENSITY: f32 = 0.45;
/// 1/s, how fast something appears, vanishes or changes size
const GROWTH: f32 = 0.9;
/// m, under which something is not there, and stays where it was
const GONE: f32 = 0.004;

pub struct Floating {
    pub discs: Vec<Disc>,
    /// m, the radius each one is growing to
    pub sizes: Vec<f32>,
    pub angles: Vec<f32>,
}

/// A blow: who received it, and the speed it changed, in m/s.
pub struct Blow {
    pub who: usize,
    pub speed: f32,
}

impl Floating {
    /// Everything at its full size, laid out like the seeds of a sunflower, evenly, then pushed apart until nothing
    /// overlaps.
    pub fn new(sizes: Vec<f32>) -> Self {
        let golden = std::f32::consts::PI * (3.0 - 5f32.sqrt());
        let count = sizes.len();
        let discs = sizes.iter().enumerate().map(|(i, &radius)| {
            let r = 0.8 * ((i as f32 + 0.5) / count as f32).sqrt();
            let (s, c) = (golden * i as f32).sin_cos();
            Disc {
                centre: [r * c, r * s],
                velocity: [0.0; 2],
                spin: 0.0,
                radius,
                density: DENSITY,
            }
        });
        let mut floating = Self {
            discs: discs.collect(),
            angles: vec![0.0; count],
            sizes,
        };
        for _ in 0..500 {
            floating.meet(|_| ());
        }
        floating
    }

    pub fn is_there(&self, i: usize) -> bool {
        self.discs[i].radius > GONE
    }

    pub fn follow(&mut self, water: &mut Water) {
        for disc in self.discs.iter_mut().filter(|d| d.radius > GONE) {
            water.carry(disc);
        }
    }

    /// struck: told of each blow.
    pub fn advance(&mut self, dt: f32, struck: impl FnMut(Blow)) {
        let blend = 1.0 - (-GROWTH * dt).exp();
        for (disc, &size) in self.discs.iter_mut().zip(&self.sizes) {
            disc.radius += blend * (size - disc.radius);
        }
        for (disc, angle) in self.discs.iter_mut().zip(&mut self.angles) {
            if disc.radius > GONE {
                let velocity = disc.velocity;
                add(&mut disc.centre, dt, velocity);
                *angle += dt * disc.spin;
            }
        }
        self.meet(struck);
    }

    /// What overlaps moves apart, and what closes in bounces.
    fn meet(&mut self, mut struck: impl FnMut(Blow)) {
        for i in 0..self.discs.len() {
            if !self.is_there(i) {
                continue;
            }
            for j in i + 1..self.discs.len() {
                if self.is_there(j) {
                    let (first, second) = self.discs.split_at_mut(j);
                    if let Some([a, b]) = collide(&mut first[i], &mut second[0]) {
                        struck(Blow { who: i, speed: a });
                        struck(Blow { who: j, speed: b });
                    }
                }
            }
            if let Some(speed) = land(&mut self.discs[i]) {
                struck(Blow { who: i, speed });
            }
        }
    }

    /// Pushes everything away from a point, as the wave of a falling drop does. speed: m/s, close to it.
    pub fn push_from(&mut self, [x, y]: Vector, speed: f32) {
        for disc in self.discs.iter_mut().filter(|d| d.radius > GONE) {
            let away = [disc.centre[0] - x, disc.centre[1] - y];
            let distance = away[0].hypot(away[1]).max(1e-6);
            let gain = speed * (-(distance / 0.35).powi(2)).exp() / distance;
            add(&mut disc.velocity, gain, away);
        }
    }

    /// Which one is under a point.
    pub fn under(&self, [x, y]: Vector) -> Option<usize> {
        (0..self.discs.len())
            .filter(|&i| self.is_there(i))
            .find(|&i| {
                let disc = &self.discs[i];
                (disc.centre[0] - x).hypot(disc.centre[1] - y) < disc.radius
            })
    }
}

/// a += f b
fn add(a: &mut Vector, f: f32, b: Vector) {
    a[0] += f * b[0];
    a[1] += f * b[1];
}

/// Total change of speed of a meeting, from how fast it closes.
fn bounce(closing: f32) -> f32 {
    closing.max(0.0) + BOUNCE * (closing - FILM).max(0.0)
}

/// Changes of speed of two discs that meet.
fn collide(a: &mut Disc, b: &mut Disc) -> Option<[f32; 2]> {
    let x = [b.centre[0] - a.centre[0], b.centre[1] - a.centre[1]];
    let distance = x[0].hypot(x[1]).max(1e-6);
    let overlap = a.radius + b.radius - distance;
    if overlap <= 0.0 {
        return None;
    }
    let n = x.map(|x| x / distance);
    let (ma, mb) = (a.radius * a.radius, b.radius * b.radius);
    let (sa, sb) = (mb / (ma + mb), ma / (ma + mb));
    let closing = (a.velocity[0] - b.velocity[0]) * n[0] + (a.velocity[1] - b.velocity[1]) * n[1];
    let blow = bounce(closing);
    add(&mut a.centre, -sa * overlap, n);
    add(&mut b.centre, sb * overlap, n);
    add(&mut a.velocity, -sa * blow, n);
    add(&mut b.velocity, sb * blow, n);
    (closing > FILM).then_some([sa * blow, sb * blow])
}

/// Change of speed of a disc that meets the shore.
fn land(disc: &mut Disc) -> Option<f32> {
    let distance = disc.centre[0].hypot(disc.centre[1]).max(1e-6);
    let overlap = distance + disc.radius - 1.0;
    if overlap <= 0.0 {
        return None;
    }
    let n = disc.centre.map(|x| x / distance);
    let closing = disc.velocity[0] * n[0] + disc.velocity[1] * n[1];
    let blow = bounce(closing);
    add(&mut disc.centre, -overlap, n);
    add(&mut disc.velocity, -blow, n);
    (closing > FILM).then_some(blow)
}
