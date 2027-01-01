// One config per look. Adding a style means adding a config here, not
// drawing code (PRD §5). Values come from the M0 prototype's STYLES.

export type FillStyle = "hachure" | "cross-hatch" | "zigzag" | "solid";

/** A picture of the ground a park may have: terrain shading or an aerial photo. */
export type GroundKind = "relief" | "aerial";

/** How a look lays a picture of the ground under its lines, when the park has one. */
export interface GroundStyle {
  kind: GroundKind;
  /** The colour under the picture, in place of the paper. */
  under: string;
  opacity: number;
  /** Multiply the picture into `under`, as shading; else it covers it. */
  multiply?: boolean;
  /** A wash over the picture, to quieten it under the lines. */
  veil?: { fill: string; opacity: number };
  /** Lakes and roads let the picture show through this much. */
  waterOpacity?: number;
  roadOpacity?: number;
}

export interface MapStyle {
  id: string;
  name: string;
  paper: string;
  panel: string;
  panelLine: string;
  ink: string;
  muted: string;
  latin: string;
  zh: string;
  latinBold: number;
  /** Chinese glyphs drawn this much bigger than Latin ones. */
  zhScale: number;
  /** List the Chinese font first when a label holds Chinese. */
  mixedZhFirst: boolean;
  water: { fill: string; stroke: string; fillStyle: FillStyle; gap: number; label: string; fillWeight: number };
  /** Rivers and streams (`waterway`), new since M0. */
  river: { stroke: string; streamWidth: number; riverWidth: number };
  /** With `inner`, a road is two edges with `inner.stroke` between them. */
  road: { stroke: string; width: number; inner?: { stroke: string; width: number } };
  trail: { stroke: string; hiking: string };
  walk: {
    stroke: string;
    width: number;
    roughness: number;
    double?: boolean;
    multi?: number;
    highlight?: string;
    /** Parts with no trail near, kept as traced: drawn apart from the snapped line (PRD §5). New since M0. */
    free: { width: number; dash: number[] };
  };
  drive: { stroke: string; width: number; dash: number[] };
  badge: "circle" | "filled" | "sticker";
  roughness: number;
  badgeRoughness?: number;
  /** New with the screen looks; without a picture the look draws on its paper. */
  ground?: GroundStyle;
}

export const crayon: MapStyle = {
  id: "crayon",
  name: "彩笔手绘",
  paper: "#fbf7ee",
  panel: "#f4eedf",
  panelLine: "#b9ad97",
  ink: "#4a4237",
  // M0's #81786a darkened to read at 4.5:1 on the paper.
  muted: "#797164",
  // M0 used Caveat; Patrick Hand stays readable at small sizes.
  latin: "Patrick Hand",
  zh: "ZCOOL KuaiLe",
  latinBold: 700,
  zhScale: 1,
  mixedZhFirst: true,
  water: { fill: "#cfe5ef", stroke: "#7fb0c8", fillStyle: "hachure", gap: 7, label: "#3b7793", fillWeight: 1.2 },
  river: { stroke: "#8dbbd1", streamWidth: 1.2, riverWidth: 2.4 },
  // M0 drew roads as one #d6ccbb line, too close to the trails' colour;
  // two edges with the paper between them set roads apart.
  road: { stroke: "#b9ad97", width: 4.4, inner: { stroke: "#fbf7ee", width: 2 } },
  trail: { stroke: "#c8c0b1", hiking: "#9c9384" },
  walk: { stroke: "#d9480f", width: 4.2, roughness: 1.1, free: { width: 3, dash: [1, 7] } },
  drive: { stroke: "#3b5b92", width: 2.6, dash: [12, 9] },
  badge: "circle",
  roughness: 1,
};

export const STYLES: Record<string, MapStyle> = { crayon };

// The looks the app shows maps in: the crayon drawing in other colours,
// as its cream paper glares inside the dark window. Exports keep `crayon`.

/** Light: the paper is the chrome's muted ivory, the lines its dark olives, sienna and blue. */
export const olive: MapStyle = {
  ...crayon,
  id: "olive",
  name: "浅色",
  paper: "#b9ae90",
  ink: "#25221b",
  muted: "#433e31",
  water: { ...crayon.water, fill: "#7fa9ba", stroke: "#1f6f92", label: "#0f4258" },
  river: { ...crayon.river, stroke: "#3f7f9b" },
  road: { stroke: "#7a705a", width: 4.4, inner: { stroke: "#b9ae90", width: 2 } },
  trail: { stroke: "#92886f", hiking: "#4d4738" },
  walk: { ...crayon.walk, stroke: "#ae5224" },
  drive: { ...crayon.drive, stroke: "#2c4a80" },
};

/** Dark: a satellite picture's colours, forest green ground and deep blue lakes under pale lines. */
export const forest: MapStyle = {
  ...crayon,
  id: "forest",
  name: "深色",
  paper: "#263225",
  ink: "#f3e9d2",
  muted: "#cfc7a8",
  water: { ...crayon.water, fill: "#1c4557", stroke: "#5a9bb5", fillStyle: "solid", label: "#a9d4e6" },
  river: { ...crayon.river, stroke: "#4c8aa3" },
  road: { stroke: "#8f8a72", width: 4.4, inner: { stroke: "#263225", width: 2 } },
  trail: { stroke: "#6f775c", hiking: "#d6cfb0" },
  walk: { ...crayon.walk, stroke: "#ff7d3b" },
  drive: { ...crayon.drive, stroke: "#9db8ea" },
  // Faint terrain shading; the ground is a little lighter so that shaded it comes out as the paper.
  ground: { kind: "relief", under: "#2b392a", opacity: 0.5, multiply: true },
};

/**
 * Satellite: the crayon lines over an aerial photo, darkened. A park
 * with no photo is shown in `forest` instead.
 */
export const aerial: MapStyle = {
  ...crayon,
  id: "aerial",
  name: "卫星",
  // Under the names, and the ground until the photo is there.
  paper: "#17200f",
  ink: "#fff8e6",
  muted: "#f1e9cf",
  water: { ...crayon.water, fill: "#1d5670", stroke: "#8cc7de", fillStyle: "solid", label: "#c6e8f5" },
  river: { ...crayon.river, stroke: "#7fbbd3" },
  road: { stroke: "#efe9d6", width: 2.4 },
  trail: { stroke: "#d6d0b8", hiking: "#fff3cf" },
  walk: { ...crayon.walk, stroke: "#ff7d3b" },
  drive: { ...crayon.drive, stroke: "#b9cdf5" },
  ground: {
    kind: "aerial",
    under: "#17200f",
    opacity: 1,
    veil: { fill: "#0c1608", opacity: 0.4 },
    waterOpacity: 0.55,
    roadOpacity: 0.8,
  },
};

/** The looks in the order a switch offers them; the first is the default. */
export const LOOKS: MapStyle[] = [olive, forest, aerial];

export function lookById(id: string | null | undefined): MapStyle {
  return LOOKS.find((l) => l.id === id) ?? olive;
}

/** A colour's relative luminance, 0 for black to 1 for white, from `#rrggbb`. */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether a look's ground is dark, so what lies over the map should be light. */
export function isDark(style: MapStyle): boolean {
  return luminance(style.paper) < 0.18;
}

export function styleById(id: string | undefined): MapStyle {
  return (id && STYLES[id]) || crayon;
}
