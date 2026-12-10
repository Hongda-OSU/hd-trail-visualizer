<img src="src-tauri/icons/128x128@2x.png" width="128" height="128" alt="hd-trail-visualizer app icon: a pixel-art hiker in an orange hat with a blue backpack, holding open a map with an orange route and a lake">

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

The development and installed apps share one data folder, so quit one before starting the other.

### Parks

Search for a park on the home page, download it (about half a minute), then click its name to open the map.

### Trips

Click 新建出行, pick a downloaded park, the date and a title, then add steps with + 步行, + 开车 or + GPX:

- Walk: drag on the map to trace it, or click points along it; either way it snaps to the trails
- Drive: click where it ends
- Hold Space and drag to pan while tracing; ⌘Z undoes; Esc cancels splitting or placing a pin
- The scissors on a selected walk split it where you click its line

A trip saves a second after each change. To delete one, quit the app and remove its file from `trips/`.

### Apple Watch tracks

Open the Health app on the iPhone, tap your picture, choose Export All Health Data, and send `export.zip` to the Mac. Each workout's track is a `.gpx` file in `apple_health_export/workout-routes/`; import it with + GPX. The zip holds all your health data, so delete it once the tracks are imported.

Parks and trips are stored in `~/Library/Application Support/hd-trail-visualizer/`, in `parks/` and `trips/`.

## Development

- Run every check (types, lint, formatting, tests, clippy): `pnpm check`
- TypeScript tests: `pnpm test`; Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml`
- Format: `pnpm format`
- Tests on real data (a downloaded park, M0's trip, GPX files) are skipped by default; the comment above each says which files to point it at.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License.
