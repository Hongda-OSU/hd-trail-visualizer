<img src="src-tauri/icons/128x128@2x.png" width="128" height="128" alt="hd-trail-visualizer app icon: a pixel-art hiker in an orange hat with a blue backpack, holding open a map with an orange route and a lake">

# hd-trail-visualizer

A macOS app that draws hiking and driving trips on a hand-drawn map of a park, for travel posts and a travel-guide site.

Work in progress: parks, the hand-drawn map, drawing trips, photo stamps and exporting pictures work; videos come next.

## Features

- Search OpenStreetMap for a park by name, download its trails, lakes, rivers and roads, and keep it offline on your Mac
- See the park as a hand-drawn crayon map that looks the same every time it opens and redraws crisply as you zoom
- Browse a park's waymarked routes by number; a park without them lists its overlooks, canyons and rocks by how far each is on foot from the visitor centre, numbered on the map
- Draw a day's trip as numbered steps with notes and named pins: trace a walk or click points along it and it snaps to the trails; click where a drive ends for a dashed line; undo with ⌘Z, and trips save as you draw
- Import a walk from an Apple Watch track (GPX), split a walk in two where you click its line, rub part of it out, or trace part of it again
- Stick photos on the map as postage stamps: each goes beside the place its HEIC or JPEG says it was taken, clear of the route, with a thin line to that place; drag a stamp to move it and write a few words in its bottom margin
- Export the trip as a picture with the steps listed beside the map: PNG at twice the size, SVG with its fonts inside, or copy it to paste into WeChat; export the trip file with its park and photos for the travel-guide site

## Tech Stack

- App shell: Tauri 2
- Frontend: React, TypeScript, StyleX
- Map drawing: rough.js (SVG), d3-zoom
- Core: Rust (park search, download and simplification, routing along trails, GPX tracks, trip files)
- Map data: OpenStreetMap via Nominatim, Photon and Overpass
- Ground pictures for the dark and satellite map looks: terrain shading and aerial photos from the USGS National Map, fetched with each park download; United States only, and a park without them is drawn on flat paper
- Map fonts: Patrick Hand and ZCOOL KuaiLe (SIL Open Font License), bundled in `src/assets/fonts`; harfbuzzjs cuts them down to embed in exported SVGs
- Export: the SVG is drawn into a canvas for PNG; Tauri's dialog and clipboard plugins save and copy it

## Getting Started

### Prerequisites

- macOS 15 or later
- Node.js 22+ with pnpm (`corepack enable pnpm`)
- Rust (stable, via [rustup](https://rustup.rs))

### Installation

```bash
git clone https://github.com/Hongda-OSU/hd-trail-visualizer.git
cd hd-trail-visualizer
pnpm install
```

## Usage

Run the app in development:

```bash
pnpm tauri dev
```

Or build it and copy it to Applications:

```bash
pnpm tauri build
ditto src-tauri/target/release/bundle/macos/hd-trail-visualizer.app /Applications/hd-trail-visualizer.app
```

To draw a trip:

1. Search for a park on the home page and download it (about half a minute).
2. Click the new trip button and pick the park and the date; give the trip a title, or leave it empty to name it after the park. To change the title or the date later, click the title in the trip's top bar.
3. Add steps with the walk, drive and GPX buttons under the step list. Drag on the map to trace a walk, or click points along it; for a drive, click where it ends. Hold Space and drag to pan while tracing; ⌘Z undoes. Pinch or press ⌘+ and ⌘− to zoom, and ⌘0 to see the whole park again.
4. To split a walk, select it, click the scissors, then click its line; Esc cancels.
5. To rub out part of a walk, such as a side path it went into by mistake, select it, click the eraser, then drag over that part or click the end of the side path. The two ends join up along the trails; on a walk of clicked points, the points rubbed out go. Esc stops erasing.
6. To fix a stretch of a traced or imported walk that took the wrong trail, select it, click the pencil, zoom in, and drag from a point on its line along the trail you walked to another point on its line. The stroke replaces the line between the two points; ending where it began adds a loop. Esc stops redrawing.
7. To add photos, click the add-photo button in the panel's photo section and pick HEIC or JPEG files. A photo that records where it was taken goes on the map there; one that does not, or that was taken off the map, follows the pointer until you click its place. Click a stamp or its row to select it, drag the stamp to move it, drag the dot to move the place, and write a few words for its bottom margin. The app keeps a small copy of each photo and never changes the original.

To export a trip, click the export button at the top right; it needs at least one finished step. The export page copies the picture to paste into WeChat, saves it as a PNG at twice the size, or saves it as an SVG with its fonts inside, so it looks the same on any computer. The picture shows the photo stamps too, and the SVG holds the photos inside it. Exporting the trip file writes the trip, its park and its photos into `trips/`, `parks/` and `photos/` in a folder you pick, laid out like the app's data folder. Save dialogs open in Downloads; Esc goes back to editing. The park file is derived from OpenStreetMap, so share it only under the Open Database License.

To get Apple Watch tracks, open the Health app on the iPhone, tap your picture, choose Export All Health Data, and send `export.zip` to the Mac. Each workout's track is a `.gpx` file in `apple_health_export/workout-routes/`. The zip holds all your health data, so delete it once the tracks are imported.

Parks and trips are stored in `~/Library/Application Support/hd-trail-visualizer/`, each park's ground pictures in `ground/` there, and each trip's photos in `photos/`: small copies without the place, time and camera the originals record. To delete a trip, quit the app and remove its file from `trips/`; its photos go the next time the app starts.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License. Terrain shading and aerial photos are from the [USGS National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map), in the public domain.
