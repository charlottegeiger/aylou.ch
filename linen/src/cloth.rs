//! The cloth: a grid of masses joined by nearly inextensible threads (XPBD, Macklin 2016).
//! It floats without weight. A tether holds its centre of mass and nothing else: the cloth is free
//! to fold, flip and tangle, and nothing reminds it of its flat shape.

use crate::fluid::Fluid;
use crate::vector::{Vector, add, cross, dot, scale, sub};

/// kg/m³
const AIR: f32 = 1.2;
/// kg/m²
const MASS: f32 = 0.16;
/// Compliances, for threads 1 m apart and for bends 1 m long.
const SHEAR: f32 = 1.73e-3;
const BENDING: f32 = 22.2;

pub struct Weave {
    /// m
    pub size: [f32; 2],
    /// m, between two threads
    pub spacing: f32,
    /// m
    pub thickness: f32,
    /// Length of the bending links, in threads.
    pub bend: usize,
    /// Parts of a step.
    pub substeps: usize,
    /// Steps between two searches for the points about to touch.
    pub lookout: usize,
}

#[derive(Clone, Copy)]
enum Kind {
    Thread,
    Shear,
    Bend,
}

struct Link {
    a: u32,
    b: u32,
    length: f32,
    kind: Kind,
}

pub struct Cloth {
    weave: Weave,
    pub columns: usize,
    pub rows: usize,
    pub points: Vec<Vector>,
    before: Vec<Vector>,
    velocity: Vec<Vector>,
    air: Vec<Vector>,
    normal: Vec<Vector>,
    impulse: Vec<Vector>,
    links: Vec<Link>,
    neighbours: Neighbours,
    steps: usize,
}

impl Cloth {
    /// random: numbers between 0 and 1, for a sheet that is never quite the same.
    pub fn new(weave: Weave, mut random: impl FnMut() -> f32) -> Self {
        let [columns, rows] = weave.size.map(|s| (s / weave.spacing).round() as usize + 1);
        let n = columns * rows;
        let points = (0..n)
            .map(|k| {
                let x = ((k % columns) as f32 - (columns - 1) as f32 / 2.0) * weave.spacing;
                let y = ((rows - 1) as f32 / 2.0 - (k / columns) as f32) * weave.spacing;
                let wave =
                    0.10 * (2.3 * x + 1.9 * y + 0.4).sin() + 0.07 * (3.9 * y - 1.7 * x).sin();
                [0.86 * x, 0.84 * y, wave + 0.004 * random()]
            })
            .collect();
        let zero = || vec![[0.0; 3]; n];
        Self {
            links: links(columns, rows, &weave),
            neighbours: Neighbours::new(n),
            weave,
            columns,
            rows,
            points,
            before: zero(),
            velocity: zero(),
            air: zero(),
            normal: zero(),
            impulse: zero(),
            steps: 0,
        }
    }

    pub fn spacing(&self) -> f32 {
        self.weave.spacing
    }

    fn update_normals(&mut self) {
        let (columns, rows, p) = (self.columns, self.rows, &self.points[..]);
        for (k, normal) in self.normal.iter_mut().enumerate() {
            let (i, j) = (k % columns, k / columns);
            let left = if i > 0 { k - 1 } else { k };
            let right = if i < columns - 1 { k + 1 } else { k };
            let above = if j > 0 { k - columns } else { k };
            let below = if j < rows - 1 { k + columns } else { k };
            let n = cross(sub(p[right], p[left]), sub(p[above], p[below]));
            *normal = scale(1.0 / (dot(n, n).sqrt() + 1e-12), n);
        }
    }

    /// dt: s; tether: 1/s², its angular frequency squared; stiffness: of the folds.
    pub fn advance(&mut self, dt: f32, fluid: &mut Fluid, stiffness: f32, tether: f32) {
        let Weave {
            spacing,
            thickness,
            bend,
            substeps,
            lookout,
            ..
        } = self.weave;
        let h = dt / substeps as f32;
        for (air, &p) in self.air.iter_mut().zip(&self.points) {
            *air = fluid.sample(p);
        }
        self.update_normals();
        if self.steps.is_multiple_of(lookout) {
            self.neighbours
                .find(&self.points, self.columns, 2.0 * thickness);
        }
        self.steps += 1;
        self.impulse.fill([0.0; 3]);
        // For the same cloth at any spacing, a sheared link of length l stores an energy in l² and a bent one in l⁶.
        let compliance = [
            0.0,
            SHEAR * spacing.powi(2),
            BENDING * (bend as f32 * spacing).powi(6) / stiffness,
        ];
        let share = compliance.map(|c| 1.0 / (2.0 + c / (h * h)));
        for substep in 0..substeps {
            self.fly(h, tether);
            // Alternating the sweep direction keeps the cloth from drifting to one side.
            if substep % 2 == 0 {
                self.links
                    .iter()
                    .for_each(|link| pull(&mut self.points, link, &share));
            } else {
                self.links
                    .iter()
                    .rev()
                    .for_each(|link| pull(&mut self.points, link, &share));
            }
            self.part_layers();
            for ((v, &p), &q) in self.velocity.iter_mut().zip(&self.points).zip(&self.before) {
                *v = scale(1.0 / h, sub(p, q));
            }
        }
        // Action and reaction: the momentum the cloth took from the air is lost by the air.
        let reaction = -MASS * spacing.powi(2) / (AIR * fluid.cell_volume());
        for (&p, &impulse) in self.points.iter().zip(&self.impulse) {
            fluid.add_velocity(p, scale(reaction, impulse));
        }
    }

    /// Lets each point go where the air, the tether and its own speed take it in a time h, whatever the threads say.
    fn fly(&mut self, h: f32, tether: f32) {
        let mut recall = [0.0; 3];
        for &p in &self.points {
            add(&mut recall, 1.0, p);
        }
        let recall = scale(-h * tether / self.points.len() as f32, recall);
        let tangent_drag = 1.0 - (-0.35 * h).exp();
        let exposure = AIR / MASS * h;
        let fastest = 0.35 * self.weave.thickness / h;
        let points = self.points.iter_mut().zip(&mut self.before);
        let moves = self.velocity.iter_mut().zip(&mut self.impulse);
        let winds = self.air.iter().zip(&self.normal);
        for (((p, before), (v, impulse)), (&air, &normal)) in points.zip(moves).zip(winds) {
            // Air pushes mostly face-on: pressure proportional to the normal relative wind.
            let wind = sub(air, *v);
            let facing = dot(wind, normal);
            let normal_drag = 1.0 - (-exposure * (0.25 + facing.abs())).exp();
            let mut push = scale(tangent_drag, wind);
            add(&mut push, (normal_drag - tangent_drag) * facing, normal);
            add(impulse, 1.0, push);
            add(v, 1.0, push);
            add(v, 1.0, recall);
            let square = dot(*v, *v);
            if square > fastest * fastest {
                *v = scale(fastest / square.sqrt(), *v);
            }
            *before = *p;
            add(p, h, *v);
        }
    }

    /// Two layers that touch are pushed apart, and drag each other along.
    fn part_layers(&mut self) {
        let (p, q, thickness) = (
            &mut self.points[..],
            &mut self.before[..],
            self.weave.thickness,
        );
        for &(a, b) in &self.neighbours.pairs {
            let (a, b) = (a as usize, b as usize);
            let x = sub(p[b], p[a]);
            let square = dot(x, x);
            if square >= thickness * thickness || square < 1e-12 {
                continue;
            }
            let distance = square.sqrt();
            let f = 0.5 * (distance - thickness) / distance;
            add(&mut p[a], f, x);
            add(&mut p[b], -f, x);
            let slip = sub(sub(p[b], q[b]), sub(p[a], q[a]));
            add(&mut q[a], -0.125, slip);
            add(&mut q[b], 0.125, slip);
        }
    }

    /// Positions padded with one extrapolated point, so that the smoothed surface reaches the border.
    pub fn pad(&self, padded: &mut [[f32; 4]]) {
        let (columns, rows) = (self.columns, self.rows);
        let width = columns + 2;
        let beyond = |a: [f32; 4], b: [f32; 4]| std::array::from_fn(|d| 2.0 * a[d] - b[d]);
        for (k, &[x, y, z]) in self.points.iter().enumerate() {
            padded[(k / columns + 1) * width + k % columns + 1] = [x, y, z, 0.0];
        }
        for row in padded.chunks_exact_mut(width).skip(1).take(rows) {
            row[0] = beyond(row[1], row[2]);
            row[width - 1] = beyond(row[width - 2], row[width - 3]);
        }
        for i in 0..width {
            padded[i] = beyond(padded[i + width], padded[i + 2 * width]);
            let last = i + width * (rows + 1);
            padded[last] = beyond(padded[last - width], padded[last - 2 * width]);
        }
    }
}

/// Threads, bias, then bending (points further apart, very soft).
fn links(columns: usize, rows: usize, weave: &Weave) -> Vec<Link> {
    let (columns, rows, bend) = (columns as i32, rows as i32, weave.bend as i32);
    let mut links = Vec::new();
    for (di, dj, kind) in [
        (1, 0, Kind::Thread),
        (0, 1, Kind::Thread),
        (1, 1, Kind::Shear),
        (-1, 1, Kind::Shear),
        (bend, 0, Kind::Bend),
        (0, bend, Kind::Bend),
    ] {
        let length = (di as f32).hypot(dj as f32) * weave.spacing;
        for j in 0..rows - dj {
            for i in 0.max(-di)..columns.min(columns - di) {
                let a = j * columns + i;
                let b = a + dj * columns + di;
                links.push(Link {
                    a: a as u32,
                    b: b as u32,
                    length,
                    kind,
                });
            }
        }
    }
    links
}

/// Brings the two ends of a link closer to its length. share: what each kind of link corrects at each end.
#[inline(always)]
fn pull(points: &mut [Vector], link: &Link, share: &[f32; 3]) {
    let (a, b) = (link.a as usize, link.b as usize);
    let x = sub(points[b], points[a]);
    let length = dot(x, x).sqrt() + 1e-12;
    let f = (length - link.length) / length * share[link.kind as usize];
    add(&mut points[a], f, x);
    add(&mut points[b], -f, x);
}

/// Points close in space but far apart on the cloth: they must not pass through each other.
struct Neighbours {
    pairs: Vec<(u32, u32)>,
    /// A hash table of the cubes of space: where the points of each one start in `order`.
    start: Vec<u32>,
    order: Vec<u32>,
    cube_of: Vec<u32>,
}

impl Neighbours {
    fn new(points: usize) -> Self {
        Self {
            pairs: Vec::new(),
            start: vec![0; (2 * points).next_power_of_two() + 1],
            order: vec![0; points],
            cube_of: vec![0; points],
        }
    }

    fn find(&mut self, points: &[Vector], columns: usize, radius: f32) {
        let mask = self.start.len() - 2;
        let cube = |p: Vector| p.map(|x| (x / radius).floor() as i32);
        let hash = |[x, y, z]: [i32; 3]| {
            let mixed =
                x.wrapping_mul(73856093) ^ y.wrapping_mul(19349663) ^ z.wrapping_mul(83492791);
            mixed as usize & mask
        };
        self.start.fill(0);
        for (&p, slot) in points.iter().zip(&mut self.cube_of) {
            let h = hash(cube(p));
            *slot = h as u32;
            self.start[h] += 1;
        }
        let mut total = 0;
        for start in &mut self.start {
            total += *start;
            *start = total;
        }
        for (k, &h) in self.cube_of.iter().enumerate() {
            let start = &mut self.start[h as usize];
            *start -= 1;
            self.order[*start as usize] = k as u32;
        }
        self.pairs.clear();
        for (k, &p) in points.iter().enumerate() {
            let [x, y, z] = cube(p);
            let (i, j) = (k % columns, k / columns);
            // Half of the neighbouring cubes is enough: each pair is seen from one of its two cubes.
            for e in 13..27 {
                let h = hash([x + e % 3 - 1, y + e / 3 % 3 - 1, z + e / 9 - 1]);
                for &other in &self.order[self.start[h] as usize..self.start[h + 1] as usize] {
                    let l = other as usize;
                    if e == 13 && l <= k {
                        continue;
                    }
                    let d = sub(points[l], p);
                    if dot(d, d) > radius * radius {
                        continue;
                    }
                    if (l % columns).abs_diff(i) <= 2 && (l / columns).abs_diff(j) <= 2 {
                        continue;
                    }
                    self.pairs.push((k as u32, other));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_threads_hardly_stretch_in_the_wind() {
        let weave = Weave {
            size: [5.2, 3.8],
            spacing: 0.1,
            thickness: 0.06,
            bend: 2,
            substeps: 3,
            lookout: 3,
        };
        let mut air = Fluid::new([16, 8, 8], 0.1);
        let mut cloth = Cloth::new(weave, || 0.5);
        for i in 0..900 {
            if i % 3 == 0 {
                air.advance(0.9);
            }
            cloth.advance(1.0 / 30.0, &mut air, 0.25, 16.5);
        }
        let threads = cloth
            .links
            .iter()
            .filter(|l| matches!(l.kind, Kind::Thread));
        let stretch = threads.clone().map(|l| {
            let x = sub(cloth.points[l.b as usize], cloth.points[l.a as usize]);
            dot(x, x).sqrt() / l.length
        });
        let mean = stretch.sum::<f32>() / threads.count() as f32;
        assert!((mean - 1.0).abs() < 0.03, "{mean}");
        let depth = cloth.points.iter().map(|p| p[2].abs()).fold(0.0, f32::max);
        assert!((0.1..4.0).contains(&depth), "{depth}");
    }

    #[test]
    fn only_distant_parts_of_the_cloth_are_neighbours() {
        let mut points: Vec<Vector> = (0..100)
            .map(|k| [(k % 10) as f32, (k / 10) as f32, 0.0])
            .collect();
        points[99] = [0.2, 0.0, 0.0]; // the last corner folded onto the first
        let mut neighbours = Neighbours::new(100);
        neighbours.find(&points, 10, 0.5);
        assert_eq!(neighbours.pairs.len(), 1);
        let (a, b) = neighbours.pairs[0];
        assert_eq!((a.min(b), a.max(b)), (0, 99));
    }
}
