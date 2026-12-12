// Design tokens for the app chrome: colours, shadows and fixed sizes.
// Dark only, whatever the system appearance, so the cream map stands
// out. The palette is Sanzo Wada's combination 343 (Ivory Buff, Burnt
// Sienna, Deep Grayish Olive, Vandar Poel's Blue) turned dark: olive
// grounds and ivory text. Its sienna is the map's walk orange and its
// blue the map's drive blue. The map's own colours live in src/map/styles/.
import * as stylex from "@stylexjs/stylex";

export const colors = stylex.defineVars({
  /** Burnt Sienna: fills under white text (5.2:1), such as walk steps. */
  accent: "#ae5224",
  /** Sienna lightened to read at 4.5:1 on every ground, panels included. */
  accentText: "#ee9f70",
  accentSoft: "color-mix(in srgb, #ae5224 14%, transparent)",
  /** Drive steps: the map's drive blue, lightened to read on the dark grounds. */
  drive: "#9db8ea",
  onAccent: "#ffffff",
  /** Vandar Poel's Blue, lightened: the primary button, e.g. 新建出行. */
  ink: "#1f6f92",
  onInk: "#faf4e8",
  /** Deep Grayish Olive, darkened for the grounds. */
  window: "#25221b",
  bar: "#2d2a21",
  surface: "#353127",
  surface2: "#433e31",
  border: "#4d4738",
  /** Ivory Buff, lightened for body text. */
  text: "#f3e9d2",
  muted: "#b9ae90",
  /** Reads at 4.5:1 on the window, bars, dialogs and cards. */
  danger: "#f47c70",
  hover: "rgba(255, 255, 255, 0.07)",
  paper: "#fbf7ee",
});

export const shadows = stylex.defineVars({
  raised: "0 1px 2px rgba(0, 0, 0, 0.35)",
  lifted: "0 6px 20px rgba(0, 0, 0, 0.45)",
});

export const layout = stylex.defineVars({
  toolbarHeight: "52px",
  /** Space the macOS traffic lights take at the toolbar's left. */
  trafficLights: "78px",
  navWidth: "232px",
});
