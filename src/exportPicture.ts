// Turns a trip into what an export saves: the SVG with its fonts inside,
// cut down to the characters it uses, and that SVG drawn at twice its
// size for a PNG or the clipboard. HarfBuzz's subsetter and the fonts
// load on the first export.
import wasmUrl from "harfbuzzjs/dist/harfbuzz-subset.wasm?url";
import { renderExport, type ExportPicture, type ExportTrip } from "./map/export";
import { FONT_FILES, base64, embedFonts, hbSubset, type HbSubsetExports, type Subset } from "./map/fonts";
import type { Park } from "./map/types";

/** PNG and the clipboard get the picture at this many times its size (PRD §6.4). */
export const PNG_SCALE = 2;

const fontUrls = import.meta.glob<string>("./assets/fonts/*.ttf", { query: "?url", import: "default", eager: true });

async function fetchBytes(url: string | undefined): Promise<ArrayBuffer> {
  const res = url ? await fetch(url) : null;
  if (!res?.ok) throw new Error(`读不到导出要用的文件：${url ?? "没有这个文件"}`);
  return res.arrayBuffer();
}

let tools: Promise<{ subset: Subset; fonts: Record<string, Uint8Array> }> | undefined;

function loadTools() {
  if (!tools) {
    tools = (async () => {
      const { instance } = await WebAssembly.instantiate(await fetchBytes(wasmUrl));
      const fonts = await Promise.all(
        Object.entries(FONT_FILES).map(async ([family, file]) => {
          const bytes = await fetchBytes(fontUrls[`./assets/fonts/${file}`]);
          return [family, new Uint8Array(bytes)] as const;
        }),
      );
      return { subset: hbSubset(instance.exports as unknown as HbSubsetExports), fonts: Object.fromEntries(fonts) };
    })();
    // A failed load tries again next time.
    tools.catch(() => (tools = undefined));
  }
  return tools;
}

/** A photo's JPEG as a data URL, to go inside an SVG. */
export function jpegDataUrl(bytes: ArrayBuffer): string {
  return `data:image/jpeg;base64,${base64(new Uint8Array(bytes))}`;
}

/**
 * The trip's export as a whole SVG file, its fonts inside, and its
 * photos from `pictures`: data URLs by file.
 */
export async function exportSvg(
  park: Park,
  trip: ExportTrip,
  pictures: Record<string, string> = {},
): Promise<ExportPicture> {
  const picture = renderExport(park, trip, pictures);
  const { subset, fonts } = await loadTools();
  return { ...picture, svg: embedFonts(picture.svg, fonts, subset) };
}

/** `picture` drawn into a canvas `PNG_SCALE` times its size. */
export async function rasterize(picture: ExportPicture): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([picture.svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = picture.width * PNG_SCALE;
    canvas.height = picture.height * PNG_SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("画不出图片");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function pngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error("生成 PNG 失败"));
      blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject);
    }, "image/png"),
  );
}

/** The canvas's pixels, four bytes each: red, green, blue, alpha. */
export function rgbaPixels(canvas: HTMLCanvasElement): Uint8Array {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("读不出图片");
  return new Uint8Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
}
