// Puts the map fonts inside an exported SVG, cut down to the characters
// its text uses, so the file looks the same on any machine (PRD §6.4).
// HarfBuzz's subsetter does the cutting. It is a wasm module the caller
// loads; this folder only drives it, so the app and Node cut fonts with
// the same code and get the same bytes.

/** The font files in `src/assets/fonts`, by the family name labels use. */
export const FONT_FILES: Record<string, string> = {
  "Patrick Hand": "PatrickHand-Regular.ttf",
  "ZCOOL KuaiLe": "ZCOOLKuaiLe-Regular.ttf",
};

/** Cuts a font down to the glyphs `text` needs. */
export type Subset = (font: Uint8Array, text: string) => Uint8Array;

/** The exports of `harfbuzzjs/dist/harfbuzz-subset.wasm` that subsetting uses. */
export interface HbSubsetExports {
  memory: { buffer: ArrayBuffer };
  _initialize?(): void;
  malloc(size: number): number;
  free(ptr: number): void;
  hb_blob_create(data: number, length: number, mode: number, userData: number, destroy: number): number;
  hb_blob_destroy(blob: number): void;
  hb_blob_get_data(blob: number, lengthOut: number): number;
  hb_blob_get_length(blob: number): number;
  hb_face_create(blob: number, index: number): number;
  hb_face_destroy(face: number): void;
  hb_face_reference_blob(face: number): number;
  hb_set_add(set: number, codepoint: number): void;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_destroy(input: number): void;
  hb_subset_input_set_flags(input: number, flags: number): void;
  hb_subset_input_unicode_set(input: number): number;
  hb_subset_or_fail(face: number, input: number): number;
}

const HB_MEMORY_MODE_READONLY = 1;
/** Hinting only matters on screens that use it; macOS does not, and it doubles Patrick Hand. */
const HB_SUBSET_FLAGS_NO_HINTING = 1;

/** A `Subset` driving a newly instantiated `harfbuzz-subset.wasm`; call it once per instance. */
export function hbSubset(hb: HbSubsetExports): Subset {
  hb._initialize?.();
  return (font, text) => {
    const data = hb.malloc(font.byteLength);
    new Uint8Array(hb.memory.buffer).set(font, data);
    const blob = hb.hb_blob_create(data, font.byteLength, HB_MEMORY_MODE_READONLY, 0, 0);
    const face = hb.hb_face_create(blob, 0);
    hb.hb_blob_destroy(blob);
    const input = hb.hb_subset_input_create_or_fail();
    let cut = 0;
    if (input) {
      hb.hb_subset_input_set_flags(input, HB_SUBSET_FLAGS_NO_HINTING);
      const unicodes = hb.hb_subset_input_unicode_set(input);
      for (const ch of text) hb.hb_set_add(unicodes, ch.codePointAt(0)!);
      cut = hb.hb_subset_or_fail(face, input);
      hb.hb_subset_input_destroy(input);
    }
    let out: Uint8Array | null = null;
    if (cut) {
      const outBlob = hb.hb_face_reference_blob(cut);
      const at = hb.hb_blob_get_data(outBlob, 0);
      // Read the memory afresh: subsetting may have grown it.
      out = new Uint8Array(hb.memory.buffer).slice(at, at + hb.hb_blob_get_length(outBlob));
      hb.hb_blob_destroy(outBlob);
      hb.hb_face_destroy(cut);
    }
    hb.hb_face_destroy(face);
    hb.free(data);
    if (!out?.length) throw new Error("字体裁剪失败");
    return out;
  };
}

const TOKEN = /<!--[\s\S]*?-->|<(\/?)[A-Za-z][\w:.-]*([^>]*?)(\/?)>|([^<]+)/g;

/**
 * The characters each font family draws in `svg`: the text inside every
 * element with a `font-family`, given to each family it lists, since a
 * family lower in the list draws what the ones above it lack.
 */
export function usedText(svg: string): Map<string, Set<string>> {
  const used = new Map<string, Set<string>>();
  const stack: string[][] = [];
  for (const [, close, attrs, selfClosing, text] of svg.matchAll(TOKEN)) {
    if (text !== undefined) {
      for (const family of stack[stack.length - 1] ?? []) {
        const chars = used.get(family) ?? new Set();
        for (const ch of unescape(text)) chars.add(ch);
        used.set(family, chars);
      }
    } else if (attrs === undefined || selfClosing) {
      // A comment, or an element with nothing inside.
    } else if (close) {
      stack.pop();
    } else {
      const family = /\sfont-family="([^"]*)"/.exec(attrs);
      stack.push(family ? families(unescape(family[1])) : (stack[stack.length - 1] ?? []));
    }
  }
  return used;
}

/**
 * `svg`, a whole `<svg>` document, with an `@font-face` for each of
 * `fonts` it uses, holding just the glyphs it uses.
 */
export function embedFonts(svg: string, fonts: Record<string, Uint8Array>, subset: Subset): string {
  const used = usedText(svg);
  const faces = Object.keys(fonts)
    .filter((family) => used.has(family))
    .sort()
    .map((family) => {
      const text = [...used.get(family)!].sort().join("");
      const data = base64(subset(fonts[family], text));
      return `@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${data}) format("truetype")}`;
    });
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error("embedFonts needs a whole <svg> document");
  if (!faces.length) return svg;
  const at = open.index + open[0].length;
  return `${svg.slice(0, at)}<defs><style>${faces.join("")}</style></defs>${svg.slice(at)}`;
}

function families(list: string): string[] {
  return list
    .split(",")
    .map((f) => f.trim().replace(/^(['"])(.*)\1$/, "$2"))
    .filter(Boolean);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function unescape(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name] ?? whole;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return String.fromCodePoint(code);
  });
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Written out here, not `btoa` or `Buffer`, so the app and Node run the same code. */
export function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const left = bytes.length - i;
    const n = (bytes[i] << 16) | ((left > 1 ? bytes[i + 1] : 0) << 8) | (left > 2 ? bytes[i + 2] : 0);
    s += B64[n >> 18] + B64[(n >> 12) & 63] + (left > 1 ? B64[(n >> 6) & 63] : "=") + (left > 2 ? B64[n & 63] : "=");
  }
  return s;
}
