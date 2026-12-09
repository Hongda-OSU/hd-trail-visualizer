# hd-trail-visualizer

A macOS app that draws hiking and driving trips on a hand-drawn map of a park, for travel posts and a travel-guide site.

Work in progress: parks and the hand-drawn map work; tracing trips and exporting images and videos come next.

## Features

- Search OpenStreetMap for a park by name and download its trails, lakes, rivers and roads
- See the park as a hand-drawn crayon map that looks the same every time it opens
- Zoom with a pinch, pan with two fingers or a drag, and hover a trail to see its name
- Keep every park offline on your Mac; re-download to pick up OpenStreetMap edits

## Tech Stack

- App shell: Tauri 2
- Frontend: React, TypeScript, StyleX
- Map drawing: rough.js (SVG), d3-zoom
- Core: Rust (park search, download and simplification, routing along trails, trip files)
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

Search for a park on the home page, download it (about half a minute), then click its name to open the map. Parks are stored in `~/Library/Application Support/hd-trail-visualizer/`.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License.
