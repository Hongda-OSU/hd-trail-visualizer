//! Trips: one file per trip, `trips/<date>-<park>.json`, named after
//! its date and park, with `-2`, `-3`… when that name is taken.

use std::cmp::Reverse;
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::park;
use crate::photos;
use crate::routing::Coord;
use crate::store;

/// A trip file.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Trip {
    pub id: String,
    pub park_id: String,
    pub park_name: String,
    /// `YYYY-MM-DD`.
    pub date: String,
    pub title: String,
    pub steps: Vec<Step>,
    pub pins: Vec<Pin>,
    /// Photos stuck on the map as stamps.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub photos: Vec<Photo>,
    /// The export style; none means crayon.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub style: Option<Style>,
    pub created_at: String,
    pub updated_at: String,
}

/// One numbered part of a trip.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub mode: Mode,
    pub input: Input,
    /// What was traced, placed or imported; at least two.
    pub points: Vec<Coord>,
    /// The line drawn; for a drive, its two points.
    pub path: Vec<Coord>,
    /// Inclusive index ranges of `path` drawn as free lines.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub free_ranges: Vec<[usize; 2]>,
    pub meters: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Walk,
    Drive,
}

/// How a step was made, so editing it again retraces, drags its
/// points or reimports.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Input {
    Trace,
    Points,
    Gpx,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Style {
    Crayon,
    Ink,
    Pencil,
    Marker,
}

/// A named place marked on the map.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Pin {
    pub id: String,
    pub lng_lat: Coord,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub note: String,
}

/// A photo stuck on the map as a stamp.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Photo {
    pub id: String,
    /// Its copy's name in `photos/<trip id>/`.
    pub file: String,
    /// The copy's size in pixels.
    pub width: u32,
    pub height: u32,
    /// Where it was taken.
    pub lng_lat: Coord,
    /// Where the stamp was dragged to; none leaves placing it to the map.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stamp_at: Option<Coord>,
    /// A few words written on the stamp.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caption: Option<String>,
}

/// A trip and the file it is in: the file name without `.json`.
#[derive(Serialize, Debug, PartialEq)]
pub struct TripFile {
    pub file: String,
    pub trip: Trip,
}

/// One line of the trip list: a trip, or a file that is not one.
#[derive(Serialize, Debug, PartialEq)]
#[serde(untagged)]
pub enum TripEntry {
    #[serde(rename_all = "camelCase")]
    Trip {
        file: String,
        id: String,
        park_id: String,
        park_name: String,
        date: String,
        title: String,
        steps: usize,
        walk_meters: f64,
        drive_meters: f64,
        /// The park file is gone: open asks to download it again.
        park_missing: bool,
    },
    Bad {
        file: String,
        error: String,
    },
}

pub fn dir() -> PathBuf {
    store::data_dir().join("trips")
}

/// Every trip in `dir`, newest first; files that are not valid trips
/// are listed with the reason.
pub fn list(dir: &Path, park_exists: impl Fn(&str) -> bool) -> Result<Vec<TripEntry>, String> {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(format!("读不到出行文件夹：{e}")),
    };
    let mut trips: Vec<TripEntry> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let file = name.strip_suffix(".json")?;
            // Skips the temporary files of a save in progress.
            (!file.starts_with('.')).then(|| file.to_string())
        })
        .map(|file| match load(dir, &file) {
            Ok(t) => TripEntry::Trip {
                walk_meters: t
                    .steps
                    .iter()
                    .filter(|s| s.mode == Mode::Walk)
                    .map(|s| s.meters)
                    .sum(),
                drive_meters: t
                    .steps
                    .iter()
                    .filter(|s| s.mode == Mode::Drive)
                    .map(|s| s.meters)
                    .sum(),
                steps: t.steps.len(),
                park_missing: !park_exists(&t.park_id),
                file,
                id: t.id,
                park_id: t.park_id,
                park_name: t.park_name,
                date: t.date,
                title: t.title,
            },
            Err(error) => TripEntry::Bad { file, error },
        })
        .collect();
    // A bad file sorts by its name, which starts with the date.
    trips.sort_by(|a, b| {
        let key = |t: &TripEntry| match t {
            TripEntry::Trip { date, file, .. } => (Reverse(date.clone()), file.clone()),
            TripEntry::Bad { file, .. } => (Reverse(file.clone()), file.clone()),
        };
        key(a).cmp(&key(b))
    });
    Ok(trips)
}

pub fn load(dir: &Path, file: &str) -> Result<Trip, String> {
    let bytes = fs::read(path(dir, file)?).map_err(|e| format!("读不到出行文件：{e}"))?;
    let trip: Trip = serde_json::from_slice(&bytes).map_err(|e| format!("出行文件损坏：{e}"))?;
    check(&trip).map_err(|e| format!("出行文件有误：{e}"))?;
    Ok(trip)
}

/// Makes an empty trip in park `park_id` and saves it under a free
/// name for its date and park.
pub fn create(
    dir: &Path,
    park_id: &str,
    park_name: &str,
    date: &str,
    title: &str,
) -> Result<TripFile, String> {
    let now = store::now_iso();
    let trip = Trip {
        id: new_id()?,
        park_id: park_id.into(),
        park_name: park_name.into(),
        date: date.into(),
        title: title.trim().into(),
        steps: vec![],
        pins: vec![],
        photos: vec![],
        style: None,
        created_at: now.clone(),
        updated_at: now,
    };
    check(&trip)?;
    let file = free_name(dir, &base_name(&trip));
    write(dir, &file, &trip)?;
    Ok(TripFile { file, trip })
}

/// Saves `trip`, which was read from `file`. A trip whose date changed
/// moves to a free name for the new date and its old file goes.
pub fn save(dir: &Path, file: &str, mut trip: Trip) -> Result<TripFile, String> {
    let old = path(dir, file)?;
    check(&trip).map_err(|e| format!("保存出行失败：{e}"))?;
    trip.updated_at = store::now_iso();
    let base = base_name(&trip);
    if is_named_for(file, &base) {
        refuse_other_trip(&old, &trip.id)?;
        write(dir, file, &trip)?;
        return Ok(TripFile {
            file: file.into(),
            trip,
        });
    }
    let new = free_name(dir, &base);
    write(dir, &new, &trip)?;
    // The trip is saved; an old copy left behind only shows up twice
    // in the list.
    let _ = fs::remove_file(old);
    Ok(TripFile { file: new, trip })
}

/// Errors unless `path` is missing or holds trip `id`, so a mixed-up
/// file name never overwrites another trip.
fn refuse_other_trip(path: &Path, id: &str) -> Result<(), String> {
    match id_in(path)? {
        Some(other) if other != id => Err("这个文件里是另一个出行，没有保存".into()),
        _ => Ok(()),
    }
}

/// The id of the trip in `path`: none when there is no file, and empty
/// when the file holds no trip id.
pub fn id_in(path: &Path) -> Result<Option<String>, String> {
    #[derive(Deserialize)]
    struct Id {
        id: String,
    }
    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("读不到出行文件：{e}")),
    };
    Ok(Some(
        serde_json::from_slice::<Id>(&bytes)
            .map(|t| t.id)
            .unwrap_or_default(),
    ))
}

fn write(dir: &Path, file: &str, trip: &Trip) -> Result<(), String> {
    let bytes = serde_json::to_vec(trip).map_err(|e| e.to_string())?;
    store::write_atomic(&path(dir, file)?, &bytes).map_err(|e| format!("保存出行失败：{e}"))
}

/// Trip file `file` in `dir`, for a name without `.json`.
pub fn path(dir: &Path, file: &str) -> Result<PathBuf, String> {
    // Names come from the front end: stay inside the trips folder.
    let ok = !file.is_empty() && !file.starts_with('.') && !file.contains(['/', '\\']);
    ok.then(|| dir.join(format!("{file}.json")))
        .ok_or_else(|| format!("无效的出行文件名：{file}"))
}

/// What a valid trip file holds beyond its JSON shape.
fn check(trip: &Trip) -> Result<(), String> {
    park::osm_id_of(&trip.park_id).ok_or_else(|| format!("无效的公园 id：{}", trip.park_id))?;
    if !is_date(&trip.date) {
        return Err(format!("无效的日期：{}", trip.date));
    }
    for (i, step) in trip.steps.iter().enumerate() {
        let n = i + 1;
        if step.points.len() < 2 || step.path.len() < 2 {
            return Err(format!("第 {n} 段不到两个点"));
        }
        if step.mode == Mode::Drive && step.input == Input::Gpx {
            return Err(format!("第 {n} 段是开车，不能用 GPX"));
        }
        if step
            .free_ranges
            .iter()
            .any(|&[a, b]| a > b || b >= step.path.len())
        {
            return Err(format!("第 {n} 段的自由线超出了路线"));
        }
        if !(step.meters.is_finite() && step.meters >= 0.0) {
            return Err(format!("第 {n} 段的距离无效"));
        }
    }
    for (i, photo) in trip.photos.iter().enumerate() {
        let n = i + 1;
        if !photos::is_file_name(&photo.file) {
            return Err(format!("第 {n} 张照片的文件名无效：{}", photo.file));
        }
        if photo.width == 0 || photo.height == 0 {
            return Err(format!("第 {n} 张照片没有大小"));
        }
    }
    Ok(())
}

/// `YYYY-MM-DD`, a day that exists.
fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let num = |from: usize, to: usize| {
        let part = &b[from..to];
        part.iter()
            .all(u8::is_ascii_digit)
            .then(|| part.iter().fold(0, |n, d| n * 10 + u32::from(d - b'0')))
    };
    let (Some(year), Some(month), Some(day)) = (num(0, 4), num(5, 7), num(8, 10)) else {
        return false;
    };
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1..=days).contains(&day)
}

/// `2026-11-28-brown-county-state-park`: the date, then the park name
/// in lower case with every run of other characters made one `-`. A
/// name with no ASCII letters or digits uses the park id instead.
fn base_name(trip: &Trip) -> String {
    let mut slug = String::new();
    for c in trip.park_name.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            slug.push(c);
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() {
        slug = trip.park_id.clone();
    }
    format!("{}-{slug}", trip.date)
}

/// Whether `file` is `base` or `base-2`, `base-3`…
fn is_named_for(file: &str, base: &str) -> bool {
    let Some(rest) = file.strip_prefix(base) else {
        return false;
    };
    rest.is_empty()
        || rest
            .strip_prefix('-')
            .is_some_and(|n| !n.starts_with('0') && n.parse::<u32>().is_ok_and(|n| n >= 2))
}

/// `base`, or the first of `base-2`, `base-3`… with no file yet.
fn free_name(dir: &Path, base: &str) -> String {
    (1..)
        .map(|n| match n {
            1 => base.to_string(),
            n => format!("{base}-{n}"),
        })
        .find(|f| !dir.join(format!("{f}.json")).exists())
        .expect("some suffix is free")
}

/// A random (version 4) UUID.
fn new_id() -> Result<String, String> {
    let mut b = [0u8; 16];
    fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut b))
        .map_err(|e| format!("生成出行 id 失败：{e}"))?;
    b[6] = b[6] & 0x0f | 0x40;
    b[8] = b[8] & 0x3f | 0x80;
    let hex: String = b.iter().map(|x| format!("{x:02x}")).collect();
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..]
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PARK: &str = "way-280173685";
    const NAME: &str = "Brown County State Park";

    /// An empty folder of its own for each test.
    fn temp_dir(test: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hdtv-trips-{}-{test}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn walk(points: &[Coord], free_ranges: Vec<[usize; 2]>) -> Step {
        Step {
            mode: Mode::Walk,
            input: Input::Trace,
            points: points.to_vec(),
            path: points.to_vec(),
            free_ranges,
            meters: 2398.0,
            note: Some("Trail 8 to Ogle Lake".into()),
        }
    }

    fn drive() -> Step {
        Step {
            mode: Mode::Drive,
            input: Input::Points,
            points: vec![[-86.2371862, 39.1694742], [-86.2166439, 39.1666419]],
            path: vec![[-86.2371862, 39.1694742], [-86.2166439, 39.1666419]],
            free_ranges: vec![],
            meters: 1799.0,
            note: None,
        }
    }

    fn files(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn names_files_by_date_and_park() {
        let named = |park_name: &str| {
            base_name(&Trip {
                id: "id".into(),
                park_id: PARK.into(),
                park_name: park_name.into(),
                date: "2026-11-28".into(),
                title: "t".into(),
                steps: vec![],
                pins: vec![],
                photos: vec![],
                style: None,
                created_at: String::new(),
                updated_at: String::new(),
            })
        };
        assert_eq!(named(NAME), "2026-11-28-brown-county-state-park");
        assert_eq!(named("  Mt. Tom / Park  "), "2026-11-28-mt-tom-park");
        assert_eq!(named("Lac Saint-Jean_2"), "2026-11-28-lac-saint-jean-2");
        assert_eq!(named("布朗县州立公园"), "2026-11-28-way-280173685");
    }

    #[test]
    fn checks_dates() {
        for ok in ["2026-11-28", "2024-02-29", "2000-02-29", "2026-12-31"] {
            assert!(is_date(ok), "{ok}");
        }
        for bad in [
            "2026-02-29",
            "1900-02-29",
            "2026-13-01",
            "2026-11-31",
            "2026-00-10",
            "2026-11-00",
            "2026-1-28",
            "2026/11/28",
            "2026-11-28T00",
            "２０２６-11-28",
            "",
        ] {
            assert!(!is_date(bad), "{bad}");
        }
    }

    #[test]
    fn a_second_trip_on_the_same_day_gets_a_suffix() {
        let dir = temp_dir("suffix");
        let a = create(&dir, PARK, NAME, "2026-11-28", " Brown County 一日 ").unwrap();
        let b = create(&dir, PARK, NAME, "2026-11-28", "Again").unwrap();
        assert_eq!(a.file, "2026-11-28-brown-county-state-park");
        assert_eq!(b.file, "2026-11-28-brown-county-state-park-2");
        assert_eq!(a.trip.title, "Brown County 一日");
        assert_ne!(a.trip.id, b.trip.id);
        let id = a.trip.id.as_bytes();
        assert_eq!(id.len(), 36);
        assert_eq!(
            (id[8], id[13], id[14], id[18], id[23]),
            (b'-', b'-', b'4', b'-', b'-')
        );
        assert_eq!(load(&dir, &b.file).unwrap(), b.trip);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn moves_the_file_only_when_the_date_changes() {
        let dir = temp_dir("rename");
        let first = create(&dir, PARK, NAME, "2026-11-28", "One").unwrap();
        let second = create(&dir, PARK, NAME, "2026-11-28", "Two").unwrap();
        create(&dir, PARK, NAME, "2026-11-29", "Three").unwrap();

        // A new title keeps the name, the -2 one too.
        let mut trip = second.trip.clone();
        trip.title = "Two, renamed".into();
        let saved = save(&dir, &second.file, trip).unwrap();
        assert_eq!(saved.file, "2026-11-28-brown-county-state-park-2");

        // A new date moves it, past the name already taken.
        let mut trip = saved.trip;
        trip.date = "2026-11-29".into();
        let moved = save(&dir, &saved.file, trip).unwrap();
        assert_eq!(moved.file, "2026-11-29-brown-county-state-park-2");
        assert_eq!(
            files(&dir),
            [
                "2026-11-28-brown-county-state-park.json",
                "2026-11-29-brown-county-state-park-2.json",
                "2026-11-29-brown-county-state-park.json",
            ]
        );
        assert_eq!(load(&dir, &moved.file).unwrap().title, "Two, renamed");
        assert_eq!(load(&dir, &first.file).unwrap(), first.trip);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn never_overwrites_another_trip() {
        let dir = temp_dir("other");
        let a = create(&dir, PARK, NAME, "2026-11-28", "A").unwrap();
        let b = create(&dir, PARK, NAME, "2026-11-28", "B").unwrap();
        let err = save(&dir, &a.file, b.trip).unwrap_err();
        assert_eq!(err, "这个文件里是另一个出行，没有保存");
        assert_eq!(load(&dir, &a.file).unwrap(), a.trip);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn saves_and_loads_a_trip_unchanged() {
        let dir = temp_dir("roundtrip");
        let made = create(&dir, PARK, NAME, "2026-11-28", "Brown County 一日").unwrap();
        let mut trip = made.trip;
        let line = [
            [-86.2545405, 39.1718466],
            [-86.2539, 39.1712],
            [-86.2494074, 39.1609771],
        ];
        trip.steps = vec![walk(&line, vec![[1, 2]]), drive()];
        trip.pins = vec![Pin {
            id: "p4".into(),
            lng_lat: [-86.2166439, 39.1666419],
            label: "Fire Tower".into(),
            note: "看日落".into(),
        }];
        trip.style = Some(Style::Ink);
        trip.photos = vec![
            Photo {
                id: "ph1".into(),
                file: "ph1.jpg".into(),
                width: 1200,
                height: 900,
                lng_lat: [-86.2494074, 39.1609771],
                stamp_at: Some([-86.2481, 39.1622]),
                caption: Some("Ogle Lake".into()),
            },
            Photo {
                id: "ph2".into(),
                file: "ph3.jpg".into(),
                width: 900,
                height: 1200,
                lng_lat: [-86.2166439, 39.1666419],
                stamp_at: None,
                caption: None,
            },
        ];
        let saved = save(&dir, &made.file, trip).unwrap();
        assert_eq!(load(&dir, &saved.file).unwrap(), saved.trip);

        // Empty optional fields are left out, as in the trip format.
        let text = fs::read_to_string(dir.join(format!("{}.json", saved.file))).unwrap();
        let json: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(json["steps"][0]["freeRanges"], serde_json::json!([[1, 2]]));
        assert_eq!(json["steps"][0]["input"], "trace");
        let drive = json["steps"][1].as_object().unwrap();
        assert!(!drive.contains_key("freeRanges") && !drive.contains_key("note"));
        assert_eq!(json["style"], "ink");
        assert_eq!(
            json["photos"],
            serde_json::json!([
                {"id": "ph1", "file": "ph1.jpg", "width": 1200, "height": 900,
                 "lngLat": [-86.2494074, 39.1609771], "stampAt": [-86.2481, 39.1622], "caption": "Ogle Lake"},
                {"id": "ph2", "file": "ph3.jpg", "width": 900, "height": 1200,
                 "lngLat": [-86.2166439, 39.1666419]},
            ])
        );
        // A trip with no photos has no such field, as before photos.
        let plain = create(&dir, PARK, NAME, "2026-11-29", "t").unwrap();
        let text = fs::read_to_string(dir.join(format!("{}.json", plain.file))).unwrap();
        assert!(!text.contains("photos"), "{text}");
        assert_eq!(
            json["pins"][0]["lngLat"],
            serde_json::json!([-86.2166439, 39.1666419])
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn refuses_steps_the_format_does_not_allow() {
        let dir = temp_dir("check");
        let made = create(&dir, PARK, NAME, "2026-11-28", "t").unwrap();
        let line = [[-86.25, 39.17], [-86.24, 39.16]];
        let with = |step: Step| Trip {
            steps: vec![drive(), step],
            ..made.trip.clone()
        };
        let one_point = walk(&line[..1], vec![]);
        let gpx_drive = Step {
            input: Input::Gpx,
            ..drive()
        };
        let past_the_end = walk(&line, vec![[1, 2]]);
        let negative = Step {
            meters: -1.0,
            ..walk(&line, vec![])
        };
        for (step, error) in [
            (one_point, "第 2 段不到两个点"),
            (gpx_drive, "第 2 段是开车，不能用 GPX"),
            (past_the_end, "第 2 段的自由线超出了路线"),
            (negative, "第 2 段的距离无效"),
        ] {
            let err = save(&dir, &made.file, with(step)).unwrap_err();
            assert_eq!(err, format!("保存出行失败：{error}"));
        }
        let photo = |file: &str, width: u32| Trip {
            photos: vec![Photo {
                id: "ph1".into(),
                file: file.into(),
                width,
                height: 3,
                lng_lat: line[0],
                stamp_at: None,
                caption: None,
            }],
            ..made.trip.clone()
        };
        for (trip, error) in [
            (
                photo("../ph1.jpg", 4),
                "第 1 张照片的文件名无效：../ph1.jpg",
            ),
            (photo("ph1.jpg", 0), "第 1 张照片没有大小"),
        ] {
            let err = save(&dir, &made.file, trip).unwrap_err();
            assert_eq!(err, format!("保存出行失败：{error}"));
        }
        let bad_date = Trip {
            date: "2026-02-30".into(),
            ..made.trip.clone()
        };
        assert_eq!(
            save(&dir, &made.file, bad_date).unwrap_err(),
            "保存出行失败：无效的日期：2026-02-30"
        );
        assert!(create(&dir, "../parks", NAME, "2026-11-28", "t").is_err());
        assert_eq!(load(&dir, &made.file).unwrap(), made.trip);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn stays_inside_the_trips_folder() {
        let dir = temp_dir("paths");
        for file in ["../parks/way-1", ".hidden", "", "a\\b"] {
            assert_eq!(
                load(&dir, file).unwrap_err(),
                format!("无效的出行文件名：{file}")
            );
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn lists_trips_newest_first_and_flags_bad_files() {
        let dir = temp_dir("list");
        let old = create(&dir, PARK, NAME, "2026-11-28", "Old").unwrap();
        let mut trip = old.trip.clone();
        trip.steps = vec![walk(&[[-86.25, 39.17], [-86.24, 39.16]], vec![]), drive()];
        save(&dir, &old.file, trip).unwrap();
        let new = create(&dir, "relation-42", "Starved Rock", "2026-12-06", "New").unwrap();
        fs::write(dir.join("2026-12-01-broken.json"), "{").unwrap();
        let mut short = serde_json::to_value(&old.trip).unwrap();
        short["steps"] = serde_json::json!([{
            "mode": "walk", "input": "points", "points": [[-86.25, 39.17]],
            "path": [[-86.25, 39.17]], "meters": 0
        }]);
        fs::write(dir.join("2026-11-30-short.json"), short.to_string()).unwrap();
        fs::write(dir.join(".2026-12-07-x.json.1.tmp"), "{").unwrap();
        fs::write(dir.join(".hidden.json"), "{").unwrap();
        fs::write(dir.join("notes.txt"), "not a trip").unwrap();

        let list = list(&dir, |id| id == PARK).unwrap();
        let files: Vec<&str> = list
            .iter()
            .map(|e| match e {
                TripEntry::Trip { file, .. } | TripEntry::Bad { file, .. } => file.as_str(),
            })
            .collect();
        assert_eq!(
            files,
            [
                new.file.as_str(),
                "2026-12-01-broken",
                "2026-11-30-short",
                old.file.as_str(),
            ]
        );
        assert!(matches!(
            &list[0],
            TripEntry::Trip {
                park_missing: true,
                steps: 0,
                ..
            }
        ));
        assert!(
            matches!(&list[1], TripEntry::Bad { error, .. } if error.starts_with("出行文件损坏："))
        );
        assert!(
            matches!(&list[2], TripEntry::Bad { error, .. } if error == "出行文件有误：第 1 段不到两个点")
        );
        assert_eq!(
            serde_json::to_value(&list[3]).unwrap(),
            serde_json::json!({
                "file": old.file, "id": old.trip.id, "parkId": PARK, "parkName": NAME,
                "date": "2026-11-28", "title": "Old", "steps": 2, "walkMeters": 2398.0, "driveMeters": 1799.0,
                "parkMissing": false,
            })
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn lists_nothing_before_the_first_trip() {
        let dir = temp_dir("none");
        assert_eq!(list(&dir.join("trips"), |_| true).unwrap(), vec![]);
        fs::remove_dir_all(&dir).unwrap();
    }
}
