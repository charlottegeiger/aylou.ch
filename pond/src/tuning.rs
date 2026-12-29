//! How the bowls are tuned. The light of the day chooses the scale, always of five notes above D, so that any two
//! bowls agree; the size of a bowl follows from its note, as in bronze: twice as wide, two octaves lower.

/// Semitones above D, from dawn to night. From one to the next, a note or two move by a step.
const SCALES: [[f32; 5]; 4] = [
    [0.0, 2.0, 4.0, 7.0, 9.0],  // dawn: open and bright
    [0.0, 2.0, 5.0, 7.0, 10.0], // day: suspended
    [0.0, 3.0, 5.0, 7.0, 10.0], // evening: the scale of the flute of the home page
    [0.0, 2.0, 3.0, 7.0, 8.0],  // night: darker
];
/// Hz, D3
const LOW: f32 = 146.83;
/// m, radius of a bowl tuned to it
const WIDEST: f32 = 0.165;
/// Notes that the bowls share.
const SPREAD: usize = 13;

/// light: 0 at dawn, 1 at night.
fn scale(light: f32) -> &'static [f32; 5] {
    &SCALES[((light * 4.0) as usize).min(3)]
}

/// Hz, of a step of the scale above D3.
pub fn pitch(step: usize, light: f32) -> f32 {
    LOW * 2f32.powf((step / 5) as f32 + scale(light)[step % 5] / 12.0)
}

/// Step of the bowl of index i. Each new one falls in the widest gap left by the others, by the golden ratio.
/// voice: 0 for wide and low bowls, 1 for small and clear ones.
pub fn step(i: usize, voice: f32) -> usize {
    let even = (i as f32 * 0.618_034 + 0.3).fract();
    (even * SPREAD as f32) as usize + (voice * 9.0).round() as usize
}

/// m
pub fn radius(pitch: f32) -> f32 {
    WIDEST * (LOW / pitch).sqrt()
}

/// The two notes that colour the still chord, in Hz.
pub fn colours(light: f32) -> [f32; 2] {
    let scale = scale(light);
    [scale[2], scale[4]].map(|s| LOW * 2f32.powf(s / 12.0))
}
