//! Chance.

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
}
