//! Points and vectors of space.

pub type Vector = [f32; 3];

#[inline(always)]
pub fn sub(a: Vector, b: Vector) -> Vector {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline(always)]
pub fn scale(f: f32, a: Vector) -> Vector {
    [f * a[0], f * a[1], f * a[2]]
}

#[inline(always)]
pub fn dot(a: Vector, b: Vector) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline(always)]
pub fn cross(a: Vector, b: Vector) -> Vector {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

/// a += f b
#[inline(always)]
pub fn add(a: &mut Vector, f: f32, b: Vector) {
    for d in 0..3 {
        a[d] += f * b[d];
    }
}
