//! The linen, the air and the dust, advanced together. The browser calls the functions at the end of this file;
//! `static/lin/world.js` gives them their JavaScript face.

mod cloth;
mod dust;
mod fluid;
mod fourier;
mod random;
mod vector;

use cloth::{Cloth, Weave};
use dust::{Dust, Grain, View};
use fluid::Fluid;
use random::Random;

/// s, one step
const DT: f32 = 1.0 / 30.0;
/// Steps of the cloth for one of the air.
const EVERY: usize = 3;
/// Cells of the air.
const GRID: [usize; 3] = [16, 8, 8];
const LINEN: Weave = Weave {
    size: [5.2, 3.8],
    spacing: 0.1,
    thickness: 0.06,
    bend: 2,
    substeps: 3,
    lookout: 3,
};

pub struct World {
    steps: usize,
    fluid: Fluid,
    cloth: Cloth,
    dust: Dust,
    random: Random,
    /// The padded points before and after the last step, and those last shown.
    before: Vec<[f32; 4]>,
    after: Vec<[f32; 4]>,
    shown: Vec<[f32; 4]>,
}

impl World {
    fn new(seed: u32) -> Self {
        let mut random = Random::new(seed);
        let cloth = Cloth::new(LINEN, || random.next());
        let mut points = vec![[0.0; 4]; (cloth.columns + 2) * (cloth.rows + 2)];
        cloth.pad(&mut points);
        Self {
            steps: 0,
            fluid: Fluid::new(GRID, EVERY as f32 * DT),
            cloth,
            dust: Dust::default(),
            random,
            before: points.clone(),
            after: points.clone(),
            shown: points,
        }
    }

    fn step(&mut self, wind: f32, stiffness: f32, tether: f32, dust: f32) {
        if self.steps.is_multiple_of(EVERY) {
            self.fluid.advance(wind);
        }
        self.steps += 1;
        self.cloth.advance(DT, &mut self.fluid, stiffness, tether);
        self.dust.advance(DT, &self.fluid, dust, &mut self.random);
        std::mem::swap(&mut self.before, &mut self.after);
        self.cloth.pad(&mut self.after);
    }
}

/// Creates a world that lives as long as the page.
#[unsafe(no_mangle)]
pub extern "C" fn create(seed: u32) -> &'static mut World {
    Box::leak(Box::new(World::new(seed)))
}

#[unsafe(no_mangle)]
pub extern "C" fn dt() -> f32 {
    DT
}

#[unsafe(no_mangle)]
pub extern "C" fn columns(world: &World) -> usize {
    world.cloth.columns
}

#[unsafe(no_mangle)]
pub extern "C" fn rows(world: &World) -> usize {
    world.cloth.rows
}

#[unsafe(no_mangle)]
pub extern "C" fn spacing(world: &World) -> f32 {
    world.cloth.spacing()
}

/// wind: m/s; stiffness: of the folds; tether: 1/s², see Cloth::advance; dust: 1 for the usual amount.
#[unsafe(no_mangle)]
pub extern "C" fn step(world: &mut World, wind: f32, stiffness: f32, tether: f32, dust: f32) {
    world.step(wind, stiffness, tether, dust);
}

/// See Fluid::stir; for one step.
#[unsafe(no_mangle)]
pub extern "C" fn stir(
    world: &mut World,
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    radius: f32,
    strength: f32,
) {
    world.fluid.stir([x, y], [vx, vy], radius, strength, DT);
}

/// Tells the dust what the lens sees; see View.
#[unsafe(no_mangle)]
pub extern "C" fn look(world: &mut World, x: f32, y: f32, eye: f32, wall: f32) {
    let view = View {
        field: [x, y],
        eye,
        wall,
    };
    world.dust.look(view, &mut world.random);
}

/// The padded points of the cloth, four numbers each, on their way from the step before last (0) to the last one (1).
#[unsafe(no_mangle)]
pub extern "C" fn points(world: &mut World, progress: f32) -> *const [f32; 4] {
    for ((shown, before), after) in world.shown.iter_mut().zip(&world.before).zip(&world.after) {
        *shown = std::array::from_fn(|d| before[d] + progress * (after[d] - before[d]));
    }
    world.shown.as_ptr()
}

/// The dust, twelve numbers a grain; see Grain.
#[unsafe(no_mangle)]
pub extern "C" fn dust(world: &World) -> *const Grain {
    world.dust.grains.as_ptr()
}

/// How many grains to draw for a dust setting.
#[unsafe(no_mangle)]
pub extern "C" fn dust_count(world: &World, setting: f32) -> usize {
    world.dust.count(setting)
}

/// s, the clock of the dust
#[unsafe(no_mangle)]
pub extern "C" fn time(world: &World) -> f32 {
    world.dust.time
}
