//! Photos stuck on a trip's map as stamps: a small JPEG copy of each in
//! `photos/<trip id>/`, without the place, time and camera the original
//! records. The original is only read.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;

use crate::routing::Coord;
use crate::store;
use crate::trips;

/// macOS's own picture tool: it reads HEIC, which no crate here does.
const SIPS: &str = "/usr/bin/sips";
/// A copy's longer side in pixels, at most: a stamp prints a tenth of
/// that wide.
const LONG_SIDE: u32 = 1200;
const QUALITY: &str = "85";
/// What a photo's file name ends with, in lower case.
const KINDS: [&str; 4] = ["heic", "heif", "jpg", "jpeg"];

pub fn dir() -> PathBuf {
    store::data_dir().join("photos")
}

/// What adding one file came to.
#[derive(Serialize, Debug, PartialEq)]
#[serde(untagged)]
pub enum Added {
    /// `file` is the copy's name in the trip's folder, `width` and
    /// `height` its size in pixels, and `lng_lat` where the photo says
    /// it was taken, if it says.
    #[serde(rename_all = "camelCase")]
    Photo {
        name: String,
        file: String,
        width: u32,
        height: u32,
        lng_lat: Option<Coord>,
    },
    /// `name` could not be added, and why.
    Failed { name: String, error: String },
}

/// The folder of trip `id`'s photos in `dir`.
fn folder(dir: &Path, id: &str) -> Result<PathBuf, String> {
    // Ids come from the front end: stay inside the photos folder.
    let ok = !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    ok.then(|| dir.join(id))
        .ok_or_else(|| format!("无效的出行 id：{id}"))
}

/// Whether `file` can name a copy: `ph` and a number, as `add` names them.
pub fn is_file_name(file: &str) -> bool {
    number_of(file).is_some()
}

fn number_of(file: &str) -> Option<u32> {
    let digits = file.strip_prefix("ph")?.strip_suffix(".jpg")?;
    let plain =
        !digits.is_empty() && digits.len() <= 9 && digits.bytes().all(|b| b.is_ascii_digit());
    plain.then(|| digits.parse().ok()).flatten()
}

/// The JPEG of photo `file` of trip `id`.
pub fn picture(dir: &Path, id: &str, file: &str) -> Result<Vec<u8>, String> {
    if !is_file_name(file) {
        return Err(format!("无效的照片文件名：{file}"));
    }
    fs::read(folder(dir, id)?.join(file)).map_err(|e| format!("读不到照片：{e}"))
}

/// Copies each of `sources` into trip `id`'s folder in `dir`, one
/// answer a source, in their order. A source that cannot be added
/// does not stop the others.
pub fn add(dir: &Path, id: &str, sources: &[PathBuf]) -> Result<Vec<Added>, String> {
    let folder = folder(dir, id)?;
    fs::create_dir_all(&folder).map_err(|e| format!("建不了照片文件夹：{e}"))?;
    // Numbers are never used twice, so undoing a delete finds its file.
    let mut next = fs::read_dir(&folder)
        .map_err(|e| format!("读不到照片文件夹：{e}"))?
        .filter_map(|e| number_of(e.ok()?.file_name().to_str()?))
        .max()
        .map_or(1, |n| n + 1);
    let added = sources
        .iter()
        .map(|source| {
            let name = source
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let file = format!("ph{next}.jpg");
            match copy(source, &folder.join(&file)) {
                Ok((width, height, lng_lat)) => {
                    next += 1;
                    Added::Photo {
                        name,
                        file,
                        width,
                        height,
                        lng_lat,
                    }
                }
                Err(error) => Added::Failed { name, error },
            }
        })
        .collect();
    Ok(added)
}

/// Writes a small upright copy of `source` to `to`, with nothing in it
/// but the picture. Its size, and where the photo was taken.
fn copy(source: &Path, to: &Path) -> Result<(u32, u32, Option<Coord>), String> {
    let kind = source
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !KINDS.contains(&kind.as_str()) {
        return Err("不是照片（只能加 HEIC 和 JPEG）".into());
    }
    let tmp = to.with_file_name(format!(".adding-{}.jpg", std::process::id()));
    let made = shrink(source, &tmp).and_then(|()| {
        let bytes = fs::read(&tmp).map_err(|e| format!("读不到转换后的照片：{e}"))?;
        let meta = read_meta(&bytes);
        let bytes = if meta.orientation > 1 {
            // sips keeps the camera's note of which way is up and leaves
            // the pixels as the sensor saw them: turn them, as the note
            // goes with the rest of what the copy must not keep.
            turn(&tmp, meta.orientation)?;
            fs::read(&tmp).map_err(|e| format!("读不到转换后的照片：{e}"))?
        } else {
            bytes
        };
        let (clean, width, height) = strip(&bytes).ok_or("转换后的照片读不懂")?;
        store::write_atomic(to, &clean).map_err(|e| format!("保存照片失败：{e}"))?;
        Ok((width, height, meta.lng_lat))
    });
    let _ = fs::remove_file(&tmp);
    made
}

fn sips(args: &[&str], file: &Path, out: Option<&Path>) -> Result<(), String> {
    let mut command = Command::new(SIPS);
    command.args(args).arg(file);
    if let Some(out) = out {
        command.arg("--out").arg(out);
    }
    let done = command
        .output()
        .map_err(|e| format!("启动不了 sips：{e}"))?;
    // sips can fail and still exit with 0: trust the file it leaves.
    let made = fs::metadata(out.unwrap_or(file)).is_ok_and(|m| m.len() > 0);
    if done.status.success() && made {
        Ok(())
    } else {
        Err("打不开这张照片".into())
    }
}

/// The longer side of the picture at `source`, in pixels.
fn long_side(source: &Path) -> Result<u32, String> {
    let told = Command::new(SIPS)
        .args(["-g", "pixelWidth", "-g", "pixelHeight"])
        .arg(source)
        .output()
        .map_err(|e| format!("启动不了 sips：{e}"))?;
    // One line a side: `  pixelWidth: 4032`.
    String::from_utf8_lossy(&told.stdout)
        .lines()
        .filter_map(|line| {
            line.trim()
                .strip_prefix("pixel")?
                .split_once(": ")?
                .1
                .parse()
                .ok()
        })
        .max()
        .filter(|&px: &u32| px > 0)
        .ok_or_else(|| "打不开这张照片".into())
}

/// A JPEG of `source` at `to`, no bigger than `LONG_SIDE` either way.
fn shrink(source: &Path, to: &Path) -> Result<(), String> {
    let _ = fs::remove_file(to);
    let mut args = vec!["-s", "format", "jpeg", "-s", "formatOptions", QUALITY];
    // sips would also blow a small picture up to the size asked for.
    let limit = LONG_SIDE.to_string();
    if long_side(source)? > LONG_SIDE {
        args.extend(["-Z", &limit]);
    }
    sips(&args, source, Some(to))
}

/// Turns the pixels of the JPEG at `file` the way EXIF `orientation`
/// (2 to 8) says they are to be shown.
fn turn(file: &Path, orientation: u16) -> Result<(), String> {
    let (degrees, mirrored) = match orientation {
        2 => ("0", true),
        3 => ("180", false),
        4 => ("180", true),
        5 => ("90", true),
        6 => ("90", false),
        7 => ("270", true),
        8 => ("270", false),
        _ => return Ok(()),
    };
    if degrees != "0" {
        sips(&["-r", degrees], file, None)?;
    }
    if mirrored {
        sips(&["-f", "horizontal"], file, None)?;
    }
    Ok(())
}

/// What a photo's EXIF says of it that the app uses.
#[derive(Debug, PartialEq)]
struct Meta {
    /// 1 to 8; 1, or none, is upright.
    orientation: u16,
    lng_lat: Option<Coord>,
}

/// One part of a JPEG before its picture data: the marker and what
/// follows its length.
struct Segment<'a> {
    marker: u8,
    /// From the `FF` of the marker to the end of the payload.
    whole: &'a [u8],
    payload: &'a [u8],
}

/// The segment at `at`, which must be a marker with a length.
fn segment(jpeg: &[u8], at: usize) -> Option<Segment<'_>> {
    if *jpeg.get(at)? != 0xFF {
        return None;
    }
    let marker = *jpeg.get(at + 1)?;
    let len = usize::from(u16::from_be_bytes([*jpeg.get(at + 2)?, *jpeg.get(at + 3)?]));
    let whole = jpeg.get(at..at + 2 + len)?;
    (len >= 2).then(|| Segment {
        marker,
        whole,
        payload: &whole[4..],
    })
}

const SOI: [u8; 2] = [0xFF, 0xD8];
const EOI: u8 = 0xD9;
const SOS: u8 = 0xDA;
const EXIF: &[u8] = b"Exif\0\0";
const ICC: &[u8] = b"ICC_PROFILE\0";

/// Which way up a JPEG is and where it was taken, from its EXIF; a
/// JPEG without EXIF, or with EXIF that cannot be read, is upright
/// and taken nowhere.
fn read_meta(jpeg: &[u8]) -> Meta {
    let none = Meta {
        orientation: 1,
        lng_lat: None,
    };
    if !jpeg.starts_with(&SOI) {
        return none;
    }
    let mut at = 2;
    while let Some(s) = segment(jpeg, at) {
        if s.marker == SOS {
            break;
        }
        if s.marker == 0xE1
            && let Some(tiff) = s.payload.strip_prefix(EXIF)
        {
            return read_tiff(tiff).unwrap_or(none);
        }
        at += s.whole.len();
    }
    none
}

/// A TIFF's numbers, in its own byte order.
struct Tiff<'a> {
    bytes: &'a [u8],
    little: bool,
}

/// One entry of a TIFF directory.
struct Entry {
    kind: u16,
    count: u32,
    /// Where its four bytes of value, or of the offset to it, are.
    value_at: usize,
}

impl Tiff<'_> {
    fn u16(&self, at: usize) -> Option<u16> {
        let b: [u8; 2] = self.bytes.get(at..at + 2)?.try_into().ok()?;
        Some(if self.little {
            u16::from_le_bytes(b)
        } else {
            u16::from_be_bytes(b)
        })
    }

    fn u32(&self, at: usize) -> Option<u32> {
        let b: [u8; 4] = self.bytes.get(at..at + 4)?.try_into().ok()?;
        Some(if self.little {
            u32::from_le_bytes(b)
        } else {
            u32::from_be_bytes(b)
        })
    }

    /// Entry `tag` of the directory at `dir`.
    fn entry(&self, dir: usize, tag: u16) -> Option<Entry> {
        let n = usize::from(self.u16(dir)?);
        (0..n).map(|i| dir + 2 + i * 12).find_map(|at| {
            (self.u16(at)? == tag).then_some(())?;
            Some(Entry {
                kind: self.u16(at + 2)?,
                count: self.u32(at + 4)?,
                value_at: at + 8,
            })
        })
    }

    /// Degrees from an entry of three fractions: degrees, minutes, seconds.
    fn degrees(&self, e: &Entry) -> Option<f64> {
        const RATIONAL: u16 = 5;
        if e.kind != RATIONAL || e.count != 3 {
            return None;
        }
        let at = self.u32(e.value_at)? as usize;
        let part = |i: usize| {
            let (top, bottom) = (self.u32(at + i * 8)?, self.u32(at + i * 8 + 4)?);
            (bottom != 0).then(|| f64::from(top) / f64::from(bottom))
        };
        Some(part(0)? + part(1)? / 60.0 + part(2)? / 3600.0)
    }

    /// The first letter of an entry of text: `N`, `S`, `E` or `W`.
    fn letter(&self, e: &Entry) -> Option<u8> {
        self.bytes.get(e.value_at).copied()
    }
}

fn read_tiff(bytes: &[u8]) -> Option<Meta> {
    const ORIENTATION: u16 = 0x0112;
    const GPS: u16 = 0x8825;
    let little = match bytes.get(..2)? {
        b"II" => true,
        b"MM" => false,
        _ => return None,
    };
    let tiff = Tiff { bytes, little };
    let first = tiff.u32(4)? as usize;
    let orientation = tiff
        .entry(first, ORIENTATION)
        .and_then(|e| tiff.u16(e.value_at))
        .filter(|o| (1..=8).contains(o))
        .unwrap_or(1);
    let lng_lat = tiff.entry(first, GPS).and_then(|e| {
        let gps = tiff.u32(e.value_at)? as usize;
        let lat = tiff.degrees(&tiff.entry(gps, 2)?)?;
        let lng = tiff.degrees(&tiff.entry(gps, 4)?)?;
        let south = tiff.letter(&tiff.entry(gps, 1)?)? == b'S';
        let west = tiff.letter(&tiff.entry(gps, 3)?)? == b'W';
        // A camera with no fix writes zeros.
        let real = lat <= 90.0 && lng <= 180.0 && (lat != 0.0 || lng != 0.0);
        real.then_some([
            if west { -lng } else { lng },
            if south { -lat } else { lat },
        ])
    });
    Some(Meta {
        orientation,
        lng_lat,
    })
}

/// The JPEG with only what draws the picture, and its width and height:
/// no EXIF (place, time, camera), no XMP, no comments, no thumbnails,
/// and nothing after the picture's end. The colour profile stays.
fn strip(jpeg: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
    if !jpeg.starts_with(&SOI) {
        return None;
    }
    let mut out = SOI.to_vec();
    let mut size = None;
    let mut at = 2;
    loop {
        if jpeg.get(at..at + 2)? == [0xFF, EOI] {
            out.extend([0xFF, EOI]);
            let (width, height) = size?;
            return Some((out, width, height));
        }
        let s = segment(jpeg, at)?;
        let keep = match s.marker {
            // JFIF's own header, and Adobe's note of how colours are stored.
            0xE0 | 0xEE => true,
            0xE2 => s.payload.starts_with(ICC),
            // Every other application segment, and comments.
            0xE1..=0xEF | 0xFE => false,
            _ => true,
        };
        if keep {
            out.extend(s.whole);
        }
        // A frame header: precision, then height and width.
        if matches!(s.marker, 0xC0..=0xCF) && !matches!(s.marker, 0xC4 | 0xC8 | 0xCC) {
            let p = s.payload;
            let height = u16::from_be_bytes([*p.get(1)?, *p.get(2)?]);
            let width = u16::from_be_bytes([*p.get(3)?, *p.get(4)?]);
            size = Some((u32::from(width), u32::from(height)));
        }
        at += s.whole.len();
        if s.marker == SOS {
            // Picture data runs to the next marker; in it `FF` is
            // followed by 00, or is a restart mark or padding.
            let from = at;
            loop {
                match jpeg.get(at..at + 2)? {
                    [0xFF, 0x00 | 0xD0..=0xD7] => at += 2,
                    [0xFF, 0xFF] => at += 1,
                    [0xFF, _] => break,
                    _ => at += 1,
                }
            }
            out.extend(&jpeg[from..at]);
        }
    }
}

/// Removes what no trip uses any more from the photo folders in `dir`:
/// the copies of photos taken off a trip, and the folders of trips
/// whose files are gone. Run when no trip is open, as an open trip can
/// still undo a photo back.
pub fn sweep(dir: &Path, trips_dir: &Path) {
    let Ok(folders) = fs::read_dir(dir) else {
        return;
    };
    let Ok(files) = fs::read_dir(trips_dir) else {
        return;
    };
    // A trip file that cannot be read may be any trip's: then no
    // folder is known to be nobody's.
    let mut unreadable = false;
    let mut used: Vec<(String, HashSet<String>)> = vec![];
    for path in files.filter_map(|e| Some(e.ok()?.path())) {
        if path.extension().is_none_or(|x| x != "json") {
            continue;
        }
        let name = path.file_stem().map(|n| n.to_string_lossy().into_owned());
        match name.map(|n| trips::load(trips_dir, &n)) {
            Some(Ok(trip)) => {
                used.push((trip.id, trip.photos.into_iter().map(|p| p.file).collect()))
            }
            _ => unreadable = true,
        }
    }
    for folder in folders.filter_map(|e| Some(e.ok()?.path())) {
        if !folder.is_dir() {
            continue;
        }
        let id = folder.file_name().map(|n| n.to_string_lossy().into_owned());
        match used.iter().find(|(trip, _)| Some(trip) == id.as_ref()) {
            Some((_, keep)) => {
                let Ok(copies) = fs::read_dir(&folder) else {
                    continue;
                };
                for copy in copies.filter_map(|e| Some(e.ok()?.path())) {
                    let name = copy.file_name().map(|n| n.to_string_lossy().into_owned());
                    if name.is_none_or(|n| !keep.contains(&n)) {
                        let _ = fs::remove_file(copy);
                    }
                }
            }
            None if !unreadable => {
                let _ = fs::remove_dir_all(folder);
            }
            None => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An empty folder of its own for each test.
    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hdtv-photos-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// An EXIF segment saying which way is up and, with `place`, where:
    /// `[lng, lat]`, as the app writes places.
    fn exif(orientation: u16, place: Option<Coord>) -> Vec<u8> {
        let mut t = b"MM\0\x2a\0\0\0\x08".to_vec();
        let entry = |t: &mut Vec<u8>, tag: u16, kind: u16, count: u32, value: [u8; 4]| {
            t.extend(tag.to_be_bytes());
            t.extend(kind.to_be_bytes());
            t.extend(count.to_be_bytes());
            t.extend(value);
        };
        let gps_at = 8 + 2 + 2 * 12 + 4;
        t.extend(2u16.to_be_bytes());
        entry(&mut t, 0x0112, 3, 1, [0, orientation as u8, 0, 0]);
        entry(&mut t, 0x8825, 4, 1, (gps_at as u32).to_be_bytes());
        t.extend(0u32.to_be_bytes());
        let [lng, lat] = place.unwrap_or([0.0, 0.0]);
        let data_at = gps_at + 2 + 4 * 12 + 4;
        t.extend(4u16.to_be_bytes());
        entry(
            &mut t,
            1,
            2,
            2,
            [if lat < 0.0 { b'S' } else { b'N' }, 0, 0, 0],
        );
        entry(&mut t, 2, 5, 3, (data_at as u32).to_be_bytes());
        entry(
            &mut t,
            3,
            2,
            2,
            [if lng < 0.0 { b'W' } else { b'E' }, 0, 0, 0],
        );
        entry(&mut t, 4, 5, 3, (data_at as u32 + 24).to_be_bytes());
        t.extend(0u32.to_be_bytes());
        for v in [lat.abs(), lng.abs()] {
            let (d, m) = (v.trunc(), ((v - v.trunc()) * 60.0).trunc());
            let s = ((v - d - m / 60.0) * 3600.0 * 10_000.0).round();
            for (top, bottom) in [(d, 1u32), (m, 1), (s, 10_000)] {
                t.extend((top as u32).to_be_bytes());
                t.extend(bottom.to_be_bytes());
            }
        }
        let mut seg = vec![0xFF, 0xE1];
        seg.extend(((t.len() + EXIF.len() + 2) as u16).to_be_bytes());
        seg.extend(EXIF);
        seg.extend(t);
        seg
    }

    /// A JPEG `width` by `height` at `path`, its left half red and its
    /// right half blue, with `extra` segments after its start.
    fn jpeg(path: &Path, width: u32, height: u32, extra: &[u8]) {
        // sips draws a JPEG from a BMP, which is simple to write.
        let row = (width * 3).div_ceil(4) * 4;
        let mut bmp = b"BM".to_vec();
        bmp.extend((54 + row * height).to_le_bytes());
        bmp.extend([0; 4]);
        bmp.extend(54u32.to_le_bytes());
        bmp.extend(40u32.to_le_bytes());
        bmp.extend(width.to_le_bytes());
        bmp.extend(height.to_le_bytes());
        bmp.extend([1, 0, 24, 0]);
        bmp.extend([0; 24]);
        for _ in 0..height {
            for x in 0..width {
                // Blue, green, red.
                bmp.extend(if x < width / 2 {
                    [0, 0, 255]
                } else {
                    [255, 0, 0]
                });
            }
            bmp.extend(vec![0; (row - width * 3) as usize]);
        }
        let from = path.with_extension("bmp");
        fs::write(&from, bmp).unwrap();
        sips(&["-s", "format", "jpeg"], &from, Some(path)).unwrap();
        fs::remove_file(from).unwrap();
        let plain = fs::read(path).unwrap();
        let mut with = SOI.to_vec();
        with.extend(extra);
        with.extend(&plain[2..]);
        fs::write(path, with).unwrap();
    }

    /// The colour at the middle of the left edge of the JPEG at `path`:
    /// which of red, green and blue is strongest there.
    fn left_colour(path: &Path) -> &'static str {
        let bmp = path.with_extension("check.bmp");
        sips(&["-s", "format", "bmp"], path, Some(&bmp)).unwrap();
        let b = fs::read(&bmp).unwrap();
        fs::remove_file(bmp).unwrap();
        let at = u32::from_le_bytes(b[10..14].try_into().unwrap()) as usize;
        let width = u32::from_le_bytes(b[18..22].try_into().unwrap()) as usize;
        let height = i32::from_le_bytes(b[22..26].try_into().unwrap()).unsigned_abs() as usize;
        let bits = usize::from(u16::from_le_bytes(b[28..30].try_into().unwrap()));
        let row = (width * bits / 8).div_ceil(4) * 4;
        let px = &b[at + (height / 2) * row + (bits / 8)..];
        if px[2] > px[0] { "red" } else { "blue" }
    }

    const PLACE: Coord = [-88.9941, 41.3195];

    #[test]
    fn reads_where_and_which_way_up() {
        let mut with = SOI.to_vec();
        with.extend(exif(6, Some(PLACE)));
        with.extend([0xFF, SOS, 0, 2]);
        let meta = read_meta(&with);
        assert_eq!(meta.orientation, 6);
        let [lng, lat] = meta.lng_lat.unwrap();
        assert!(
            (lng - PLACE[0]).abs() < 1e-6 && (lat - PLACE[1]).abs() < 1e-6,
            "{lng} {lat}"
        );

        // South and east of zero, and a camera with no fix.
        let mut south = SOI.to_vec();
        south.extend(exif(1, Some([151.2153, -33.8568])));
        let [lng, lat] = read_meta(&south).lng_lat.unwrap();
        assert!(
            (lng - 151.2153).abs() < 1e-6 && (lat + 33.8568).abs() < 1e-6,
            "{lng} {lat}"
        );
        let mut nowhere = SOI.to_vec();
        nowhere.extend(exif(3, None));
        assert_eq!(
            read_meta(&nowhere),
            Meta {
                orientation: 3,
                lng_lat: None
            }
        );
    }

    #[test]
    fn broken_exif_reads_as_none() {
        let upright = Meta {
            orientation: 1,
            lng_lat: None,
        };
        assert_eq!(read_meta(b""), upright);
        assert_eq!(read_meta(b"not a jpeg at all"), upright);
        let whole = {
            let mut j = SOI.to_vec();
            j.extend(exif(6, Some(PLACE)));
            j
        };
        // Cut anywhere, it must not panic.
        for end in 0..whole.len() {
            let _ = read_meta(&whole[..end]);
        }
        // Offsets that point outside the segment.
        let mut wild = whole.clone();
        let at = wild.len() - 60;
        wild[at..at + 4].copy_from_slice(&[0xFF; 4]);
        let _ = read_meta(&wild);
    }

    #[test]
    fn names_copies_ph_and_a_number() {
        assert_eq!(number_of("ph1.jpg"), Some(1));
        assert_eq!(number_of("ph27.jpg"), Some(27));
        for bad in [
            "",
            "ph.jpg",
            "ph1.jpeg",
            "p1.jpg",
            "ph-1.jpg",
            "../ph1.jpg",
            "ph1.jpg/x",
            "ph1234567890.jpg",
        ] {
            assert!(!is_file_name(bad), "{bad}");
        }
        assert!(folder(Path::new("/p"), "0b6f2c1e-5d4a-4c1b").is_ok());
        for bad in ["", "..", "a/b", "a.b"] {
            assert!(folder(Path::new("/p"), bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_copy_is_small_and_holds_nothing_but_the_picture() {
        let dir = scratch("copy");
        let source = dir.join("IMG_0001.JPG");
        let mut extra = exif(1, Some(PLACE));
        extra.extend([0xFF, 0xFE, 0, 9]);
        extra.extend(b"secret!");
        jpeg(&source, 1600, 800, &extra);
        let before = fs::read(&source).unwrap();

        let added = add(&dir.join("photos"), "trip-1", std::slice::from_ref(&source)).unwrap();
        let [
            Added::Photo {
                name,
                file,
                width,
                height,
                lng_lat,
            },
        ] = &added[..]
        else {
            panic!("{added:?}");
        };
        assert_eq!((name.as_str(), file.as_str()), ("IMG_0001.JPG", "ph1.jpg"));
        assert_eq!((*width, *height), (1200, 600));
        let [lng, lat] = lng_lat.unwrap();
        assert!((lng - PLACE[0]).abs() < 1e-6 && (lat - PLACE[1]).abs() < 1e-6);

        let copy = fs::read(dir.join("photos/trip-1/ph1.jpg")).unwrap();
        assert_eq!(
            read_meta(&copy),
            Meta {
                orientation: 1,
                lng_lat: None
            }
        );
        let has = |needle: &[u8]| copy.windows(needle.len()).any(|w| w == needle);
        assert!(!has(b"Exif") && !has(b"secret!") && !has(b"http://ns.adobe.com"));
        assert!(copy.ends_with(&[0xFF, EOI]));
        assert_eq!(left_colour(&dir.join("photos/trip-1/ph1.jpg")), "red");
        // A picture smaller than a copy may be keeps its size.
        let small = dir.join("small.jpg");
        jpeg(&small, 90, 60, &[]);
        let added = add(&dir.join("photos"), "trip-2", &[small]).unwrap();
        assert!(
            matches!(
                added[..],
                [Added::Photo {
                    width: 90,
                    height: 60,
                    ..
                }]
            ),
            "{added:?}"
        );
        // The original is as it was, and nothing else is left behind.
        assert_eq!(fs::read(&source).unwrap(), before);
        assert_eq!(fs::read_dir(dir.join("photos/trip-1")).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_copy_is_turned_the_way_the_camera_was_held() {
        let dir = scratch("turn");
        // Held upright: the sensor's left is the picture's top.
        let source = dir.join("a.jpg");
        jpeg(&source, 400, 200, &exif(6, None));
        // Upside down: the sensor's left is the picture's right.
        let flipped = dir.join("b.jpeg");
        jpeg(&flipped, 400, 200, &exif(3, None));
        let added = add(&dir.join("photos"), "t", &[source, flipped]).unwrap();
        let sizes: Vec<_> = added
            .iter()
            .map(|a| match a {
                Added::Photo {
                    file,
                    width,
                    height,
                    lng_lat,
                    ..
                } => (file.as_str(), *width, *height, *lng_lat),
                Added::Failed { error, .. } => panic!("{error}"),
            })
            .collect();
        assert_eq!(
            sizes,
            [("ph1.jpg", 200, 400, None), ("ph2.jpg", 400, 200, None)]
        );
        // Red was on the left: turned a quarter, the left edge's middle
        // is the seam, so look at the half-turned one, now blue there.
        assert_eq!(left_colour(&dir.join("photos/t/ph2.jpg")), "blue");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_heic_and_keeps_its_place() {
        let dir = scratch("heic");
        let jpg = dir.join("from.jpg");
        jpeg(&jpg, 300, 200, &exif(1, Some(PLACE)));
        let heic = dir.join("IMG_2.HEIC");
        sips(&["-s", "format", "heic"], &jpg, Some(&heic)).unwrap();
        let added = add(&dir.join("photos"), "t", &[heic]).unwrap();
        let [
            Added::Photo {
                width,
                height,
                lng_lat,
                ..
            },
        ] = &added[..]
        else {
            panic!("{added:?}");
        };
        assert_eq!((*width, *height), (300, 200));
        assert!((lng_lat.unwrap()[1] - PLACE[1]).abs() < 1e-6);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_that_is_no_photo_does_not_stop_the_others() {
        let dir = scratch("bad");
        let good = dir.join("good.jpg");
        jpeg(&good, 100, 80, &[]);
        let movie = dir.join("IMG_2041.MOV");
        fs::write(&movie, b"movie").unwrap();
        let broken = dir.join("broken.jpg");
        fs::write(&broken, b"not a picture").unwrap();
        let gone = dir.join("gone.heic");
        let added = add(&dir.join("photos"), "t", &[movie, broken, good, gone]).unwrap();
        let told: Vec<_> = added
            .iter()
            .map(|a| match a {
                Added::Photo { name, file, .. } => (name.as_str(), file.as_str()),
                Added::Failed { name, error } => (name.as_str(), error.as_str()),
            })
            .collect();
        assert_eq!(
            told,
            [
                ("IMG_2041.MOV", "不是照片（只能加 HEIC 和 JPEG）"),
                ("broken.jpg", "打不开这张照片"),
                ("good.jpg", "ph1.jpg"),
                ("gone.heic", "打不开这张照片"),
            ]
        );
        assert_eq!(fs::read_dir(dir.join("photos/t")).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn numbers_go_on_from_the_highest_there() {
        let dir = scratch("numbers");
        let source = dir.join("a.jpg");
        jpeg(&source, 60, 40, &[]);
        let photos = dir.join("photos");
        let names = |added: Vec<Added>| -> Vec<String> {
            added
                .into_iter()
                .map(|a| match a {
                    Added::Photo { file, .. } => file,
                    Added::Failed { error, .. } => panic!("{error}"),
                })
                .collect()
        };
        assert_eq!(
            names(add(&photos, "t", &[source.clone(), source.clone()]).unwrap()),
            ["ph1.jpg", "ph2.jpg"]
        );
        // A photo taken off the trip keeps its number to itself.
        fs::remove_file(photos.join("t/ph1.jpg")).unwrap();
        assert_eq!(
            names(add(&photos, "t", std::slice::from_ref(&source)).unwrap()),
            ["ph3.jpg"]
        );
        assert_eq!(picture(&photos, "t", "ph3.jpg").unwrap()[..2], SOI);
        assert!(picture(&photos, "t", "../t/ph3.jpg").is_err());
        assert!(add(&photos, "../t", &[source]).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    /// Copies every file in a folder of real photos, such as an iPhone's
    /// HEIC files, and says of each what its copy is: its size, and
    /// whether the original told where it was taken, never where. Run with
    /// `HDTV_PHOTOS=/path/to/folder cargo test --manifest-path
    /// src-tauri/Cargo.toml -- --ignored real_photos --nocapture`.
    #[test]
    #[ignore = "needs a folder of photos"]
    fn real_photos_copy_without_what_they_record() {
        let from = PathBuf::from(std::env::var("HDTV_PHOTOS").expect("set HDTV_PHOTOS"));
        let mut sources: Vec<PathBuf> = fs::read_dir(&from)
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| p.is_file())
            .collect();
        sources.sort();
        let dir = scratch("real");
        for answer in add(&dir, "real", &sources).unwrap() {
            match answer {
                Added::Failed { name, error } => println!("{name}: {error}"),
                Added::Photo {
                    name,
                    file,
                    width,
                    height,
                    lng_lat,
                } => {
                    let copy = fs::read(dir.join("real").join(&file)).unwrap();
                    let has = |needle: &[u8]| copy.windows(needle.len()).any(|w| w == needle);
                    assert!(!has(b"Exif") && !has(b"http://ns.adobe.com"), "{name}");
                    assert_eq!(read_meta(&copy).lng_lat, None, "{name}");
                    assert!(width.max(height) <= LONG_SIDE, "{name}");
                    let place = if lng_lat.is_some() {
                        "has a place"
                    } else {
                        "no place"
                    };
                    println!(
                        "{name}: {file}, {width} x {height}, {} KB, {place}",
                        copy.len() / 1024
                    );
                }
            }
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn strip_refuses_what_is_not_a_whole_jpeg() {
        assert!(strip(b"").is_none());
        assert!(strip(b"GIF89a").is_none());
        let dir = scratch("strip");
        let path = dir.join("a.jpg");
        jpeg(&path, 40, 30, &exif(1, Some(PLACE)));
        let whole = fs::read(&path).unwrap();
        let (clean, width, height) = strip(&whole).unwrap();
        assert_eq!((width, height), (40, 30));
        assert!(clean.len() < whole.len());
        // Cut short anywhere, it is refused and never panics.
        for end in (0..whole.len()).step_by(7) {
            assert!(strip(&whole[..end]).is_none(), "{end}");
        }
        // What follows the picture's end is dropped.
        let mut tailed = whole.clone();
        tailed.extend(b"Exif after the end");
        assert_eq!(strip(&tailed).unwrap().0, clean);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sweep_removes_only_what_no_trip_uses() {
        let dir = scratch("sweep");
        let (photos, trips_dir) = (dir.join("photos"), dir.join("trips"));
        let made = trips::create(&trips_dir, "way-1", "Park", "2026-12-06", "t").unwrap();
        let mut trip = made.trip.clone();
        let id = trip.id.clone();
        trip.photos = vec![trips::Photo {
            id: "ph1".into(),
            file: "ph2.jpg".into(),
            width: 4,
            height: 3,
            lng_lat: PLACE,
            stamp_at: None,
            caption: None,
        }];
        trips::save(&trips_dir, &made.file, trip).unwrap();
        for file in ["ph1.jpg", "ph2.jpg", ".adding-1.jpg"] {
            fs::create_dir_all(photos.join(&id)).unwrap();
            fs::write(photos.join(&id).join(file), b"x").unwrap();
        }
        fs::create_dir_all(photos.join("gone-trip")).unwrap();
        fs::write(photos.join("gone-trip/ph1.jpg"), b"x").unwrap();
        let left = |folder: &str| -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(photos.join(folder))
                .map(|d| {
                    d.map(|e| e.unwrap().file_name().into_string().unwrap())
                        .collect()
                })
                .unwrap_or_default();
            names.sort();
            names
        };

        // While a trip file cannot be read, a folder with no trip stays:
        // it may be that trip's.
        fs::write(trips_dir.join("broken.json"), b"{").unwrap();
        sweep(&photos, &trips_dir);
        assert_eq!(left(&id), ["ph2.jpg"]);
        assert_eq!(left("gone-trip"), ["ph1.jpg"]);

        fs::remove_file(trips_dir.join("broken.json")).unwrap();
        sweep(&photos, &trips_dir);
        assert_eq!(left(&id), ["ph2.jpg"]);
        assert!(!photos.join("gone-trip").exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
