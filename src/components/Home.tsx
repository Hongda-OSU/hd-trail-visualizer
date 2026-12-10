import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { day, km, type ParkSummary, type TripEntry } from "../api";
import type { Parks } from "../hooks/useParks";
import { useTrips } from "../hooks/useTrips";
import { Button, Icon, ui } from "../ui";
import { colors, layout } from "../tokens.stylex";
import { DownloadStatus } from "./DownloadStatus";
import { NewTrip } from "./NewTrip";
import { ParkSearch } from "./ParkSearch";

const styles = stylex.create({
  root: {
    height: "100%",
    display: "flex",
    flexWrap: "wrap",
    backgroundColor: colors.window,
    color: colors.text,
    overflow: "auto",
  },
  nav: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: layout.navWidth,
    maxWidth: 240,
    display: "flex",
    flexDirection: "column",
    gap: 4,
    paddingTop: 0,
    paddingBottom: 20,
    paddingInline: 12,
    backgroundColor: colors.surface2,
    borderRightWidth: 1,
    borderRightStyle: "solid",
    borderRightColor: colors.border,
  },
  // The window's title bar is hidden; this strip clears the traffic
  // lights and lets the window be dragged.
  titleBar: { height: layout.toolbarHeight, flexShrink: 0 },
  appName: { paddingInline: 10, paddingBottom: 14, fontWeight: 700, fontSize: 15 },
  navLink: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 8,
    color: colors.text,
    textDecoration: "none",
    backgroundColor: { default: "transparent", ":hover": colors.hover },
  },
  count: { marginLeft: "auto", color: colors.muted },
  main: {
    flexGrow: "999",
    flexShrink: "1",
    flexBasis: "560px",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 32,
    paddingTop: 0,
    paddingBottom: 40,
    paddingInline: 32,
  },
  section: { display: "flex", flexDirection: "column", gap: 14 },
  sectionHead: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  h1: { margin: 0, fontSize: 24, fontWeight: 700 },
  h2: { margin: 0, fontSize: 20, fontWeight: 700 },
  empty: {
    paddingBlock: 28,
    paddingInline: 20,
    textAlign: "center",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
    borderRadius: 12,
    color: colors.muted,
  },
  trips: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
    gap: 16,
  },
  trip: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    paddingBlock: 12,
    paddingInline: 14,
    minWidth: 0,
    textAlign: "left",
    color: colors.text,
    cursor: "pointer",
    borderColor: { default: colors.border, ":hover": colors.accentText },
  },
  tripTitle: { fontWeight: 600, fontSize: 15, overflowWrap: "anywhere" },
  tripSummary: { fontSize: 12, fontWeight: 600, color: colors.accentText },
  badTrip: { display: "flex", flexDirection: "column", gap: 4, paddingBlock: 12, paddingInline: 14, minWidth: 0 },
  file: { fontSize: 12, color: colors.muted, overflowWrap: "anywhere" },
  columns: { display: "flex", flexWrap: "wrap", gap: 20, alignItems: "flex-start" },
  downloaded: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "320px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    minWidth: 0,
  },
  label: { fontSize: 12, fontWeight: 600, color: colors.muted },
  park: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    padding: 14,
  },
  parkInfo: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "180px",
    display: "flex",
    flexDirection: "column",
    gap: 3,
    minWidth: 0,
    padding: 0,
    borderWidth: 0,
    textAlign: "left",
    backgroundColor: "transparent",
    cursor: "pointer",
  },
  parkName: { fontWeight: 600, color: { default: colors.text, ":hover": colors.accentText } },
  status: { flexBasis: "100%" },
});

function TripCard({ entry, onOpen }: { entry: TripEntry; onOpen: (file: string) => void }) {
  if ("error" in entry) {
    return (
      <div {...stylex.props(ui.card, styles.badTrip)}>
        <span {...stylex.props(styles.file)}>{entry.file}</span>
        <p {...stylex.props(ui.error)}>打不开：{entry.error}</p>
      </div>
    );
  }
  return (
    <button onClick={() => onOpen(entry.file)} {...stylex.props(ui.card, styles.trip)}>
      <span {...stylex.props(styles.tripTitle)}>{entry.title || "（没有标题）"}</span>
      <span {...stylex.props(ui.note)}>
        {entry.date} · {entry.parkName}
      </span>
      <span {...stylex.props(styles.tripSummary)}>
        {entry.steps === 0 ? "还没有路线" : `${entry.steps} 段 · 步行 ${km(entry.walkMeters)}`}
      </span>
      {entry.parkMissing && <span {...stylex.props(ui.error)}>公园文件不在，打开后可以重新下载</span>}
    </button>
  );
}

export function Home({
  parks,
  onOpenPark,
  onOpenTrip,
}: {
  parks: Parks;
  onOpenPark: (p: ParkSummary) => void;
  onOpenTrip: (file: string) => void;
}) {
  const { trips, listError } = useTrips();
  const [creating, setCreating] = useState(false);
  const tripCount = trips.filter((t) => !("error" in t)).length;
  const noParks = parks.parks.length === 0;

  return (
    <div {...stylex.props(styles.root)}>
      <nav aria-label="分区" {...stylex.props(styles.nav)}>
        <div data-tauri-drag-region {...stylex.props(styles.titleBar)} />
        <div {...stylex.props(styles.appName)}>hd-trail-visualizer</div>
        <a href="#trips" {...stylex.props(styles.navLink)}>
          <Icon name="trips" />
          出行
          <span {...stylex.props(styles.count)}>{tripCount}</span>
        </a>
        <a href="#parks" {...stylex.props(styles.navLink)}>
          <Icon name="parks" />
          公园
          <span {...stylex.props(styles.count)}>{parks.parks.length}</span>
        </a>
      </nav>

      <main {...stylex.props(styles.main)}>
        <div data-tauri-drag-region {...stylex.props(styles.titleBar)} />
        <section id="trips" {...stylex.props(styles.section)}>
          <div {...stylex.props(styles.sectionHead)}>
            <h1 {...stylex.props(styles.h1)}>出行</h1>
            <Button
              variant="primary"
              disabled={noParks}
              title={noParks ? "先在下面下载一个公园" : undefined}
              onClick={() => setCreating(true)}
            >
              <Icon name="plus" />
              新建出行
            </Button>
          </div>
          {listError && <p {...stylex.props(ui.error)}>读不到出行列表：{listError}</p>}
          {trips.length === 0 ? (
            <div {...stylex.props(styles.empty)}>
              {noParks ? "还没有出行。先在下面下载一个公园。" : "还没有出行。点「新建出行」开始。"}
            </div>
          ) : (
            <div {...stylex.props(styles.trips)}>
              {trips.map((t) => (
                <TripCard key={t.file} entry={t} onOpen={onOpenTrip} />
              ))}
            </div>
          )}
        </section>

        <section id="parks" {...stylex.props(styles.section)}>
          <h2 {...stylex.props(styles.h2)}>公园</h2>
          {parks.listError && <p {...stylex.props(ui.error)}>读不到公园列表：{parks.listError}</p>}
          <div {...stylex.props(styles.columns)}>
            <div {...stylex.props(styles.downloaded)}>
              <span {...stylex.props(styles.label)}>已下载</span>
              {parks.parks.length === 0 && <p {...stylex.props(ui.note)}>还没有下载公园。</p>}
              {parks.parks.map((p) => {
                const dl = parks.downloads[p.osmId];
                return (
                  <div key={p.id} {...stylex.props(ui.card, styles.park)}>
                    <button onClick={() => onOpenPark(p)} {...stylex.props(styles.parkInfo)}>
                      <span {...stylex.props(styles.parkName)}>{p.name}</span>
                      <span {...stylex.props(ui.note)}>
                        {p.osmId} · OSM 数据 {day(p.osmBase)}
                      </span>
                    </button>
                    <Button disabled={!!dl && !dl.error} onClick={() => parks.download(p.osmId, p.name)}>
                      <Icon name="refresh" />
                      重新下载
                    </Button>
                    {dl && (
                      <div {...stylex.props(styles.status)}>
                        <DownloadStatus download={dl} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <ParkSearch parks={parks} />
          </div>
        </section>
      </main>
      {creating && <NewTrip parks={parks.parks} onCreated={onOpenTrip} onClose={() => setCreating(false)} />}
    </div>
  );
}
