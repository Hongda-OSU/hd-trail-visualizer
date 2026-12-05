// Design tokens for the app chrome: colours, shadows and fixed sizes.
// Light by default; the dark values follow the system appearance. The
// map's own colours live in the style configs under src/map/styles/.
import * as stylex from "@stylexjs/stylex";

const DARK = "@media (prefers-color-scheme: dark)";

export const colors = stylex.defineVars({
  accent: { default: "#c2410c", [DARK]: "#f26a2e" },
  accentSoft: "color-mix(in srgb, #c2410c 14%, transparent)",
  onAccent: "#ffffff",
  /** The dark primary button, e.g. 新建出行. */
  ink: { default: "#1c1c1e", [DARK]: "#f5f5f7" },
  onInk: { default: "#ffffff", [DARK]: "#1c1c1e" },
  window: { default: "#f5f5f4", [DARK]: "#1f1f22" },
  bar: { default: "#fbfbfa", [DARK]: "#2a2a2d" },
  surface: { default: "#ffffff", [DARK]: "#2c2c2f" },
  surface2: { default: "#ebebe8", [DARK]: "#38383c" },
  border: { default: "#dcdcd8", [DARK]: "rgba(255, 255, 255, 0.1)" },
  text: { default: "#1c1c1e", [DARK]: "#f5f5f7" },
  muted: { default: "#5f5f64", [DARK]: "#98989f" },
  danger: { default: "#d70015", [DARK]: "#ff453a" },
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
