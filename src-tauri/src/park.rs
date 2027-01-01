//! Parks: search by name, download one park's OpenStreetMap data,
//! slim it down to the park file format and cache it on disk.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::routing::haversine;
use crate::store;

/// The main Overpass instance first, then public instances that hold
/// the whole planet. On 2026-12-08 the main one refused with 502 "at
/// capacity", openstreetmap.fr downloaded Starved Rock in 2 s, mail.ru
/// in 25 s and lz4 (FOSSGIS, like the main one) in 48 s;
/// private.coffee and kumi.systems answered with an error page.
const OVERPASS_URLS: &[&str] = &[
    "https://overpass-api.de/api/interpreter",
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
];
/// Seconds to wait before going round the busy servers again when
/// none of them answered: about a minute in all.
const RETRY_WAITS: &[u64] = &[2, 4, 8, 16, 32];
/// No server is asked once a download has taken this long. One that
/// accepts the query and never answers holds it for three minutes, so
/// the servers could otherwise keep a download going for half an hour.
const DOWNLOAD_BUDGET: Duration = Duration::from_secs(300);
/// Searching by name worldwide takes Overpass over a minute (often a
/// timeout), so search goes to Nominatim (then Photon); downloads stay
/// on Overpass.
const NOMINATIM_URL: &str = "https://nominatim.openstreetmap.org/search";
/// Nominatim matches names exactly; Photon forgives typos such as
/// "Straved Rock", so it is asked when Nominatim finds no park.
const PHOTON_URL: &str = "https://photon.komoot.io/api/";
const USER_AGENT: &str = "hd-trail-visualizer";
/// How far past the park boundary to download, in metres.
pub const MARGIN_M: f64 = 500.0;

pub const TRAIL_HIGHWAYS: &[&str] = &["path", "footway", "track", "bridleway", "steps", "cycleway"];
pub const ROAD_HIGHWAYS: &[&str] = &[
    "service",
    "unclassified",
    "residential",
    "tertiary",
    "secondary",
];
const KEPT_TAGS: &[&str] = &[
    "name", "ref", "highway", "natural", "waterway", "tourism", "man_made", "amenity",
];
/// Long-distance hiking routes (international, national, regional)
/// pass through many parks; they are not this park's numbered trails,
/// so they neither get the trail preference nor label the map.
const LONG_DISTANCE_NETWORKS: &[&str] = &["iwn", "nwn", "rwn"];

/// A park a search found.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub osm_id: String,
    pub name: String,
    /// The OSM tag that made it a park, e.g. `leisure=nature_reserve`.
    pub kind: String,
    /// Where it is, e.g. "Brown County, Indiana, United States".
    pub place: String,
    pub bbox: [f64; 4],
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Route {
    #[serde(rename = "ref")]
    pub reference: Option<String>,
    pub name: Option<String>,
    pub way_ids: Vec<String>,
}

/// A park file, `parks/<id>.json`.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Park {
    pub id: String,
    pub name: String,
    pub osm_id: String,
    /// `[west, south, east, north]` of the park boundary.
    pub bbox: [f64; 4],
    pub osm_base: String,
    pub fetched_at: String,
    pub features: Vec<Value>,
    pub routes: Vec<Route>,
}

/// A park file without its map data, for the park list, with the
/// figures the 公园 page's table shows.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ParkSummary {
    pub id: String,
    pub name: String,
    pub osm_id: String,
    pub bbox: [f64; 4],
    pub osm_base: String,
    pub fetched_at: String,
    /// Trails with a name, each name counted once.
    pub named_trails: usize,
    /// Every trail in the file end to end, in whole metres.
    pub trail_meters: f64,
    /// Lakes and ponds with a name, each name counted once.
    pub lakes: usize,
}

/// `way/280173685` → `way-280173685`.
pub fn park_id(osm_id: &str) -> String {
    osm_id.replace('/', "-")
}

/// `way-280173685` → `way/280173685`, for a park whose file is lost.
pub fn osm_id_of(park_id: &str) -> Option<String> {
    let (kind, num) = park_id.split_once('-')?;
    let ok = matches!(kind, "way" | "relation")
        && !num.is_empty()
        && num.bytes().all(|b| b.is_ascii_digit());
    ok.then(|| format!("{kind}/{num}"))
}

pub fn dir() -> PathBuf {
    store::data_dir().join("parks")
}

/// Park `id`'s file in `dir`.
pub fn path_in(dir: &Path, id: &str) -> Result<PathBuf, String> {
    // Ids come from the front end: only accept the shape we make.
    osm_id_of(id).ok_or_else(|| format!("无效的公园 id：{id}"))?;
    Ok(dir.join(format!("{id}.json")))
}

fn park_path(id: &str) -> Result<PathBuf, String> {
    path_in(&dir(), id)
}

pub fn list() -> Result<Vec<ParkSummary>, String> {
    let dir = dir();
    let entries = match fs::read_dir(&dir) {
        Ok(e) => e,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.to_string()),
    };
    let mut parks: Vec<ParkSummary> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .filter_map(|p| serde_json::from_slice::<Park>(&fs::read(p).ok()?).ok())
        .map(|p| summary(&p))
        .collect();
    parks.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(parks)
}

/// Whether park `id` has a file, for trips whose park file is gone.
pub fn exists(id: &str) -> bool {
    park_path(id).is_ok_and(|p| p.is_file())
}

pub fn load(id: &str) -> Result<Park, String> {
    let bytes = fs::read(park_path(id)?).map_err(|e| format!("读不到公园文件：{e}"))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("公园文件损坏：{e}"))
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())
}

fn http_error(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "请求超时，请稍后再试".into()
    } else {
        format!("网络请求失败：{e}")
    }
}

const BUSY: &str = "OpenStreetMap 服务器繁忙，请稍后再试";

fn is_busy(status: reqwest::StatusCode) -> bool {
    matches!(status.as_u16(), 429 | 502 | 503 | 504)
}

async fn check(res: reqwest::Response) -> Result<String, String> {
    let status = res.status();
    if is_busy(status) {
        return Err(BUSY.into());
    }
    if !status.is_success() {
        return Err(format!("服务器返回 {status}"));
    }
    res.text().await.map_err(http_error)
}

pub async fn search(query: &str) -> Result<Vec<Candidate>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let client = client()?;
    let res = client
        .get(NOMINATIM_URL)
        .query(&[("q", q), ("format", "jsonv2"), ("limit", "20")])
        .send()
        .await
        .map_err(http_error)?;
    let body: Value = serde_json::from_str(&check(res).await?).map_err(|e| e.to_string())?;
    let found = parse_search(&body);
    if !found.is_empty() {
        return Ok(found);
    }
    let res = client
        .get(PHOTON_URL)
        .query(&[("q", q), ("limit", "20")])
        .send()
        .await
        .map_err(http_error)?;
    let body: Value = serde_json::from_str(&check(res).await?).map_err(|e| e.to_string())?;
    Ok(parse_photon(&body))
}

fn is_park(kind: &str) -> bool {
    matches!(
        kind,
        "boundary=protected_area" | "leisure=nature_reserve" | "leisure=park"
    )
}

/// The same parks as `parse_search`, from Photon's GeoJSON answer.
fn parse_photon(body: &Value) -> Vec<Candidate> {
    let mut seen = HashSet::new();
    let mut out = vec![];
    for f in body["features"].as_array().into_iter().flatten() {
        let p = &f["properties"];
        let s = |k: &str| p.get(k).and_then(Value::as_str).unwrap_or("");
        let kind = format!("{}={}", s("osm_key"), s("osm_value"));
        let osm_type = match s("osm_type") {
            "W" => "way",
            "R" => "relation",
            _ => continue,
        };
        let Some(id) = p.get("osm_id").and_then(Value::as_u64) else {
            continue;
        };
        // Photon's extent is [west, north, east, south].
        let ext: Vec<f64> = p["extent"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_f64)
            .collect();
        let [w, n, e, s_] = ext[..] else { continue };
        let osm_id = format!("{osm_type}/{id}");
        if !is_park(&kind) || s("name").is_empty() || !seen.insert(osm_id.clone()) {
            continue;
        }
        let place = ["county", "state", "country"]
            .map(s)
            .into_iter()
            .filter(|v| !v.is_empty())
            .collect::<Vec<_>>()
            .join(", ");
        out.push(Candidate {
            osm_id,
            name: s("name").to_string(),
            kind,
            place,
            bbox: [w, s_, e, n],
        });
    }
    out
}

/// Keeps parks with an outline: ways and relations tagged as a park,
/// nature reserve or protected area. A lone point is not a park we can
/// download.
fn parse_search(body: &Value) -> Vec<Candidate> {
    let mut seen = HashSet::new();
    let mut out = vec![];
    for r in body.as_array().into_iter().flatten() {
        let s = |k: &str| r.get(k).and_then(Value::as_str).unwrap_or("");
        let kind = format!("{}={}", s("category"), s("type"));
        let osm_type = s("osm_type");
        let Some(id) = r.get("osm_id").and_then(Value::as_u64) else {
            continue;
        };
        if !is_park(&kind) || !matches!(osm_type, "way" | "relation") {
            continue;
        }
        let bb: Vec<f64> = r
            .get("boundingbox")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str()?.parse().ok())
            .collect();
        let [s_, n, w, e] = bb[..] else { continue };
        let osm_id = format!("{osm_type}/{id}");
        if !seen.insert(osm_id.clone()) {
            continue;
        }
        let display = s("display_name");
        let name = match s("name") {
            "" => display.split(", ").next().unwrap_or(display).to_string(),
            n => n.to_string(),
        };
        let place = display
            .split_once(", ")
            .map(|(_, rest)| rest)
            .unwrap_or("")
            .to_string();
        out.push(Candidate {
            osm_id,
            name,
            kind,
            place,
            bbox: [w, s_, e, n],
        });
    }
    out
}

/// What a download is doing, for the line under the progress bar.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Progress {
    /// Asking `server` (a host name); `attempt` counts rounds from 1.
    Trying { server: String, attempt: u32 },
    /// No server answered; round `attempt` starts in `seconds`.
    Waiting { seconds: u64, attempt: u32 },
    /// The park is saved; its ground pictures are being fetched.
    Ground,
}

fn host(url: &str) -> &str {
    url.split('/').nth(2).unwrap_or(url)
}

/// Overpass's answer as JSON, or why it is not usable.
fn parse_overpass(body: &str) -> Result<Value, String> {
    // A broken instance still answers 200, with an HTML page saying
    // "runtime error" instead of JSON.
    if !body.trim_start().starts_with('{') {
        return Err("服务器出错，没有返回数据".into());
    }
    let v: Value = serde_json::from_str(body).map_err(|e| format!("下载的数据不完整：{e}"))?;
    // A query that runs out of time or memory also answers 200, with
    // part of the data and a "runtime error" remark.
    if v["remark"].as_str().is_some_and(|r| r.contains("error")) {
        return Err("服务器没来得及处理完".into());
    }
    Ok(v)
}

async fn ask(client: &reqwest::Client, url: &str, query: &str) -> Result<Value, String> {
    let res = client
        .post(url)
        .form(&[("data", query)])
        .send()
        .await
        .map_err(http_error)?;
    parse_overpass(&check(res).await?)
}

async fn sleep(d: Duration) {
    // Tauri's runtime has no timer, so a blocking thread does the wait.
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

async fn overpass(
    client: &reqwest::Client,
    query: &str,
    deadline: Instant,
    progress: &impl Fn(Progress),
) -> Result<Value, String> {
    ask_until_answered(
        client,
        OVERPASS_URLS,
        RETRY_WAITS,
        deadline,
        query,
        progress,
    )
    .await
}

/// Asks each server in turn until one answers. A busy server may have
/// room a moment later: when none answers, waits `waits[0]` seconds
/// and goes round the busy ones again, then `waits[1]`, and so on. A
/// server that fails any other way (no connection, an error page, a
/// query it could not finish) would fail the same way a moment later
/// and is not asked twice. No ask or wait starts after `deadline`.
async fn ask_until_answered(
    client: &reqwest::Client,
    servers: &[&str],
    waits: &[u64],
    deadline: Instant,
    query: &str,
    progress: &impl Fn(Progress),
) -> Result<Value, String> {
    const LATE: &str = "下载太久还没成功，已经停下";
    let mut last = String::new();
    let mut busy = servers.to_vec();
    let mut attempt = 1;
    let why = 'rounds: loop {
        let mut still_busy = vec![];
        for url in busy {
            if Instant::now() >= deadline {
                break 'rounds LATE.to_string();
            }
            let server = host(url).to_string();
            progress(Progress::Trying { server, attempt });
            match ask(client, url, query).await {
                Ok(v) => return Ok(v),
                Err(e) => {
                    if e == BUSY {
                        still_busy.push(url);
                    }
                    last = format!("最后一次：{}：{e}", host(url));
                }
            }
        }
        busy = still_busy;
        let wait = waits.get(attempt as usize - 1).filter(|_| !busy.is_empty());
        let Some(&seconds) = wait else {
            let rounds = match attempt {
                1 => String::new(),
                n => format!("试了 {n} 轮"),
            };
            let n = servers.len();
            break format!("{n} 台 OpenStreetMap 服务器{rounds}都没下载成功");
        };
        if Instant::now() + Duration::from_secs(seconds) >= deadline {
            break LATE.to_string();
        }
        attempt += 1;
        progress(Progress::Waiting { seconds, attempt });
        sleep(Duration::from_secs(seconds)).await;
    };
    Err(format!("{why}，请过一会儿再试。{last}"))
}

/// Downloads a park (new or again) and replaces its cached file only
/// once the new data is complete. `progress` hears which server is
/// being asked and when it waits to try again.
pub async fn download(osm_id: &str, progress: impl Fn(Progress)) -> Result<ParkSummary, String> {
    let (kind, num) = osm_id.split_once('/').ok_or("无效的 OSM id")?;
    if !matches!(kind, "way" | "relation") || num.parse::<u64>().is_err() {
        return Err(format!("无效的 OSM id：{osm_id}"));
    }
    let client = client()?;
    let deadline = Instant::now() + DOWNLOAD_BUDGET;
    let head = overpass(
        &client,
        &format!("[out:json][timeout:30];{kind}({num});out tags bb;"),
        deadline,
        &progress,
    )
    .await?;
    let el = head["elements"]
        .get(0)
        .ok_or("OpenStreetMap 上找不到这个公园")?;
    let b = &el["bounds"];
    let f = |k: &str| b[k].as_f64().ok_or("这个公园没有边界范围");
    let bbox = [f("minlon")?, f("minlat")?, f("maxlon")?, f("maxlat")?];
    let name = el["tags"]["name"].as_str().unwrap_or(osm_id).to_string();

    let query = download_query(expand(bbox, MARGIN_M));
    let raw = overpass(&client, &query, deadline, &progress).await?;
    let park = simplify(osm_id, &name, bbox, &raw, store::now_iso());
    if !park.features.iter().any(is_trail) {
        return Err("下载的数据里没有步道，保留原来的数据".into());
    }
    let bytes = serde_json::to_vec(&park).map_err(|e| e.to_string())?;
    store::write_atomic(&park_path(&park.id)?, &bytes)
        .map_err(|e| format!("保存公园文件失败：{e}"))?;
    Ok(summary(&park))
}

fn summary(p: &Park) -> ParkSummary {
    let trails: Vec<&Value> = p.features.iter().filter(|f| is_trail(f)).collect();
    let trail_meters: f64 = trails
        .iter()
        .filter_map(|f| f["geometry"]["coordinates"].as_array())
        .map(|cs| {
            let pts: Vec<Coord> = cs
                .iter()
                .filter_map(|c| Some([c[0].as_f64()?, c[1].as_f64()?]))
                .collect();
            pts.windows(2).map(|w| haversine(w[0], w[1])).sum::<f64>()
        })
        .sum();
    let names = |fs: &mut dyn Iterator<Item = &Value>| -> usize {
        fs.filter_map(|f| f["properties"]["name"].as_str())
            .collect::<HashSet<_>>()
            .len()
    };
    ParkSummary {
        id: p.id.clone(),
        name: p.name.clone(),
        osm_id: p.osm_id.clone(),
        bbox: p.bbox,
        osm_base: p.osm_base.clone(),
        fetched_at: p.fetched_at.clone(),
        named_trails: names(&mut trails.iter().copied()),
        trail_meters: trail_meters.round(),
        lakes: names(
            &mut p
                .features
                .iter()
                .filter(|f| f["properties"]["natural"] == "water"),
        ),
    }
}

fn is_trail(f: &Value) -> bool {
    f["properties"]["highway"]
        .as_str()
        .is_some_and(|h| TRAIL_HIGHWAYS.contains(&h))
}

/// Grows `[w, s, e, n]` by `m` metres on every side.
pub fn expand([w, s, e, n]: [f64; 4], m: f64) -> [f64; 4] {
    let dlat = m / 111_320.0;
    let dlon = dlat / ((s + n) / 2.0).to_radians().cos();
    [w - dlon, s - dlat, e + dlon, n + dlat]
}

fn download_query([w, s, e, n]: [f64; 4]) -> String {
    let highways = [TRAIL_HIGHWAYS, ROAD_HIGHWAYS].concat().join("|");
    // Hiking routes are printed without recursing into their ways: a
    // long-distance route would pull in its whole length.
    format!(
        r#"[out:json][timeout:120][bbox:{s:.7},{w:.7},{n:.7},{e:.7}];
(
  way["highway"~"^({highways})$"];
  way["natural"="water"];
  way["waterway"];
  node["tourism"="viewpoint"];
  node["natural"="peak"]["name"];
  nwr["tourism"="information"]["information"~"^(office|visitor_centre)$"];
  nwr["man_made"="tower"];
  nwr["amenity"="parking"];
)->.a;
relation["natural"="water"]->.w;
relation["route"="hiking"]->.r;
.r out body;
(.a; .w;);
out body;
>;
out skel qt;"#
    )
}

type Coord = [f64; 2];

fn round7(x: f64) -> f64 {
    (x * 1e7).round() / 1e7
}

/// Turns an Overpass answer into a park file: trails and roads as
/// LineStrings (with their OSM node ids, for routing), water as
/// Polygons and LineStrings, places as Points, hiking routes as
/// `routes`.
pub fn simplify(osm_id: &str, name: &str, bbox: [f64; 4], raw: &Value, fetched_at: String) -> Park {
    let elements = raw["elements"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let mut nodes: HashMap<i64, Coord> = HashMap::new();
    let mut ways: HashMap<i64, &Value> = HashMap::new();
    for e in elements {
        let Some(id) = e["id"].as_i64() else { continue };
        match e["type"].as_str() {
            Some("node") => {
                if let (Some(lon), Some(lat)) = (e["lon"].as_f64(), e["lat"].as_f64()) {
                    nodes.insert(id, [round7(lon), round7(lat)]);
                }
            }
            // The skeleton copy that `>` adds has no tags: keep the full one.
            Some("way") if e.get("tags").is_some() || !ways.contains_key(&id) => {
                ways.insert(id, e);
            }
            _ => {}
        }
    }
    let way_nodes = |w: &Value| -> Vec<i64> {
        w["nodes"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_i64)
            .filter(|n| nodes.contains_key(n))
            .collect()
    };
    let coords = |ids: &[i64]| -> Vec<Coord> { ids.iter().map(|n| nodes[n]).collect() };

    let mut features = vec![];
    let mut routes = vec![];
    let mut done_ways = HashSet::new();
    let mut done_rels = HashSet::new();
    for e in elements {
        let Some(id) = e["id"].as_i64() else { continue };
        let Some(tags) = e.get("tags").and_then(Value::as_object) else {
            continue;
        };
        let tag = |k: &str| tags.get(k).and_then(Value::as_str);
        // Places to walk to and from: what a park's own map lists when
        // its trails have no names, a named rock among them, and the
        // visitor centre the distances are measured from.
        let is_place = matches!(tag("tourism"), Some("viewpoint" | "information"))
            || (tag("natural") == Some("peak") && tag("name").is_some())
            || tag("man_made") == Some("tower")
            || tag("amenity") == Some("parking");
        match e["type"].as_str() {
            Some("node") if is_place => {
                if let Some(c) = nodes.get(&id) {
                    features.push(feature(format!("node/{id}"), point(*c), tags, None));
                }
            }
            Some("way") if done_ways.insert(id) => {
                let ids = way_nodes(e);
                if ids.len() < 2 {
                    continue;
                }
                let fid = format!("way/{id}");
                let closed = ids.len() >= 4 && ids.first() == ids.last();
                if tag("highway")
                    .is_some_and(|h| TRAIL_HIGHWAYS.contains(&h) || ROAD_HIGHWAYS.contains(&h))
                {
                    let geom = json!({"type": "LineString", "coordinates": coords(&ids)});
                    features.push(feature(fid, geom, tags, Some(&ids)));
                } else if tag("natural") == Some("water") {
                    if closed {
                        let geom = json!({"type": "Polygon", "coordinates": [coords(&ids)]});
                        features.push(feature(fid, geom, tags, None));
                    }
                } else if tag("waterway").is_some() {
                    let geom = json!({"type": "LineString", "coordinates": coords(&ids)});
                    features.push(feature(fid, geom, tags, None));
                } else if is_place {
                    features.push(feature(fid, point(centroid(&coords(&ids))), tags, None));
                }
            }
            Some("relation") if done_rels.insert(id) => {
                let members = |role: Option<&str>| -> Vec<Vec<i64>> {
                    e["members"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter(|m| m["type"] == "way" && role.is_none_or(|r| m["role"] == r))
                        .filter_map(|m| ways.get(&m["ref"].as_i64()?))
                        .map(|w| way_nodes(w))
                        .filter(|ids| ids.len() >= 2)
                        .collect()
                };
                let fid = format!("relation/{id}");
                if tag("route") == Some("hiking") {
                    if !tag("network").is_some_and(|n| LONG_DISTANCE_NETWORKS.contains(&n)) {
                        let way_ids = e["members"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter(|m| m["type"] == "way")
                            .filter_map(|m| Some(format!("way/{}", m["ref"].as_i64()?)))
                            .collect();
                        routes.push(Route {
                            reference: tag("ref").map(str::to_string),
                            name: tag("name").map(str::to_string),
                            way_ids,
                        });
                    }
                } else if tag("natural") == Some("water") {
                    let outers: Vec<Vec<Coord>> = rings(members(Some("outer")))
                        .iter()
                        .map(|r| coords(r))
                        .collect();
                    let inners: Vec<Vec<Coord>> = rings(members(Some("inner")))
                        .iter()
                        .map(|r| coords(r))
                        .collect();
                    for outer in outers {
                        let mut poly = vec![outer.clone()];
                        poly.extend(inners.iter().filter(|i| inside(i[0], &outer)).cloned());
                        let geom = json!({"type": "Polygon", "coordinates": poly});
                        features.push(feature(fid.clone(), geom, tags, None));
                    }
                } else if is_place {
                    let all: Vec<Coord> =
                        members(None).iter().flat_map(|ids| coords(ids)).collect();
                    if !all.is_empty() {
                        features.push(feature(fid, point(centroid(&all)), tags, None));
                    }
                }
            }
            _ => {}
        }
    }
    Park {
        id: park_id(osm_id),
        name: name.to_string(),
        osm_id: osm_id.to_string(),
        bbox,
        osm_base: raw["osm3s"]["timestamp_osm_base"]
            .as_str()
            .unwrap_or("")
            .to_string(),
        fetched_at,
        features,
        routes,
    }
}

fn feature(
    id: String,
    geometry: Value,
    tags: &Map<String, Value>,
    node_ids: Option<&[i64]>,
) -> Value {
    let mut props: Map<String, Value> = KEPT_TAGS
        .iter()
        .filter_map(|k| Some((k.to_string(), tags.get(*k)?.clone())))
        .collect();
    if let Some(ids) = node_ids {
        props.insert("nodeIds".into(), json!(ids));
    }
    json!({"type": "Feature", "id": id, "geometry": geometry, "properties": props})
}

fn point(c: Coord) -> Value {
    json!({"type": "Point", "coordinates": c})
}

fn centroid(cs: &[Coord]) -> Coord {
    // A closed ring repeats its first point; count it once.
    let pts = if cs.len() > 1 && cs.first() == cs.last() {
        &cs[1..]
    } else {
        cs
    };
    let n = pts.len() as f64;
    let (x, y) = pts
        .iter()
        .fold((0.0, 0.0), |(x, y), c| (x + c[0], y + c[1]));
    [round7(x / n), round7(y / n)]
}

/// Joins way pieces end to end into closed rings. Pieces that never
/// close (data cut off at the edge) are dropped.
fn rings(mut pieces: Vec<Vec<i64>>) -> Vec<Vec<i64>> {
    let mut out = vec![];
    while let Some(mut ring) = pieces.pop() {
        while ring.first() != ring.last() {
            let end = *ring.last().unwrap();
            let Some(i) = pieces
                .iter()
                .position(|p| p[0] == end || *p.last().unwrap() == end)
            else {
                break;
            };
            let mut next = pieces.swap_remove(i);
            if next[0] != end {
                next.reverse();
            }
            ring.extend_from_slice(&next[1..]);
        }
        if ring.len() >= 4 && ring.first() == ring.last() {
            out.push(ring);
        }
    }
    out
}

fn inside(p: Coord, ring: &[Coord]) -> bool {
    let mut inside = false;
    let mut j = ring.len() - 1;
    for i in 0..ring.len() {
        let (a, b) = (ring[i], ring[j]);
        if (a[1] > p[1]) != (b[1] > p[1])
            && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]
        {
            inside = !inside;
        }
        j = i;
    }
    inside
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(id: i64, lon: f64, lat: f64) -> Value {
        json!({"type": "node", "id": id, "lon": lon, "lat": lat})
    }

    fn way(id: i64, nodes: &[i64], tags: Value) -> Value {
        json!({"type": "way", "id": id, "nodes": nodes, "tags": tags})
    }

    fn sample() -> Value {
        json!({
            "osm3s": {"timestamp_osm_base": "2026-12-03T00:00:00Z"},
            "elements": [
                {"type": "relation", "id": 1, "tags": {"route": "hiking", "ref": "8", "network": "lwn"},
                 "members": [{"type": "way", "ref": 10, "role": ""}]},
                {"type": "relation", "id": 2, "tags": {"route": "hiking", "ref": "TCM", "network": "rwn"},
                 "members": [{"type": "way", "ref": 10, "role": ""}]},
                way(10, &[100, 101, 102], json!({"highway": "path", "name": "Trail 8", "surface": "dirt"})),
                way(11, &[102, 103], json!({"highway": "service"})),
                way(12, &[103, 104], json!({"highway": "motorway"})),
                way(13, &[110, 111, 112, 110], json!({"natural": "water", "name": "Pond"})),
                way(14, &[120, 121, 122, 123, 120], json!({"amenity": "parking"})),
                way(15, &[130, 131], json!({"waterway": "stream"})),
                {"type": "relation", "id": 3, "tags": {"natural": "water", "name": "Ogle Lake"},
                 "members": [{"type": "way", "ref": 20, "role": "outer"},
                             {"type": "way", "ref": 21, "role": "outer"},
                             {"type": "way", "ref": 22, "role": "inner"}]},
                {"type": "node", "id": 140, "lon": -86.2, "lat": 39.2, "tags": {"tourism": "viewpoint"}},
                {"type": "node", "id": 141, "lon": -86.21, "lat": 39.2,
                 "tags": {"natural": "peak", "name": "Weed Patch Hill"}},
                {"type": "node", "id": 142, "lon": -86.22, "lat": 39.2, "tags": {"natural": "peak"}},
                {"type": "node", "id": 143, "lon": -86.23, "lat": 39.2,
                 "tags": {"tourism": "information", "information": "office", "name": "Nature Center"}},
                node(100, -86.25, 39.17), node(101, -86.24, 39.16), node(102, -86.23, 39.16),
                node(103, -86.22, 39.16), node(104, -86.21, 39.16),
                node(110, 0.0, 0.0), node(111, 1.0, 0.0), node(112, 0.0, 1.0),
                node(120, 0.0, 0.0), node(121, 2.0, 0.0), node(122, 2.0, 2.0), node(123, 0.0, 2.0),
                node(130, 5.0, 5.0), node(131, 5.0, 6.0),
                node(200, 0.0, 0.0), node(201, 10.0, 0.0), node(202, 10.0, 10.0), node(203, 0.0, 10.0),
                node(210, 4.0, 4.0), node(211, 6.0, 4.0), node(212, 5.0, 6.0),
                // `>` adds skeleton copies without tags; they must not win.
                {"type": "way", "id": 10, "nodes": [100, 101, 102]},
                {"type": "way", "id": 20, "nodes": [200, 201, 202]},
                {"type": "way", "id": 21, "nodes": [200, 203, 202]},
                {"type": "way", "id": 22, "nodes": [210, 211, 212, 210]},
            ]
        })
    }

    fn park() -> Park {
        simplify(
            "way/280173685",
            "Brown County State Park",
            [0.0; 4],
            &sample(),
            "t".into(),
        )
    }

    fn find<'a>(p: &'a Park, id: &str) -> Vec<&'a Value> {
        p.features.iter().filter(|f| f["id"] == id).collect()
    }

    #[test]
    fn trails_and_roads_keep_node_ids_and_only_known_tags() {
        let p = park();
        let t = find(&p, "way/10")[0];
        assert_eq!(t["geometry"]["type"], "LineString");
        assert_eq!(t["properties"]["nodeIds"], json!([100, 101, 102]));
        assert_eq!(t["geometry"]["coordinates"].as_array().unwrap().len(), 3);
        assert_eq!(t["properties"]["name"], "Trail 8");
        assert!(t["properties"].get("surface").is_none());
        assert_eq!(
            find(&p, "way/11")[0]["properties"]["nodeIds"],
            json!([102, 103])
        );
        assert!(find(&p, "way/12").is_empty(), "motorways are not kept");
    }

    #[test]
    fn summary_counts_named_trails_their_length_and_lakes() {
        let s = summary(&park());
        let trail = haversine([-86.25, 39.17], [-86.24, 39.16])
            + haversine([-86.24, 39.16], [-86.23, 39.16]);
        assert_eq!(
            s.named_trails, 1,
            "only the path is a trail; the service road is not"
        );
        assert_eq!(s.trail_meters, trail.round());
        assert_eq!(s.lakes, 2, "Pond and Ogle Lake; the stream is not a lake");
    }

    #[test]
    fn water_becomes_polygons_and_lines() {
        let p = park();
        assert_eq!(find(&p, "way/13")[0]["geometry"]["type"], "Polygon");
        assert_eq!(find(&p, "way/15")[0]["geometry"]["type"], "LineString");
        let lake = find(&p, "relation/3");
        assert_eq!(lake.len(), 1);
        let rings = lake[0]["geometry"]["coordinates"].as_array().unwrap();
        assert_eq!(rings.len(), 2, "outer ring plus the island");
        assert_eq!(rings[0].as_array().unwrap().len(), 5);
    }

    #[test]
    fn places_become_points() {
        let p = park();
        assert_eq!(
            find(&p, "way/14")[0]["geometry"]["coordinates"],
            json!([1.0, 1.0])
        );
        assert_eq!(
            find(&p, "node/140")[0]["geometry"]["coordinates"],
            json!([-86.2, 39.2])
        );
        // A named peak is a place to walk to, a visitor centre one to
        // start from; a peak with no name is neither.
        assert_eq!(find(&p, "node/141")[0]["properties"]["natural"], "peak");
        assert_eq!(
            find(&p, "node/143")[0]["properties"]["tourism"],
            "information"
        );
        assert!(find(&p, "node/142").is_empty());
    }

    #[test]
    fn long_distance_routes_are_dropped() {
        let p = park();
        assert_eq!(
            p.routes,
            vec![Route {
                reference: Some("8".into()),
                name: None,
                way_ids: vec!["way/10".into()]
            }]
        );
        assert_eq!(p.osm_base, "2026-12-03T00:00:00Z");
        assert_eq!(p.id, "way-280173685");
    }

    #[test]
    fn rings_join_pieces_in_either_direction() {
        let r = rings(vec![vec![1, 2, 3], vec![5, 4, 3], vec![5, 6, 1]]);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].first(), r[0].last());
        assert_eq!(r[0].len(), 7);
        assert!(
            rings(vec![vec![1, 2, 3]]).is_empty(),
            "an open piece is dropped"
        );
    }

    #[test]
    fn park_ids_round_trip() {
        assert_eq!(park_id("relation/123"), "relation-123");
        assert_eq!(osm_id_of("relation-123").as_deref(), Some("relation/123"));
        assert_eq!(osm_id_of("../etc"), None);
        assert_eq!(osm_id_of("node-1"), None);
        assert_eq!(osm_id_of("way-12a"), None);
    }

    #[test]
    fn expand_grows_every_side_by_about_the_margin() {
        let [w, s, e, n] = expand([-86.28, 39.09, -86.17, 39.2], 500.0);
        assert!((39.09 - s - 0.00449).abs() < 1e-4);
        assert!((n - 39.2 - 0.00449).abs() < 1e-4);
        assert!((-86.28 - w - 0.0058).abs() < 1e-4);
        assert!((e + 86.17 - 0.0058).abs() < 1e-4);
    }

    #[test]
    fn search_keeps_parks_with_an_outline() {
        let body = json!([
            {"osm_type": "way", "osm_id": 280173685u64, "category": "leisure", "type": "nature_reserve",
             "name": "Brown County State Park",
             "display_name": "Brown County State Park, Brown County, Indiana, United States",
             "boundingbox": ["39.0919251", "39.2004758", "-86.2824421", "-86.1691433"]},
            {"osm_type": "node", "osm_id": 358677662u64, "category": "leisure", "type": "park",
             "name": "Brown County State Park", "display_name": "x",
             "boundingbox": ["39.1", "39.1", "-86.2", "-86.2"]},
            {"osm_type": "way", "osm_id": 1u64, "category": "highway", "type": "path",
             "name": "Trail", "display_name": "x", "boundingbox": ["0", "1", "0", "1"]}
        ]);
        let c = parse_search(&body);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].osm_id, "way/280173685");
        assert_eq!(c[0].place, "Brown County, Indiana, United States");
        assert_eq!(
            c[0].bbox,
            [-86.2824421, 39.0919251, -86.1691433, 39.2004758]
        );
    }

    #[test]
    fn photon_finds_parks_despite_typos() {
        // Trimmed from Photon's answer to "Straved rock state park".
        let body = json!({"features": [
            {"properties": {"osm_type": "R", "osm_id": 6421401u64, "osm_key": "leisure",
             "osm_value": "nature_reserve", "name": "Starved Rock State Park", "county": "LaSalle",
             "state": "Illinois", "country": "United States",
             "extent": [-89.0659939, 41.3270646, -88.9331981, 41.298128]}},
            {"properties": {"osm_type": "W", "osm_id": 224317463u64, "osm_key": "information",
             "osm_value": "office", "name": "Starved Rock State Park Visitors Center",
             "extent": [-89.0, 41.3, -88.9, 41.2]}},
            {"properties": {"osm_type": "N", "osm_id": 1u64, "osm_key": "leisure",
             "osm_value": "park", "name": "Point park"}}
        ]});
        let c = parse_photon(&body);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].osm_id, "relation/6421401");
        assert_eq!(c[0].name, "Starved Rock State Park");
        assert_eq!(c[0].place, "LaSalle, Illinois, United States");
        assert_eq!(c[0].bbox, [-89.0659939, 41.298128, -88.9331981, 41.3270646]);
    }

    /// Checks a real Overpass answer saved outside the repo:
    /// `HDTV_OVERPASS_JSON=/path/to/answer.json cargo test -- --ignored`.
    /// With `HDTV_PARK_OUT` set it also writes the park file there.
    #[test]
    #[ignore = "needs a downloaded Overpass answer"]
    fn simplifies_a_real_park() {
        let path = std::env::var("HDTV_OVERPASS_JSON").expect("set HDTV_OVERPASS_JSON");
        let raw: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        let bbox = [-86.2824421, 39.0919251, -86.1691433, 39.2004758];
        let p = simplify(
            "way/280173685",
            "Brown County State Park",
            bbox,
            &raw,
            "t".into(),
        );
        let count = |kind: &str| {
            p.features
                .iter()
                .filter(|f| f["geometry"]["type"] == kind)
                .count()
        };
        let trails = p.features.iter().filter(|f| is_trail(f)).count();
        println!(
            "{} features: {} lines ({trails} trails), {} polygons, {} points; {} bytes",
            p.features.len(),
            count("LineString"),
            count("Polygon"),
            count("Point"),
            serde_json::to_vec(&p).unwrap().len()
        );
        if let Ok(out) = std::env::var("HDTV_PARK_OUT") {
            fs::write(out, serde_json::to_vec(&p).unwrap()).unwrap();
        }
        let mut refs: Vec<_> = p
            .routes
            .iter()
            .filter_map(|r| r.reference.clone())
            .collect();
        refs.sort_by_key(|r| r.parse::<u32>().unwrap_or(99));
        println!("routes: {refs:?}");
        assert!(trails > 100);
        assert!(
            p.routes
                .iter()
                .all(|r| !matches!(r.reference.as_deref(), Some("HHT" | "TCM")))
        );
        assert!(
            p.features
                .iter()
                .any(|f| f["properties"]["name"] == "Ogle Lake")
        );
    }
    #[test]
    fn overpass_errors_inside_a_200_answer_count_as_failures() {
        let html = r#"<?xml version="1.0" encoding="UTF-8"?>
<html><body><p><strong>Error</strong>: runtime error: open64: 2 No such file</p></body></html>"#;
        assert!(parse_overpass(html).is_err());
        assert!(parse_overpass(r#"{"elements": [{"type": "node""#).is_err());
        let partial = r#"{"elements": [], "remark": "runtime error: Query timed out in \"query\" at line 3 after 121 seconds."}"#;
        assert!(parse_overpass(partial).is_err());
        let ok = r#"{"elements": [{"type": "node", "id": 1}]}"#;
        assert_eq!(parse_overpass(ok).unwrap()["elements"][0]["id"], 1);
    }

    #[test]
    fn progress_names_the_server_host() {
        assert_eq!(host(OVERPASS_URLS[1]), "overpass.openstreetmap.fr");
        let p = Progress::Trying {
            server: "overpass.openstreetmap.fr".into(),
            attempt: 2,
        };
        assert_eq!(
            serde_json::to_value(p).unwrap(),
            json!({"kind": "trying", "server": "overpass.openstreetmap.fr", "attempt": 2})
        );
    }

    /// A server on this machine that answers every request with
    /// `status` and `body`, and its address.
    fn serve(status: &'static str, body: &'static str) -> String {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                // The request is short enough to arrive in one read.
                let _ = stream.read(&mut [0; 4096]);
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        url
    }

    /// What `ask_until_answered` returns and reports for `servers`.
    async fn asked(
        servers: &[&str],
        waits: &[u64],
        budget: Duration,
    ) -> (Result<Value, String>, Vec<Progress>) {
        let heard = std::sync::Mutex::new(vec![]);
        let deadline = Instant::now() + budget;
        let result = ask_until_answered(&client().unwrap(), servers, waits, deadline, "q", &|p| {
            heard.lock().unwrap().push(p)
        })
        .await;
        (result, heard.into_inner().unwrap())
    }

    fn trying(url: &str, attempt: u32) -> Progress {
        Progress::Trying {
            server: host(url).into(),
            attempt,
        }
    }

    const LONG: Duration = Duration::from_secs(60);

    #[tokio::test]
    async fn goes_round_busy_servers_again_after_each_wait() {
        let (a, b) = (serve("503 Busy", ""), serve("429 Slow Down", ""));
        let (result, heard) = asked(&[&a, &b], &[0, 0], LONG).await;
        let waiting = |attempt| Progress::Waiting {
            seconds: 0,
            attempt,
        };
        assert_eq!(
            heard,
            [
                trying(&a, 1),
                trying(&b, 1),
                waiting(2),
                trying(&a, 2),
                trying(&b, 2),
                waiting(3),
                trying(&a, 3),
                trying(&b, 3),
            ]
        );
        let err = result.unwrap_err();
        assert!(
            err.starts_with("2 台 OpenStreetMap 服务器试了 3 轮都没下载成功，请过一会儿再试。"),
            "{err}"
        );
        assert!(
            err.ends_with(&format!("最后一次：{}：{BUSY}", host(&b))),
            "{err}"
        );
    }

    #[tokio::test]
    async fn does_not_ask_twice_a_server_that_is_not_just_busy() {
        // Nothing listens on port 9 here; the second answers with an
        // error page, the third is only busy.
        let dead = "http://127.0.0.1:9/";
        let broken = serve("200 OK", "<html>runtime error</html>");
        let busy = serve("503 Busy", "");
        let (result, heard) = asked(&[dead, &broken, &busy], &[0, 0], LONG).await;
        let mut expected = vec![trying(dead, 1), trying(&broken, 1), trying(&busy, 1)];
        for attempt in [2, 3] {
            expected.push(Progress::Waiting {
                seconds: 0,
                attempt,
            });
            expected.push(trying(&busy, attempt));
        }
        assert_eq!(heard, expected);
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn reports_at_once_when_no_server_is_just_busy() {
        let dead = ["http://127.0.0.1:9/a", "http://127.0.0.1:9/b"];
        // The waits would take an hour if they were made.
        let (result, heard) = asked(&dead, &[3600], LONG).await;
        assert_eq!(heard, [trying(dead[0], 1), trying(dead[1], 1)]);
        let err = result.unwrap_err();
        assert!(
            err.starts_with(
                "2 台 OpenStreetMap 服务器都没下载成功，请过一会儿再试。最后一次：127.0.0.1:9：网络请求失败"
            ),
            "{err}"
        );
    }

    #[tokio::test]
    async fn answers_from_the_first_server_that_can() {
        let busy = serve("503 Busy", "");
        let good = serve("200 OK", r#"{"elements": [{"id": 7}]}"#);
        let never = "http://127.0.0.1:9/";
        let (result, heard) = asked(&[&busy, &good, never], &[0], LONG).await;
        assert_eq!(result.unwrap()["elements"][0]["id"], 7);
        assert_eq!(heard, [trying(&busy, 1), trying(&good, 1)]);
    }

    #[tokio::test]
    async fn stops_when_the_download_has_taken_too_long() {
        let busy = serve("503 Busy", "");
        // Out of time before the first ask: no server is asked.
        let (result, heard) = asked(&[&busy], &[0], Duration::ZERO).await;
        assert_eq!(heard, []);
        assert_eq!(
            result.unwrap_err(),
            "下载太久还没成功，已经停下，请过一会儿再试。"
        );
        // A wait that would end after the time is up is not started.
        let (result, heard) = asked(&[&busy], &[3600], LONG).await;
        assert_eq!(heard, [trying(&busy, 1)]);
        let err = result.unwrap_err();
        assert!(err.starts_with("下载太久还没成功，已经停下，"), "{err}");
        assert!(err.ends_with(BUSY), "{err}");
    }

    /// Talks to Nominatim and Overpass and writes the park file into
    /// the app's data folder, as the app's download does:
    /// `cargo test -- --ignored downloads_brown_county`.
    #[tokio::test]
    #[ignore = "uses the network and writes to the app data folder"]
    async fn downloads_brown_county() {
        let found = search("Brown County State Park").await.unwrap();
        assert!(
            found.iter().any(|c| c.osm_id == "way/280173685"),
            "{found:?}"
        );
        let p = download("way/280173685", |p| println!("{p:?}"))
            .await
            .unwrap();
        assert_eq!(p.id, "way-280173685");
        assert!(list().unwrap().iter().any(|s| s.id == p.id));
        assert!(load(&p.id).unwrap().features.len() > 1000);
    }
}
