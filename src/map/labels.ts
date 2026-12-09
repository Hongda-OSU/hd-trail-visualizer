// Puts names where they fit: on the map and clear of each other, so a
// zoomed-out map shows fewer names instead of a pile of them.

import type { XY } from "./geometry";
import type { MapStyle } from "./styles";
import { halo, haloBox, type Anchor, type Box } from "./svg";

export interface Spot {
  x: number;
  y: number;
  anchor?: Anchor;
}

export interface Label {
  text: string;
  size: number;
  fill: string;
  /** Where it may go, best first. */
  spots: Spot[];
}

/** Room kept between labels. */
const GAP = 4;
/** How far labels keep from each point in `avoid`. */
const AVOID_PX = 14;
/** How far labels keep from the map's edges. */
const MARGIN = 4;

function overlaps(a: Box, b: Box): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

/**
 * Markup for each label at its first spot that stays on the map and
 * clear of the labels placed before it and of `avoid`. A label that
 * fits nowhere is left out, so put the important ones first.
 */
export function placeLabels(
  style: MapStyle,
  labels: Label[],
  width: number,
  height: number,
  avoid: XY[] = [],
): string[] {
  const taken: Box[] = avoid.map(([x, y]) => [x - AVOID_PX, y - AVOID_PX, x + AVOID_PX, y + AVOID_PX]);
  const out: string[] = [];
  for (const { text, size, fill, spots } of labels) {
    for (const { x, y, anchor } of spots) {
      const b = haloBox(style, x, y, text, { size, anchor });
      if (b[0] < MARGIN || b[1] < MARGIN || b[2] > width - MARGIN || b[3] > height - MARGIN) continue;
      const room: Box = [b[0] - GAP, b[1] - GAP, b[2] + GAP, b[3] + GAP];
      if (taken.some((t) => overlaps(room, t))) continue;
      taken.push(b);
      out.push(halo(style, x, y, text, { size, fill, anchor }));
      break;
    }
  }
  return out;
}
