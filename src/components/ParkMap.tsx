import { useEffect, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, day, errorText, type ParkSummary } from "../api";
import type { Parks } from "../hooks/useParks";
import type { Park } from "../map/types";
import { Button, Icon, ui } from "../ui";
import { colors, layout } from "../tokens.stylex";
import { DownloadStatus } from "./DownloadStatus";
import { MapCanvas } from "./MapCanvas";

/** The layout a map page shares: a toolbar, the map, an attribution footer. */
export const mapPage = stylex.create({
  root: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    backgroundColor: colors.window,
    color: colors.text,
  },
  bar: {
    display: "flex",
    alignItems: "center",
    gap: 16,
    minHeight: layout.toolbarHeight,
    paddingLeft: layout.trafficLights,
    paddingRight: 16,
    backgroundColor: colors.bar,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.border,
  },
  title: { display: "flex", flexDirection: "column", minWidth: 0, flexGrow: "1", flexShrink: "1", flexBasis: "auto" },
  name: { fontWeight: 600, fontSize: 15 },
  meta: { fontSize: 12, color: colors.muted },
  center: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  footer: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
    paddingBlock: 6,
    paddingInline: 16,
    fontSize: 12,
    color: colors.muted,
    backgroundColor: colors.bar,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.border,
  },
});

const styles = stylex.create({
  status: { flexGrow: "0", flexShrink: "1", flexBasis: "380px", minWidth: 0 },
});

export function ParkMap({ summary, parks, onBack }: { summary: ParkSummary; parks: Parks; onBack: () => void }) {
  const [park, setPark] = useState<Park | null>(null);
  const [error, setError] = useState<string | null>(null);
  const revision = parks.revisions[summary.id] ?? 0;
  const dl = parks.downloads[summary.osmId];

  // Reload after a fresh download replaced the park file.
  useEffect(() => {
    let live = true;
    api.loadPark(summary.id).then(
      (p) => live && (setPark(p), setError(null)),
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [summary.id, revision]);

  const current = park ?? summary;
  return (
    <div {...stylex.props(mapPage.root)}>
      <header data-tauri-drag-region {...stylex.props(mapPage.bar)}>
        <Button variant="ghost" onClick={onBack}>
          <Icon name="back" />
          出行
        </Button>
        <div data-tauri-drag-region {...stylex.props(mapPage.title)}>
          <span {...stylex.props(mapPage.name)}>{current.name}</span>
          <span {...stylex.props(mapPage.meta)}>
            {current.osmId} · OSM 数据 {day(current.osmBase)}
          </span>
        </div>
        {dl && (
          <div {...stylex.props(styles.status)}>
            <DownloadStatus download={dl} oneLine />
          </div>
        )}
        <Button disabled={!!dl && !dl.error} onClick={() => parks.download(summary.osmId, summary.name)}>
          <Icon name="refresh" />
          重新下载
        </Button>
      </header>
      {park ? (
        <MapCanvas park={park} />
      ) : (
        <div {...stylex.props(mapPage.center)}>
          {error ? (
            <p {...stylex.props(ui.error)}>打不开这个公园：{error}。可以点右上角「重新下载」。</p>
          ) : (
            <p {...stylex.props(ui.note)}>正在打开…</p>
          )}
        </div>
      )}
      <footer {...stylex.props(mapPage.footer)}>
        <span>
          {current.name} · {current.osmId} · OSM 数据 {day(current.osmBase)}
        </span>
        <span>© OpenStreetMap contributors</span>
      </footer>
    </div>
  );
}
