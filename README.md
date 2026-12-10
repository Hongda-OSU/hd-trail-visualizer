# hd-trail-visualizer

A macOS app that draws hiking and driving trips on a hand-drawn map of a park, for travel posts and a travel-guide site.

Work in progress: parks, the hand-drawn map and drawing trips work; exporting images and videos comes next.

## Features

- Search OpenStreetMap for a park by name and download its trails, lakes, rivers and roads
- See the park as a hand-drawn crayon map that looks the same every time it opens
- Zoom with a pinch, pan with two fingers or a drag, and hover a trail to see its name
- Draw a day's trip as steps: trace a walk with the mouse or click points along it, and it snaps to the trails; click where a drive ends for a dashed line
- Import a walk from an Apple Watch track (a GPX file from the Health app's export)
- Drag a placed point to move it, split a walk in two, write a note on each step, drop named pins, and undo with ⌘Z
- Keep every park and trip offline on your Mac, saved as you draw; re-download a park to pick up OpenStreetMap edits

## Tech Stack

- App shell: Tauri 2
- Frontend: React, TypeScript, StyleX
- Map drawing: rough.js (SVG), d3-zoom
- Core: Rust (park search, download and simplification, routing along trails, GPX tracks, trip files)
- Map data: OpenStreetMap via Nominatim, Photon and Overpass
- Map fonts: Patrick Hand and ZCOOL KuaiLe (SIL Open Font License), bundled in `src/assets/fonts`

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

Search for a park on the home page, download it (about half a minute), then click its name to open the map.

To draw a trip, click 新建出行, pick a downloaded park and the date, then add steps with + 步行, + 开车 or + GPX. Drag on the map to trace a walk (hold Space to pan while tracing), or click to place its points; press Esc to cancel splitting or placing a pin.

To get Apple Watch tracks, open the Health app on the iPhone, tap your picture, choose Export All Health Data, and send `export.zip` to the Mac. Each workout's track is a `.gpx` file in `apple_health_export/workout-routes/`. The zip holds all your health data, so delete it once the tracks are imported.

Parks and trips are stored in `~/Library/Application Support/hd-trail-visualizer/`.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License.
