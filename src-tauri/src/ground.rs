//! Pictures of the ground under a park's map: terrain shading and an
//! aerial photo, both from the USGS National Map (public domain, United
//! States only). They live in their own folder beside the park files, so
//! a park file stays what OpenStreetMap gave; a park without them draws
//! on flat paper.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::park;
use crate::store;

/// Shaded relief from the 3D Elevation Program.
const RELIEF_URL: &str =
    "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage";
/// Aerial photos, mostly NAIP.
const AERIAL_URL: &str =
    "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export";
const USER_AGENT: &str = "hd-trail-visualizer";
/// Metres of ground a pixel covers, unless the park is too big for that.
const METRES_PER_PX: f64 = 3.0;
/// The aerial service draws nothing larger on either side.
const MAX_PX: f64 = 4096.0;
/// A JPEG of real ground takes over a tenth of a byte a pixel; one of
/// nothing, where the service has no data, a hundredth of that.
const EMPTY_BYTES_PER_PX: f64 = 0.02;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Relief,
    Aerial,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Relief => "relief",
            Kind::Aerial => "aerial",
        }
    }
}

/// What ground pictures a park has and the box they cover.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Ground {
    /// `[west, south, east, north]` both pictures cover.
    pub bbox: [f64; 4],
    pub fetched_at: String,
    pub relief: bool,
    pub aerial: bool,
}

pub fn dir() -> PathBuf {
    store::data_dir().join("ground")
}

fn checked(id: &str) -> Result<&str, String> {
    // Ids come from the front end: only accept the shape we make.
    park::osm_id_of(id).ok_or_else(|| format!("无效的公园 id：{id}"))?;
    Ok(id)
}

fn picture_path(dir: &Path, id: &str, kind: Kind) -> Result<PathBuf, String> {
    Ok(dir.join(format!("{}.{}.jpg", checked(id)?, kind.name())))
}

fn info_path(dir: &Path, id: &str) -> Result<PathBuf, String> {
    Ok(dir.join(format!("{}.json", checked(id)?)))
}

/// Park `id`'s pictures in `dir`, or none when it never got any.
pub fn info_in(dir: &Path, id: &str) -> Result<Option<Ground>, String> {
    let Ok(bytes) = fs::read(info_path(dir, id)?) else {
        return Ok(None);
    };
    let mut ground: Ground =
        serde_json::from_slice(&bytes).map_err(|e| format!("地面图片的记录损坏：{e}"))?;
    // A picture deleted by hand is simply not there.
    ground.relief = picture_path(dir, id, Kind::Relief)?.is_file();
    ground.aerial = picture_path(dir, id, Kind::Aerial)?.is_file();
    Ok(Some(ground))
}

pub fn info(id: &str) -> Result<Option<Ground>, String> {
    info_in(&dir(), id)
}

/// The JPEG of park `id`'s ground.
pub fn picture(id: &str, kind: Kind) -> Result<Vec<u8>, String> {
    fs::read(picture_path(&dir(), id, kind)?).map_err(|e| format!("读不到地面图片：{e}"))
}

/// Whether the USGS has anything for a box: roughly the United States.
fn covered([w, s, e, n]: [f64; 4]) -> bool {
    w >= -180.0 && e <= -64.0 && s >= 17.0 && n <= 72.0
}

/// How many pixels to ask for: `METRES_PER_PX` unless that is too many.
fn size([w, s, e, n]: [f64; 4]) -> (u32, u32) {
    let mid = ((s + n) / 2.0).to_radians().cos();
    let (wide, high) = ((e - w) * mid * 111_320.0, (n - s) * 111_320.0);
    let per_px = METRES_PER_PX.max(wide.max(high) / MAX_PX);
    (
        (wide / per_px).round().max(1.0) as u32,
        (high / per_px).round().max(1.0) as u32,
    )
}

/// The request for a picture of `bbox`, `w` by `h` pixels. Asked for in
/// Web Mercator, whose pixels are square on the ground as the map's are.
fn url(kind: Kind, [w, s, e, n]: [f64; 4], (width, height): (u32, u32)) -> String {
    let common =
        format!("bbox={w},{s},{e},{n}&bboxSR=4326&imageSR=3857&size={width},{height}&f=image");
    match kind {
        // `{"rasterFunction":"Hillshade Gray"}`, percent-encoded.
        Kind::Relief => format!(
            "{RELIEF_URL}?{common}&format=jpg&renderingRule=%7B%22rasterFunction%22%3A%22Hillshade%20Gray%22%7D"
        ),
        Kind::Aerial => format!("{AERIAL_URL}?{common}&format=jpg"),
    }
}

fn is_empty(bytes: usize, (width, height): (u32, u32)) -> bool {
    (bytes as f64) < f64::from(width) * f64::from(height) * EMPTY_BYTES_PER_PX
}

async fn fetch(
    client: &reqwest::Client,
    kind: Kind,
    bbox: [f64; 4],
    size: (u32, u32),
) -> Result<Vec<u8>, String> {
    let res = client
        .get(url(kind, bbox, size))
        .send()
        .await
        .map_err(|e| format!("网络请求失败：{e}"))?;
    if !res.status().is_success() {
        return Err(format!("服务器返回 {}", res.status()));
    }
    // An error comes back as JSON with status 200.
    let is_jpeg = res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("image/jpeg"));
    if !is_jpeg {
        return Err("服务器没有返回图片".into());
    }
    let bytes = res
        .bytes()
        .await
        .map_err(|e| format!("网络请求失败：{e}"))?;
    if is_empty(bytes.len(), size) {
        return Err("这里没有数据".into());
    }
    Ok(bytes.to_vec())
}

/// Whether two boxes are the same, but for what JSON rounds away.
fn same_box(a: [f64; 4], b: [f64; 4]) -> bool {
    a.iter().zip(b).all(|(x, y)| (x - y).abs() < 1e-9)
}

fn save_info(dir: &Path, id: &str, ground: &Ground) -> Result<(), String> {
    let bytes = serde_json::to_vec(ground).map_err(|e| e.to_string())?;
    store::write_atomic(&info_path(dir, id)?, &bytes)
        .map_err(|e| format!("保存地面图片的记录失败：{e}"))
}

/// Downloads both pictures of park `id`, whose boundary is `park_bbox`,
/// into `dir`; outside the United States there are none to ask for.
pub async fn download_into(dir: &Path, id: &str, park_bbox: [f64; 4]) -> Result<Ground, String> {
    let bbox = park::expand(park_bbox, park::MARGIN_M);
    if !covered(bbox) {
        for kind in [Kind::Relief, Kind::Aerial] {
            let _ = fs::remove_file(picture_path(dir, id, kind)?);
        }
        let ground = Ground {
            bbox,
            fetched_at: store::now_iso(),
            relief: false,
            aerial: false,
        };
        save_info(dir, id, &ground)?;
        return Ok(ground);
    }
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("网络请求失败：{e}"))?;
    let size = size(bbox);
    let relief = fetch(&client, Kind::Relief, bbox, size).await.ok();
    let aerial = fetch(&client, Kind::Aerial, bbox, size).await.ok();
    store_pictures(dir, id, bbox, [relief, aerial])
}

/// Stores what was fetched of park `id`'s pictures of `bbox` in `dir`:
/// the relief, then the aerial photo. A picture that could not be had
/// is left out, unless the park has an old one of the same box: that one
/// stays, so downloading a park again while the service is slow does not
/// cost it its pictures. An old picture of another box is removed.
fn store_pictures(
    dir: &Path,
    id: &str,
    bbox: [f64; 4],
    fetched: [Option<Vec<u8>>; 2],
) -> Result<Ground, String> {
    let old = info_in(dir, id)
        .ok()
        .flatten()
        .filter(|old| same_box(old.bbox, bbox));
    let mut ground = Ground {
        bbox,
        fetched_at: store::now_iso(),
        relief: false,
        aerial: false,
    };
    let mut any_new = false;
    for (kind, bytes) in [Kind::Relief, Kind::Aerial].into_iter().zip(fetched) {
        let path = picture_path(dir, id, kind)?;
        let got = bytes.is_some_and(|bytes| store::write_atomic(&path, &bytes).is_ok());
        any_new |= got;
        let has = got || (old.is_some() && path.is_file());
        if !has {
            let _ = fs::remove_file(&path);
        }
        match kind {
            Kind::Relief => ground.relief = has,
            Kind::Aerial => ground.aerial = has,
        }
    }
    // Nothing new: the pictures are as old as they were.
    if let (false, Some(old)) = (any_new, old) {
        ground.fetched_at = old.fetched_at;
    }
    save_info(dir, id, &ground)?;
    Ok(ground)
}

pub async fn download(id: &str, park_bbox: [f64; 4]) -> Result<Ground, String> {
    download_into(&dir(), id, park_bbox).await
}

#[cfg(test)]
mod tests {
    use super::*;

    const BROWN_COUNTY: [f64; 4] = [-86.28, 39.09, -86.17, 39.2];

    #[test]
    fn asks_for_three_metres_a_pixel() {
        // About 9.5 km by 12.2 km.
        let (w, h) = size(BROWN_COUNTY);
        assert!((3150..3190).contains(&w), "{w}");
        assert!((4070..4096).contains(&h), "{h}");
    }

    #[test]
    fn a_big_park_gets_fewer_pixels_not_a_bigger_picture() {
        let (w, h) = size([-111.2, 44.1, -109.8, 45.1]);
        assert_eq!(w.max(h), 4096);
        assert!(w.min(h) > 3000);
    }

    #[test]
    fn only_the_united_states_is_covered() {
        assert!(covered(BROWN_COUNTY));
        assert!(!covered([8.5, 47.3, 8.6, 47.4]));
        assert!(!covered([139.6, 35.6, 139.8, 35.7]));
    }

    #[test]
    fn a_picture_of_nothing_counts_as_none() {
        assert!(is_empty(9_000, (1920, 1496)));
        assert!(!is_empty(324_000, (1920, 1496)));
    }

    #[test]
    fn urls_name_the_box_the_size_and_the_shading() {
        let relief = url(Kind::Relief, [-86.3, 39.1, -86.2, 39.2], (800, 600));
        assert!(relief.starts_with(RELIEF_URL));
        assert!(
            relief.contains("bbox=-86.3,39.1,-86.2,39.2&bboxSR=4326&imageSR=3857&size=800,600")
        );
        assert!(relief.contains("Hillshade%20Gray"));
        assert!(url(Kind::Aerial, BROWN_COUNTY, (8, 8)).starts_with(AERIAL_URL));
    }

    #[test]
    fn ids_are_checked_before_they_name_a_file() {
        let dir = Path::new("/tmp/ground");
        assert!(picture_path(dir, "../way-1", Kind::Relief).is_err());
        assert_eq!(
            picture_path(dir, "way-1", Kind::Aerial).unwrap(),
            dir.join("way-1.aerial.jpg")
        );
    }

    #[test]
    fn a_park_without_pictures_has_no_ground() {
        let dir = std::env::temp_dir().join(format!("hdtv-ground-none-{}", std::process::id()));
        assert_eq!(info_in(&dir, "way-1").unwrap(), None);
    }

    #[test]
    fn info_tells_which_pictures_are_still_there() {
        let dir = std::env::temp_dir().join(format!("hdtv-ground-info-{}", std::process::id()));
        let ground = Ground {
            bbox: BROWN_COUNTY,
            fetched_at: "2026-12-31T00:00:00Z".into(),
            relief: true,
            aerial: true,
        };
        store::write_atomic(
            &info_path(&dir, "way-1").unwrap(),
            &serde_json::to_vec(&ground).unwrap(),
        )
        .unwrap();
        store::write_atomic(&picture_path(&dir, "way-1", Kind::Relief).unwrap(), b"jpeg").unwrap();
        let got = info_in(&dir, "way-1").unwrap().unwrap();
        assert!(got.relief && !got.aerial);
        fs::remove_dir_all(&dir).unwrap();
    }

    /// A folder holding park `way-1`'s two pictures of `bbox`, fetched in 2026.
    fn with_old_pictures(name: &str, bbox: [f64; 4]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hdtv-ground-{name}-{}", std::process::id()));
        let ground = Ground {
            bbox,
            fetched_at: "2026-12-31T00:00:00Z".into(),
            relief: true,
            aerial: true,
        };
        store::write_atomic(
            &info_path(&dir, "way-1").unwrap(),
            &serde_json::to_vec(&ground).unwrap(),
        )
        .unwrap();
        for kind in [Kind::Relief, Kind::Aerial] {
            store::write_atomic(&picture_path(&dir, "way-1", kind).unwrap(), b"old").unwrap();
        }
        dir
    }

    fn picture_in(dir: &Path, kind: Kind) -> Option<Vec<u8>> {
        fs::read(picture_path(dir, "way-1", kind).unwrap()).ok()
    }

    #[test]
    fn a_failed_fetch_keeps_the_old_pictures_of_the_same_box() {
        let dir = with_old_pictures("keep", BROWN_COUNTY);
        let ground = store_pictures(&dir, "way-1", BROWN_COUNTY, [None, None]).unwrap();
        assert!(ground.relief && ground.aerial);
        assert_eq!(ground.fetched_at, "2026-12-31T00:00:00Z");
        assert_eq!(picture_in(&dir, Kind::Relief).unwrap(), b"old");
        assert_eq!(picture_in(&dir, Kind::Aerial).unwrap(), b"old");
        assert_eq!(info_in(&dir, "way-1").unwrap().unwrap(), ground);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failed_fetch_removes_old_pictures_of_another_box() {
        let dir = with_old_pictures("other", [-86.3, 39.0, -86.1, 39.3]);
        let ground = store_pictures(&dir, "way-1", BROWN_COUNTY, [None, None]).unwrap();
        assert!(!ground.relief && !ground.aerial);
        assert_eq!(picture_in(&dir, Kind::Relief), None);
        assert_eq!(picture_in(&dir, Kind::Aerial), None);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_new_picture_takes_the_old_ones_place() {
        let dir = with_old_pictures("new", BROWN_COUNTY);
        let fetched = [Some(b"new".to_vec()), None];
        let ground = store_pictures(&dir, "way-1", BROWN_COUNTY, fetched).unwrap();
        assert!(ground.relief && ground.aerial);
        assert_ne!(ground.fetched_at, "2026-12-31T00:00:00Z");
        assert_eq!(picture_in(&dir, Kind::Relief).unwrap(), b"new");
        assert_eq!(picture_in(&dir, Kind::Aerial).unwrap(), b"old");
        fs::remove_dir_all(&dir).unwrap();
    }

    // Downloads the real pictures into a folder of your choice:
    // HDTV_GROUND_OUT=/tmp/ground cargo test --manifest-path src-tauri/Cargo.toml \
    //   downloads_brown_county_ground -- --ignored
    #[tokio::test]
    #[ignore]
    async fn downloads_brown_county_ground() {
        let dir = PathBuf::from(std::env::var("HDTV_GROUND_OUT").expect("HDTV_GROUND_OUT"));
        let id = std::env::var("HDTV_GROUND_PARK").unwrap_or("way-280173685".into());
        let bbox = park::load(&id).map(|p| p.bbox).unwrap_or(BROWN_COUNTY);
        let ground = download_into(&dir, &id, bbox).await.unwrap();
        assert!(ground.relief && ground.aerial);
        // The box comes back from JSON within a rounding error of itself.
        let saved = info_in(&dir, &id).unwrap().unwrap();
        assert!(saved.relief && saved.aerial);
        assert_eq!(saved.fetched_at, ground.fetched_at);
    }
}
