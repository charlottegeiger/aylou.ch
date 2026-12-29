//! Records the pond without a browser: cargo run --release -p pond --example record -- pond.wav [seconds] [current bowls voice light]

use std::{env, fs, io::Write};

use pond::{BLOCK, Pond, Settings};

const RATE: u32 = 48000;

fn main() -> std::io::Result<()> {
    let mut args = env::args().skip(1);
    let path = args.next().expect("the name of the file to write");
    let numbers: Vec<f32> = args.map(|a| a.parse().expect("a number")).collect();
    let seconds = numbers.first().copied().unwrap_or(120.0);
    let mut pond = Pond::new(RATE as f32);
    if let [current, bowls, voice, light] = numbers[1.min(numbers.len())..] {
        pond.set(Settings {
            current,
            bowls,
            voice,
            light,
        });
    }
    pond.strike_gong();
    pond.touch([0.1, 0.05]);
    let mut data = Vec::new();
    for _ in 0..(seconds * RATE as f32) as usize / BLOCK {
        let (left, right) = pond.render();
        for (l, r) in left.iter().zip(right) {
            for x in [l, r] {
                data.extend_from_slice(&x.to_le_bytes());
            }
        }
    }
    let mut file = fs::File::create(path)?;
    let size = data.len() as u32;
    file.write_all(b"RIFF")?;
    file.write_all(&(36 + size).to_le_bytes())?;
    file.write_all(b"WAVEfmt ")?;
    file.write_all(&16u32.to_le_bytes())?;
    for half in [3u16, 2] {
        file.write_all(&half.to_le_bytes())?; // floating point numbers, two sides
    }
    file.write_all(&RATE.to_le_bytes())?;
    file.write_all(&(RATE * 8).to_le_bytes())?;
    file.write_all(&[8, 0, 32, 0])?;
    file.write_all(b"data")?;
    file.write_all(&size.to_le_bytes())?;
    file.write_all(&data)?;
    let mut blows = pond.blows;
    blows.sort_by(f32::total_cmp);
    let at = |share: f32| {
        blows
            .get((share * blows.len() as f32) as usize)
            .copied()
            .unwrap_or(0.0)
    };
    let often = blows.len() as f32 / seconds * 60.0;
    println!(
        "{often:.0} blows per minute; speeds: {:.3} {:.3} {:.3} m/s",
        at(0.1),
        at(0.5),
        at(0.9)
    );
    Ok(())
}
