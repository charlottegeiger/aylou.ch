//! The linen, the air and the dust, advanced together. The browser calls the functions at the end of this file;
//! `static/lin/world.js` gives them their JavaScript face.

mod cloth;
mod dust;
mod flakes;
mod fluid;
mod fourier;
mod grains;
mod vector;

use cloth::{Cloth, Weave};
use dust::Random;
use flakes::Flakes;
use fluid::Fluid;
use grains::{Grains, View};

enum Dust {
    Grains(Grains),
    Flakes(Flakes),
}

pub struct World {
    /// s, one step
    dt: f32,
    /// Steps of the cloth for one of the air.
    every: usize,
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
    /// For powerful graphics cards and for the film.
    fn fine(seed: u32) -> Self {
        let mut random = Random::new(seed);
        let weave = Weave {
            size: [2.6, 1.9],
            spacing: 0.034,
            thickness: 0.0313,
            bend: 3,
            substeps: 9,
            lookout: 1,
        };
        let flakes = Flakes::new(&mut random);
        Self::new(
            1.0 / 60.0,
            1,
            [32, 16, 16],
            weave,
            Dust::Flakes(flakes),
            random,
        )
    }

    /// For any machine.
    fn light(seed: u32) -> Self {
        let weave = Weave {
            size: [5.2, 3.8],
            spacing: 0.1,
            thickness: 0.06,
            bend: 2,
            substeps: 3,
            lookout: 3,
        };
        Self::new(
            1.0 / 30.0,
            3,
            [16, 8, 8],
            weave,
            Dust::Grains(Grains::default()),
            Random::new(seed),
        )
    }

    fn new(
        dt: f32,
        every: usize,
        grid: [usize; 3],
        weave: Weave,
        dust: Dust,
        mut random: Random,
    ) -> Self {
        let cloth = Cloth::new(weave, || random.next());
        let mut points = vec![[0.0; 4]; (cloth.columns + 2) * (cloth.rows + 2)];
        cloth.pad(&mut points);
        Self {
            dt,
            every,
            steps: 0,
            fluid: Fluid::new(grid, every as f32 * dt),
            cloth,
            dust,
            random,
            before: points.clone(),
            after: points.clone(),
            shown: points,
        }
    }

    fn step(&mut self, wind: f32, stiffness: f32, tether: f32, dust: f32) {
        if self.steps.is_multiple_of(self.every) {
            self.fluid.advance(wind);
        }
        self.steps += 1;
        self.cloth
            .advance(self.dt, &mut self.fluid, stiffness, tether);
        match &mut self.dust {
            Dust::Grains(grains) => grains.advance(self.dt, &self.fluid, dust, &mut self.random),
            Dust::Flakes(flakes) => flakes.advance(self.dt, &self.fluid, dust, &mut self.random),
        }
        std::mem::swap(&mut self.before, &mut self.after);
        self.cloth.pad(&mut self.after);
    }
}

/// Creates a world that lives as long as the page.
#[unsafe(no_mangle)]
pub extern "C" fn create(fine: bool, seed: u32) -> &'static mut World {
    Box::leak(Box::new(if fine {
        World::fine(seed)
    } else {
        World::light(seed)
    }))
}

#[unsafe(no_mangle)]
pub extern "C" fn dt(world: &World) -> f32 {
    world.dt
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
    world
        .fluid
        .stir([x, y], [vx, vy], radius, strength, world.dt);
}

/// Tells the dust what the lens sees; see View.
#[unsafe(no_mangle)]
pub extern "C" fn look(world: &mut World, x: f32, y: f32, eye: f32, wall: f32) {
    if let Dust::Grains(grains) = &mut world.dust {
        grains.look(
            View {
                field: [x, y],
                eye,
                wall,
            },
            &mut world.random,
        );
    }
}

/// The padded points of the cloth, four numbers each, on their way from the step before last (0) to the last one (1).
#[unsafe(no_mangle)]
pub extern "C" fn points(world: &mut World, progress: f32) -> *const [f32; 4] {
    for ((shown, before), after) in world.shown.iter_mut().zip(&world.before).zip(&world.after) {
        *shown = std::array::from_fn(|d| before[d] + progress * (after[d] - before[d]));
    }
    world.shown.as_ptr()
}

/// The dust, twelve numbers a speck; see Grain and Flake.
#[unsafe(no_mangle)]
pub extern "C" fn dust(world: &World) -> *const f32 {
    match &world.dust {
        Dust::Grains(grains) => grains.all.as_ptr().cast(),
        Dust::Flakes(flakes) => flakes.all.as_ptr().cast(),
    }
}

/// How many specks to draw for a dust setting.
#[unsafe(no_mangle)]
pub extern "C" fn dust_count(world: &World, setting: f32) -> usize {
    match &world.dust {
        Dust::Grains(grains) => grains.count(setting),
        Dust::Flakes(_) => flakes::count(setting),
    }
}

/// s, the clock of the dust
#[unsafe(no_mangle)]
pub extern "C" fn time(world: &World) -> f32 {
    match &world.dust {
        Dust::Grains(grains) => grains.time,
        Dust::Flakes(_) => 0.0,
    }
}
