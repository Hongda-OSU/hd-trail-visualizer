// Where to draw round marks of one size, such as a park's numbered
// places, so that none covers another.

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Passes over the dots before giving up; a park's few dozen settle in far fewer. */
const PASSES = 60;

/**
 * Moves dots closer than `gap` apart until they only touch, each pair
 * by the same amount away from the other; dots on one spot part
 * sideways, the earlier to the left. The rest stay where they are.
 */
export function spreadDots(spots: [number, number][], gap: number): [number, number][] {
  const at = spots.map(([x, y]): [number, number] => [x, y]);
  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false;
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const [dx, dy] = [at[j][0] - at[i][0], at[j][1] - at[i][1]];
        const d = Math.hypot(dx, dy);
        // Rounding leaves touching dots a hair short of `gap`.
        if (d >= gap - 0.02) continue;
        const [ux, uy] = d ? [dx / d, dy / d] : [1, 0];
        const push = (gap - d) / 2;
        at[i] = [round2(at[i][0] - ux * push), round2(at[i][1] - uy * push)];
        at[j] = [round2(at[j][0] + ux * push), round2(at[j][1] + uy * push)];
        moved = true;
      }
    }
    if (!moved) break;
  }
  return at;
}
