//! The trail network of an open park, and routing along it: each point
//! snaps onto the nearest trail, and Dijkstra joins neighbouring points.
//! Built from the park file when the park opens and kept in memory.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::f64::consts::PI;

use serde::Serialize;
use serde_json::Value;

use crate::park::{Park, ROAD_HIGHWAYS};

/// `[longitude, latitude]`.
pub type Coord = [f64; 2];

const EARTH_RADIUS_M: f64 = 6_371_000.0;
/// Metres per degree of latitude.
const M_PER_DEG: f64 = EARTH_RADIUS_M * PI / 180.0;
/// Side of a cell in the grid that finds the trails near a point.
const CELL_M: f64 = 100.0;
/// The most road one routing may borrow in a row. Roads only bridge
/// short gaps between trails, like the 88 m between Brown County's
/// Trail 8 and Trail 7.
const MAX_ROAD_RUN_M: f64 = 200.0;

/// Cost per metre, from the M0 prototype: the park's numbered trails
/// first, other foot paths next, roads only to bridge a gap. `None` for
/// ways that are not walked on.
fn cost_factor(highway: &str, on_route: bool) -> Option<f64> {
    let factor = match highway {
        "path" | "footway" | "steps" | "cycleway" => 1.3,
        "track" => 2.0,
        "bridleway" => 3.0,
        h if ROAD_HIGHWAYS.contains(&h) => 5.0,
        _ => return None,
    };
    Some(if on_route { 1.0 } else { factor })
}

/// The stretch between two neighbouring nodes of one way.
struct Segment {
    a: usize,
    b: usize,
    meters: f64,
    cost: f64,
    /// A road that is not part of a trail: counts toward the road limit.
    road: bool,
}

/// Where a point lands on the network: a fraction `t` of the way from
/// segment `seg`'s node `a` to its node `b`.
#[derive(Clone, Copy, Debug)]
struct Snap {
    seg: usize,
    t: f64,
    at: Coord,
}

/// A step's line: what to draw, how long it is, and which parts are
/// free lines that follow no trail.
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Routed {
    pub path: Vec<Coord>,
    pub meters: f64,
    /// Inclusive index ranges into `path`, drawn as free lines.
    pub free_ranges: Vec<[usize; 2]>,
}

pub struct Graph {
    nodes: Vec<Coord>,
    segments: Vec<Segment>,
    /// For each node: `(neighbour, segment)`.
    adj: Vec<Vec<(usize, usize)>>,
    /// Segments by the grid cells their bounding box touches.
    grid: HashMap<(i64, i64), Vec<usize>>,
    /// Metres per degree of longitude at the park's latitude.
    kx: f64,
}

impl Graph {
    /// Cuts the park's trails and roads into segments that join only
    /// where two ways share an OSM node, so bridges and tunnels never
    /// connect to what they cross.
    pub fn new(park: &Park) -> Self {
        let on_route: HashSet<&str> = park
            .routes
            .iter()
            .flat_map(|r| r.way_ids.iter().map(String::as_str))
            .collect();
        let lat = (park.bbox[1] + park.bbox[3]) / 2.0;
        let mut g = Graph {
            nodes: vec![],
            segments: vec![],
            adj: vec![],
            grid: HashMap::new(),
            kx: M_PER_DEG * lat.to_radians().cos(),
        };
        let mut index: HashMap<i64, usize> = HashMap::new();
        for f in &park.features {
            let props = &f["properties"];
            let (Some(highway), Some(ids), Some(coords)) = (
                props["highway"].as_str(),
                props["nodeIds"].as_array(),
                f["geometry"]["coordinates"].as_array(),
            ) else {
                continue;
            };
            let routed = f["id"].as_str().is_some_and(|id| on_route.contains(id));
            let Some(factor) = cost_factor(highway, routed) else {
                continue;
            };
            if ids.len() != coords.len() {
                continue;
            }
            let road = !routed && ROAD_HIGHWAYS.contains(&highway);
            let mut prev = None;
            for (id, c) in ids.iter().zip(coords) {
                let (Some(id), Some(c)) = (id.as_i64(), coord(c)) else {
                    prev = None;
                    continue;
                };
                let n = *index.entry(id).or_insert_with(|| {
                    g.nodes.push(c);
                    g.adj.push(vec![]);
                    g.nodes.len() - 1
                });
                if let Some(p) = prev
                    && p != n
                {
                    g.add_segment(p, n, factor, road);
                }
                prev = Some(n);
            }
        }
        g
    }

    fn add_segment(&mut self, a: usize, b: usize, factor: f64, road: bool) {
        let meters = haversine(self.nodes[a], self.nodes[b]);
        let s = self.segments.len();
        self.segments.push(Segment {
            a,
            b,
            meters,
            cost: meters * factor,
            road,
        });
        self.adj[a].push((b, s));
        self.adj[b].push((a, s));
        let (ax, ay) = self.xy(self.nodes[a]);
        let (bx, by) = self.xy(self.nodes[b]);
        for cx in cell(ax.min(bx))..=cell(ax.max(bx)) {
            for cy in cell(ay.min(by))..=cell(ay.max(by)) {
                self.grid.entry((cx, cy)).or_default().push(s);
            }
        }
    }

    /// Joins placed points along trails. Each point snaps onto the
    /// nearest trail within `snap_m` metres or stays where it is; two
    /// neighbours that cannot be joined along trails get a straight
    /// free line.
    pub fn route(&self, points: &[Coord], snap_m: f64) -> Routed {
        let snaps: Vec<Option<Snap>> = points.iter().map(|&p| self.snap(p, snap_m)).collect();
        let at = |i: usize| snaps[i].map_or(points[i], |s| s.at);
        let mut out = Builder::default();
        if let Some(&first) = points.first() {
            out.start(snaps[0].map_or(first, |s| s.at));
        }
        for i in 1..points.len() {
            let along = match (snaps[i - 1], snaps[i]) {
                (Some(from), Some(to)) => self.path_between(from, to),
                _ => None,
            };
            match along {
                Some((path, meters)) => out.extend(&path, meters, false),
                None => {
                    let (a, b) = (at(i - 1), at(i));
                    out.extend(&[a, b], haversine(a, b), true);
                }
            }
        }
        out.finish()
    }

    /// The nearest point on the network within `radius_m` of `p`.
    fn snap(&self, p: Coord, radius_m: f64) -> Option<Snap> {
        let (px, py) = self.xy(p);
        let mut best: Option<(f64, usize, f64)> = None;
        for cx in cell(px - radius_m)..=cell(px + radius_m) {
            for cy in cell(py - radius_m)..=cell(py + radius_m) {
                for &s in self.grid.get(&(cx, cy)).into_iter().flatten() {
                    let (d, t) = self.distance_to(s, px, py);
                    // A segment sits in several cells; ties go to the
                    // first segment so the same input snaps the same way.
                    let better = best.is_none_or(|(bd, bs, _)| d < bd || (d == bd && s < bs));
                    if d <= radius_m && better {
                        best = Some((d, s, t));
                    }
                }
            }
        }
        best.map(|(_, seg, t)| {
            let (a, b) = (
                self.nodes[self.segments[seg].a],
                self.nodes[self.segments[seg].b],
            );
            let at = [
                round7(a[0] + (b[0] - a[0]) * t),
                round7(a[1] + (b[1] - a[1]) * t),
            ];
            Snap { seg, t, at }
        })
    }

    /// Distance in metres from `(px, py)` to segment `s`, and where along
    /// it the nearest point is.
    fn distance_to(&self, s: usize, px: f64, py: f64) -> (f64, f64) {
        let (ax, ay) = self.xy(self.nodes[self.segments[s].a]);
        let (bx, by) = self.xy(self.nodes[self.segments[s].b]);
        let (dx, dy) = (bx - ax, by - ay);
        let len2 = dx * dx + dy * dy;
        let t = if len2 > 0.0 {
            (((px - ax) * dx + (py - ay) * dy) / len2).clamp(0.0, 1.0)
        } else {
            0.0
        };
        ((ax + dx * t - px).hypot(ay + dy * t - py), t)
    }

    /// The cheapest way along the network between two snapped points,
    /// with its length; `None` when they are not connected or the way
    /// borrows more than `MAX_ROAD_RUN_M` of road in a row.
    fn path_between(&self, from: Snap, to: Snap) -> Option<(Vec<Coord>, f64)> {
        // Two extra nodes stand for the snapped points: `src` links to
        // the ends of its segment, the ends of the target's segment link
        // to `dst`. An edge is `(to, segment, share of the segment)`.
        let n = self.nodes.len();
        let (src, dst) = (n, n + 1);
        let (fs, ts) = (&self.segments[from.seg], &self.segments[to.seg]);
        let mut from_src = vec![(fs.a, from.seg, from.t), (fs.b, from.seg, 1.0 - from.t)];
        if from.seg == to.seg {
            from_src.push((dst, to.seg, (from.t - to.t).abs()));
        }
        let edges = |u: usize| -> Vec<(usize, usize, f64)> {
            if u == src {
                return from_src.clone();
            }
            let mut out: Vec<_> = self.adj[u].iter().map(|&(v, s)| (v, s, 1.0)).collect();
            if u == ts.a {
                out.push((dst, to.seg, to.t));
            }
            if u == ts.b {
                out.push((dst, to.seg, 1.0 - to.t));
            }
            out
        };

        let mut best = vec![f64::INFINITY; n + 2];
        let mut prev: Vec<Option<(usize, usize, f64)>> = vec![None; n + 2];
        let mut heap = BinaryHeap::new();
        best[src] = 0.0;
        // Costs are never negative, so their bits sort like the numbers.
        heap.push(Reverse((0f64.to_bits(), src)));
        while let Some(Reverse((bits, u))) = heap.pop() {
            let cost = f64::from_bits(bits);
            if u == dst {
                break;
            }
            if cost > best[u] {
                continue;
            }
            for (v, s, share) in edges(u) {
                let next = cost + self.segments[s].cost * share;
                if next < best[v] {
                    best[v] = next;
                    prev[v] = Some((u, s, share));
                    heap.push(Reverse((next.to_bits(), v)));
                }
            }
        }
        prev[dst]?;

        let mut steps = vec![];
        let mut v = dst;
        while let Some((u, s, share)) = prev[v] {
            steps.push((v, s, share));
            v = u;
        }
        steps.reverse();
        let (mut meters, mut road_run) = (0.0, 0.0);
        let mut path = vec![from.at];
        for (v, s, share) in steps {
            let seg = &self.segments[s];
            let m = seg.meters * share;
            road_run = if seg.road { road_run + m } else { 0.0 };
            if road_run > MAX_ROAD_RUN_M {
                return None;
            }
            meters += m;
            path.push(if v == dst { to.at } else { self.nodes[v] });
        }
        Some((path, meters))
    }

    /// Metres east and north of the map origin, flat at park scale.
    fn xy(&self, [lon, lat]: Coord) -> (f64, f64) {
        (lon * self.kx, lat * M_PER_DEG)
    }
}

/// Puts a step's runs together into one line, keeping track of which
/// parts are free lines.
#[derive(Default)]
struct Builder {
    path: Vec<Coord>,
    meters: f64,
    free: Vec<[usize; 2]>,
}

impl Builder {
    fn start(&mut self, at: Coord) {
        self.path.push(at);
    }

    /// Adds a run that begins where the line so far ends.
    fn extend(&mut self, run: &[Coord], meters: f64, free: bool) {
        let start = self.path.len() - 1;
        for &c in &run[1..] {
            if self.path.last() != Some(&c) {
                self.path.push(c);
            }
        }
        let end = self.path.len() - 1;
        self.meters += meters;
        if free && end > start {
            match self.free.last_mut() {
                Some(last) if last[1] == start => last[1] = end,
                _ => self.free.push([start, end]),
            }
        }
    }

    fn finish(self) -> Routed {
        Routed {
            path: self.path,
            meters: self.meters.round(),
            free_ranges: self.free,
        }
    }
}

fn cell(m: f64) -> i64 {
    (m / CELL_M).floor() as i64
}

fn coord(v: &Value) -> Option<Coord> {
    Some([v.get(0)?.as_f64()?, v.get(1)?.as_f64()?])
}

fn round7(x: f64) -> f64 {
    (x * 1e7).round() / 1e7
}

/// Great-circle distance in metres.
pub fn haversine([lon1, lat1]: Coord, [lon2, lat2]: Coord) -> f64 {
    let (p1, p2) = (lat1.to_radians(), lat2.to_radians());
    let dp = p2 - p1;
    let dl = (lon2 - lon1).to_radians();
    let h = (dp / 2.0).sin().powi(2) + p1.cos() * p2.cos() * (dl / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS_M * h.sqrt().asin()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::park::Route;
    use serde_json::json;

    const ORIGIN: Coord = [-86.25, 39.16];

    /// The point `x` metres east and `y` metres north of `ORIGIN`.
    fn at(x: f64, y: f64) -> Coord {
        let kx = M_PER_DEG * ORIGIN[1].to_radians().cos();
        [
            round7(ORIGIN[0] + x / kx),
            round7(ORIGIN[1] + y / M_PER_DEG),
        ]
    }

    /// A way through the given `(node id, x, y)` points.
    fn way(id: i64, highway: &str, nodes: &[(i64, f64, f64)]) -> Value {
        let coords: Vec<Coord> = nodes.iter().map(|&(_, x, y)| at(x, y)).collect();
        let ids: Vec<i64> = nodes.iter().map(|&(n, _, _)| n).collect();
        json!({
            "type": "Feature",
            "id": format!("way/{id}"),
            "geometry": {"type": "LineString", "coordinates": coords},
            "properties": {"highway": highway, "nodeIds": ids},
        })
    }

    fn graph(features: Vec<Value>, route_ways: &[&str]) -> Graph {
        let [w, s] = at(-2000.0, -2000.0);
        let [e, n] = at(2000.0, 2000.0);
        Graph::new(&Park {
            id: "way-1".into(),
            name: "Test Park".into(),
            osm_id: "way/1".into(),
            bbox: [w, s, e, n],
            osm_base: String::new(),
            fetched_at: String::new(),
            features,
            routes: vec![Route {
                reference: Some("8".into()),
                name: None,
                way_ids: route_ways.iter().map(|w| w.to_string()).collect(),
            }],
        })
    }

    fn near(a: Coord, b: Coord) -> bool {
        haversine(a, b) < 0.05
    }

    #[test]
    fn prefers_numbered_trails() {
        // The footway is 1000 m (cost 1300); the trail via (500, 300) is
        // about 1166 m at cost 1.
        let g = graph(
            vec![
                way(1, "footway", &[(1, 0.0, 0.0), (2, 1000.0, 0.0)]),
                way(
                    2,
                    "path",
                    &[(1, 0.0, 0.0), (3, 500.0, 300.0), (2, 1000.0, 0.0)],
                ),
            ],
            &["way/2"],
        );
        let r = g.route(&[at(0.0, 0.0), at(1000.0, 0.0)], 25.0);
        assert_eq!(r.path.len(), 3);
        assert!(near(r.path[1], at(500.0, 300.0)));
        assert!((r.meters - 1166.0).abs() <= 1.0, "{}", r.meters);
        assert!(r.free_ranges.is_empty());
    }

    #[test]
    fn snaps_onto_the_middle_of_a_segment() {
        let g = graph(
            vec![way(1, "path", &[(1, 0.0, 0.0), (2, 1000.0, 0.0)])],
            &[],
        );
        let r = g.route(&[at(300.0, 20.0), at(700.0, -20.0)], 25.0);
        assert_eq!(r.path.len(), 2);
        assert!(near(r.path[0], at(300.0, 0.0)), "{:?}", r.path);
        assert!(near(r.path[1], at(700.0, 0.0)), "{:?}", r.path);
        assert_eq!(r.meters, 400.0);

        let back = g.route(&[at(700.0, 0.0), at(300.0, 0.0)], 25.0);
        assert_eq!(back.meters, 400.0);
    }

    #[test]
    fn keeps_points_far_from_trails_and_joins_them_with_free_lines() {
        let g = graph(
            vec![way(
                1,
                "path",
                &[(1, 0.0, 0.0), (2, 500.0, 0.0), (3, 1000.0, 0.0)],
            )],
            &[],
        );
        let r = g.route(&[at(0.0, 0.0), at(500.0, 200.0), at(1000.0, 0.0)], 25.0);
        assert_eq!(r.path.len(), 3);
        assert_eq!(r.path[1], at(500.0, 200.0));
        assert_eq!(r.free_ranges, vec![[0, 2]]);
        assert!((r.meters - 1077.0).abs() <= 1.0, "{}", r.meters);
    }

    #[test]
    fn marks_only_the_free_part() {
        let g = graph(
            vec![way(
                1,
                "path",
                &[(1, 0.0, 0.0), (2, 500.0, 0.0), (3, 1000.0, 0.0)],
            )],
            &[],
        );
        let r = g.route(&[at(0.0, 0.0), at(1000.0, 0.0), at(1000.0, 300.0)], 25.0);
        assert_eq!(r.path.len(), 4);
        assert_eq!(r.free_ranges, vec![[2, 3]]);
        assert_eq!(r.meters, 1300.0);
    }

    #[test]
    fn crossings_without_a_shared_node_do_not_connect() {
        // A bridge: the two ways cross at (0, 0) but share no node.
        let g = graph(
            vec![
                way(1, "path", &[(1, -500.0, 0.0), (2, 500.0, 0.0)]),
                way(2, "path", &[(3, 0.0, -500.0), (4, 0.0, 500.0)]),
            ],
            &[],
        );
        let r = g.route(&[at(-500.0, 0.0), at(0.0, 500.0)], 25.0);
        assert_eq!(r.path.len(), 2);
        assert_eq!(r.free_ranges, vec![[0, 1]]);
    }

    #[test]
    fn borrows_short_roads_but_not_long_ones() {
        let trails = |gap: f64| {
            graph(
                vec![
                    way(1, "path", &[(1, 0.0, 0.0), (2, 100.0, 0.0)]),
                    way(2, "service", &[(2, 100.0, 0.0), (3, 100.0 + gap, 0.0)]),
                    way(3, "path", &[(3, 100.0 + gap, 0.0), (4, 200.0 + gap, 0.0)]),
                ],
                &[],
            )
        };
        let short = trails(150.0).route(&[at(0.0, 0.0), at(350.0, 0.0)], 25.0);
        assert!(short.free_ranges.is_empty());
        assert_eq!(short.meters, 350.0);

        let long = trails(300.0).route(&[at(0.0, 0.0), at(500.0, 0.0)], 25.0);
        assert_eq!(long.free_ranges, vec![[0, 1]]);
    }

    #[test]
    fn roads_on_a_trail_route_are_not_borrowed() {
        let g = graph(
            vec![
                way(1, "path", &[(1, 0.0, 0.0), (2, 100.0, 0.0)]),
                way(2, "service", &[(2, 100.0, 0.0), (3, 400.0, 0.0)]),
            ],
            &["way/2"],
        );
        let r = g.route(&[at(0.0, 0.0), at(400.0, 0.0)], 25.0);
        assert!(r.free_ranges.is_empty());
    }

    #[test]
    fn ignores_ways_that_are_not_walked() {
        let g = graph(
            vec![way(1, "motorway", &[(1, 0.0, 0.0), (2, 1000.0, 0.0)])],
            &[],
        );
        let r = g.route(&[at(0.0, 0.0), at(1000.0, 0.0)], 25.0);
        assert_eq!(r.free_ranges, vec![[0, 1]]);
    }

    #[test]
    fn handles_one_point_and_none() {
        let g = graph(vec![way(1, "path", &[(1, 0.0, 0.0), (2, 100.0, 0.0)])], &[]);
        let one = g.route(&[at(50.0, 10.0)], 25.0);
        assert_eq!(one.path.len(), 1);
        assert_eq!(one.meters, 0.0);
        assert!(g.route(&[], 25.0).path.is_empty());
    }

    /// Distance in metres from `p` to the nearest point of `line`.
    fn to_line(p: Coord, line: &[Coord]) -> f64 {
        let kx = M_PER_DEG * p[1].to_radians().cos();
        let xy = |c: Coord| ((c[0] - p[0]) * kx, (c[1] - p[1]) * M_PER_DEG);
        line.windows(2)
            .map(|w| {
                let ((ax, ay), (bx, by)) = (xy(w[0]), xy(w[1]));
                let (dx, dy) = (bx - ax, by - ay);
                let len2 = dx * dx + dy * dy;
                let t = if len2 > 0.0 {
                    (-(ax * dx + ay * dy) / len2).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                (ax + dx * t).hypot(ay + dy * t)
            })
            .fold(f64::INFINITY, f64::min)
    }

    /// Routes the walking steps of M0's 2026-11-28 trip through a
    /// downloaded Brown County park file, and checks each against M0's
    /// path: every point within 10 m of the other line, length within
    /// 3%. Run with `HDTV_PARK_JSON=/path/to/way-280173685.json
    /// HDTV_M0_TRIP=/path/to/m0/trip.json cargo test -- --ignored m0`.
    #[test]
    #[ignore = "needs a downloaded park file and M0's trip.json"]
    fn matches_m0() {
        let read = |var: &str| -> Value {
            let path = std::env::var(var).unwrap_or_else(|_| panic!("set {var}"));
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
        };
        let park: Park = serde_json::from_value(read("HDTV_PARK_JSON")).unwrap();
        let trip = read("HDTV_M0_TRIP");
        let g = Graph::new(&park);
        let line = |v: &Value| -> Vec<Coord> {
            v.as_array()
                .unwrap()
                .iter()
                .map(|c| coord(c).unwrap())
                .collect()
        };
        for (i, step) in trip["steps"].as_array().unwrap().iter().enumerate() {
            if step["mode"] != "walk" {
                continue;
            }
            let m0 = line(&step["path"]);
            let r = g.route(&line(&step["points"]), 30.0);
            let m0_meters = step["meters"].as_f64().unwrap();
            let off = r
                .path
                .iter()
                .map(|&p| to_line(p, &m0))
                .chain(m0.iter().map(|&p| to_line(p, &r.path)))
                .fold(0.0, f64::max);
            let diff = (r.meters - m0_meters).abs() / m0_meters;
            println!(
                "step {}: {} m (M0 {m0_meters} m, {:.1}%), farthest {off:.1} m",
                i + 1,
                r.meters,
                diff * 100.0
            );
            assert!(r.free_ranges.is_empty(), "step {} has free lines", i + 1);
            assert!(off <= 10.0, "step {} is {off:.1} m off M0", i + 1);
            assert!(
                diff <= 0.03,
                "step {} length is {:.1}% off",
                i + 1,
                diff * 100.0
            );
        }
    }
}
