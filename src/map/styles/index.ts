// One config per look. Adding a style means adding a config here, not
// drawing code (PRD §5). Values come from the M0 prototype's STYLES.

export type FillStyle = "hachure" | "cross-hatch" | "zigzag" | "solid";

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

export function styleById(id: string | undefined): MapStyle {
  return (id && STYLES[id]) || crayon;
}
