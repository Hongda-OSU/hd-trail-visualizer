# hd-trail-visualizer

Personal macOS app that draws hiking and driving trips on a hand-drawn OpenStreetMap park map and exports an image or video; the same input must always draw the same map.

## Stack

- Package manager: **pnpm** (not npm, not yarn)
- Park search uses Nominatim, then Photon for typos, never Overpass; downloads use Overpass

## Commands

- Install: `pnpm install`
- Run the app: `pnpm tauri dev`
- TS tests: `pnpm test`; Rust tests: `cargo test --manifest-path src-tauri/Cargo.toml`
- All checks: `pnpm check`; format: `pnpm format`
- Real-park tests are skipped by default; a comment above each says how to run it.

## Rules

- Run `pnpm check` before every commit. Do not commit if it fails.
- `src/map/` must not import React or Tauri or touch the DOM; the exports and the travel-guide site reuse it.
- Rendering is deterministic: rough.js seeds count from 1, numbers have at most two decimals.
- Every map view and export shows "© OpenStreetMap contributors".
- Never commit park files (ODbL-derived), trips or GPX tracks (location data).
- Delete any trip you create to test the app, with the app quit.
- Rust error strings reach the user as-is; write them in Chinese.
- Style with StyleX and `src/tokens.stylex.ts`. `src/ui/` knows nothing about parks or trips.
- Ask before adding a dependency or changing the park or trip file format.
- After any code change, run the tests for the affected area before saying it's done.
- When commands or config change, update `README.md` in the same commit.

## Gotchas

- StyleX rejects multi-value shorthands such as `flex: "1 1 auto"`; `eslint --fix` splits most of them.
- Dev and installed apps share the data folder; never run both.
- Hot reload of `MapCanvas.tsx` refits the map and can drop its Space listener; restart `pnpm tauri dev` before testing map input.
- When nothing is traced, d3-zoom takes the map's mousedown and stops it, so React's `onMouseDown` never runs; clicks still arrive.

## Read these only when relevant

Decide which of these the current task needs and read only those, through the Notion MCP.

- Product spec (features, data model, milestones): https://app.notion.com/p/42760d3cf9f38146afc7e87e9f664e18
- Implementation plan and progress: https://app.notion.com/p/42d60d3cf9f38127bc1ff6d4d3b3cd77

## When unsure

If a change touches more than three files, or any schema or public interface,
propose the approach before writing code.
