// The park page's side panel, like a maps app's place card: how often
// the park was visited and what it holds, its waymarked routes, which
// light up on the map under the pointer, and the trips made there. A
// park with no mapped routes lists the places to walk to instead, with
// how far each is from the visitor centre.
import { useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { day, km, trailKm, type ParkSummary, type Places, type TripEntry } from "../api";
import type { ParkRoute } from "../map/routes";
import { ui } from "../ui";
import { colors } from "../tokens.stylex";

type Trip = Exclude<TripEntry, { error: string }>;

const styles = stylex.create({
  panel: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 320,
    minHeight: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    // Room above each heading, so the figures, the routes and the trips read as three groups.
    gap: 32,
    paddingBlock: 20,
    paddingInline: 12,
    backgroundColor: colors.bar,
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: colors.border,
  },
  stats: { display: "flex", gap: 36, paddingInline: 8 },
  stat: { display: "flex", flexDirection: "column" },
  figure: { fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" },
  unit: { marginLeft: 3, fontSize: 12, color: colors.muted },
  label: { fontSize: 12, color: colors.muted },
  // A heading and its list, a little apart.
  section: { display: "flex", flexDirection: "column", gap: 8 },
  head: { display: "flex", alignItems: "baseline", gap: 6, paddingInline: 8, fontSize: 13, fontWeight: 600 },
  count: { fontSize: 12, fontWeight: 400, color: colors.muted },
  // Rows sit a step in from their heading, so the heading reads as their parent.
  list: { listStyle: "none", margin: 0, paddingBlock: 0, paddingRight: 0, paddingLeft: 12 },
  row: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    height: 32,
    paddingBlock: 0,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 6,
    textAlign: "left",
    color: { default: colors.text, ":hover": colors.accentText },
    backgroundColor: { default: "transparent", ":hover": colors.hover },
  },
  // A trip opens on a click: under the pointer its title turns orange, with no fill behind the row.
  trip: { backgroundColor: "transparent", cursor: "pointer" },
  // A route is not a button: its row stays as it is under the pointer,
  // which turns into a hand (the user's choice) as the route lights up.
  route: { color: colors.text, backgroundColor: "transparent", cursor: "pointer" },
  // A route's number in a thin ring, as the map writes "Trail 8"; a dot without one.
  number: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 22,
    height: 22,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.muted,
    borderRadius: "50%",
    fontSize: 11,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
  },
  // In place of a number, so the ring does not look like one went missing.
  noNumber: { width: 4, height: 4, borderRadius: "50%", backgroundColor: "currentColor" },
  // The route under the pointer: its ring fills with the walk colour, as its line does on the map.
  numberLit: { borderColor: colors.accent, backgroundColor: colors.accent, color: colors.onAccent },
  name: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  // Muted at rest; under the pointer it takes the row's orange.
  quiet: {
    fontSize: 12,
    color: { default: colors.muted, ":hover": "inherit" },
    fontVariantNumeric: "tabular-nums",
  },
  quietRoute: { color: colors.muted },
  // How old the park's data is: the panel's last line, in the page's bottom right corner.
  data: {
    marginTop: "auto",
    paddingInline: 8,
    textAlign: "right",
    fontSize: 12,
    color: colors.muted,
    fontVariantNumeric: "tabular-nums",
  },
});

export function ParkInfo({
  summary,
  osmBase,
  routes,
  places,
  trips,
  onHighlight,
  onTrace,
  onOpenTrip,
}: {
  summary: ParkSummary;
  /** When OpenStreetMap's data for the park was current. */
  osmBase: string;
  routes: ParkRoute[];
  /** The places to walk to, listed in place of the routes when the park has them. */
  places: Places | null;
  /** This park's trips, newest first. */
  trips: Trip[];
  onHighlight: (wayIds: string[] | null) => void;
  /** The way to the place under the pointer, to light up on the map. */
  onTrace: (path: Places["places"][number]["path"] | null) => void;
  onOpenTrip: (t: Trip) => void;
}) {
  // The route or place under the pointer, by its place in the list.
  const [lit, setLit] = useState<number | null>(null);
  // trailKm writes "225 km": the figure, then its unit.
  const [trail, trailUnit] = trailKm(summary.trailMeters).split(" ");
  return (
    <aside aria-label="公园信息" {...stylex.props(styles.panel)}>
      <div {...stylex.props(styles.stats)}>
        <Stat figure={String(trips.length)} unit="次" label="出行" />
        <Stat figure={trail} unit={trailUnit} label="步道总长" />
        <Stat figure={String(summary.lakes)} unit="个" label="湖" />
      </div>
      {places ? (
        <section aria-labelledby="park-places" {...stylex.props(styles.section)}>
          <div {...stylex.props(styles.head)}>
            <span id="park-places">从游客中心出发</span>
            <span {...stylex.props(styles.count)}>{places.places.length} 处</span>
          </div>
          <ul {...stylex.props(styles.list)}>
            {places.places.map((p, i) => (
              // Pointing at a place lights up the way to it on the map; there is nothing to click.
              <li
                key={p.name}
                onMouseEnter={() => {
                  setLit(i);
                  onTrace(p.path);
                }}
                onMouseLeave={() => {
                  setLit(null);
                  onTrace(null);
                }}
                {...stylex.props(styles.row, styles.route)}
              >
                {/* The park gives these places no numbers, so the ring counts them, nearest first. */}
                <span aria-hidden="true" {...stylex.props(styles.number, lit === i && styles.numberLit)}>
                  {i + 1}
                </span>
                <span {...stylex.props(styles.name)}>{p.name}</span>
                <span {...stylex.props(styles.quiet, styles.quietRoute)}>{km(p.meters)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section aria-labelledby="park-routes" {...stylex.props(styles.section)}>
          <div {...stylex.props(styles.head)}>
            <span id="park-routes">徒步路线</span>
            <span {...stylex.props(styles.count)}>{routes.length} 条</span>
          </div>
          {routes.length > 0 && (
            <ul {...stylex.props(styles.list)}>
              {routes.map((r, i) => (
                // Pointing at a route lights it up on the map; there is nothing to click.
                <li
                  key={i}
                  onMouseEnter={() => {
                    setLit(i);
                    onHighlight(r.wayIds);
                  }}
                  onMouseLeave={() => {
                    setLit(null);
                    onHighlight(null);
                  }}
                  {...stylex.props(styles.row, styles.route)}
                >
                  <span aria-hidden="true" {...stylex.props(styles.number, lit === i && styles.numberLit)}>
                    {r.number ?? <span {...stylex.props(styles.noNumber)} />}
                  </span>
                  <span {...stylex.props(styles.name)}>{r.name ?? r.label}</span>
                  <span {...stylex.props(styles.quiet, styles.quietRoute)}>{km(r.meters)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <section aria-labelledby="park-trips" {...stylex.props(styles.section)}>
        <div {...stylex.props(styles.head)}>
          <span id="park-trips">在这里的出行</span>
          <span {...stylex.props(styles.count)}>{trips.length} 次</span>
        </div>
        {trips.length > 0 && (
          <ul {...stylex.props(styles.list)}>
            {trips.map((t) => (
              <li key={t.file}>
                <button type="button" onClick={() => onOpenTrip(t)} {...stylex.props(styles.row, styles.trip)}>
                  <span {...stylex.props(styles.name)}>{t.title || "（没有标题）"}</span>
                  <span {...stylex.props(styles.quiet)}>{t.date}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p {...stylex.props(ui.note, styles.data)}>OSM 数据 {day(osmBase)}</p>
    </aside>
  );
}

function Stat({ figure, unit, label }: { figure: string; unit: string; label: string }) {
  return (
    <div {...stylex.props(styles.stat)}>
      <span>
        <span {...stylex.props(styles.figure)}>{figure}</span>
        <span {...stylex.props(styles.unit)}>{unit}</span>
      </span>
      <span {...stylex.props(styles.label)}>{label}</span>
    </div>
  );
}
