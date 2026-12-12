// Searching OpenStreetMap for a park to download. The search box sits in
// the 公园 page's toolbar and its results above the downloaded parks, so
// the state lives in a hook the page holds.
import { useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, errorText, type Candidate } from "../api";
import type { Parks } from "../hooks/useParks";
import { Button, Icon, ui } from "../ui";
import { colors } from "../tokens.stylex";
import { DownloadStatus } from "./DownloadStatus";

const styles = stylex.create({
  form: { display: "flex", gap: 8, flexGrow: "0", flexShrink: "1", flexBasis: "400px", minWidth: 0 },
  hidden: {
    position: "absolute",
    width: 1,
    height: 1,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
  },
  input: { flexGrow: "1", flexShrink: "1", flexBasis: "auto", minHeight: 32 },
  results: { display: "flex", flexDirection: "column", gap: 8 },
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 },
  label: { fontSize: 12, fontWeight: 600, color: colors.muted },
  list: { listStyle: "none", margin: 0, padding: 0, overflow: "hidden" },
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

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      setResults(await api.searchParks(query));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSearching(false);
    }
  }

  function clear() {
    setResults(null);
    setError(null);
  }

  return { query, setQuery, results, searching, error, search, clear };
}

export type ParkSearchState = ReturnType<typeof useParkSearch>;

export function ParkSearchForm({ search: s }: { search: ParkSearchState }) {
  return (
    <form onSubmit={s.search} {...stylex.props(styles.form)}>
      <label htmlFor="park-search" {...stylex.props(styles.hidden)}>
        搜索新公园（OpenStreetMap）
      </label>
      <input
        id="park-search"
        value={s.query}
        onChange={(e) => s.setQuery(e.target.value)}
        placeholder="搜索新公园，比如 Brown County State Park"
        autoComplete="off"
        spellCheck={false}
        {...stylex.props(ui.textInput, styles.input)}
      />
      <Button type="submit" variant="accent" disabled={s.searching || !s.query.trim()}>
        <Icon name="search" />
        {s.searching ? "搜索中…" : "搜索"}
      </Button>
    </form>
  );
}

/** The results of the last search, or nothing before one. */
export function ParkSearchResults({ search: s, parks }: { search: ParkSearchState; parks: Parks }) {
  if (!s.results && !s.error) return null;
  const downloaded = new Set(parks.parks.map((p) => p.osmId));
  return (
    <section aria-label="搜索结果" {...stylex.props(styles.results)}>
      <div {...stylex.props(styles.head)}>
        <span {...stylex.props(styles.label)}>搜索结果</span>
        <Button variant="ghost" onClick={s.clear}>
          <Icon name="close" />
          收起
        </Button>
      </div>
      {s.error && <p {...stylex.props(ui.error)}>搜索失败：{s.error}</p>}
      {s.results && s.results.length === 0 && <p {...stylex.props(ui.note)}>没找到。检查一下拼写，或者换个写法。</p>}
      {s.results && s.results.length > 0 && (
        <ul {...stylex.props(ui.card, styles.list)}>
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
                <Button disabled={!!dl && !dl.error} onClick={() => parks.download(c.osmId, c.name)}>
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
      <p {...stylex.props(ui.note)}>
        按名字找带边界的公园和保护区；只是一个点的同名地点不列出。下载范围是边界外扩约 500 米。
      </p>
    </section>
  );
}
