<img src="src-tauri/icons/128x128@2x.png" width="128" height="128" alt="hd-trail-visualizer app icon: a pixel-art hiker in an orange hat with a blue backpack, holding open a map with an orange route and a lake">

# hd-trail-visualizer

A macOS app that draws hiking and driving trips on a hand-drawn map of a park, for travel posts and a travel-guide site.

Work in progress: parks, the hand-drawn map and drawing trips work; exporting images and videos comes next.

## Features

- Search OpenStreetMap for a park by name, download its trails, lakes, rivers and roads, and keep it offline on your Mac
- See the park as a hand-drawn crayon map that looks the same every time it opens and redraws crisply as you zoom
- Draw a day's trip as numbered steps: trace a walk or click points along it and it snaps to the trails; click where a drive ends for a dashed line
- Import a walk from an Apple Watch track (GPX), split a walk in two where you click its line, rub part of it out, or trace part of it again
- Drag points, add notes and named pins, undo with ⌘Z; trips save as you draw

## Tech Stack

- App shell: Tauri 2
- Frontend: React, TypeScript, StyleX
- Map drawing: rough.js (SVG), d3-zoom
- Core: Rust (park search, download and simplification, routing along trails, GPX tracks, trip files)
- Map data: OpenStreetMap via Nominatim, Photon and Overpass
- Map fonts: Patrick Hand and ZCOOL KuaiLe (SIL Open Font License), bundled in `src/assets/fonts`; harfbuzzjs cuts them down to embed in exported SVGs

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
2. Click 新建出行 and pick the park, the date and a title.
3. Add steps with + 步行, + 开车 or + GPX. Drag on the map to trace a walk, or click points along it; for a drive, click where it ends. Hold Space and drag to pan while tracing; ⌘Z undoes.
4. To split a walk, select it, click the scissors, then click its line; Esc cancels.
5. To rub out part of a walk, such as a side path it went into by mistake, select it, click the eraser, then drag over that part or click the end of the side path. The two ends join up along the trails; on a walk of clicked points, the points rubbed out go. Esc stops erasing.
6. To fix a stretch of a traced or imported walk that took the wrong trail, select it, click the pencil, zoom in, and drag from a point on its line along the trail you walked to another point on its line. The stroke replaces the line between the two points; ending where it began adds a loop. Esc stops redrawing.

To get Apple Watch tracks, open the Health app on the iPhone, tap your picture, choose Export All Health Data, and send `export.zip` to the Mac. Each workout's track is a `.gpx` file in `apple_health_export/workout-routes/`. The zip holds all your health data, so delete it once the tracks are imported.

Parks and trips are stored in `~/Library/Application Support/hd-trail-visualizer/`. To delete a trip, quit the app and remove its file from `trips/`.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License.
