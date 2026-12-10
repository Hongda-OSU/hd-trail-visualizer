//! The trail network of an open park, and routing along it: placed
//! points and traced lines snap onto trails, and Dijkstra joins
//! neighbouring points. Built from the park file when the park opens
//! and kept in memory.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::f64::consts::PI;

use serde::Serialize;
use serde_json::Value;

use crate::park::{Park, ROAD_HIGHWAYS};

/// `[longitude, latitude]`.
pub type Coord = [f64; 2];

/// A way along the network and its length in metres.
type Way = (Vec<Coord>, f64);

const EARTH_RADIUS_M: f64 = 6_371_000.0;
/// Metres per degree of latitude.
const M_PER_DEG: f64 = EARTH_RADIUS_M * PI / 180.0;
/// Side of a cell in the grid that finds the trails near a point.
const CELL_M: f64 = 100.0;
/// The most road one routing may borrow in a row. Roads only bridge
/// short gaps between trails, like the 88 m between Brown County's
/// Trail 8 and Trail 7.
const MAX_ROAD_RUN_M: f64 = 200.0;
/// Cost per metre of a road, the highest of all.
const ROAD_FACTOR: f64 = 5.0;
/// How far apart a traced line is sampled before snapping.
const SAMPLE_M: f64 = 15.0;
/// The most trail points tried for one sample of a traced line.
const MAX_CANDIDATES: usize = 8;
/// Neighbouring samples of a traced line are joined by a way at most
/// this many times the straight distance between their trail points,
/// plus twice the snap radius; a longer way is a detour the line did
/// not take.
const DETOUR: f64 = 3.0;

/// Cost per metre, from the M0 prototype: the park's numbered trails
/// first, other foot paths next, roads only to bridge a gap. `None` for
/// ways that are not walked on.
fn cost_factor(highway: &str, on_route: bool) -> Option<f64> {
    let factor = match highway {
        "path" | "footway" | "steps" | "cycleway" => 1.3,
        "track" => 2.0,
        "bridleway" => 3.0,
        h if ROAD_HIGHWAYS.contains(&h) => ROAD_FACTOR,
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
    /// The park's bounds: `[west, south, east, north]`.
    bbox: [f64; 4],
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
            bbox: park.bbox,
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

    /// Whether `p` is within the park's bounds.
    pub fn contains(&self, [lon, lat]: Coord) -> bool {
        let [w, s, e, n] = self.bbox;
        (w..=e).contains(&lon) && (s..=n).contains(&lat)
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
        let mut out = Builder::default();
        let mut last: Option<Snap> = None;
        for &p in points {
            let snap = self.snap(p, snap_m);
            let way = last
                .zip(snap)
                .and_then(|(from, to)| self.paths_from(from, &[to], f64::INFINITY).pop().flatten());
            match way {
                Some((path, meters)) => out.extend(&path, meters, false),
                None => out.jump(snap.map_or(p, |s| s.at)),
            }
            last = snap;
        }
        out.finish()
    }

    /// Snaps a traced line onto the trails it follows, keeping loops and
    /// out-and-backs as traced. The line is sampled every `SAMPLE_M`
    /// metres and each sample snaps onto a trail within `snap_m` metres,
    /// choosing for the whole line at once (see `best_run`). Parts with
    /// no trail nearby stay as traced, as free lines.
    pub fn match_stroke(&self, stroke: &[Coord], snap_m: f64) -> Routed {
        let samples = resample(stroke, SAMPLE_M);
        let near: Vec<Vec<(f64, Snap)>> = samples
            .iter()
            .map(|&p| {
                let mut found = self.candidates(p, snap_m);
                found.truncate(MAX_CANDIDATES);
                found
            })
            .collect();
        let mut out = Builder::default();
        let mut i = 0;
        while i < samples.len() {
            if near[i].is_empty() {
                out.jump(samples[i]);
                i += 1;
                continue;
            }
            let (first, ways, next) = self.best_run(&samples, &near, i, snap_m);
            out.jump(first.at);
            for (path, meters) in ways {
                out.extend(&path, meters, false);
            }
            i = next;
        }
        out.finish()
    }

    /// Picks one trail point for each sample of a run that starts at
    /// sample `start`: the choice with the least total of each point's
    /// distance from its sample, plus how much each way between
    /// neighbouring points differs in length from the line between
    /// their samples (Viterbi, as in Newson and Krumm's map matching).
    /// Looking at the whole run keeps a line on the trail it follows,
    /// even where its first samples lie nearer another trail, and a
    /// trail that turns where the line turns is not taken for a detour.
    /// The run ends before a sample with no trail point near it, or one
    /// that only a detour the line did not take could reach. Returns the
    /// run's first point, the ways from each point to the next, and the
    /// sample after the run.
    fn best_run(
        &self,
        samples: &[Coord],
        near: &[Vec<(f64, Snap)>],
        start: usize,
        snap_m: f64,
    ) -> (Snap, Vec<Way>, usize) {
        let mut score: Vec<f64> = near[start].iter().map(|&(d, _)| d).collect();
        // For each later sample and each of its points: the point of the
        // sample before that leads to it, and the way between them.
        let mut backs: Vec<Vec<Option<(usize, Way)>>> = vec![];
        let mut i = start + 1;
        while i < near.len() && !near[i].is_empty() {
            let targets: Vec<Snap> = near[i].iter().map(|&(_, s)| s).collect();
            let traced = haversine(samples[i - 1], samples[i]);
            let mut next_score = vec![f64::INFINITY; targets.len()];
            let mut back = vec![None; targets.len()];
            for (j, &(_, from)) in near[i - 1].iter().enumerate() {
                if score[j].is_infinite() {
                    continue;
                }
                let limit = |to: &Snap| DETOUR * haversine(from.at, to.at) + 2.0 * snap_m;
                let max_m = targets.iter().map(limit).fold(0.0, f64::max);
                for (k, way) in self
                    .paths_from(from, &targets, max_m)
                    .into_iter()
                    .enumerate()
                {
                    let Some(way) = way.filter(|w| w.1 <= limit(&targets[k])) else {
                        continue;
                    };
                    let total = score[j] + near[i][k].0 + (way.1 - traced).abs();
                    if total < next_score[k] {
                        next_score[k] = total;
                        back[k] = Some((j, way));
                    }
                }
            }
            if next_score.iter().all(|s| s.is_infinite()) {
                break;
            }
            score = next_score;
            backs.push(back);
            i += 1;
        }
        // Follow the best last point back to the start.
        let mut j = (0..score.len()).fold(0, |b, k| if score[k] < score[b] { k } else { b });
        let mut ways = vec![];
        for mut back in backs.into_iter().rev() {
            let (from, way) = back[j].take().expect("a scored point has a way in");
            ways.push(way);
            j = from;
        }
        ways.reverse();
        (near[start][j].1, ways, i)
    }

    /// The nearest point on the network within `radius_m` of `p`.
    fn snap(&self, p: Coord, radius_m: f64) -> Option<Snap> {
        self.candidates(p, radius_m).first().map(|&(_, s)| s)
    }

    /// Points on the network within `radius_m` of `p` with their
    /// distance, nearest first: the nearest point of each segment, with
    /// segments that meet at the same node counted once there.
    fn candidates(&self, p: Coord, radius_m: f64) -> Vec<(f64, Snap)> {
        let (px, py) = self.xy(p);
        let mut found = vec![];
        let mut seen = HashSet::new();
        for cx in cell(px - radius_m)..=cell(px + radius_m) {
            for cy in cell(py - radius_m)..=cell(py + radius_m) {
                for &s in self.grid.get(&(cx, cy)).into_iter().flatten() {
                    // A segment sits in every cell it touches.
                    if !seen.insert(s) {
                        continue;
                    }
                    let (d, t) = self.distance_to(s, px, py);
                    if d <= radius_m {
                        found.push((d, s, t));
                    }
                }
            }
        }
        // Ties go to the first segment, so the same input snaps the same way.
        found.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let mut places = HashSet::new();
        found
            .into_iter()
            .filter(|&(_, s, t)| {
                let seg = &self.segments[s];
                let place = if t == 0.0 {
                    (seg.a, true)
                } else if t == 1.0 {
                    (seg.b, true)
                } else {
                    (s, false)
                };
                places.insert(place)
            })
            .map(|(d, seg, t)| {
                let (a, b) = (
                    self.nodes[self.segments[seg].a],
                    self.nodes[self.segments[seg].b],
                );
                (
                    d,
                    Snap {
                        seg,
                        t,
                        at: lerp(a, b, t),
                    },
                )
            })
            .collect()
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

    /// The cheapest ways along the network from `from` to each of
    /// `targets`, with their lengths: `None` for a target that is not
    /// connected, is more than `max_m` away or needs more than
    /// `MAX_ROAD_RUN_M` of road in a row.
    fn paths_from(&self, from: Snap, targets: &[Snap], max_m: f64) -> Vec<Option<Way>> {
        // Extra nodes stand for the snapped points: `src` links to the
        // ends of its segment, and the ends of target `k`'s segment link
        // to node `n + 1 + k`. An edge is `(to, segment, share of it)`.
        let n = self.nodes.len();
        let src = n;
        let fs = &self.segments[from.seg];
        let mut from_src = vec![(fs.a, from.seg, from.t), (fs.b, from.seg, 1.0 - from.t)];
        let mut into: HashMap<usize, Vec<(usize, usize, f64)>> = HashMap::new();
        for (k, to) in targets.iter().enumerate() {
            let (ts, dst) = (&self.segments[to.seg], n + 1 + k);
            into.entry(ts.a).or_default().push((dst, to.seg, to.t));
            into.entry(ts.b)
                .or_default()
                .push((dst, to.seg, 1.0 - to.t));
            if to.seg == from.seg {
                from_src.push((dst, to.seg, (from.t - to.t).abs()));
            }
        }
        let edges = |u: usize| -> Vec<(usize, usize, f64)> {
            if u == src {
                return from_src.clone();
            }
            let mut out: Vec<_> = self.adj[u].iter().map(|&(v, s)| (v, s, 1.0)).collect();
            out.extend(into.get(&u).into_iter().flatten().copied());
            out
        };

        // A way of at most `max_m` metres costs at most this much, so a
        // traced line only searches near its samples.
        let max_cost = max_m * ROAD_FACTOR;
        let mut best: HashMap<usize, f64> = HashMap::from([(src, 0.0)]);
        let mut prev: HashMap<usize, (usize, usize, f64)> = HashMap::new();
        let mut heap = BinaryHeap::new();
        let mut left = targets.len();
        // Costs are never negative, so their bits sort like the numbers.
        heap.push(Reverse((0f64.to_bits(), src)));
        while let Some(Reverse((bits, u))) = heap.pop() {
            let cost = f64::from_bits(bits);
            if cost > max_cost {
                break;
            }
            if cost > best[&u] {
                continue;
            }
            if u > n {
                left -= 1;
                if left == 0 {
                    break;
                }
                continue;
            }
            for (v, s, share) in edges(u) {
                let next = cost + self.segments[s].cost * share;
                if best.get(&v).is_none_or(|&b| next < b) {
                    best.insert(v, next);
                    prev.insert(v, (u, s, share));
                    heap.push(Reverse((next.to_bits(), v)));
                }
            }
        }
        targets
            .iter()
            .enumerate()
            .map(|(k, to)| self.way_to(n + 1 + k, &prev, from.at, to.at, max_m))
            .collect()
    }

    /// The way Dijkstra found to node `dst`, from `from` to `to`.
    fn way_to(
        &self,
        dst: usize,
        prev: &HashMap<usize, (usize, usize, f64)>,
        from: Coord,
        to: Coord,
        max_m: f64,
    ) -> Option<Way> {
        prev.get(&dst)?;
        let mut steps = vec![];
        let mut v = dst;
        while let Some(&(u, s, share)) = prev.get(&v) {
            steps.push((v, s, share));
            v = u;
        }
        steps.reverse();
        let (mut meters, mut road_run) = (0.0, 0.0);
        let mut path = vec![from];
        for (v, s, share) in steps {
            let seg = &self.segments[s];
            let m = seg.meters * share;
            road_run = if seg.road { road_run + m } else { 0.0 };
            if road_run > MAX_ROAD_RUN_M {
                return None;
            }
            meters += m;
            path.push(if v == dst { to } else { self.nodes[v] });
        }
        (meters <= max_m).then_some((path, meters))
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
    /// Moves on to `at` with a free line, or starts the line there.
    fn jump(&mut self, at: Coord) {
        match self.path.last() {
            None => self.path.push(at),
            Some(&end) => self.extend(&[end, at], haversine(end, at), true),
        }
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

/// The point a fraction `t` of the way from `a` to `b`.
fn lerp(a: Coord, b: Coord, t: f64) -> Coord {
    [
        round7(a[0] + (b[0] - a[0]) * t),
        round7(a[1] + (b[1] - a[1]) * t),
    ]
}

/// Points every `step_m` metres along `line`, from its first point to
/// its last.
fn resample(line: &[Coord], step_m: f64) -> Vec<Coord> {
    let (Some(&first), Some(&last)) = (line.first(), line.last()) else {
        return vec![];
    };
    let mut out = vec![first];
    // How far along the current piece the next sample falls.
    let mut next = step_m;
    for w in line.windows(2) {
        let len = haversine(w[0], w[1]);
        while next <= len {
            out.push(lerp(w[0], w[1], next / len));
            next += step_m;
        }
        next -= len;
    }
    if out.last().is_some_and(|&p| haversine(p, last) > 1.0) {
        out.push(last);
    }
    out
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
    fn knows_the_park_bounds() {
        let g = graph(vec![], &[]);
        assert!(g.contains(at(0.0, 0.0)));
        assert!(g.contains(at(-1999.0, 1999.0)));
        assert!(!g.contains(at(2100.0, 0.0)));
        assert!(!g.contains(at(0.0, -2100.0)));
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

    #[test]
    fn samples_a_line_every_step() {
        let s = resample(&[at(0.0, 0.0), at(40.0, 0.0), at(40.0, 20.0)], 15.0);
        assert_eq!(s.len(), 5, "{s:?}");
        assert!(near(s[1], at(15.0, 0.0)));
        assert!(near(s[2], at(30.0, 0.0)));
        assert!(near(s[3], at(40.0, 5.0)));
        assert!(near(s[4], at(40.0, 20.0)));
        assert_eq!(resample(&[at(1.0, 1.0)], 15.0), vec![at(1.0, 1.0)]);
    }

    #[test]
    fn traces_a_loop_back_to_its_start() {
        let g = graph(
            vec![way(
                1,
                "path",
                &[
                    (1, 0.0, 0.0),
                    (2, 200.0, 0.0),
                    (3, 200.0, 200.0),
                    (4, 0.0, 200.0),
                    (1, 0.0, 0.0),
                ],
            )],
            &[],
        );
        let stroke = [
            at(5.0, 5.0),
            at(195.0, 5.0),
            at(195.0, 195.0),
            at(5.0, 195.0),
            at(5.0, 5.0),
        ];
        let r = g.match_stroke(&stroke, 25.0);
        assert!(r.free_ranges.is_empty());
        assert!((780.0..=800.0).contains(&r.meters), "{}", r.meters);
        for corner in [at(200.0, 0.0), at(200.0, 200.0), at(0.0, 200.0)] {
            assert!(r.path.iter().any(|&p| near(p, corner)), "misses {corner:?}");
        }
        // Placing the same points would go nowhere: start and end meet.
        assert!(g.route(&[stroke[0], stroke[4]], 25.0).meters < 1.0);
    }

    #[test]
    fn keeps_both_ways_of_an_out_and_back() {
        let g = graph(
            vec![way(
                1,
                "path",
                &[(1, 0.0, 0.0), (2, 250.0, 0.0), (3, 500.0, 0.0)],
            )],
            &[],
        );
        let r = g.match_stroke(&[at(0.0, 3.0), at(400.0, 3.0), at(100.0, -3.0)], 25.0);
        assert!(r.free_ranges.is_empty());
        // The turn may land up to one sample short of where it was drawn.
        assert!((670.0..=700.0).contains(&r.meters), "{}", r.meters);
    }

    #[test]
    fn stays_on_the_trail_it_follows() {
        // Two trails 20 m apart, joined only at their ends. The line
        // wobbles closer to the upper one but follows the lower one.
        let g = graph(
            vec![
                way(1, "path", &[(1, 0.0, 0.0), (2, 1000.0, 0.0)]),
                way(2, "path", &[(3, 0.0, 20.0), (4, 1000.0, 20.0)]),
                way(3, "path", &[(1, 0.0, 0.0), (3, 0.0, 20.0)]),
                way(4, "path", &[(2, 1000.0, 0.0), (4, 1000.0, 20.0)]),
            ],
            &[],
        );
        let stroke: Vec<Coord> = (0..=60)
            .map(|i| {
                at(
                    50.0 + 15.0 * f64::from(i),
                    if i % 2 == 0 { 4.0 } else { 14.0 },
                )
            })
            .collect();
        let r = g.match_stroke(&stroke, 25.0);
        assert!(r.free_ranges.is_empty());
        assert!(
            r.path.iter().all(|p| (p[1] - ORIGIN[1]).abs() < 1e-5),
            "{:?}",
            r.path
        );
        assert!((r.meters - 900.0).abs() <= 2.0, "{}", r.meters);
    }

    #[test]
    fn keeps_off_trail_parts_as_traced() {
        let g = graph(
            vec![way(1, "path", &[(1, 0.0, 0.0), (2, 1000.0, 0.0)])],
            &[],
        );
        let stroke = [
            at(0.0, 5.0),
            at(400.0, 5.0),
            at(500.0, 200.0),
            at(600.0, 5.0),
            at(1000.0, 5.0),
        ];
        let r = g.match_stroke(&stroke, 25.0);
        assert_eq!(r.free_ranges.len(), 1, "{:?}", r.free_ranges);
        assert!(near(r.path[0], at(0.0, 0.0)));
        assert!(near(*r.path.last().unwrap(), at(1000.0, 0.0)));
        assert!(
            r.path
                .iter()
                .any(|p| haversine(*p, at(500.0, 200.0)) < 10.0)
        );
        assert!((r.meters - 1238.0).abs() <= 25.0, "{}", r.meters);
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
    /// downloaded Brown County park file, both from M0's placed points
    /// and from M0's path traced with a 5 m wobble, and checks each
    /// against M0's path: every point within 10 m of the other line,
    /// length within 3%. Run with `HDTV_PARK_JSON=/path/to/way-280173685.json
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
            let m0_meters = step["meters"].as_f64().unwrap();
            // A careful hand traces about 5 m off the trail, but starts and ends
            // where it means to: the wobble fades in over the first 30 m
            // and out over the last.
            let along = resample(&m0, 5.0);
            let last = (along.len() - 1) as f64;
            let traced: Vec<Coord> = along
                .iter()
                .enumerate()
                .map(|(k, &[lon, lat])| {
                    let k = k as f64;
                    let fade = (k.min(last - k) * 5.0 / 30.0).min(1.0);
                    let (dx, dy) = (5.0 * (k * 0.2).sin(), 5.0 * (k * 0.13).cos());
                    [lon + fade * dx / g.kx, lat + fade * dy / M_PER_DEG]
                })
                .collect();
            let runs = [
                ("placed", g.route(&line(&step["points"]), 30.0)),
                ("traced", g.match_stroke(&traced, 30.0)),
            ];
            for (how, r) in runs {
                let off = r
                    .path
                    .iter()
                    .map(|&p| to_line(p, &m0))
                    .chain(m0.iter().map(|&p| to_line(p, &r.path)))
                    .fold(0.0, f64::max);
                let diff = (r.meters - m0_meters).abs() / m0_meters;
                let name = format!("step {} {how}", i + 1);
                println!(
                    "{name}: {} m (M0 {m0_meters} m, {:.1}%), farthest {off:.1} m",
                    r.meters,
                    diff * 100.0
                );
                assert!(r.free_ranges.is_empty(), "{name} has free lines");
                assert!(off <= 10.0, "{name} is {off:.1} m off M0");
                assert!(diff <= 0.03, "{name} length is {:.1}% off", diff * 100.0);
            }
        }
    }
}
