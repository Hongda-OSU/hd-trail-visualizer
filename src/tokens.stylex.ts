// Design tokens for the app chrome: colours, shadows and fixed sizes.
// Light only, like the draft, whatever the system appearance. The map's
// own colours live in the style configs under src/map/styles/.
import * as stylex from "@stylexjs/stylex";

export const colors = stylex.defineVars({
  accent: "#c2410c",
  accentSoft: "color-mix(in srgb, #c2410c 14%, transparent)",
  onAccent: "#ffffff",
  /** The dark primary button, e.g. 新建出行. */
  ink: "#1c1c1e",
  onInk: "#ffffff",
  window: "#f5f5f4",
  bar: "#fbfbfa",
  surface: "#ffffff",
  surface2: "#ebebe8",
  border: "#dcdcd8",
  text: "#1c1c1e",
  muted: "#5f5f64",
  danger: "#d70015",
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
