//! The track in a GPX file, such as an Apple Watch workout route: the
//! points of every track in order, thinned to about one every 10 m.
//! Only `<trkpt>` positions are read; elevation, time and the rest are
//! not kept.

use crate::routing::{Coord, haversine};

/// A point closer than this to the last one kept is dropped. A watch
/// records about one point a second, most of it GPS wobble at walking
/// pace.
pub const THIN_M: f64 = 10.0;

/// The track points in `text`, thinned to `THIN_M` apart.
pub fn read(text: &str) -> Result<Vec<Coord>, String> {
    if !text.contains("<gpx") {
        return Err("这不是 GPX 文件".into());
    }
    let mut points = vec![];
    // Each piece starts just after a `<trkpt`; its attributes run to the
    // first `>`.
    for piece in text.split("<trkpt").skip(1) {
        if !piece.starts_with(|c: char| c.is_whitespace()) {
            continue;
        }
        let attrs = &piece[..piece.find('>').unwrap_or(piece.len())];
        match (attr(attrs, "lon"), attr(attrs, "lat")) {
            (Some(lon), Some(lat)) if lon.abs() <= 180.0 && lat.abs() <= 90.0 => {
                points.push([round7(lon), round7(lat)]);
            }
            _ => return Err(format!("第 {} 个轨迹点的经纬度读不出来", points.len() + 1)),
        }
    }
    if points.len() < 2 {
        return Err("这个 GPX 文件里没有轨迹".into());
    }
    Ok(thin(&points, THIN_M))
}

/// Attribute `name` of a tag's attribute text, as a number.
fn attr(attrs: &str, name: &str) -> Option<f64> {
    let mut rest = attrs;
    while let Some(i) = rest.find(name) {
        let (before, after) = (&rest[..i], &rest[i + name.len()..]);
        rest = after;
        if !before.ends_with(|c: char| c.is_whitespace()) {
            continue;
        }
        let Some(value) = after.trim_start().strip_prefix('=') else {
            continue;
        };
        let value = value.trim_start();
        let quote = value.chars().next().filter(|&q| q == '"' || q == '\'')?;
        let value = &value[1..];
        let end = value.find(quote)?;
        return value[..end]
            .trim()
            .parse()
            .ok()
            .filter(|x: &f64| x.is_finite());
    }
    None
}

/// The first point, each point at least `min_m` from the last one kept,
/// and the last point.
fn thin(points: &[Coord], min_m: f64) -> Vec<Coord> {
    let mut kept = vec![points[0]];
    for &p in &points[1..] {
        if haversine(kept[kept.len() - 1], p) >= min_m {
            kept.push(p);
        }
    }
    let end = points[points.len() - 1];
    if kept[kept.len() - 1] != end {
        kept.push(end);
    }
    kept
}

/// Rounded to 7 decimals, about a centimetre, as the routed lines are.
fn round7(x: f64) -> f64 {
    (x * 1e7).round() / 1e7
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::park::Park;
    use crate::routing::Graph;

    /// A GPX file with one track segment of the given `<trkpt>` tags.
    fn gpx(points: &[String]) -> String {
        format!(
            "<?xml version=\"1.0\"?>\n<gpx version=\"1.1\"><trk><trkseg>\n{}\n</trkseg></trk></gpx>",
            points.join("\n")
        )
    }

    /// `n` points 20 m apart going north from 41.3 N, 89 W.
    fn walk(n: usize) -> Vec<Coord> {
        (0..n)
            .map(|i| [-89.0, 41.3 + i as f64 * 20.0 / 111_195.0])
            .collect()
    }

    #[test]
    fn reads_points_in_either_attribute_order() {
        let text = gpx(&[
            r#"<trkpt lon="-89.0" lat="41.3"><ele>0</ele><time>2026-10-10T19:00:00Z</time></trkpt>"#.into(),
            r#"<trkpt lat="41.301" lon="-89.001"/>"#.into(),
            r#"<trkpt  lat = '41.302'  lon = '-89.002' >"#.into(),
        ]);
        assert_eq!(
            read(&text).unwrap(),
            vec![[-89.0, 41.3], [-89.001, 41.301], [-89.002, 41.302]]
        );
    }

    #[test]
    fn joins_tracks_and_segments_in_order() {
        let text = r#"<gpx>
            <trk><trkseg><trkpt lat="41.3" lon="-89.0"/></trkseg>
                 <trkseg><trkpt lat="41.301" lon="-89.0"/></trkseg></trk>
            <trk><trkseg><trkpt lat="41.302" lon="-89.0"/></trkseg></trk>
        </gpx>"#;
        assert_eq!(
            read(text).unwrap(),
            vec![[-89.0, 41.3], [-89.0, 41.301], [-89.0, 41.302]]
        );
    }

    #[test]
    fn ignores_other_tags_and_attributes_named_alike() {
        let text = r#"<gpx><wpt lat="1" lon="1"/><trk><trkseg>
            <trkpt flat="9" lat="41.3" xlon="9" lon="-89.0"/>
            <trkpts lat="1" lon="1"/>
            <trkpt lat="41.301" lon="-89.0"/>
        </trkseg></trk></gpx>"#;
        assert_eq!(read(text).unwrap(), vec![[-89.0, 41.3], [-89.0, 41.301]]);
    }

    #[test]
    fn rounds_to_seven_decimals() {
        let text = gpx(&[
            r#"<trkpt lon="-88.99341234567" lat="41.31890123456"/>"#.into(),
            r#"<trkpt lon="-88.9934" lat="41.3201"/>"#.into(),
        ]);
        assert_eq!(read(&text).unwrap()[0], [-88.9934123, 41.3189012]);
    }

    #[test]
    fn thins_to_ten_metres_keeping_both_ends() {
        // A point every 4 m: 0, 4, 8, 12, 16, 20, 24, 28, 30.
        let lat = |m: f64| 41.3 + m / 111_195.0;
        let line: Vec<Coord> = [0.0, 4.0, 8.0, 12.0, 16.0, 20.0, 24.0, 28.0, 30.0]
            .iter()
            .map(|&m| [-89.0, lat(m)])
            .collect();
        let kept = thin(&line, THIN_M);
        let at: Vec<f64> = kept
            .iter()
            .map(|p| ((p[1] - 41.3) * 111_195.0).round())
            .collect();
        assert_eq!(at, vec![0.0, 12.0, 24.0, 30.0]);
    }

    #[test]
    fn keeps_points_already_apart() {
        let line = walk(5);
        assert_eq!(thin(&line, THIN_M), line);
    }

    #[test]
    fn refuses_what_is_not_a_track() {
        assert_eq!(read("{\"steps\": []}").unwrap_err(), "这不是 GPX 文件");
        assert_eq!(
            read("<gpx><wpt lat=\"1\" lon=\"1\"/></gpx>").unwrap_err(),
            "这个 GPX 文件里没有轨迹"
        );
        let one = gpx(&[r#"<trkpt lat="41.3" lon="-89.0"/>"#.into()]);
        assert_eq!(read(&one).unwrap_err(), "这个 GPX 文件里没有轨迹");
        let bad = gpx(&[
            r#"<trkpt lat="41.3" lon="-89.0"/>"#.into(),
            r#"<trkpt lat="north" lon="-89.0"/>"#.into(),
        ]);
        assert_eq!(read(&bad).unwrap_err(), "第 2 个轨迹点的经纬度读不出来");
        let far = gpx(&[
            r#"<trkpt lat="41.3" lon="-89.0"/>"#.into(),
            r#"<trkpt lat="141.3" lon="-89.0"/>"#.into(),
        ]);
        assert_eq!(read(&far).unwrap_err(), "第 2 个轨迹点的经纬度读不出来");
    }

    /// Snaps real watch tracks onto a downloaded park as the editor does,
    /// 30 m around each point, and checks each: free lines make at most
    /// 10% of it, and its length is within 10% of the thinned track's.
    /// Run with `HDTV_PARK_JSON=/path/to/park.json
    /// HDTV_GPX=/path/to/a.gpx,/path/to/b.gpx cargo test --manifest-path
    /// src-tauri/Cargo.toml -- --ignored watch_tracks`.
    #[test]
    #[ignore = "needs a downloaded park file and GPX files"]
    fn snaps_watch_tracks() {
        let var = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("set {name}"));
        let park: Park =
            serde_json::from_slice(&std::fs::read(var("HDTV_PARK_JSON")).unwrap()).unwrap();
        let g = Graph::new(&park);
        let length =
            |line: &[Coord]| -> f64 { line.windows(2).map(|w| haversine(w[0], w[1])).sum() };
        for file in var("HDTV_GPX").split(',') {
            let track = read(&std::fs::read_to_string(file).unwrap()).unwrap();
            assert!(
                track.iter().any(|&p| g.contains(p)),
                "{file} is not in the park"
            );
            let r = g.match_stroke(&track, 30.0);
            let free = r
                .free_ranges
                .iter()
                .fold(0.0, |m, &[a, b]| m + length(&r.path[a..=b]));
            let thinned = length(&track);
            let diff = (r.meters - thinned).abs() / thinned;
            println!(
                "{file}: {} points, {thinned:.0} m thinned, {} m snapped ({:.1}%), {free:.0} m free in {} parts",
                track.len(),
                r.meters,
                diff * 100.0,
                r.free_ranges.len()
            );
            assert!(free <= 0.1 * r.meters, "{file}: {free:.0} m of free lines");
            assert!(diff <= 0.1, "{file}: length is {:.1}% off", diff * 100.0);
        }
    }
}
