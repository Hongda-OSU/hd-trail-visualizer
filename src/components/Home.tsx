// The home page: a sidebar that picks 概览 (trips and parks together),
// 出行 or 公园 for the pane on its right and lists the trips opened last. Each pane has its own toolbar
// and scrolls on its own; the window does not.
import { useState, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { day, km, shortPark, type ParkSummary, type TripEntry } from "../api";
import type { Parks } from "../hooks/useParks";
import { useRecent } from "../hooks/useRecent";
import { useTrips } from "../hooks/useTrips";
import { Button, Icon, table, ui, type IconName } from "../ui";
import { colors, layout, shadows } from "../tokens.stylex";
import { NewTrip } from "./NewTrip";
import { ParkSearchForm, ParkSearchResults, useParkSearch } from "./ParkSearch";
import { ParkTable } from "./ParkTable";
import { TripTable } from "./TripTable";

export type Section = "all" | "trips" | "parks";
type Trip = Exclude<TripEntry, { error: string }>;

const styles = stylex.create({
  root: {
    height: "100%",
    display: "flex",
    backgroundColor: colors.window,
    color: colors.text,
    overflow: "hidden",
  },
  nav: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: layout.navWidth,
    display: "flex",
    flexDirection: "column",
    gap: 2,
    paddingTop: 0,
    paddingBottom: 16,
    paddingInline: 10,
    overflowY: "auto",
    backgroundColor: colors.bar,
    borderRightWidth: 1,
    borderRightStyle: "solid",
    borderRightColor: colors.border,
  },
  // The window's title bar is hidden; this strip clears the traffic
  // lights and lets the window be dragged.
  titleBar: { height: layout.toolbarHeight, flexShrink: 0 },
  appName: { paddingInline: 10, paddingBottom: 20, fontWeight: 700, fontSize: 15 },
  // 最近打开: a heading that folds its trips away, like Finder's sidebar.
  navHead: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginTop: 28,
    marginBottom: 4,
    paddingBlock: 2,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 6,
    textAlign: "left",
    fontSize: 11,
    fontWeight: 600,
    color: { default: colors.muted, ":hover": colors.text },
    backgroundColor: "transparent",
    cursor: "pointer",
  },
  chevron: { display: "flex", transitionProperty: "transform", transitionDuration: "0.15s" },
  folded: { transform: "rotate(-90deg)" },
  navItem: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minHeight: 32,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: 8,
    textAlign: "left",
    color: colors.text,
    backgroundColor: { default: "transparent", ":hover": colors.hover },
    cursor: "pointer",
  },
  navOn: { fontWeight: 600, backgroundColor: { default: colors.surface2, ":hover": colors.surface2 } },
  // Lifted half a pixel to sit level with the icon, as in Button.
  navLabel: { position: "relative", top: -0.5 },
  navCount: { marginLeft: "auto", fontSize: 12, fontWeight: 400, color: colors.muted },
  // A recent trip: an icon, then its title over its date and park.
  recent: { gap: 14, paddingBlock: 6 },
  recentIcon: { flexShrink: 0, display: "flex", color: colors.muted },
  recentText: { display: "flex", flexDirection: "column", gap: 3, minWidth: 0 },
  oneLine: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  recentDate: { fontSize: 11, color: colors.muted },
  pane: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, display: "flex", flexDirection: "column" },
  bar: {
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    gap: 12,
    minHeight: layout.toolbarHeight,
    paddingLeft: 24,
    paddingRight: 16,
    borderBottomWidth: 1,
    borderBottomStyle: "solid",
    borderBottomColor: colors.border,
  },
  heading: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto",
    minWidth: 0,
    display: "flex",
    alignItems: "baseline",
    gap: 10,
  },
  // The toolbar's title: the page's name alone.
  h1: { margin: 0, fontSize: 15, fontWeight: 700, whiteSpace: "nowrap" },
  body: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 20,
    paddingBlock: 20,
    paddingInline: 24,
  },
  bodyAll: { gap: 28 },
  section: { display: "flex", flexDirection: "column", gap: 12 },
  sectionHead: { display: "flex", alignItems: "center", gap: 12, minHeight: 32 },
  h2: { margin: 0, fontSize: 15, fontWeight: 700, whiteSpace: "nowrap" },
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
  // 概览's newest trips: one row of cards.
  trips: {
    display: "grid",
    // As many columns as OVERVIEW_TRIPS.
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: 12,
  },
  trip: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    paddingBlock: 12,
    paddingInline: 14,
    minWidth: 0,
    textAlign: "left",
    color: colors.text,
    cursor: "pointer",
    boxShadow: shadows.raised,
    borderColor: { default: colors.border, ":hover": colors.accentText },
  },
  tripTitle: { fontWeight: 600, fontSize: 15, lineHeight: "21px", overflowWrap: "anywhere" },
  tripTitleBesideLatest: { paddingRight: 56 },
  // The newest trip gets an orange dot and a grey 上一次 beside the title's
  // first line: a status, not a badge or a button.
  latest: {
    position: "absolute",
    top: 12,
    right: 12,
    height: 21,
    display: "flex",
    alignItems: "center",
    gap: 5,
    fontSize: 11,
    color: colors.muted,
  },
  latestDot: { width: 6, height: 6, borderRadius: "50%", backgroundColor: colors.accentText },
  tripSummary: { fontSize: 12, fontWeight: 600, color: colors.accentText },
  badTrip: { display: "flex", flexDirection: "column", gap: 4, paddingBlock: 12, paddingInline: 14, minWidth: 0 },
  file: { fontSize: 12, color: colors.muted, overflowWrap: "anywhere" },
  // The downloaded parks, under a heading of their own while search results sit above them.
  owned: { display: "flex", flexDirection: "column", gap: 8 },
  ownedLabel: { paddingInline: 8, fontSize: 12, fontWeight: 600, color: colors.muted },
  // 全部 beside a section's heading: goes to the page that lists them all.
  more: {
    display: "inline-flex",
    alignItems: "center",
    gap: 2,
    padding: 0,
    borderWidth: 0,
    fontSize: 13,
    backgroundColor: "transparent",
    color: { default: colors.muted, ":hover": colors.accentText },
    cursor: "pointer",
  },
  moreChevron: { display: "flex", transform: "rotate(-90deg)" },
  // A column heading of 概览's park table, which does not sort.
  colHead: { fontSize: 12, fontWeight: 600, color: colors.muted },
});

/** How many of the newest trips and of the parks visited last 概览 shows. */
const OVERVIEW_TRIPS = 3;
const OVERVIEW_PARKS = 6;

/** Where the home page remembers that 最近打开 is folded. */
const RECENT_FOLDED = "recentFolded";

function NavItem({
  icon,
  label,
  count,
  on,
  onClick,
}: {
  icon: IconName;
  label: string;
  count?: number;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={on ? "page" : undefined}
      onClick={onClick}
      {...stylex.props(styles.navItem, on && styles.navOn)}
    >
      <Icon name={icon} />
      <span {...stylex.props(styles.navLabel)}>{label}</span>
      {count !== undefined && <span {...stylex.props(styles.navLabel, styles.navCount)}>{count}</span>}
    </button>
  );
}

function TripCard({ entry, latest, onOpen }: { entry: TripEntry; latest: boolean; onOpen: (t: Trip) => void }) {
  if ("error" in entry) {
    return (
      <div {...stylex.props(ui.card, styles.badTrip)}>
        <span {...stylex.props(styles.file)}>{entry.file}</span>
        <p {...stylex.props(ui.error)}>打不开：{entry.error}</p>
      </div>
    );
  }
  return (
    <button type="button" onClick={() => onOpen(entry)} {...stylex.props(ui.card, styles.trip)}>
      <span {...stylex.props(styles.tripTitle, latest && styles.tripTitleBesideLatest)}>
        {entry.title || "（没有标题）"}
      </span>
      <span {...stylex.props(ui.note)}>
        {entry.date} · {entry.parkName}
      </span>
      <span {...stylex.props(styles.tripSummary)}>
        {entry.steps === 0 ? "还没有路线" : `${entry.steps} 段 · 步行 ${km(entry.walkMeters)}`}
      </span>
      {entry.parkMissing && <span {...stylex.props(ui.error)}>公园文件不在，打开后可以重新下载</span>}
      {latest && (
        <span {...stylex.props(styles.latest)}>
          <span {...stylex.props(styles.latestDot)} />
          上一次
        </span>
      )}
    </button>
  );
}

export function Home({
  parks,
  section,
  onSection,
  onOpenPark,
  onOpenTrip,
}: {
  parks: Parks;
  /** Kept by App, so coming back from a park or a trip shows the same pane. */
  section: Section;
  onSection: (s: Section) => void;
  onOpenPark: (p: ParkSummary) => void;
  onOpenTrip: (file: string) => void;
}) {
  const { trips, listError } = useTrips();
  const recent = useRecent();
  const search = useParkSearch();
  const [creating, setCreating] = useState(false);
  const good = trips.filter((t): t is Trip => !("error" in t));
  const latest = good[0]?.id;
  const recentTrips = recent.ids.flatMap((id) => good.filter((t) => t.id === id));
  const [recentOpen, setRecentOpen] = useState(() => localStorage.getItem(RECENT_FOLDED) !== "true");
  const toggleRecent = () => {
    localStorage.setItem(RECENT_FOLDED, String(recentOpen));
    setRecentOpen(!recentOpen);
  };
  const noParks = parks.parks.length === 0;

  const open = (t: Trip) => {
    recent.add(t.id);
    onOpenTrip(t.file);
  };

  const newTrip = (
    <Button
      variant="ghost"
      disabled={noParks}
      title={noParks ? "先在「公园」里下载一个公园" : undefined}
      onClick={() => setCreating(true)}
    >
      <Icon name="plus" />
      新建出行
    </Button>
  );
  // 概览 shows the newest trips as cards and the parks visited last in a
  // short table, each with a link to the page that lists them all; 出行
  // and 公园 show them all as sortable tables with more columns.
  const tripList = (table: boolean) => (
    <>
      {listError && <p {...stylex.props(ui.error)}>读不到出行列表：{listError}</p>}
      {trips.length === 0 ? (
        <div {...stylex.props(styles.empty)}>
          {noParks ? "还没有出行。先在「公园」里下载一个公园。" : "还没有出行。点「新建出行」开始。"}
        </div>
      ) : table ? (
        <TripTable trips={trips} onOpen={open} />
      ) : (
        <div {...stylex.props(styles.trips)}>
          {trips.slice(0, OVERVIEW_TRIPS).map((t) => (
            <TripCard key={t.file} entry={t} latest={!("error" in t) && t.id === latest} onOpen={open} />
          ))}
        </div>
      )}
    </>
  );
  const visits = new Map<string, number>();
  for (const t of good) visits.set(t.parkId, (visits.get(t.parkId) ?? 0) + 1);
  const parkList = (
    <>
      <ParkSearchResults search={search} parks={parks} />
      <div {...stylex.props(styles.owned)}>
        {(search.results || search.error) && (
          <span {...stylex.props(styles.ownedLabel)}>已下载 · {parks.parks.length} 个</span>
        )}
        {parks.listError && <p {...stylex.props(ui.error)}>读不到公园列表：{parks.listError}</p>}
        {noParks ? (
          <div {...stylex.props(styles.empty)}>还没有下载公园。用上面的搜索找一个。</div>
        ) : (
          <ParkTable parks={parks} visits={visits} onOpen={onOpenPark} />
        )}
      </div>
    </>
  );
  // The parks visited last, then those never visited, by name.
  const lastVisit = new Map<string, string>();
  for (const t of good) if (t.date > (lastVisit.get(t.parkId) ?? "")) lastVisit.set(t.parkId, t.date);
  const parksVisitedLast = [...parks.parks]
    .sort(
      (a, b) => (lastVisit.get(b.id) ?? "").localeCompare(lastVisit.get(a.id) ?? "") || a.name.localeCompare(b.name),
    )
    .slice(0, OVERVIEW_PARKS);
  const overviewParks = noParks ? (
    <div {...stylex.props(styles.empty)}>还没有下载公园。到「公园」里搜索一个。</div>
  ) : (
    <div {...stylex.props(table.frame)}>
      <table aria-label="最近去过的公园" {...stylex.props(table.table)}>
        <thead>
          <tr>
            <th {...stylex.props(table.th, styles.colHead)}>公园</th>
            <th {...stylex.props(table.th, table.num, styles.colHead)}>出行</th>
            <th {...stylex.props(table.th, styles.colHead)}>OSM 数据</th>
          </tr>
        </thead>
        <tbody>
          {parksVisitedLast.map((p) => {
            const n = visits.get(p.id) ?? 0;
            return (
              <tr key={p.id} onClick={() => onOpenPark(p)} {...stylex.props(table.row)}>
                <td {...stylex.props(table.td, table.wide)}>
                  <button type="button" title={p.name} {...stylex.props(table.name)}>
                    {p.name}
                  </button>
                </td>
                <td {...stylex.props(table.td, table.num, !n && table.muted)}>{n ? `${n} 次` : "—"}</td>
                <td {...stylex.props(table.td, table.muted)}>{day(p.osmBase)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
  const more = (label: string, to: Section) => (
    <button type="button" onClick={() => onSection(to)} {...stylex.props(styles.more)}>
      {label}
      <span {...stylex.props(styles.moreChevron)}>
        <Icon name="chevron" size={12} />
      </span>
    </button>
  );
  const toolbar = (title: string, right: ReactNode) => (
    <header data-tauri-drag-region {...stylex.props(styles.bar)}>
      <div {...stylex.props(styles.heading)}>
        <h1 {...stylex.props(styles.h1)}>{title}</h1>
      </div>
      {right}
    </header>
  );

  return (
    <div {...stylex.props(styles.root)}>
      <nav aria-label="分区" {...stylex.props(styles.nav)}>
        <div data-tauri-drag-region {...stylex.props(styles.titleBar)} />
        <div {...stylex.props(styles.appName)}>hd-trail-visualizer</div>
        <NavItem icon="overview" label="概览" on={section === "all"} onClick={() => onSection("all")} />
        <NavItem
          icon="trips"
          label="出行"
          count={good.length}
          on={section === "trips"}
          onClick={() => onSection("trips")}
        />
        <NavItem
          icon="parks"
          label="公园"
          count={parks.parks.length}
          on={section === "parks"}
          onClick={() => onSection("parks")}
        />
        {recentTrips.length > 0 && (
          <>
            <button type="button" aria-expanded={recentOpen} onClick={toggleRecent} {...stylex.props(styles.navHead)}>
              <span {...stylex.props(styles.chevron, !recentOpen && styles.folded)}>
                <Icon name="chevron" size={12} />
              </span>
              最近打开
            </button>
            {recentOpen &&
              recentTrips.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.title}
                  onClick={() => open(t)}
                  {...stylex.props(styles.navItem, styles.recent)}
                >
                  <span {...stylex.props(styles.recentIcon)}>
                    <Icon name="trips" />
                  </span>
                  <span {...stylex.props(styles.recentText)}>
                    <span {...stylex.props(styles.oneLine)}>{t.title || "（没有标题）"}</span>
                    <span {...stylex.props(styles.recentDate, styles.oneLine)}>
                      {t.date} · {shortPark(t.parkName)}
                    </span>
                  </span>
                </button>
              ))}
          </>
        )}
      </nav>

      <main {...stylex.props(styles.pane)}>
        {section === "all" && (
          <>
            {toolbar("概览", newTrip)}
            <div {...stylex.props(styles.body, styles.bodyAll)}>
              <section aria-labelledby="home-trips" {...stylex.props(styles.section)}>
                <div {...stylex.props(styles.sectionHead)}>
                  <div {...stylex.props(styles.heading)}>
                    <h2 id="home-trips" {...stylex.props(styles.h2)}>
                      最近出行
                    </h2>
                  </div>
                  {good.length > 0 && more(`全部 ${good.length} 次`, "trips")}
                </div>
                {tripList(false)}
              </section>
              <section aria-labelledby="home-parks" {...stylex.props(styles.section)}>
                <div {...stylex.props(styles.sectionHead)}>
                  <div {...stylex.props(styles.heading)}>
                    <h2 id="home-parks" {...stylex.props(styles.h2)}>
                      公园
                    </h2>
                  </div>
                  {!noParks && more(`全部 ${parks.parks.length} 个`, "parks")}
                </div>
                {overviewParks}
              </section>
            </div>
          </>
        )}
        {section === "trips" && (
          <>
            {toolbar("出行", newTrip)}
            <div {...stylex.props(styles.body)}>{tripList(true)}</div>
          </>
        )}
        {section === "parks" && (
          <>
            {toolbar("公园", <ParkSearchForm search={search} />)}
            <div {...stylex.props(styles.body)}>{parkList}</div>
          </>
        )}
      </main>
      {creating && (
        <NewTrip
          parks={parks.parks}
          trips={trips}
          onCreated={(created) => {
            recent.add(created.trip.id);
            onOpenTrip(created.file);
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}
