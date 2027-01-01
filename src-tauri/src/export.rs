//! Exports (PRD §6.4): pictures saved where the user picks, and a trip
//! with its park and photos copied into a folder laid out like the app's
//! own, for the travel site. Every file goes through a temporary file
//! first.

use std::fs;
use std::path::Path;

use crate::park::{self, Park};
use crate::photos;
use crate::store;
use crate::trips;

const STYLES: [&str; 4] = ["crayon", "ink", "pencil", "marker"];
const FORMATS: [&str; 2] = ["png", "svg"];

/// The name the save dialog offers: the trip's file name, then its style
/// and format, as `2026-11-28-brown-county-state-park-crayon.png`.
pub fn picture_name(trip_file: &str, style: &str, format: &str) -> Result<String, String> {
    trips::path(Path::new(""), trip_file)?;
    if !STYLES.contains(&style) {
        return Err(format!("无效的风格：{style}"));
    }
    if !FORMATS.contains(&format) {
        return Err(format!("无效的图片格式：{format}"));
    }
    Ok(format!("{trip_file}-{style}.{format}"))
}

/// Writes a picture to `path`, replacing what is there only once it is
/// all written.
pub fn save_picture(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("图片是空的，没有导出".into());
    }
    store::write_atomic(path, bytes).map_err(|e| format!("导出失败：{e}"))
}

/// Copies trip `file` from `trips_dir`, its park from `parks_dir` and
/// its photos from `photos_dir`, to `dest/trips/<file>.json`,
/// `dest/parks/<park id>.json` and `dest/photos/<trip id>/`. Writes
/// nothing when `dest` holds another trip under that name, or when the
/// park or a photo cannot be read.
pub fn copy_trip(
    trips_dir: &Path,
    parks_dir: &Path,
    photos_dir: &Path,
    file: &str,
    dest: &Path,
) -> Result<(), String> {
    let trip = trips::load(trips_dir, file)?;
    let park_bytes = fs::read(park::path_in(parks_dir, &trip.park_id)?)
        .map_err(|e| format!("读不到公园文件：{e}"))?;
    serde_json::from_slice::<Park>(&park_bytes).map_err(|e| format!("公园文件损坏：{e}"))?;
    let mut pictures = Vec::with_capacity(trip.photos.len());
    for (i, photo) in trip.photos.iter().enumerate() {
        let bytes = photos::picture(photos_dir, &trip.id, &photo.file)
            .map_err(|e| format!("第 {} 张照片没有导出（{e}）", i + 1))?;
        pictures.push((&photo.file, bytes));
    }

    let trip_out = trips::path(&dest.join("trips"), file)?;
    if trips::id_in(&trip_out)?.is_some_and(|id| id != trip.id) {
        return Err("这个文件夹里已有另一个同名的出行，没有导出".into());
    }
    let park_out = park::path_in(&dest.join("parks"), &trip.park_id)?;
    let trip_bytes = serde_json::to_vec(&trip).map_err(|e| e.to_string())?;
    store::write_atomic(&park_out, &park_bytes).map_err(|e| format!("导出失败：{e}"))?;
    let photos_out = dest.join("photos").join(&trip.id);
    for (name, bytes) in &pictures {
        store::write_atomic(&photos_out.join(name), bytes).map_err(|e| format!("导出失败：{e}"))?;
    }
    // The trip last: a trip file there has all it names beside it.
    store::write_atomic(&trip_out, &trip_bytes).map_err(|e| format!("导出失败：{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    const PARK: &str = r#"{"id":"way-1","name":"Test Park","osmId":"way/1","bbox":[0,0,1,1],"osmBase":"2026-12-03T00:00:00Z","fetchedAt":"2026-12-04T00:00:00Z","features":[],"routes":[]}"#;

    fn temp_dir(test: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hdtv-export-{}-{test}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// An app data folder with one park and one trip in it.
    fn app_data(root: &Path) -> (PathBuf, PathBuf, String) {
        let (trips_dir, parks_dir) = (root.join("trips"), root.join("parks"));
        fs::create_dir_all(&parks_dir).unwrap();
        fs::write(parks_dir.join("way-1.json"), PARK).unwrap();
        let made = trips::create(&trips_dir, "way-1", "Test Park", "2026-11-28", "一日").unwrap();
        (trips_dir, parks_dir, made.file)
    }

    fn files(dir: &Path) -> Vec<String> {
        let mut out: Vec<String> = fs::read_dir(dir)
            .map(|d| {
                d.filter_map(|e| e.ok())
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    .collect()
            })
            .unwrap_or_default();
        out.sort();
        out
    }

    #[test]
    fn names_pictures_after_the_trip_file_style_and_format() {
        assert_eq!(
            picture_name("2026-11-28-brown-county-state-park", "crayon", "png").unwrap(),
            "2026-11-28-brown-county-state-park-crayon.png"
        );
        assert_eq!(picture_name("a", "ink", "svg").unwrap(), "a-ink.svg");
        assert!(picture_name("../a", "crayon", "png").is_err());
        assert!(picture_name("a", "neon", "png").is_err());
        assert_eq!(
            picture_name("a", "crayon", "gif").unwrap_err(),
            "无效的图片格式：gif"
        );
    }

    #[test]
    fn saves_a_picture_over_the_old_one_and_leaves_no_temp() {
        let dir = temp_dir("picture");
        let path = dir.join("a.png");
        save_picture(&path, b"old").unwrap();
        save_picture(&path, b"new").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"new");
        assert_eq!(files(&dir), ["a.png"]);
        assert!(save_picture(&path, b"").is_err());
        assert_eq!(fs::read(&path).unwrap(), b"new");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copies_the_trip_and_its_park_as_the_app_keeps_them() {
        let root = temp_dir("copy");
        let (trips_dir, parks_dir, file) = app_data(&root.join("app"));
        let dest = root.join("site");
        copy_trip(
            &trips_dir,
            &parks_dir,
            &root.join("app/photos"),
            &file,
            &dest,
        )
        .unwrap();
        assert_eq!(files(&dest), ["parks", "trips"]);
        assert_eq!(
            fs::read_to_string(dest.join("parks/way-1.json")).unwrap(),
            PARK
        );
        let copied = trips::load(&dest.join("trips"), &file).unwrap();
        assert_eq!(copied, trips::load(&trips_dir, &file).unwrap());
        // Again over its own copy is fine.
        copy_trip(
            &trips_dir,
            &parks_dir,
            &root.join("app/photos"),
            &file,
            &dest,
        )
        .unwrap();
        assert_eq!(files(&dest.join("trips")), [format!("{file}.json")]);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn copies_the_photos_the_trip_names_and_no_others() {
        let root = temp_dir("photos");
        let (trips_dir, parks_dir, file) = app_data(&root.join("app"));
        let photos_dir = root.join("app/photos");
        let mut trip = trips::load(&trips_dir, &file).unwrap();
        let photo = |n: u32| trips::Photo {
            id: format!("ph{n}"),
            file: format!("ph{n}.jpg"),
            width: 1200,
            height: 900,
            lng_lat: [0.5, 0.5],
            stamp_at: None,
            caption: None,
        };
        trip.photos = vec![photo(1), photo(3)];
        trips::save(&trips_dir, &file, trip.clone()).unwrap();
        let mine = photos_dir.join(&trip.id);
        fs::create_dir_all(&mine).unwrap();
        fs::write(mine.join("ph1.jpg"), b"one").unwrap();
        // Deleted from the trip, not yet swept away.
        fs::write(mine.join("ph2.jpg"), b"two").unwrap();

        // One named photo is missing: nothing is written.
        let dest = root.join("site");
        assert_eq!(
            copy_trip(&trips_dir, &parks_dir, &photos_dir, &file, &dest)
                .unwrap_err()
                .split('（')
                .next()
                .unwrap(),
            "第 2 张照片没有导出"
        );
        assert!(!dest.exists());

        fs::write(mine.join("ph3.jpg"), b"three").unwrap();
        copy_trip(&trips_dir, &parks_dir, &photos_dir, &file, &dest).unwrap();
        assert_eq!(files(&dest), ["parks", "photos", "trips"]);
        let copied = dest.join("photos").join(&trip.id);
        assert_eq!(files(&copied), ["ph1.jpg", "ph3.jpg"]);
        assert_eq!(fs::read(copied.join("ph3.jpg")).unwrap(), b"three");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn writes_nothing_over_another_trip_of_the_same_name() {
        let root = temp_dir("other");
        let (trips_dir, parks_dir, file) = app_data(&root.join("app"));
        let dest = root.join("site");
        fs::create_dir_all(dest.join("trips")).unwrap();
        let other = r#"{"id":"someone-else"}"#;
        fs::write(dest.join(format!("trips/{file}.json")), other).unwrap();
        assert_eq!(
            copy_trip(
                &trips_dir,
                &parks_dir,
                &root.join("app/photos"),
                &file,
                &dest
            )
            .unwrap_err(),
            "这个文件夹里已有另一个同名的出行，没有导出"
        );
        assert_eq!(
            fs::read_to_string(dest.join(format!("trips/{file}.json"))).unwrap(),
            other
        );
        assert!(!dest.join("parks").exists());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn writes_nothing_when_the_park_file_is_gone_or_broken() {
        let root = temp_dir("park");
        let (trips_dir, parks_dir, file) = app_data(&root.join("app"));
        let dest = root.join("site");
        fs::write(parks_dir.join("way-1.json"), "{").unwrap();
        assert!(
            copy_trip(
                &trips_dir,
                &parks_dir,
                &root.join("app/photos"),
                &file,
                &dest
            )
            .unwrap_err()
            .starts_with("公园文件损坏")
        );
        fs::remove_file(parks_dir.join("way-1.json")).unwrap();
        assert!(
            copy_trip(
                &trips_dir,
                &parks_dir,
                &root.join("app/photos"),
                &file,
                &dest
            )
            .unwrap_err()
            .starts_with("读不到公园文件")
        );
        assert!(!dest.exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
