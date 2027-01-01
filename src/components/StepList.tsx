// The editor's side panel: the day as a timeline of its steps, each
// with its number, distance and note, then the pins with their names
// and notes. The step or pin that is selected opens up, with its note
// to write, its tools (split a walk, rub part of it out, trace part of
// it again, delete) and how to draw it. Under the steps are the ways to
// add one; at the bottom, whether the trip is saved. The trip's title
// and date are in the toolbar.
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
    // A long note would otherwise widen the panel.
    minWidth: 0,
    minHeight: 0,
    backgroundColor: colors.bar,
    borderLeftWidth: 1,
    borderLeftStyle: "solid",
    borderLeftColor: colors.border,
  },
  // Sized and spaced as the park page's panel, its sibling.
  scroll: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minHeight: 0,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 28,
    paddingTop: 20,
    paddingBottom: 12,
    paddingInline: 12,
  },
  section: { display: "flex", flexDirection: "column", gap: 8 },
  head: {
    display: "flex",
    alignItems: "baseline",
    gap: 6,
    margin: 0,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 600,
  },
  count: { fontSize: 12, fontWeight: 400, color: colors.muted },
  // The day's totals, at the heading's right.
  sum: { marginLeft: "auto", fontSize: 12, fontWeight: 400, color: colors.muted, fontVariantNumeric: "tabular-nums" },
  // What to do when nothing is selected, under a heading.
  lead: { paddingInline: 8 },
  list: {
    listStyle: "none",
    margin: 0,
    paddingBlock: 0,
    paddingRight: 0,
    paddingLeft: 12,
    display: "flex",
    flexDirection: "column",
  },
  item: { position: "relative" },
  // The line from a step's number down to the next one's: solid for a
  // walk and dashed for a drive, as the map draws them.
  link: {
    position: "absolute",
    left: 18,
    top: 33,
    bottom: -5,
    borderLeftWidth: 2,
    borderLeftStyle: "solid",
    borderLeftColor: colors.accentText,
    opacity: 0.75,
    pointerEvents: "none",
  },
  linkDrive: { borderLeftStyle: "dashed", borderLeftColor: colors.drive },
  // The selected step's card sits 4 px lower in its place.
  linkFromCard: { top: 37 },
  linkToCard: { bottom: -9 },
  row: { display: "flex", alignItems: "flex-start", gap: 10, paddingBlock: 7, paddingInline: 8 },
  // A step or pin that is not selected is one button: click it to select
  // it. Under the pointer its words turn orange, as the park page's rows do.
  pick: {
    width: "100%",
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: "transparent",
    color: { default: colors.text, ":hover": colors.accentText },
    fontFamily: "inherit",
    fontSize: "inherit",
    textAlign: "left",
    cursor: "pointer",
  },
  // The selected one, opened up.
  card: { marginBlock: 4, paddingBottom: 10, borderRadius: 8, backgroundColor: colors.accentSoft },
  // A step's number in a thin ring, as on the park page, in the colour and stroke of its line on the map.
  ring: {
    flexGrow: "0",
    flexShrink: "0",
    flexBasis: "22px",
    height: 22,
    marginTop: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.accentText,
    borderRadius: "50%",
    color: colors.accentText,
    fontSize: 11,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
  },
  drive: { borderStyle: "dashed", borderColor: colors.drive, color: colors.drive },
  // A step with no line yet has no number.
  pending: { borderStyle: "dashed", borderColor: colors.muted },
  walkOn: { borderColor: colors.accent, backgroundColor: colors.accent, color: colors.onAccent },
  driveOn: { borderStyle: "solid", backgroundColor: colors.drive, color: colors.window },
  // A pin has a dot where a step has its number, as on the map.
  // It sits beside one line of text, not two.
  pin: { marginTop: -2, borderColor: "transparent" },
  pinDot: { width: 8, height: 8, borderRadius: "50%", backgroundColor: colors.text },
  text: {
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 1,
  },
  title: { lineHeight: "18px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  unnamed: { color: colors.muted },
  sub: { fontSize: 12, lineHeight: "17px", color: colors.muted, fontVariantNumeric: "tabular-nums" },
  // A note or a name to write; its text sits where the row's title was.
  input: {
    minWidth: 0,
    height: 26,
    marginTop: -4,
    marginBottom: 2,
    marginLeft: -7,
    paddingBlock: 0,
    paddingInline: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: { default: colors.border, ":focus": colors.accentText },
    borderRadius: 6,
    outline: "none",
    backgroundColor: colors.bar,
    color: "inherit",
    fontFamily: "inherit",
    fontSize: "inherit",
  },
  second: { marginTop: 2 },
  // The selected one's tools, under its text and in line with it.
  tools: { display: "flex", gap: 2, paddingTop: 4, paddingRight: 8, paddingLeft: 34 },
  tool: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    height: 26,
    paddingBlock: 0,
    paddingInline: 7,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: "transparent",
    color: { default: colors.text, ":hover": colors.accentText },
    fontFamily: "inherit",
    fontSize: 12,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  // The tool in hand.
  toolOn: { backgroundColor: { default: colors.accent, ":hover": colors.accent }, color: colors.onAccent },
  remove: { marginLeft: "auto", color: { default: colors.muted, ":hover": colors.danger } },
  hint: { marginTop: 8, marginRight: 10, marginBottom: 0, marginLeft: 40 },
  // Ways to add a step, after the last one and in line with the steps' text.
  adds: { display: "flex", gap: 16, paddingTop: 6, paddingLeft: 52 },
  add: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    height: 24,
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    color: { default: colors.muted, ":hover": colors.accentText },
    fontFamily: "inherit",
    fontSize: 12,
    fontWeight: 400,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  // A pin is added from its heading: pins have no order to go at the end of.
  // Taller than the heading's line, it must not push the heading down.
  headAdd: { marginLeft: "auto", marginBlock: -3, alignSelf: "center" },
  waiting: { color: colors.accentText },
  message: { margin: 0, lineHeight: 1.5 },
  status: { paddingTop: 8, paddingBottom: 12, paddingInline: 20, textAlign: "right" },
  problem: { textAlign: "left" },
});

const MODE = { walk: "步行", drive: "开车" };

/** How a step was made: walked or driven, and whether a watch recorded it. */
const madeBy = (s: EditStep) => (s.input === "gpx" ? `${MODE[s.mode]} · GPX` : MODE[s.mode]);

/** A step's distance once it has a line, or what it still needs. */
function stepState(s: EditStep): string {
  if (needsRoute(s)) return "正在连线…";
  if (drawable(s)) return km(s.meters);
  if (s.mode === "drive") return `在地图上点${s.points.length ? "终点" : "起点"}`;
  return `在地图上描线，或点${s.points.length ? "下一个地方" : "起点"}`;
}

/** Driving distance of the steps that are drawn. */
const driveMeters = (steps: EditStep[]) =>
  steps.reduce((m, s) => (s.mode === "drive" && drawable(s) ? m + s.meters : m), 0);

/** How to draw the selected step, numbered `n` if it has a line. */
function hint(editor: TripEditor, s: EditStep, n: number | null): string {
  const which = n ? `第 ${n} 段` : "新的一段";
  if (editor.splitting) return `在${which}的路线上点一下，从那里拆成两段；按 Esc 取消。`;
  const pan = "按住空格可以拖动地图。";
  if (editor.erasing && s.input === "points")
    return `在${which}上按住拖过要去掉的点，剩下的点重新连线；按 Esc 退出擦除。${pan}`;
  if (editor.erasing)
    return `在${which}上按住拖过要擦掉的部分，或在多出来的小岔上点一下；两头会沿步道接上。按 Esc 退出擦除。${pan}`;
  if (editor.redrawing)
    return `放大地图，从${which}的路线上一点起笔，沿你走的步道描到路线上另一点，这一笔换掉两点之间的路线；按 Esc 退出。${pan}`;
  if (canTrace(s) && canPlace(s)) return `在地图上按住拖动，沿步道描出${which}；也可以依次点下经过的地方。${pan}`;
  if (canTrace(s)) return `按住拖动接着描${which}，⌘Z 撤掉上一笔。${pan}`;
  if (canPlace(s)) return `在地图上点一下，给${which}加一个点${s.points.length ? "；拖动圆点可以移动它" : ""}。`;
  if (s.input === "gpx") return `${which}是导入的 GPX 轨迹，不能拖点或接着描；可以拆开、擦除或重描一部分。`;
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
  const driven = driveMeters(steps);

  let status;
  if (editor.routeError) status = <p {...stylex.props(ui.error, styles.problem)}>连线失败：{editor.routeError}</p>;
  else if (editor.saveError)
    status = (
      <p {...stylex.props(ui.error, styles.problem)}>没保存上：{editor.saveError}。改动还在，下次改动时会再存。</p>
    );
  else status = <p {...stylex.props(ui.note)}>{editor.saving ? "正在保存…" : "已自动保存"}</p>;

  return (
    <aside aria-label="出行" {...stylex.props(styles.root)}>
      <div {...stylex.props(styles.scroll)}>
        <section {...stylex.props(styles.section)}>
          <h2 {...stylex.props(styles.head)}>
            路线
            <span {...stylex.props(styles.count)}>{n} 段</span>
            {n > 0 && (
              <span {...stylex.props(styles.sum)}>
                步行 {km(walkMeters(steps))}
                {driven > 0 && ` · 开车 ${km(driven)}`}
              </span>
            )}
          </h2>
          {steps.length === 0 && (
            <p {...stylex.props(ui.note, styles.lead)}>
              点下面的「+ 步行」「+ 开车」开始画，或用「+ 导入 GPX」导入手表记的轨迹。
            </p>
          )}

          <ol {...stylex.props(styles.list)}>
            {steps.map((s, i) => {
              const on = s.key === selected;
              const number = numbers[i];
              const ring = (
                <span
                  aria-label={number ? `第 ${number} 段` : "还没画好的一段"}
                  {...stylex.props(
                    styles.ring,
                    s.mode === "drive" && styles.drive,
                    !number && styles.pending,
                    on && number !== null && (s.mode === "walk" ? styles.walkOn : styles.driveOn),
                  )}
                >
                  {number}
                </span>
              );
              return (
                <li key={s.key} ref={on ? selectedRow : undefined} {...stylex.props(styles.item)}>
                  {i < steps.length - 1 && (
                    <span
                      aria-hidden
                      {...stylex.props(
                        styles.link,
                        s.mode === "drive" && styles.linkDrive,
                        on && styles.linkFromCard,
                        i + 1 === at && styles.linkToCard,
                      )}
                    />
                  )}
                  {on ? (
                    <div {...stylex.props(styles.card)}>
                      <div {...stylex.props(styles.row)}>
                        {ring}
                        <div {...stylex.props(styles.text)}>
                          <input
                            value={s.note ?? ""}
                            placeholder="写一句备注"
                            aria-label="备注"
                            onChange={(e) => editor.setNote(s.key, e.target.value)}
                            {...stylex.props(styles.input)}
                          />
                          <span {...stylex.props(styles.sub)}>
                            {madeBy(s)} · {stepState(s)}
                          </span>
                        </div>
                      </div>
                      <div {...stylex.props(styles.tools)}>
                        {canSplit(s) && (
                          <button
                            type="button"
                            aria-pressed={editor.splitting}
                            onClick={() => editor.toggleTool("split", s.key)}
                            {...stylex.props(styles.tool, editor.splitting && styles.toolOn)}
                          >
                            <Icon name="scissors" size={14} />
                            拆开
                          </button>
                        )}
                        {canErase(s) && (
                          <button
                            type="button"
                            aria-pressed={editor.erasing}
                            onClick={() => editor.toggleTool("erase", s.key)}
                            {...stylex.props(styles.tool, editor.erasing && styles.toolOn)}
                          >
                            <Icon name="eraser" size={14} />
                            擦除
                          </button>
                        )}
                        {canRedraw(s) && (
                          <button
                            type="button"
                            aria-pressed={editor.redrawing}
                            onClick={() => editor.toggleTool("redraw", s.key)}
                            {...stylex.props(styles.tool, editor.redrawing && styles.toolOn)}
                          >
                            <Icon name="pencil" size={14} />
                            重描
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => editor.deleteStep(s.key)}
                          {...stylex.props(styles.tool, styles.remove)}
                        >
                          <Icon name="close" size={14} />
                          删除
                        </button>
                      </div>
                      <p {...stylex.props(ui.note, styles.hint)}>{hint(editor, s, number)}</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => editor.select(s.key)}
                      {...stylex.props(styles.row, styles.pick)}
                    >
                      {ring}
                      <span {...stylex.props(styles.text)}>
                        <span {...stylex.props(styles.title)}>{s.note || madeBy(s)}</span>
                        <span {...stylex.props(styles.sub)}>
                          {s.note ? `${madeBy(s)} · ${stepState(s)}` : stepState(s)}
                        </span>
                      </span>
                    </button>
                  )}
                </li>
              );
            })}
          </ol>

          <div {...stylex.props(styles.adds)}>
            <button type="button" onClick={() => editor.addStep("walk")} {...stylex.props(styles.add)}>
              <Icon name="plus" size={13} />
              步行
            </button>
            <button type="button" onClick={() => editor.addStep("drive")} {...stylex.props(styles.add)}>
              <Icon name="plus" size={13} />
              开车
            </button>
            <button type="button" onClick={() => gpxFile.current?.click()} {...stylex.props(styles.add)}>
              <Icon name="plus" size={13} />
              导入 GPX
            </button>
            <input ref={gpxFile} type="file" accept=".gpx" hidden onChange={(e) => void importGpx(e)} />
          </div>
        </section>

        <section {...stylex.props(styles.section)}>
          <h2 {...stylex.props(styles.head)}>
            打点
            <span {...stylex.props(styles.count)}>{pins.length} 个</span>
            <button
              type="button"
              aria-pressed={editor.placingPin}
              onClick={editor.startPin}
              {...stylex.props(styles.add, styles.headAdd, editor.placingPin && styles.waiting)}
            >
              <Icon name="plus" size={13} />
              打点
            </button>
          </h2>
          {editor.placingPin && <p {...stylex.props(ui.note, styles.lead)}>在地图上点一下，放一个打点。</p>}

          <ol {...stylex.props(styles.list)}>
            {pins.map((p) => {
              const on = p.id === selectedPin;
              const dot = (
                <span aria-hidden {...stylex.props(styles.ring, styles.pin)}>
                  <span {...stylex.props(styles.pinDot)} />
                </span>
              );
              return (
                <li key={p.id} ref={on ? selectedRow : undefined} {...stylex.props(styles.item)}>
                  {on ? (
                    <div {...stylex.props(styles.card)}>
                      <div {...stylex.props(styles.row)}>
                        {dot}
                        <div {...stylex.props(styles.text)}>
                          <input
                            ref={pinName}
                            value={p.label}
                            placeholder="地点名字"
                            aria-label="打点名字"
                            onChange={(e) => editor.setPinText(p.id, { label: e.target.value })}
                            {...stylex.props(styles.input)}
                          />
                          <input
                            value={p.note}
                            placeholder="写一句备注"
                            aria-label="打点备注"
                            onChange={(e) => editor.setPinText(p.id, { note: e.target.value })}
                            {...stylex.props(styles.input, styles.second)}
                          />
                        </div>
                      </div>
                      <div {...stylex.props(styles.tools)}>
                        <button
                          type="button"
                          onClick={() => editor.deletePin(p.id)}
                          {...stylex.props(styles.tool, styles.remove)}
                        >
                          <Icon name="close" size={14} />
                          删除
                        </button>
                      </div>
                      <p {...stylex.props(ui.note, styles.hint)}>拖动地图上的圆点可以移动这个打点。</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => editor.selectPin(p.id)}
                      {...stylex.props(styles.row, styles.pick)}
                    >
                      {dot}
                      <span {...stylex.props(styles.text)}>
                        <span {...stylex.props(styles.title, !p.label && styles.unnamed)}>
                          {p.label || "（没有名字）"}
                        </span>
                        {p.note && <span {...stylex.props(styles.sub)}>{p.note}</span>}
                      </span>
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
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
