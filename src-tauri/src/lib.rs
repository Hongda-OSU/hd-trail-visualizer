mod export;
mod gpx;
mod ground;
mod park;
mod photos;
mod places;
mod routing;
mod store;
mod trips;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use ground::Ground;
use park::{Candidate, Park, ParkSummary, Progress};
use photos::Added;
use places::Places;
use routing::{Coord, Graph, Routed};
use tauri::image::Image;
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::menu::{Menu, MenuItem, MenuItemKind};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, State, Window, WindowEvent, Wry};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder};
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
    // The park is usable without its ground pictures: a failure here
    // only leaves its map on flat paper.
    let _ = on_progress.send(Progress::Ground);
    let _ = ground::download(&summary.id, summary.bbox).await;
    Ok(summary)
}

/// Which ground pictures a park has, if any.
#[tauri::command]
fn ground_info(park_id: String) -> Result<Option<Ground>, String> {
    ground::info(&park_id)
}

/// A ground picture's JPEG bytes, raw.
#[tauri::command]
fn ground_picture(park_id: String, kind: ground::Kind) -> Result<Response, String> {
    ground::picture(&park_id, kind).map(Response::new)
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

/// The places to walk to in park `park_id` with the ways to them from
/// its visitor centre; none when its file has no visitor centre.
#[tauri::command]
fn places(park_id: String, graph: State<OpenGraph>) -> Result<Option<Places>, String> {
    let park = park::load(&park_id)?;
    Ok(places::find(&park, &*graph_of(&graph, park_id)?))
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

/// Asks which photos to stick on trip `trip_id` and copies each into
/// the trip's photo folder: one answer a file picked, none when the
/// dialog is cancelled.
#[tauri::command]
async fn add_photos(window: Window, trip_id: String) -> Result<Vec<Added>, String> {
    let dialog = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("选要贴到地图上的照片")
        .add_filter("照片", &["heic", "heif", "jpg", "jpeg"]);
    let dialog = match window.path().picture_dir() {
        Ok(dir) => dialog.set_directory(dir),
        Err(_) => dialog,
    };
    let Some(picked) = dialog.blocking_pick_files() else {
        return Ok(vec![]);
    };
    let sources = picked
        .into_iter()
        .map(|f| f.into_path().map_err(|e| format!("无效的照片位置：{e}")))
        .collect::<Result<Vec<_>, _>>()?;
    photos::add(&photos::dir(), &trip_id, &sources)
}

/// The JPEG bytes of photo `file` of trip `trip_id`, raw.
#[tauri::command]
fn photo_picture(trip_id: String, file: String) -> Result<Response, String> {
    photos::picture(&photos::dir(), &trip_id, &file).map(Response::new)
}

/// The bytes a command was sent as they are, not as JSON: a picture.
fn raw_body<'a>(request: &'a Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err("图片数据的格式不对".into()),
    }
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("导出请求缺少 {name}"))
}

/// A file dialog over `window` that starts in Downloads, so exports
/// land in one place unless moved on purpose.
fn export_dialog(window: &Window) -> FileDialogBuilder<Wry> {
    let dialog = window.dialog().file().set_parent(window);
    match window.path().download_dir() {
        Ok(dir) => dialog.set_directory(dir),
        Err(_) => dialog,
    }
}

/// Asks where to save a picture of the trip in file `x-trip-file`,
/// offering a name with its `x-style` and `x-format`, and saves the bytes
/// sent there. The path saved to, or none when the dialog is cancelled.
#[tauri::command]
async fn export_picture(window: Window, request: Request<'_>) -> Result<Option<String>, String> {
    let format = header(&request, "x-format")?;
    let name = export::picture_name(
        header(&request, "x-trip-file")?,
        header(&request, "x-style")?,
        format,
    )?;
    let bytes = raw_body(&request)?;
    let Some(path) = export_dialog(&window)
        .set_file_name(name)
        .add_filter(format.to_uppercase(), &[format])
        .set_can_create_directories(true)
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = path
        .into_path()
        .map_err(|e| format!("无效的保存位置：{e}"))?;
    export::save_picture(&path, bytes)?;
    Ok(Some(path.display().to_string()))
}

/// Asks for a folder and copies trip `file`, its park and its photos
/// into its `trips/`, `parks/` and `photos/`. The folder, or none when
/// the dialog is cancelled.
#[tauri::command]
async fn export_trip(window: Window, file: String) -> Result<Option<String>, String> {
    let Some(dir) = export_dialog(&window)
        .set_title("选一个文件夹，放 trips 和 parks")
        .set_can_create_directories(true)
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let dir = dir.into_path().map_err(|e| format!("无效的文件夹：{e}"))?;
    export::copy_trip(&trips::dir(), &park::dir(), &photos::dir(), &file, &dir)?;
    Ok(Some(dir.display().to_string()))
}

/// Puts the picture sent, `x-width` × `x-height` RGBA pixels, on the
/// clipboard.
#[tauri::command]
fn copy_picture(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let size = |name: &str| -> Result<u32, String> {
        header(&request, name)?
            .parse()
            .map_err(|_| format!("导出请求的 {name} 无效"))
    };
    let (width, height) = (size("x-width")?, size("x-height")?);
    let rgba = raw_body(&request)?;
    if width == 0 || height == 0 || rgba.len() as u64 != u64::from(width) * u64::from(height) * 4 {
        return Err("图片数据不完整，没有复制".into());
    }
    app.clipboard()
        .write_image(&Image::new(rgba, width, height))
        .map_err(|e| format!("复制图片失败：{e}"))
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(OpenGraph::default())
        .setup(|app| {
            app.set_menu(app_menu(app.handle())?)?;
            // No trip is open yet, so no photo can be undone back.
            std::thread::spawn(|| photos::sweep(&photos::dir(), &trips::dir()));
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
            ground_info,
            ground_picture,
            places,
            route,
            match_stroke,
            read_gpx,
            list_trips,
            load_trip,
            create_trip,
            save_trip,
            add_photos,
            photo_picture,
            export_picture,
            export_trip,
            copy_picture,
            set_unsaved,
            quit_anyway
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
