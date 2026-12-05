mod park;
mod store;

use park::{Candidate, Park, ParkSummary};

#[tauri::command]
async fn search_parks(query: String) -> Result<Vec<Candidate>, String> {
    park::search(&query).await
}

#[tauri::command]
async fn download_park(osm_id: String) -> Result<ParkSummary, String> {
    park::download(&osm_id).await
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
        .invoke_handler(tauri::generate_handler![
            search_parks,
            download_park,
            list_parks,
            load_park
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
