mod park;
mod store;

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use park::{Candidate, Park, ParkSummary, Progress};
use tauri::ipc::Channel;
use tauri::{Manager, WindowEvent};
use tauri_plugin_window_state::{AppHandleExt, StateFlags};

/// Counts window moves and resizes, so only the last of a burst saves.
static WINDOW_CHANGES: AtomicU64 = AtomicU64::new(0);

/// Quiet time after moving or resizing the window before it is saved.
const WINDOW_SAVE_DELAY: Duration = Duration::from_millis(500);

#[tauri::command]
async fn search_parks(query: String) -> Result<Vec<Candidate>, String> {
    park::search(&query).await
}

#[tauri::command]
async fn download_park(
    osm_id: String,
    on_progress: Channel<Progress>,
) -> Result<ParkSummary, String> {
    // A closed page just stops hearing about progress.
    park::download(&osm_id, |p| {
        let _ = on_progress.send(p);
    })
    .await
}

#[tauri::command]
fn list_parks() -> Result<Vec<ParkSummary>, String> {
    park::list()
}

#[tauri::command]
fn load_park(id: String) -> Result<Park, String> {
    park::load(&id)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Reopens the window where it was last closed, on the same screen.
        .plugin(tauri_plugin_window_state::Builder::default().build())
        // The plugin saves only as the app exits, which a killed or
        // crashed app never reaches; saving once a move or resize
        // settles does not depend on it.
        .on_window_event(|window, event| {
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
            load_park
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
