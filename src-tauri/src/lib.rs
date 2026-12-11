mod gpx;
mod park;
mod routing;
mod store;
mod trips;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use park::{Candidate, Park, ParkSummary, Progress};
use routing::{Coord, Graph, Routed};
use tauri::ipc::Channel;
use tauri::menu::{Menu, MenuItem, MenuItemKind};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};
use trips::{Trip, TripEntry, TripFile};

/// Counts window moves and resizes, so only the last of a burst saves.
static WINDOW_CHANGES: AtomicU64 = AtomicU64::new(0);

/// The open trip has changes its file does not hold yet, so closing
/// the window or quitting asks the page first.
static UNSAVED: AtomicBool = AtomicBool::new(false);

/// What the page hears when closing or quitting waits for its answer.
const CONFIRM_CLOSE: &str = "confirm-close";
const QUIT_ID: &str = "quit";

/// Quiet time after moving or resizing the window before it is saved.
const WINDOW_SAVE_DELAY: Duration = Duration::from_millis(500);

/// The trail network of the park last opened, by park id.
#[derive(Default)]
struct OpenGraph(Mutex<Option<(String, Arc<Graph>)>>);

impl OpenGraph {
    fn set(&self, value: Option<(String, Arc<Graph>)>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = value;
    }

    fn get(&self, park_id: &str) -> Option<Arc<Graph>> {
        let open = self.0.lock().unwrap_or_else(|e| e.into_inner());
        open.as_ref()
            .filter(|(id, _)| id == park_id)
            .map(|(_, g)| g.clone())
    }

    fn forget(&self, park_id: &str) {
        let mut open = self.0.lock().unwrap_or_else(|e| e.into_inner());
        open.take_if(|(id, _)| id == park_id);
    }
}

#[tauri::command]
async fn search_parks(query: String) -> Result<Vec<Candidate>, String> {
    park::search(&query).await
}

#[tauri::command]
async fn download_park(
    osm_id: String,
    on_progress: Channel<Progress>,
    graph: State<'_, OpenGraph>,
) -> Result<ParkSummary, String> {
    // A closed page just stops hearing about progress.
    let summary = park::download(&osm_id, |p| {
        let _ = on_progress.send(p);
    })
    .await?;
    // A park open while it re-downloads routes on the new data.
    graph.forget(&summary.id);
    Ok(summary)
}

#[tauri::command]
fn list_parks() -> Result<Vec<ParkSummary>, String> {
    park::list()
}

#[tauri::command]
fn load_park(id: String, graph: State<OpenGraph>) -> Result<Park, String> {
    let park = park::load(&id)?;
    graph.set(Some((id, Arc::new(Graph::new(&park)))));
    Ok(park)
}

/// The trail network of park `park_id`, built now if it is not open.
fn graph_of(graph: &OpenGraph, park_id: String) -> Result<Arc<Graph>, String> {
    if let Some(g) = graph.get(&park_id) {
        return Ok(g);
    }
    let g = Arc::new(Graph::new(&park::load(&park_id)?));
    graph.set(Some((park_id, g.clone())));
    Ok(g)
}

/// Joins a step's points along the trails of park `park_id`; points
/// farther than `snap_meters` from any trail stay where they are.
#[tauri::command]
fn route(
    park_id: String,
    points: Vec<Coord>,
    snap_meters: f64,
    graph: State<OpenGraph>,
) -> Result<Routed, String> {
    Ok(graph_of(&graph, park_id)?.route(&points, snap_meters))
}

/// Snaps a traced line onto the trails of park `park_id`; parts farther
/// than `snap_meters` from any trail stay as traced. A line that goes on
/// from `from`, where the line before it ends, is joined to it.
#[tauri::command]
fn match_stroke(
    park_id: String,
    stroke: Vec<Coord>,
    snap_meters: f64,
    from: Option<Coord>,
    graph: State<OpenGraph>,
) -> Result<Routed, String> {
    let g = graph_of(&graph, park_id)?;
    Ok(match from {
        Some(start) => g.continue_stroke(start, &stroke, snap_meters),
        None => g.match_stroke(&stroke, snap_meters),
    })
}

/// The track in a GPX file's `text`, thinned, if any of it is in park
/// `park_id`.
#[tauri::command]
fn read_gpx(park_id: String, text: String, graph: State<OpenGraph>) -> Result<Vec<Coord>, String> {
    let track = gpx::read(&text)?;
    let g = graph_of(&graph, park_id)?;
    if !track.iter().any(|&p| g.contains(p)) {
        return Err("这段轨迹不在这个公园里".into());
    }
    Ok(track)
}

/// Every trip, newest first, with files that are not valid trips.
#[tauri::command]
fn list_trips() -> Result<Vec<TripEntry>, String> {
    trips::list(&trips::dir(), park::exists)
}

#[tauri::command]
fn load_trip(file: String) -> Result<Trip, String> {
    trips::load(&trips::dir(), &file)
}

/// Starts an empty trip in park `park_id` on `date` (`YYYY-MM-DD`).
#[tauri::command]
fn create_trip(park_id: String, date: String, title: String) -> Result<TripFile, String> {
    let park = park::load(&park_id)?;
    trips::create(&trips::dir(), &park.id, &park.name, &date, &title)
}

/// Saves a trip read from `file`; the file it is in now comes back,
/// renamed if its date changed.
#[tauri::command]
fn save_trip(file: String, trip: Trip) -> Result<TripFile, String> {
    trips::save(&trips::dir(), &file, trip)
}

/// Whether the open trip has changes its file does not hold yet.
#[tauri::command]
fn set_unsaved(unsaved: bool) {
    UNSAVED.store(unsaved, Ordering::Relaxed);
}

/// Quits even though the open trip has unsaved changes.
#[tauri::command]
fn quit_anyway(app: AppHandle) {
    UNSAVED.store(false, Ordering::Relaxed);
    app.exit(0);
}

fn quit(app: &AppHandle) {
    if UNSAVED.load(Ordering::Relaxed) {
        let _ = app.emit(CONFIRM_CLOSE, ());
    } else {
        app.exit(0);
    }
}

/// The default menu with its Quit item replaced: macOS's own Quit ends
/// the app at once, with no chance to ask about unsaved changes.
fn app_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    // On macOS the first submenu is the app's, and Quit is its last item.
    if cfg!(target_os = "macos")
        && let Some(MenuItemKind::Submenu(first)) = menu.items()?.into_iter().next()
    {
        if let Some(quit) = first.items()?.pop() {
            first.remove(&quit)?;
        }
        let name = &app.package_info().name;
        first.append(&MenuItem::with_id(
            app,
            QUIT_ID,
            format!("Quit {name}"),
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    Ok(menu)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Reopens the window where it was last closed, on the same screen.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(OpenGraph::default())
        .setup(|app| {
            app.set_menu(app_menu(app.handle())?)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == QUIT_ID {
                quit(app);
            }
        })
        // A reloaded page has no trip open, and nothing left to ask
        // before closing.
        .on_page_load(|_, payload| {
            if payload.event() == PageLoadEvent::Started {
                UNSAVED.store(false, Ordering::Relaxed);
            }
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && UNSAVED.load(Ordering::Relaxed)
            {
                api.prevent_close();
                let _ = window.emit(CONFIRM_CLOSE, ());
            }
            // The plugin saves only as the app exits, which a killed or
            // crashed app never reaches; saving once a move or resize
            // settles does not depend on it.
            if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                let change = WINDOW_CHANGES.fetch_add(1, Ordering::Relaxed) + 1;
                let app = window.app_handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(WINDOW_SAVE_DELAY);
                    if WINDOW_CHANGES.load(Ordering::Relaxed) == change {
                        let _ = app.save_window_state(StateFlags::all());
                    }
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            search_parks,
            download_park,
            list_parks,
            load_park,
            route,
            match_stroke,
            read_gpx,
            list_trips,
            load_trip,
            create_trip,
            save_trip,
            set_unsaved,
            quit_anyway
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
