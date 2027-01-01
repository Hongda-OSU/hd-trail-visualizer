// Puts names where they fit: on the map and clear of each other, so a
// zoomed-out map shows fewer names instead of a pile of them.

import type { XY } from "./geometry";
import type { MapStyle } from "./styles";
import { bodyBox, halo, haloBox, type Anchor, type Box } from "./svg";

export interface Spot {
  x: number;
  y: number;
  anchor?: Anchor;
}

export interface Label {
  text: string;
  size: number;
  fill: string;
  weight?: number;
  /** A second line `dy` below the first, such as a pin's note. */
  below?: { text: string; size: number; fill: string; dy: number };
  /** Placed at its first spot when it fits nowhere, rather than left out. */
  always?: boolean;
  /** Where it may go, best first. */
  spots: Spot[];
}

/** Room kept between labels. */
const GAP = 4;
/** How far labels keep from the map's edges. */
const MARGIN = 4;
/** Cell size of the grid that finds points under a label. */
const CELL = 32;

export function overlaps(a: Box, b: Box): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

function union(a: Box, b: Box): Box {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Points by grid cell, to ask quickly whether any lies in a box. */
function pointGrid(points: XY[]): (b: Box) => boolean {
  const cells = new Map<string, XY[]>();
  for (const p of points) {
    const key = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`;
    cells.set(key, [...(cells.get(key) ?? []), p]);
  }
  return ([l, t, r, b]) => {
    for (let cx = Math.floor(l / CELL); cx <= Math.floor(r / CELL); cx++) {
      for (let cy = Math.floor(t / CELL); cy <= Math.floor(b / CELL); cy++) {
        if (cells.get(`${cx},${cy}`)?.some(([x, y]) => x > l && x < r && y > t && y < b)) return true;
      }
    }
    return false;
  };
}

/**
 * Markup for each label at its first spot that stays on the map, clear
 * of the labels placed before it and of the boxes in `avoid`, with no
 * point of `keepOff` (points along lines) in its letters. A label that
 * fits nowhere is left out, unless `always`, so put the important ones
 * first. `outline` is how wide the labels' outlines are, as a share of
 * the usual.
 */
export function placeLabels(
  style: MapStyle,
  labels: Label[],
  width: number,
  height: number,
  avoid: Box[] = [],
  keepOff: XY[] = [],
  outline = 1,
): string[] {
  const taken: Box[] = [...avoid];
  const crosses = pointGrid(keepOff);
  const out: string[] = [];
  for (const { text, size, fill, weight, below, always, spots } of labels) {
    const boxOf = ({ x, y, anchor }: Spot) => {
      const b = haloBox(style, x, y, text, { size, anchor, outline });
      return below ? union(b, haloBox(style, x, y + below.dy, below.text, { size: below.size, anchor, outline })) : b;
    };
    const fits = (spot: Spot) => {
      const { x, y, anchor } = spot;
      const b = boxOf(spot);
      if (b[0] < MARGIN || b[1] < MARGIN || b[2] > width - MARGIN || b[3] > height - MARGIN) return false;
      const room: Box = [b[0] - GAP, b[1] - GAP, b[2] + GAP, b[3] + GAP];
      if (taken.some((t) => overlaps(room, t))) return false;
      if (crosses(bodyBox(style, x, y, text, { size, anchor }))) return false;
      return !below || !crosses(bodyBox(style, x, y + below.dy, below.text, { size: below.size, anchor }));
    };
    const spot = spots.find(fits) ?? (always ? spots[0] : undefined);
    if (!spot) continue;
    const { x, y, anchor } = spot;
    taken.push(boxOf(spot));
    out.push(
      halo(style, x, y, text, { size, fill, weight, anchor, outline }) +
        (below
          ? halo(style, x, y + below.dy, below.text, { size: below.size, fill: below.fill, anchor, outline })
          : ""),
    );
  }
  return out;
}
