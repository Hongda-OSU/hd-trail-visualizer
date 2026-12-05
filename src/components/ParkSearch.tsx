import { useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, errorText, type Candidate } from "../api";
import type { Parks } from "../hooks/useParks";
import { Button, Icon, ui } from "../ui";
import { colors } from "../tokens.stylex";
import { DownloadStatus } from "./DownloadStatus";

const styles = stylex.create({
  root: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "380px",
    minWidth: 0,
  },
  label: { fontSize: 12, fontWeight: 600, color: colors.muted },
  form: { display: "flex", gap: 8 },
  input: { flexGrow: "1", flexShrink: "1", flexBasis: "auto" },
  list: { listStyle: "none", margin: 0, padding: 0, overflow: "hidden" },
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    paddingBlock: 12,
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
    gap: 3,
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

export function ParkSearch({ parks }: { parks: Parks }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const downloaded = new Set(parks.parks.map((p) => p.osmId));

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

  return (
    <div {...stylex.props(styles.root)}>
      <label htmlFor="park-search" {...stylex.props(styles.label)}>
        搜索新公园（OpenStreetMap）
      </label>
      <form onSubmit={search} {...stylex.props(styles.form)}>
        <input
          id="park-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="公园名，比如 Brown County State Park"
          autoComplete="off"
          spellCheck={false}
          {...stylex.props(ui.textInput, styles.input)}
        />
        <Button type="submit" variant="accent" disabled={searching || !query.trim()}>
          <Icon name="search" />
          {searching ? "搜索中…" : "搜索"}
        </Button>
      </form>
      {error && <p {...stylex.props(ui.error)}>搜索失败：{error}</p>}
      {results && results.length === 0 && (
        <p {...stylex.props(ui.note)}>没有找到带边界的公园。试试完整的名字，比如加上 State Park。</p>
      )}
      {results && results.length > 0 && (
        <ul {...stylex.props(ui.card, styles.list)}>
          {results.map((c) => {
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
    </div>
  );
}
