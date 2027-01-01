//! Places to walk to in a park whose trails nobody has mapped as
//! routes, as such a park's own map lists them: each named overlook,
//! canyon or rock with how far it is along the trails from the visitor
//! centre.

use serde::Serialize;
use serde_json::Value;

use crate::park::Park;
use crate::routing::{Coord, Graph};

/// How far from a trail, in metres, a place or the visitor centre may
/// be and still be on it: a building's middle is this far from its
/// door, and an overlook is mapped beside the path, not on it.
const SNAP_M: f64 = 80.0;

/// A place and the way to it.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub name: String,
    /// Where the place is; its way ends on the trail beside it.
    pub at: Coord,
    /// Whole metres along the trails, one way.
    pub meters: f64,
    pub path: Vec<Coord>,
}

/// The places reached from one start, nearest first.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Places {
    /// The visitor centre the ways start at, by its name.
    pub from: String,
    pub places: Vec<Place>,
}

/// A named point of the park file that `kind` accepts, inside `bbox`.
fn points(park: &Park, bbox: [f64; 4], kind: impl Fn(&Value) -> bool) -> Vec<(String, Coord)> {
    let [w, s, e, n] = bbox;
    let mut found: Vec<(String, Coord)> = vec![];
    for f in &park.features {
        let props = &f["properties"];
        let (Some(name), Some(c)) = (
            props["name"].as_str(),
            f["geometry"]["coordinates"].as_array(),
        ) else {
            continue;
        };
        let (Some(lon), Some(lat)) = (
            c.first().and_then(Value::as_f64),
            c.get(1).and_then(Value::as_f64),
        ) else {
            continue;
        };
        if f["geometry"]["type"] != "Point" || !kind(props) || found.iter().any(|(n, _)| n == name)
        {
            continue;
        }
        if lon >= w && lon <= e && lat >= s && lat <= n {
            found.push((name.to_string(), [lon, lat]));
        }
    }
    found
}

/// The park's places with the ways to them from the visitor centre
/// that reaches the most of them; `None` when the park file has no
/// visitor centre or none reaches a place. A place only the park's
/// margin holds is a neighbour's, and "Wildcat Canyon - east platform"
/// is left out beside "Wildcat Canyon".
pub fn find(park: &Park, graph: &Graph) -> Option<Places> {
    let everywhere = [f64::MIN, f64::MIN, f64::MAX, f64::MAX];
    let starts = points(park, everywhere, |p| p["tourism"] == "information");
    let all = points(park, park.bbox, |p| {
        p["tourism"] == "viewpoint" || p["natural"] == "peak"
    });
    let places: Vec<&(String, Coord)> = all
        .iter()
        .filter(|(name, _)| {
            name.split_once(" - ")
                .is_none_or(|(base, _)| !all.iter().any(|(n, _)| n == base))
        })
        .collect();
    let to: Vec<Coord> = places.iter().map(|(_, c)| *c).collect();
    let mut best: Option<Places> = None;
    for (from, at) in starts {
        let mut reached: Vec<Place> = graph
            .ways_from(at, &to, SNAP_M)
            .into_iter()
            .zip(&places)
            .filter_map(|(way, (name, at))| {
                let (path, meters) = way?;
                Some(Place {
                    name: name.clone(),
                    at: *at,
                    meters: meters.round(),
                    path,
                })
            })
            .collect();
        if reached.len() > best.as_ref().map_or(0, |b| b.places.len()) {
            reached.sort_by(|a, b| {
                a.meters
                    .total_cmp(&b.meters)
                    .then_with(|| a.name.cmp(&b.name))
            });
            best = Some(Places {
                from,
                places: reached,
            });
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ORIGIN: Coord = [-86.25, 39.16];
    const M_PER_DEG: f64 = 111_194.93;

    /// The point `x` metres east and `y` metres north of `ORIGIN`.
    fn at(x: f64, y: f64) -> Coord {
        let kx = M_PER_DEG * ORIGIN[1].to_radians().cos();
        [ORIGIN[0] + x / kx, ORIGIN[1] + y / M_PER_DEG]
    }

    fn footway(id: i64, nodes: &[(i64, f64, f64)]) -> Value {
        let coords: Vec<Coord> = nodes.iter().map(|&(_, x, y)| at(x, y)).collect();
        let ids: Vec<i64> = nodes.iter().map(|&(n, _, _)| n).collect();
        json!({
            "type": "Feature",
            "id": format!("way/{id}"),
            "geometry": {"type": "LineString", "coordinates": coords},
            "properties": {"highway": "footway", "nodeIds": ids},
        })
    }

    fn place(id: i64, name: &str, key: &str, value: &str, x: f64, y: f64) -> Value {
        json!({
            "type": "Feature",
            "id": format!("node/{id}"),
            "geometry": {"type": "Point", "coordinates": at(x, y)},
            "properties": {"name": name, key: value},
        })
    }

    fn park(features: Vec<Value>) -> Park {
        let [w, s] = at(-100.0, -50.0);
        let [e, n] = at(1600.0, 1100.0);
        Park {
            id: "way-1".into(),
            name: "Test Park".into(),
            osm_id: "way/1".into(),
            bbox: [w, s, e, n],
            osm_base: String::new(),
            fetched_at: String::new(),
            features,
            routes: vec![],
        }
    }

    fn trails() -> Vec<Value> {
        vec![
            footway(1, &[(1, 0.0, 0.0), (2, 500.0, 0.0), (3, 1000.0, 0.0)]),
            footway(2, &[(2, 500.0, 0.0), (4, 500.0, 300.0)]),
            // Joined to nothing.
            footway(3, &[(10, 0.0, 1000.0), (11, 300.0, 1000.0)]),
        ]
    }

    #[test]
    fn lists_places_by_how_far_they_are_from_the_visitor_centre() {
        let mut features = trails();
        features.extend([
            place(
                20,
                "Test Park Visitor Center",
                "tourism",
                "information",
                0.0,
                20.0,
            ),
            place(21, "East Overlook", "tourism", "viewpoint", 1000.0, 10.0),
            place(22, "North Canyon", "tourism", "viewpoint", 500.0, 310.0),
            place(
                23,
                "North Canyon - upper deck",
                "tourism",
                "viewpoint",
                500.0,
                250.0,
            ),
            place(24, "Big Rock", "natural", "peak", 250.0, 15.0),
            // On the trail that joins nothing, far from any trail, and
            // past the park's own box.
            place(25, "Lone Rock", "natural", "peak", 300.0, 1010.0),
            place(26, "Off Trail", "tourism", "viewpoint", 1500.0, 800.0),
            place(27, "Neighbour's View", "tourism", "viewpoint", 900.0, -60.0),
            // Not a place to walk to.
            place(28, "Car Park", "amenity", "parking", 500.0, 10.0),
        ]);
        let park = park(features);
        let found = find(&park, &Graph::new(&park)).unwrap();
        assert_eq!(found.from, "Test Park Visitor Center");
        let listed: Vec<(&str, f64)> = found
            .places
            .iter()
            .map(|p| (p.name.as_str(), p.meters))
            .collect();
        assert_eq!(
            listed,
            [
                ("Big Rock", 250.0),
                ("North Canyon", 800.0),
                ("East Overlook", 1000.0)
            ]
        );
        let way = &found.places[1].path;
        assert!(way.len() >= 3, "{way:?}");
        // The place itself, ten metres past the trail its way ends on.
        assert_eq!(found.places[1].at, at(500.0, 310.0));
    }

    #[test]
    fn starts_at_the_visitor_centre_that_reaches_the_most_places() {
        let mut features = trails();
        features.extend([
            place(
                20,
                "Waterway Visitor Center",
                "tourism",
                "information",
                0.0,
                1020.0,
            ),
            place(
                21,
                "Park Visitor Center",
                "tourism",
                "information",
                0.0,
                20.0,
            ),
            place(22, "East Overlook", "tourism", "viewpoint", 1000.0, 10.0),
            place(23, "Big Rock", "natural", "peak", 250.0, 15.0),
            place(24, "Lone Rock", "natural", "peak", 300.0, 1010.0),
        ]);
        let park = park(features);
        let found = find(&park, &Graph::new(&park)).unwrap();
        assert_eq!(found.from, "Park Visitor Center");
        assert_eq!(found.places.len(), 2);
    }

    #[test]
    fn finds_nothing_without_a_visitor_centre_or_a_place_it_reaches() {
        let mut features = trails();
        features.push(place(
            21,
            "East Overlook",
            "tourism",
            "viewpoint",
            1000.0,
            10.0,
        ));
        let without = park(features.clone());
        assert_eq!(find(&without, &Graph::new(&without)), None);
        features.push(place(
            20,
            "Far Centre",
            "tourism",
            "information",
            0.0,
            1020.0,
        ));
        let unjoined = park(features);
        assert_eq!(find(&unjoined, &Graph::new(&unjoined)), None);
    }

    /// Lists a real park file's places, in miles to compare with the
    /// park's own map:
    /// `HDTV_PARK_FILE=/path/to/park.json cargo test -- --ignored lists_a_real_parks_places --nocapture`.
    #[test]
    #[ignore = "needs a park file"]
    fn lists_a_real_parks_places() {
        let path = std::env::var("HDTV_PARK_FILE").expect("set HDTV_PARK_FILE");
        let park: Park = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let found = find(&park, &Graph::new(&park)).expect("no visitor centre reaches a place");
        println!("from {}", found.from);
        for p in &found.places {
            println!(
                "{:5.2} mi  {:5.0} m  {}",
                p.meters / 1609.344,
                p.meters,
                p.name
            );
        }
        assert!(!found.places.is_empty());
    }
}
