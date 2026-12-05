// Builds SVG markup as strings: no DOM, so the same code runs in the
// app and in Node, and the same input gives byte-identical output.

import rough from "roughjs";
import type { Options } from "roughjs/bin/core";
import type { MapStyle } from "./styles";

type Drawable = ReturnType<ReturnType<typeof rough.generator>["linearPath"]>;

/** Two decimals: enough for a pixel, and hides last-bit differences between JS engines. */
export function num(n: number): string {
  return String(Math.round(n * 100) / 100);
}

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function attrs(a: Record<string, string | number | undefined>): string {
  return Object.entries(a)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${typeof v === "number" ? num(v) : esc(v as string)}"`)
    .join("");
}

/**
 * A rough.js generator whose seeds count up from 1, so each drawing in
 * the same order gets the same wobble every time.
 */
export class Pen {
  private gen = rough.generator();
  private seed = 1;

  opts(o: Options): Options {
    return { ...o, seed: this.seed++ };
  }

  /** Markup for a drawable: one `<path>` per stroke or fill pass. */
  svg(d: Drawable, extra: Record<string, string | number | undefined> = {}): string {
    const o = d.options;
    const dash = o.strokeLineDash ? o.strokeLineDash.join(" ") : undefined;
    return d.sets
      .map((set) => {
        const data = this.gen.opsToPath(set, 2);
        if (set.type === "fillPath") {
          return `<path d="${data}"${attrs({ fill: o.fill, stroke: "none" })}/>`;
        }
        const fillSketch = set.type === "fillSketch";
        const width = fillSketch ? (o.fillWeight < 0 ? o.strokeWidth / 2 : o.fillWeight) : o.strokeWidth;
        return `<path d="${data}"${attrs({
          fill: "none",
          stroke: fillSketch ? o.fill : o.stroke,
          "stroke-width": width,
          "stroke-dasharray": fillSketch ? undefined : dash,
          "stroke-linecap": "round",
          ...extra,
        })}/>`;
      })
      .join("");
  }

  linearPath(pts: [number, number][], o: Options): string {
    return this.svg(this.gen.linearPath(pts, this.opts(o)));
  }

  polygon(pts: [number, number][], o: Options): string {
    return this.svg(this.gen.polygon(pts, this.opts(o)));
  }

  curve(pts: [number, number][], o: Options): string {
    return this.svg(this.gen.curve(pts, this.opts(o)));
  }

  line(x1: number, y1: number, x2: number, y2: number, o: Options): string {
    return this.svg(this.gen.line(x1, y1, x2, y2, this.opts(o)));
  }

  circle(x: number, y: number, d: number, o: Options): string {
    return this.svg(this.gen.circle(x, y, d, this.opts(o)));
  }
}

const HAN = /[㐀-鿿]/;

/** Font list for a label: Chinese labels lead with the Chinese face where the style says so. */
export function fontFamily(style: MapStyle, s: string): string {
  const zhFirst = HAN.test(s) && style.mixedZhFirst;
  return zhFirst ? `'${style.zh}', '${style.latin}'` : `'${style.latin}', '${style.zh}'`;
}

/** Text with a paper-coloured outline underneath, so it reads over lines. */
export function halo(
  style: MapStyle,
  x: number,
  y: number,
  s: string,
  a: { size: number; fill?: string; weight?: number; anchor?: "start" | "middle" | "end" },
): string {
  const size = a.size * (HAN.test(s) ? style.zhScale : 1);
  const base = {
    x,
    y,
    "font-family": fontFamily(style, s),
    "font-size": size,
    "font-weight": a.weight,
    "text-anchor": a.anchor,
  };
  const t = esc(s);
  const under = attrs({
    ...base,
    fill: style.paper,
    stroke: style.paper,
    "stroke-width": 6,
    "stroke-linejoin": "round",
  });
  return `<text${under}>${t}</text><text${attrs({ ...base, fill: a.fill ?? style.ink })}>${t}</text>`;
}
