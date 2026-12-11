import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Blob, Face } from "harfbuzzjs";
import { describe, expect, it } from "vitest";
import { FONT_FILES, base64, embedFonts, hbSubset, usedText, type HbSubsetExports } from "./fonts";
import { crayon } from "./styles";
import { halo } from "./svg";

const wasm = createRequire(import.meta.url).resolve("harfbuzzjs/dist/harfbuzz-subset.wasm");

async function loadSubset() {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasm));
  return hbSubset(instance.exports as unknown as HbSubsetExports);
}

const fonts = Object.fromEntries(
  Object.entries(FONT_FILES).map(([family, file]) => [
    family,
    new Uint8Array(readFileSync(new URL(`../assets/fonts/${file}`, import.meta.url))),
  ]),
);

function unicodes(font: Uint8Array): Set<number> {
  return new Set(new Face(new Blob(font.slice().buffer)).collectUnicodes());
}

const page = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100">${body}</svg>`;

describe("base64", () => {
  it("matches Node's encoder at every padding", () => {
    const bytes = Uint8Array.from({ length: 300 }, (_, i) => (i * 37 + 11) % 256);
    for (let n = 0; n <= 7; n++) {
      expect(base64(bytes.subarray(0, n))).toBe(Buffer.from(bytes.subarray(0, n)).toString("base64"));
    }
    expect(base64(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  });
});

describe("usedText", () => {
  it("gives each listed family the text of its element and the elements inside", () => {
    const used = usedText(
      page(
        `<!-- <text font-family="Nope">x</text> -->` +
          `<g font-family="'ZCOOL KuaiLe', 'Patrick Hand'"><text x="1">步行 &amp; <tspan>A&#66;&#x43;</tspan></text></g>` +
          `<rect width="1"/><text font-family="Patrick Hand">z</text><text>outside</text>`,
      ),
    );
    expect([...used.keys()]).toEqual(["ZCOOL KuaiLe", "Patrick Hand"]);
    expect([...used.get("ZCOOL KuaiLe")!].sort().join("")).toBe(" &ABC步行");
    expect([...used.get("Patrick Hand")!].sort().join("")).toBe(" &ABCz步行");
  });
});

describe("embedFonts", () => {
  const svg = page(
    halo(crayon, 10, 40, "Trail 8", { size: 21 }) +
      halo(crayon, 10, 80, "峡谷里看瀑布", { size: 20 }) +
      `<text font-family="'Patrick Hand', 'ZCOOL KuaiLe'">1 km</text>`,
  );

  it("embeds each used font cut down to the characters drawn in it", async () => {
    const out = embedFonts(svg, fonts, await loadSubset());
    const faces = [...out.matchAll(/font-family:"([^"]+)";src:url\(data:font\/ttf;base64,([^)]+)\)/g)];
    expect(faces.map((f) => f[1])).toEqual(["Patrick Hand", "ZCOOL KuaiLe"]);
    const [latin, zh] = faces.map((f) => new Uint8Array(Buffer.from(f[2], "base64")));
    const code = (s: string) => [...s].map((c) => c.codePointAt(0)!);

    const latinHas = unicodes(latin);
    for (const c of code("Trail 8km1")) expect(latinHas.has(c)).toBe(true);
    expect(latinHas.has("z".codePointAt(0)!)).toBe(false);
    const zhHas = unicodes(zh);
    for (const c of code("峡谷里看瀑布")) expect(zhHas.has(c)).toBe(true);
    expect(zhHas.has("山".codePointAt(0)!)).toBe(false);

    expect(latin.length).toBeLessThan(fonts["Patrick Hand"].length / 20);
    expect(zh.length).toBeLessThan(fonts["ZCOOL KuaiLe"].length / 100);
    expect(out.startsWith(`${page("").slice(0, -6)}<defs><style>@font-face`)).toBe(true);
    expect(out.endsWith(svg.slice(svg.indexOf(">") + 1))).toBe(true);
  });

  it("gives the same bytes every time, from a fresh or a used subsetter", async () => {
    const subset = await loadSubset();
    const first = embedFonts(svg, fonts, subset);
    embedFonts(page(halo(crayon, 0, 0, "别的字 Other", { size: 20 })), fonts, subset);
    expect(embedFonts(svg, fonts, subset)).toBe(first);
    expect(embedFonts(svg, fonts, await loadSubset())).toBe(first);
  });

  it("leaves a drawing with no text as it is", async () => {
    const plain = page(`<rect width="10" height="10"/>`);
    expect(embedFonts(plain, fonts, await loadSubset())).toBe(plain);
    expect(() => embedFonts("<g></g>", fonts, () => new Uint8Array())).toThrow();
  });
});
