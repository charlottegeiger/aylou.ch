//! Bowls drift on a pond and ring when they touch. Few laws, and no chance: the water flows, what floats follows it and
//! pushes it back, what meets bounces, and every blow rings. Where the first drop falls decides the rest.
//!
//! The clock is the sound card: the browser asks for samples (`render`), and the world advances as they are made.
//! `static/bassin/` draws it. For the ear alone: cargo run --release -p pond --example record -- pond.wav

mod bronze;
mod chord;
mod floating;
mod flower;
mod flute;
mod orchestra;
mod pond;
mod room;
mod tuning;
mod water;

pub use orchestra::BLOCK;
pub use pond::{Pond, Settings};

/// Creates a pond that lives as long as the page. rate: samples per second.
#[unsafe(no_mangle)]
pub extern "C" fn create(rate: f32) -> &'static mut Pond {
    Box::leak(Box::new(Pond::new(rate)))
}

/// See Settings.
#[unsafe(no_mangle)]
pub extern "C" fn set(pond: &mut Pond, current: f32, bowls: f32, voice: f32, light: f32) {
    pond.set(Settings {
        current,
        bowls,
        voice,
        light,
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn touch(pond: &mut Pond, x: f32, y: f32) {
    pond.touch([x, y]);
}

#[unsafe(no_mangle)]
pub extern "C" fn stir(pond: &mut Pond, x: f32, y: f32, vx: f32, vy: f32) {
    pond.stir([x, y], [vx, vy]);
}

#[unsafe(no_mangle)]
pub extern "C" fn strike_gong(pond: &mut Pond) {
    pond.strike_gong();
}

/// Makes the next 128 samples: those of the left, then those of the right.
#[unsafe(no_mangle)]
pub extern "C" fn render(pond: &mut Pond) -> *const f32 {
    pond.render().as_flattened().as_ptr()
}

/// How many things float; the last one is the flower.
#[unsafe(no_mangle)]
pub extern "C" fn floating_count() -> usize {
    pond::FLOATING
}

/// Five numbers for each: x, y, radius, angle, loudness.
#[unsafe(no_mangle)]
pub extern "C" fn floating(pond: &mut Pond) -> *const f32 {
    pond.look().as_flattened().as_ptr()
}

/// How open the flower is, from 0 to 1.
#[unsafe(no_mangle)]
pub extern "C" fn bloom(pond: &Pond) -> f32 {
    pond.bloom()
}

/// Cells along a side of the square of water.
#[unsafe(no_mangle)]
pub extern "C" fn cells() -> usize {
    water::CELLS
}

/// The velocity of the water in each cell, along x and along y.
#[unsafe(no_mangle)]
pub extern "C" fn water_x(pond: &Pond) -> *const f32 {
    pond.water().0.as_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn water_y(pond: &Pond) -> *const f32 {
    pond.water().1.as_ptr()
}
