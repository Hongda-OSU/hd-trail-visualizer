// Design tokens for the app chrome: colours, shadows and fixed sizes.
// Light only, whatever the system appearance. The palette is Sanzo
// Wada's combination 343 (Ivory Buff, Burnt Sienna, Deep Grayish Olive,
// Vandar Poel's Blue), chosen to sit with the cream map: its sienna is
// the map's walk orange and its blue the map's drive blue. The map's
// own colours live in src/map/styles/.
import * as stylex from "@stylexjs/stylex";

export const colors = stylex.defineVars({
  /** Burnt Sienna: fills under white text (5.2:1), such as walk steps. */
  accent: "#ae5224",
  /** Sienna darkened to read at 4.5:1 on every ground, panels included. */
  accentText: "#9c4a1f",
  accentSoft: "color-mix(in srgb, #ae5224 14%, transparent)",
  /** Drive steps: the map's own drive blue. */
  drive: "#3b5b92",
  onAccent: "#ffffff",
  /** Vandar Poel's Blue: the primary button, e.g. 新建出行. */
  ink: "#064f6e",
  onInk: "#faf4e8",
  /** Ivory Buff, mixed with white for the larger grounds. */
  window: "#faf4e8",
  bar: "#f3e5c7",
  surface: "#fffcf5",
  surface2: "#efdfbb",
  border: "#ddd0b2",
  /** Deep Grayish Olive, darkened for body text. */
  text: "#4f4830",
  muted: "#6b6346",
  danger: "#b42318",
  hover: "rgba(79, 72, 48, 0.08)",
  paper: "#fbf7ee",
});

export const shadows = stylex.defineVars({
  raised: "0 1px 2px rgba(79, 72, 48, 0.12)",
  lifted: "0 6px 20px rgba(79, 72, 48, 0.18)",
});

export const layout = stylex.defineVars({
  toolbarHeight: "52px",
  /** Space the macOS traffic lights take at the toolbar's left. */
  trafficLights: "78px",
  navWidth: "232px",
});
