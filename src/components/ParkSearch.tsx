// Searching OpenStreetMap for a park to download. The search field sits
// beside the 公园 heading and its results above the downloaded parks, so
// the state lives in a hook the page holds.
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, errorText, type Candidate } from "../api";
import type { Parks } from "../hooks/useParks";
import { Button, Icon, ui } from "../ui";
import { colors } from "../tokens.stylex";
import { DownloadStatus } from "./DownloadStatus";

const styles = stylex.create({
  // A macOS search field: no button, Return searches. The glass sits
  // inside on the left; once there is text, a round clear button sits
  // inside on the right.
  form: { position: "relative", display: "flex", flexGrow: "0", flexShrink: "1", flexBasis: "280px", minWidth: 0 },
  hidden: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
  },
  field: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: "auto",
    minWidth: 0,
    height: 30,
    paddingLeft: 30,
    paddingRight: 30,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: colors.border, ":focus": colors.accentText },
    borderRadius: 8,
    backgroundColor: colors.surface,
    outline: "none",
    boxShadow: {
      default: null,
      ":focus": `0 0 0 3px color-mix(in srgb, ${colors.accentText} 25%, transparent)`,
    },
  },
  glass: {
    position: "absolute",
    left: 10,
    top: "50%",
    transform: "translateY(-50%)",
    display: "flex",
    color: colors.muted,
    pointerEvents: "none",
  },
  // Takes the glass's place while a search runs.
  spinner: {
    position: "absolute",
    left: 10,
    top: "50%",
    width: 14,
    height: 14,
    marginTop: -7,
    boxSizing: "border-box",
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: colors.surface2,
    borderTopColor: colors.muted,
    borderRadius: "50%",
    animationName: stylex.keyframes({ to: { transform: "rotate(360deg)" } }),
    animationDuration: "0.8s",
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
    pointerEvents: "none",
  },
  clear: {
    position: "absolute",
    right: 7,
    top: "50%",
    transform: "translateY(-50%)",
    display: "flex",
    padding: 0,
    borderWidth: 0,
    borderRadius: "50%",
    backgroundColor: "transparent",
    color: { default: colors.muted, ":hover": colors.text },
    cursor: "pointer",
  },
  clearCross: { stroke: colors.surface },
  // Some room below, so the results stand apart from the downloaded parks.
  results: { display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 },
  // Set in a little from the box's edge, about halfway to the names in its rows.
  label: { paddingInline: 8, fontSize: 12, fontWeight: 600, color: colors.muted },
  // Parks not downloaded yet: a dashed outline and no fill, unlike the
  // solid card of the parks that are.
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
    borderRadius: 12,
  },
  none: {
    margin: 0,
    paddingBlock: 18,
    paddingInline: 16,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.border,
    borderRadius: 12,
    textAlign: "center",
    color: colors.muted,
    lineHeight: 1.6,
  },
  noneWhy: { display: "block", fontSize: 12 },
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    paddingBlock: 10,
    paddingInline: 14,
    borderBottomWidth: { default: 1, ":last-child": 0 },
    borderBottomStyle: "solid",
    borderBottomColor: colors.surface2,
  },
  info: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "180px",
    display: "flex",
    flexDirection: "column",
    gap: 2,
    minWidth: 0,
  },
  name: { fontWeight: 600 },
  status: { flexBasis: "100%" },
});

const KIND: Record<string, string> = {
  "boundary=protected_area": "保护区",
  "leisure=nature_reserve": "自然保护区",
  "leisure=park": "公园",
};

export function useParkSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counts searches, so one that answers after the field was cleared is dropped.
  const latest = useRef(0);

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!query.trim() || searching) return;
    const id = ++latest.current;
    setSearching(true);
    setError(null);
    try {
      const found = await api.searchParks(query);
      if (id === latest.current) setResults(found);
    } catch (err) {
      if (id === latest.current) setError(errorText(err));
    } finally {
      if (id === latest.current) setSearching(false);
    }
  }

  /** Folds the results away, and drops a search still under way. */
  function fold() {
    latest.current++;
    setResults(null);
    setError(null);
    setSearching(false);
  }

  /** Empties the field and folds the results away. */
  function clear() {
    setQuery("");
    fold();
  }

  /** Types in the field; emptying it, as macOS search fields do, ends the search. */
  function type(text: string) {
    setQuery(text);
    if (!text.trim()) fold();
  }

  return { query, type, results, searching, error, search, clear };
}

export type ParkSearchState = ReturnType<typeof useParkSearch>;

export function ParkSearchForm({ search: s }: { search: ParkSearchState }) {
  const escape = (e: KeyboardEvent) => {
    if (e.key === "Escape" && (s.query || s.results || s.error)) {
      e.preventDefault();
      s.clear();
    }
  };
  return (
    <form role="search" onSubmit={s.search} {...stylex.props(styles.form)}>
      <label htmlFor="park-search" {...stylex.props(styles.hidden)}>
        在 OpenStreetMap 上按名字搜索新公园
      </label>
      {s.searching ? (
        <span role="status" aria-label="正在搜索" {...stylex.props(styles.spinner)} />
      ) : (
        <span {...stylex.props(styles.glass)}>
          <Icon name="search" size={14} />
        </span>
      )}
      <input
        id="park-search"
        value={s.query}
        onChange={(e) => s.type(e.target.value)}
        onKeyDown={escape}
        placeholder="公园名字，比如 Turkey Run"
        autoComplete="off"
        spellCheck={false}
        {...stylex.props(styles.field)}
      />
      {s.query && (
        <button
          type="button"
          aria-label="清空并收起结果"
          title="清空并收起结果"
          onClick={s.clear}
          {...stylex.props(styles.clear)}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="8" fill="currentColor" />
            <path
              d="M5.5 5.5l5 5M10.5 5.5l-5 5"
              strokeWidth="1.6"
              strokeLinecap="round"
              {...stylex.props(styles.clearCross)}
            />
          </svg>
        </button>
      )}
    </form>
  );
}

/** The results of the last search, or nothing before one. */
export function ParkSearchResults({ search: s, parks }: { search: ParkSearchState; parks: Parks }) {
  if (!s.results && !s.error) return null;
  const downloaded = new Set(parks.parks.map((p) => p.osmId));
  return (
    <section aria-label="搜索结果" {...stylex.props(styles.results)}>
      {s.results && <span {...stylex.props(styles.label)}>在 OpenStreetMap 上找到 {s.results.length} 个</span>}
      {s.error && <p {...stylex.props(ui.error)}>搜索失败：{s.error}</p>}
      {s.results && s.results.length === 0 && (
        <p {...stylex.props(styles.none)}>
          没找到。检查一下拼写，或者换个写法。
          <span {...stylex.props(styles.noneWhy)}>这里只找有边界的公园和保护区；只是地图上一个点的地方找不到。</span>
        </p>
      )}
      {s.results && s.results.length > 0 && (
        <ul {...stylex.props(styles.list)}>
          {s.results.map((c) => {
            const dl = parks.downloads[c.osmId];
            const have = downloaded.has(c.osmId);
            return (
              <li key={c.osmId} {...stylex.props(styles.row)}>
                <div {...stylex.props(styles.info)}>
                  <span {...stylex.props(styles.name)}>{c.name}</span>
                  <span {...stylex.props(ui.note)}>
                    {[KIND[c.kind] ?? c.kind, c.place].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <Button variant="ghost" disabled={!!dl && !dl.error} onClick={() => parks.download(c.osmId, c.name)}>
                  <Icon name="download" />
                  {have ? "重新下载" : "下载"}
                </Button>
                {dl && (
                  <div {...stylex.props(styles.status)}>
                    <DownloadStatus download={dl} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
