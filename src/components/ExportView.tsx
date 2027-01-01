// The export page (PRD §6.4): the picture as it will be saved, and
// buttons to copy it for WeChat, save it as PNG or SVG, or copy the
// trip and its park into a folder for the travel site.
import { useEffect, useMemo, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, errorText } from "../api";
import { PNG_SCALE, exportSvg, jpegDataUrl, pngBytes, rasterize, rgbaPixels } from "../exportPicture";
import type { ExportPicture } from "../map/export";
import type { Park, Trip } from "../map/types";
import { colors, shadows } from "../tokens.stylex";
import { Button, Icon, ui } from "../ui";
import { mapPage } from "./ParkMap";

const styles = stylex.create({
  body: { flexGrow: "1", flexShrink: "1", flexBasis: "auto", minHeight: 0, display: "flex" },
  stage: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
  },
  preview: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "100%",
    objectFit: "contain",
    borderRadius: 4,
    boxShadow: shadows.lifted,
  },
  side: {
    flexGrow: "0",
    flexShrink: "0",
    flexBasis: "300px",
    display: "flex",
    flexDirection: "column",
    gap: 10,
    padding: 16,
    backgroundColor: colors.bar,
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: colors.border,
  },
  row: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 },
  status: { wordBreak: "break-all" },
  site: {
    marginTop: "auto",
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 6,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.border,
  },
});

type Action = "copy" | "png" | "svg" | "trip";

const BUSY: Record<Action, string> = {
  copy: "正在复制…",
  png: "正在导出 PNG…",
  svg: "正在导出 SVG…",
  trip: "正在导出 trip.json…",
};

export function ExportView({
  file,
  park,
  trip,
  saveError,
  onBack,
}: {
  /** The trip's file name, without `.json`. */
  file: string;
  park: Park;
  /** The trip as saved. */
  trip: Trip;
  /** Why the trip's last changes did not save, if they did not. */
  saveError: string | null;
  onBack: () => void;
}) {
  const [picture, setPicture] = useState<ExportPicture | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // How many of the trip's photos could not be read, and so are not in the picture.
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let live = true;
    const draw = async () => {
      const photos = trip.photos ?? [];
      const read = await Promise.allSettled(photos.map((p) => api.photoPicture(trip.id, p.file)));
      const pictures: Record<string, string> = {};
      read.forEach((r, i) => {
        if (r.status === "fulfilled") pictures[photos[i].file] = jpegDataUrl(r.value);
      });
      // A photo whose picture is gone is left out, not stuck on blank.
      const shown = photos.filter((p) => p.file in pictures);
      const picture = await exportSvg(park, { ...trip, photos: shown }, pictures);
      return { picture, unread: photos.length - shown.length };
    };
    draw().then(
      (drawn) => {
        if (!live) return;
        setPicture(drawn.picture);
        setUnread(drawn.unread);
      },
      (e) => live && setError(`画不出导出的图：${errorText(e)}`),
    );
    return () => {
      live = false;
    };
  }, [park, trip]);

  const preview = useMemo(
    () => picture && URL.createObjectURL(new Blob([picture.svg], { type: "image/svg+xml" })),
    [picture],
  );
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const run = (action: Action, f: (p: ExportPicture) => Promise<string | null>) => async () => {
    if (!picture) return;
    setBusy(action);
    setDone(null);
    setError(null);
    try {
      setDone(await f(picture));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const style = trip.style ?? "crayon";
  const savedTo = (path: string | null) => path && `已导出到 ${path}`;
  const copy = run("copy", async (p) => {
    const canvas = await rasterize(p);
    await api.copyPicture(rgbaPixels(canvas), canvas.width, canvas.height);
    return "已复制，可以直接粘贴到微信。";
  });
  const png = run("png", async (p) =>
    savedTo(await api.exportPicture(file, style, "png", await pngBytes(await rasterize(p)))),
  );
  const svg = run("svg", async (p) =>
    savedTo(await api.exportPicture(file, style, "svg", new TextEncoder().encode(p.svg))),
  );
  const tripJson = run("trip", async () => savedTo(await api.exportTrip(file)));

  const idle = !picture || !!busy;
  return (
    <div {...stylex.props(mapPage.root)}>
      <header data-tauri-drag-region {...stylex.props(mapPage.bar)}>
        <Button variant="ghost" onClick={onBack}>
          <Icon name="back" />
          编辑
        </Button>
        <div data-tauri-drag-region {...stylex.props(mapPage.title)}>
          <span {...stylex.props(mapPage.name)}>导出 · {trip.title || "（没有标题）"}</span>
          <span {...stylex.props(mapPage.meta)}>
            {trip.date} · {trip.parkName}
          </span>
        </div>
      </header>
      <div {...stylex.props(styles.body)}>
        <main {...stylex.props(styles.stage)}>
          {preview ? (
            <img src={preview} alt={`导出预览：${trip.title}`} {...stylex.props(styles.preview)} />
          ) : (
            !error && <p {...stylex.props(ui.note)}>正在画导出的图…</p>
          )}
        </main>
        <aside aria-label="导出" {...stylex.props(styles.side)}>
          <Button variant="accent" disabled={idle} onClick={copy}>
            <Icon name="copy" />
            复制图片
          </Button>
          <div {...stylex.props(styles.row)}>
            <Button disabled={idle} onClick={png}>
              导出 PNG…
            </Button>
            <Button disabled={idle} onClick={svg}>
              导出 SVG…
            </Button>
          </div>
          {picture && (
            <p {...stylex.props(ui.note)}>
              PNG {picture.width * PNG_SCALE}×{picture.height * PNG_SCALE} 像素（{PNG_SCALE}{" "}
              倍）；复制后可以直接粘贴到微信。
            </p>
          )}
          {unread > 0 && <p {...stylex.props(ui.error)}>有 {unread} 张照片读不到，没有画进图里。</p>}
          {busy && <p {...stylex.props(ui.note)}>{BUSY[busy]}</p>}
          {done && <p {...stylex.props(ui.note, styles.status)}>{done}</p>}
          {error && <p {...stylex.props(ui.error, styles.status)}>{error}</p>}
          <div {...stylex.props(styles.site)}>
            <Button variant="ghost" disabled={!!busy || !!saveError} onClick={tripJson}>
              <Icon name="share" />
              导出 trip.json 和公园文件…
            </Button>
            <p {...stylex.props(ui.note)}>
              {saveError
                ? `最近的改动没能保存（${saveError}），回到编辑页存上以后再导出。`
                : "给旅行攻略站用：在选的文件夹里写进 trips/ 和 parks/ 两个文件夹，有照片时还有 photos/。"}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
