// Design tokens for the app chrome: colours, shadows and fixed sizes.
// Dark only, whatever the system appearance, so the cream map stands
// out. The map's own colours live in src/map/styles/.
import * as stylex from "@stylexjs/stylex";

export const colors = stylex.defineVars({
  /** Fills under white text (5.2:1). */
  accent: "#c2410c",
  /** Orange text and outlines on the dark grounds. */
  accentText: "#f26a2e",
  accentSoft: "color-mix(in srgb, #c2410c 14%, transparent)",
  /** Drive steps on the dark grounds; the map's own drive blue is too dark here. */
  drive: "#7aa5ec",
  onAccent: "#ffffff",
  /** The high-contrast primary button, e.g. 新建出行. */
  ink: "#f5f5f7",
  onInk: "#1c1c1e",
  window: "#1f1f22",
  bar: "#2a2a2d",
  surface: "#2c2c2f",
  surface2: "#38383c",
  border: "rgba(255, 255, 255, 0.1)",
  text: "#f5f5f7",
  muted: "#98989f",
  danger: "#ff453a",
  hover: "rgba(127, 127, 127, 0.1)",
  paper: "#fbf7ee",
});

export const shadows = stylex.defineVars({
  raised: "0 1px 2px rgba(0, 0, 0, 0.12)",
  lifted: "0 6px 20px rgba(0, 0, 0, 0.18)",
});

export const layout = stylex.defineVars({
  toolbarHeight: "52px",
  /** Space the macOS traffic lights take at the toolbar's left. */
  trafficLights: "78px",
  navWidth: "232px",
});
