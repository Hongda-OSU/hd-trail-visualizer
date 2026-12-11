// The editor's side panel: title and date, the steps with their
// numbers, distances and notes, the pins with their names and notes,
// buttons to add either, import a GPX track, split a walk or rub part
// of it out, and whether the trip is saved.
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { errorText, km } from "../api";
import type { TripEditor } from "../hooks/useTripEditor";
import { canPlace, canTrace, drawable, needsRoute, walkMeters, type EditStep } from "../tripEdit";
import { canErase } from "../tripErase";
import { canRedraw } from "../tripRedraw";
import { canSplit } from "../tripSplit";
import { Button, Dialog, Icon, ui } from "../ui";
import { colors } from "../tokens.stylex";

const styles = stylex.create({
  root: {
    flexGrow: "0",
    flexShrink: "0",
    flexBasis: "320px",
    display: "flex",
    flexDirection: "column",
    // A row's buttons and note box would otherwise widen the panel.
    minWidth: 0,
    minHeight: 0,
    backgroundColor: colors.bar,
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: colors.border,
  },
  meta: { display: "flex", flexDirection: "column", gap: 10, padding: 16 },
  field: { display: "flex", flexDirection: "column", gap: 4 },
  label: { fontSize: 12, fontWeight: 600, color: colors.muted },
  control: { fontFamily: "inherit", fontSize: "inherit", color: "inherit" },
  head: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 8,
    paddingTop: 8,
    paddingBottom: 6,
    paddingInline: 16,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.border,
  },
  scroll: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minHeight: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
  },
  h2: { margin: 0, fontSize: 15, fontWeight: 600 },
  total: { fontWeight: 600, color: colors.accentText },
  hint: { paddingInline: 16, paddingBottom: 8 },
  list: {
    listStyle: "none",
    margin: 0,
    paddingBlock: 0,
    paddingInline: 8,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  row: {
    display: "flex",
    gap: 10,
    alignItems: "flex-start",
    paddingBlock: 8,
    paddingInline: 8,
    borderRadius: 10,
    cursor: "pointer",
    backgroundColor: { default: "transparent", ":hover": colors.hover },
  },
  selected: { backgroundColor: { default: colors.accentSoft, ":hover": colors.accentSoft } },
  badge: {
    flexShrink: "0",
    width: 28,
    height: 28,
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 700,
    fontSize: 13,
    borderWidth: 2,
    borderStyle: "solid",
    borderColor: "transparent",
  },
  walk: { backgroundColor: colors.accent, color: colors.onAccent },
  drive: { borderStyle: "dashed", borderColor: colors.drive, color: colors.drive },
  pending: { borderStyle: "dashed", borderColor: colors.muted, backgroundColor: "transparent" },
  pinDot: { width: 12, height: 12, borderRadius: "50%", backgroundColor: colors.text },
  body: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  what: { fontSize: 12, color: colors.muted, paddingTop: 5 },
  note: {
    minWidth: 0,
    marginLeft: -6,
    paddingBlock: 4,
    paddingInline: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: "transparent", ":hover": colors.border, ":focus": colors.accentText },
    borderRadius: 6,
    outline: "none",
    backgroundColor: "transparent",
  },
  name: { fontWeight: 600 },
  add: { display: "flex", gap: 8, paddingBlock: 10, paddingInline: 16 },
  message: { margin: 0, lineHeight: 1.5 },
  status: {
    paddingBlock: 10,
    paddingInline: 16,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: colors.border,
  },
});

const MODE = { walk: "步行", drive: "开车" };

/** What a step still needs, or its distance once it has a line. */
function stepText(s: EditStep): string {
  const what = s.input === "gpx" ? `${MODE[s.mode]} · GPX` : MODE[s.mode];
  if (needsRoute(s)) return `${what} · 正在连线…`;
  if (drawable(s)) return `${what} · ${km(s.meters)}`;
  if (s.mode === "drive") return `开车 · 在地图上点${s.points.length ? "终点" : "起点"}`;
  return `步行 · 在地图上描线，或点${s.points.length ? "下一个地方" : "起点"}`;
}

/** How to draw the selected step, numbered `n` if it has a line, or what to do with a pin. */
function hint(editor: TripEditor, s: EditStep | undefined, n: number | null): string {
  if (editor.placingPin) return "在地图上点一下，放一个打点。";
  if (editor.selectedPin) return "拖动地图上的圆点可以移动这个打点。";
  if (!s) return "点下面的「+ 步行」「+ 开车」开始画，或用「+ GPX」导入手表记的轨迹。";
  const which = n ? `第 ${n} 段` : "新的一段";
  if (editor.splitting) return `在${which}的路线上点一下，从那里拆成两段；按 Esc 取消。`;
  const pan = "按住空格可以拖动地图。";
  if (editor.erasing && s.input === "points")
    return `在${which}上按住拖过要去掉的点，剩下的点重新连线；按 Esc 退出橡皮擦。${pan}`;
  if (editor.erasing)
    return `在${which}上按住拖过要擦掉的部分，或在多出来的小岔上点一下；两头会沿步道接上。按 Esc 退出橡皮擦。${pan}`;
  if (editor.redrawing)
    return `放大地图，从${which}的路线上一点起笔，沿你走的步道描到路线上另一点，这一笔换掉两点之间的路线；按 Esc 退出。${pan}`;
  if (canTrace(s) && canPlace(s)) return `在地图上按住拖动，沿步道描出${which}；也可以依次点下经过的地方。${pan}`;
  if (canTrace(s)) return `按住拖动接着描${which}，⌘Z 撤掉上一笔。${pan}`;
  if (canPlace(s)) return `在地图上点一下，给${which}加一个点${s.points.length ? "；拖动圆点可以移动它" : ""}。`;
  if (s.input === "gpx")
    return `${which}是导入的 GPX 轨迹，不能拖点或接着描；可以用剪刀拆开、橡皮擦掉一部分、铅笔重描一部分。`;
  return "";
}

export function StepList({ editor }: { editor: TripEditor }) {
  const { trip, steps, pins, selected, selectedPin } = editor;
  const gpxFile = useRef<HTMLInputElement>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  // A step or pin just added is selected; keep it in view when the panel scrolls.
  const selectedRow = useRef<HTMLLIElement>(null);
  useEffect(
    () => selectedRow.current?.scrollIntoView({ block: "nearest" }),
    [selected, selectedPin, steps.length, pins.length],
  );
  // A pin just placed has no name yet: type it.
  const pinName = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (pinName.current && !pinName.current.value) pinName.current.focus();
  }, [selectedPin]);
  if (!trip) return null;

  const importGpx = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Choosing the same file again still imports it.
    e.target.value = "";
    if (!file) return;
    try {
      await editor.importGpx(await file.text());
    } catch (err) {
      setGpxError(errorText(err));
    }
  };
  // Numbers follow the map, which numbers the steps that have a line.
  let n = 0;
  const numbers = steps.map((s) => (drawable(s) ? ++n : null));
  const at = steps.findIndex((s) => s.key === selected);

  let status;
  if (editor.routeError) status = <p {...stylex.props(ui.error)}>连线失败：{editor.routeError}</p>;
  else if (editor.saveError)
    status = <p {...stylex.props(ui.error)}>没保存上：{editor.saveError}。改动还在，下次改动时会再存。</p>;
  else if (editor.saving) status = <p {...stylex.props(ui.note)}>正在保存…</p>;
  else status = <p {...stylex.props(ui.note)}>已自动保存 · {editor.file}</p>;

  return (
    <aside aria-label="出行" {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.meta)}>
        <label {...stylex.props(styles.field)}>
          <span {...stylex.props(styles.label)}>标题</span>
          <input
            value={trip.title}
            onChange={(e) => editor.setTitle(e.target.value)}
            {...stylex.props(ui.textInput, styles.control)}
          />
        </label>
        <label {...stylex.props(styles.field)}>
          <span {...stylex.props(styles.label)}>日期</span>
          <input
            type="date"
            value={trip.date}
            onChange={(e) => editor.setDate(e.target.value)}
            {...stylex.props(ui.textInput, styles.control)}
          />
        </label>
      </div>

      <div {...stylex.props(styles.scroll)}>
        <div {...stylex.props(styles.head)}>
          <h2 {...stylex.props(styles.h2)}>路线 · {n} 段</h2>
          <span {...stylex.props(styles.total)}>步行 {km(walkMeters(steps))}</span>
        </div>
        <p {...stylex.props(ui.note, styles.hint)}>{hint(editor, steps[at], numbers[at])}</p>

        <ol {...stylex.props(styles.list)}>
          {steps.map((s, i) => (
            <li
              key={s.key}
              ref={s.key === selected ? selectedRow : undefined}
              onClick={() => editor.select(s.key)}
              onFocus={() => editor.select(s.key)}
              {...stylex.props(styles.row, s.key === selected && styles.selected)}
            >
              <span
                aria-label={numbers[i] ? `第 ${numbers[i]} 段` : "还没画好的一段"}
                {...stylex.props(styles.badge, numbers[i] ? styles[s.mode] : styles.pending)}
              >
                {numbers[i]}
              </span>
              <div {...stylex.props(styles.body)}>
                <span {...stylex.props(styles.what)}>{stepText(s)}</span>
                <input
                  value={s.note ?? ""}
                  placeholder="写一句备注"
                  aria-label="备注"
                  onChange={(e) => editor.setNote(s.key, e.target.value)}
                  {...stylex.props(styles.control, styles.note)}
                />
              </div>
              {s.key === selected && canSplit(s) && (
                <Button
                  variant={editor.splitting ? "accent" : "ghost"}
                  aria-label={`拆开第 ${numbers[i]} 段`}
                  aria-pressed={editor.splitting}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.toggleTool("split", s.key);
                  }}
                >
                  <Icon name="scissors" />
                </Button>
              )}
              {s.key === selected && canErase(s) && (
                <Button
                  variant={editor.erasing ? "accent" : "ghost"}
                  aria-label={`擦掉第 ${numbers[i]} 段的一部分`}
                  aria-pressed={editor.erasing}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.toggleTool("erase", s.key);
                  }}
                >
                  <Icon name="eraser" />
                </Button>
              )}
              {s.key === selected && canRedraw(s) && (
                <Button
                  variant={editor.redrawing ? "accent" : "ghost"}
                  aria-label={`重描第 ${numbers[i]} 段的一部分`}
                  aria-pressed={editor.redrawing}
                  onClick={(e) => {
                    e.stopPropagation();
                    editor.toggleTool("redraw", s.key);
                  }}
                >
                  <Icon name="pencil" />
                </Button>
              )}
              <Button
                variant="ghost"
                aria-label={numbers[i] ? `删掉第 ${numbers[i]} 段` : "删掉这一段"}
                onClick={(e) => {
                  e.stopPropagation();
                  editor.deleteStep(s.key);
                }}
              >
                <Icon name="close" />
              </Button>
            </li>
          ))}
        </ol>

        <div {...stylex.props(styles.add)}>
          <Button onClick={() => editor.addStep("walk")}>
            <Icon name="plus" />
            步行
          </Button>
          <Button onClick={() => editor.addStep("drive")}>
            <Icon name="plus" />
            开车
          </Button>
          <Button onClick={() => gpxFile.current?.click()}>
            <Icon name="plus" />
            GPX
          </Button>
          <input ref={gpxFile} type="file" accept=".gpx" hidden onChange={(e) => void importGpx(e)} />
        </div>

        <div {...stylex.props(styles.head)}>
          <h2 {...stylex.props(styles.h2)}>打点 · {pins.length}</h2>
        </div>
        <ol {...stylex.props(styles.list)}>
          {pins.map((p) => (
            <li
              key={p.id}
              ref={p.id === selectedPin ? selectedRow : undefined}
              onClick={() => editor.selectPin(p.id)}
              onFocus={() => editor.selectPin(p.id)}
              {...stylex.props(styles.row, p.id === selectedPin && styles.selected)}
            >
              <span aria-hidden {...stylex.props(styles.badge)}>
                <span {...stylex.props(styles.pinDot)} />
              </span>
              <div {...stylex.props(styles.body)}>
                <input
                  ref={p.id === selectedPin ? pinName : undefined}
                  value={p.label}
                  placeholder="地点名字"
                  aria-label="打点名字"
                  onChange={(e) => editor.setPinText(p.id, { label: e.target.value })}
                  {...stylex.props(styles.control, styles.note, styles.name)}
                />
                <input
                  value={p.note}
                  placeholder="写一句备注"
                  aria-label="打点备注"
                  onChange={(e) => editor.setPinText(p.id, { note: e.target.value })}
                  {...stylex.props(styles.control, styles.note)}
                />
              </div>
              <Button
                variant="ghost"
                aria-label={p.label ? `删掉打点「${p.label}」` : "删掉这个打点"}
                onClick={(e) => {
                  e.stopPropagation();
                  editor.deletePin(p.id);
                }}
              >
                <Icon name="close" />
              </Button>
            </li>
          ))}
        </ol>
        <div {...stylex.props(styles.add)}>
          <Button variant={editor.placingPin ? "accent" : "default"} onClick={editor.startPin}>
            <Icon name="plus" />
            打点
          </Button>
        </div>
      </div>

      <div {...stylex.props(styles.status)}>{status}</div>

      {gpxError && (
        <Dialog labelledBy="gpx-error-title" onClose={() => setGpxError(null)}>
          <div {...stylex.props(ui.dialogBody)}>
            <h2 id="gpx-error-title" {...stylex.props(ui.dialogTitle)}>
              没能导入 GPX
            </h2>
            <p {...stylex.props(styles.message)}>{gpxError}。</p>
            <div {...stylex.props(ui.dialogActions)}>
              <Button variant="primary" data-autofocus onClick={() => setGpxError(null)}>
                好
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </aside>
  );
}
