use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn to_rgba(path: &Path) -> Result<(Vec<u8>, u32, u32), String> {
    let img = image::open(path).map_err(|e| format!("decode {}: {e}", path.display()))?;
    let rgba = img.to_rgba8();
    let (width, height) = (rgba.width(), rgba.height());
    Ok((rgba.into_raw(), width, height))
}

fn encode_webp(rgba: &[u8], width: u32, height: u32, quality: f32) -> Result<Vec<u8>, String> {
    let encoder = webp::Encoder::from_rgba(rgba, width, height);
    Ok(encoder.encode(quality).to_vec())
}

fn encode_avif(rgba: &[u8], width: u32, height: u32, quality: f32) -> Result<Vec<u8>, String> {
    let pixels: Vec<rgb::RGBA8> = rgba
        .chunks_exact(4)
        .map(|p| rgb::RGBA8::new(p[0], p[1], p[2], p[3]))
        .collect();
    let image = ravif::Img::new(pixels.as_slice(), width as usize, height as usize);
    ravif::Encoder::new()
        .with_quality(quality)
        .with_speed(5)
        .encode_rgba(image)
        .map(|encoded| encoded.avif_file)
        .map_err(|e| format!("encode avif: {e}"))
}

fn process_file(input: &Path, out_dir: &Path, quality: f32) -> Result<(), String> {
    let (rgba, width, height) = to_rgba(input)?;
    let stem = input
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "invalid input filename".to_string())?;
    fs::create_dir_all(out_dir).map_err(|e| format!("create out dir: {e}"))?;

    let avif = encode_avif(&rgba, width, height, quality)?;
    let webp = encode_webp(&rgba, width, height, quality)?;

    let avif_path = out_dir.join(format!("{stem}.avif"));
    let webp_path = out_dir.join(format!("{stem}.webp"));
    fs::write(&avif_path, &avif).map_err(|e| format!("write avif: {e}"))?;
    fs::write(&webp_path, &webp).map_err(|e| format!("write webp: {e}"))?;

    println!(
        "{{\"avif\":\"{}\",\"avifBytes\":{},\"webp\":\"{}\",\"webpBytes\":{},\"width\":{},\"height\":{}}}",
        avif_path.display(),
        avif.len(),
        webp_path.display(),
        webp.len(),
        width,
        height
    );
    Ok(())
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 3 {
        eprintln!("usage: unimart-codec <input-image> <output-dir> [quality=82]");
        std::process::exit(2);
    }
    let input = PathBuf::from(&args[1]);
    let out_dir = PathBuf::from(&args[2]);
    let quality = args
        .get(3)
        .and_then(|v| v.parse::<f32>().ok())
        .unwrap_or(82.0);
    if let Err(error) = process_file(&input, &out_dir, quality) {
        eprintln!("{{\"error\":\"{}\"}}", error.replace('"', "'"));
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        std::env::temp_dir().join(format!("unimart-codec-test-{nanos}"))
    }

    #[test]
    fn encodes_avif_and_webp_from_png() {
        let dir = temp_dir();
        fs::create_dir_all(&dir).unwrap();
        let input = dir.join("sample.png");
        let image: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_fn(64, 48, |x, y| Rgba([(x * 4) as u8, (y * 5) as u8, 120, 255]));
        image.save(&input).unwrap();

        let out_dir = dir.join("out");
        process_file(&input, &out_dir, 70.0).unwrap();

        let avif = fs::read(out_dir.join("sample.avif")).unwrap();
        let webp = fs::read(out_dir.join("sample.webp")).unwrap();
        assert!(avif.len() > 16);
        assert!(webp.len() > 16);
        assert_eq!(&avif[4..8], b"ftyp");
        assert_eq!(&webp[0..4], b"RIFF");
        fs::remove_dir_all(&dir).ok();
    }
}
