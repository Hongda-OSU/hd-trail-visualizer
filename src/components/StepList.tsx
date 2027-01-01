// The editor's side panel: the day as a timeline of its steps, each
// with its number, distance and note, then the pins with their names
// and notes, then the photos with what is written on their stamps. The
// step, pin or photo that is selected opens up, with its note to write,
// its tools (split a walk, rub part of it out, trace part of it again),
// how to draw it and, last, a way to delete it. The timeline
// ends in a ring with a plus, the next step to be, beside the ways to
// add it; at the bottom, what went wrong, if anything did: a trip that
// saved says nothing. The trip's title and date are in the toolbar.
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { errorText, km } from "../api";
import type { Pictures } from "../hooks/usePhotoPictures";
import type { PhotosAdded, TripEditor } from "../hooks/useTripEditor";
import type { BBox } from "../map/types";
import { canPlace, canTrace, drawable, needsRoute, walkMeters, type EditStep } from "../tripEdit";
import { placed, type EditPhoto } from "../tripPhotos";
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
  // From the last step to the one not made yet.
  linkNext: { borderLeftStyle: "dotted", borderLeftColor: colors.muted, opacity: 0.6 },
  // The selected step's card sits 5 px lower in its place.
  linkFromCard: { top: 38 },
  linkToCard: { bottom: -10 },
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
  // The selected one, opened up. All it holds stands between two lines:
  // the rows' text column at its left, 12 px from its right edge.
  card: { marginBlock: 4, paddingBottom: 12, borderRadius: 8, backgroundColor: colors.accentSoft },
  cardRow: { paddingTop: 8, paddingRight: 12, paddingBottom: 0, paddingLeft: 8 },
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
  // In its card it is level with the name being written.
  pinOn: { marginTop: 1 },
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
  // A note or a name to write: a line of text with a rule under it and
  // no frame, so its words start on the column's line. As tall as the
  // ring beside it, and level with it.
  input: {
    minWidth: 0,
    height: 24,
    padding: 0,
    borderWidth: 0,
    borderRadius: 0,
    outline: "none",
    boxShadow: { default: `0 1px 0 ${colors.border}`, ":focus": `0 1px 0 ${colors.accentText}` },
    backgroundColor: "transparent",
    color: "inherit",
    fontFamily: "inherit",
    fontSize: "inherit",
  },
  second: { marginTop: 4 },
  cardSub: { marginTop: 5 },
  // The selected one's tools. A tool's own room round its icon and words
  // is taken off the row's sides, to keep both on the card's two lines.
  tools: { display: "flex", gap: 4, paddingTop: 8, paddingRight: 5, paddingLeft: 33 },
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
  hint: { marginTop: 6, marginRight: 12, marginBottom: 0, marginLeft: 40 },
  // Under the text with no tools between, it needs more room to read as its own paragraph.
  hintAlone: { marginTop: 10 },
  // Deleting is the one thing in the card not to click in passing: a line
  // of its own at the foot, ruled off from the tools.
  foot: {
    display: "flex",
    marginTop: 10,
    marginRight: 12,
    marginLeft: 40,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopStyle: "solid",
    borderTopColor: `color-mix(in srgb, ${colors.border} 70%, transparent)`,
  },
  remove: { marginLeft: -7, color: { default: colors.muted, ":hover": colors.danger } },
  // The step not made yet: where the timeline goes on, or starts.
  next: { alignItems: "center" },
  nextRing: { marginTop: 0, borderStyle: "dashed", borderColor: colors.muted, color: colors.muted },
  kinds: { display: "flex", alignItems: "center", gap: 6 },
  // A way to add a step, outlined as the map draws that kind of step.
  kind: {
    display: "inline-flex",
    alignItems: "center",
    height: 24,
    paddingBlock: 0,
    paddingInline: 10,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: { default: "transparent", ":hover": colors.hover },
    color: colors.muted,
    fontFamily: "inherit",
    fontSize: 12,
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  kindWalk: { borderColor: `color-mix(in srgb, ${colors.accentText} 60%, transparent)`, color: colors.accentText },
  kindDrive: {
    borderStyle: "dashed",
    borderColor: `color-mix(in srgb, ${colors.drive} 70%, transparent)`,
    color: colors.drive,
  },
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
  // Photos have no ring to stand under the others': their pictures start
  // on the headings' line, and their words on the steps' and pins'.
  photos: { paddingLeft: 0 },
  photoRow: { alignItems: "center", gap: 12, paddingBlock: 5 },
  photoCardRow: { gap: 12 },
  thumb: {
    flexGrow: "0",
    flexShrink: "0",
    flexBasis: "32px",
    width: 32,
    height: 32,
    borderRadius: 4,
    objectFit: "cover",
    backgroundColor: colors.border,
    boxShadow: `0 0 0 1px color-mix(in srgb, ${colors.text} 28%, transparent)`,
  },
  // Beside the picture, which is taller than a ring, the one line to write stands lower.
  photoText: { paddingTop: 4 },
  photoHint: { marginLeft: 52 },
  message: { margin: 0, lineHeight: 1.5 },
  // The files that could not be added, one to a line.
  failed: { display: "flex", flexDirection: "column", gap: 4, color: colors.muted },
  fileName: { color: colors.text, overflowWrap: "anywhere" },
  problem: { paddingTop: 8, paddingBottom: 12, paddingInline: 20 },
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

/** What to do with the selected photo. */
function photoHint(p: EditPhoto): string {
  if (placed(p)) return "拖动地图上的邮票可以把它挪开，细线还指着拍摄地点；拖动圆点可以改拍摄地点。";
  if (p.offMap) return "这张照片不是在这张地图上拍的。在地图上点一下要贴它的地方。";
  return "这张照片里没有位置。在地图上点一下拍它的地方。";
}

export function StepList({
  editor,
  pictures,
  frame,
}: {
  editor: TripEditor;
  /** The photos' pictures by file, those read so far. */
  pictures: Pictures;
  /** The map's edges: a photo taken outside them waits for a place. */
  frame: BBox;
}) {
  const { trip, steps, pins, photos, selected, selectedPin, selectedPhoto } = editor;
  const gpxFile = useRef<HTMLInputElement>(null);
  const [gpxError, setGpxError] = useState<string | null>(null);
  // While the system's window to pick photos is open.
  const [picking, setPicking] = useState(false);
  // What the last photos picked came to, when some could not be added, or why none could.
  const [photoProblem, setPhotoProblem] = useState<PhotosAdded | string | null>(null);
  // A step, pin or photo just added is selected; keep it in view when the panel scrolls.
  const selectedRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // In some browsers scrolling returns a promise, which an effect must not.
    selectedRow.current?.scrollIntoView({ block: "nearest" });
  }, [selected, selectedPin, selectedPhoto, steps.length, pins.length, photos.length]);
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
  const addPhotos = async () => {
    setPicking(true);
    try {
      const added = await editor.addPhotos(frame);
      if (added?.failed.length) setPhotoProblem(added);
    } catch (err) {
      setPhotoProblem(errorText(err));
    } finally {
      setPicking(false);
    }
  };
  // Numbers follow the map, which numbers the steps that have a line.
  let n = 0;
  const numbers = steps.map((s) => (drawable(s) ? ++n : null));
  const at = steps.findIndex((s) => s.key === selected);
  const driven = driveMeters(steps);

  // Every change is saved by itself, so only a failure is worth a line.
  let problem: string | null = null;
  if (editor.routeError) problem = `连线失败：${editor.routeError}`;
  else if (editor.saveError) problem = `没保存上：${editor.saveError}`;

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
            <p {...stylex.props(ui.note, styles.lead)}>点「步行」或「开车」开始画，或导入手表记的 GPX 轨迹。</p>
          )}

          <ol {...stylex.props(styles.list)}>
            {steps.map((s, i) => {
              const on = s.key === selected;
              const number = numbers[i];
              // A drive, or a walk with no line yet, has no tools.
              const tooled = canSplit(s) || canErase(s) || canRedraw(s);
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
                  <span
                    aria-hidden
                    {...stylex.props(
                      styles.link,
                      s.mode === "drive" && styles.linkDrive,
                      i === steps.length - 1 && styles.linkNext,
                      on && styles.linkFromCard,
                      i + 1 === at && styles.linkToCard,
                    )}
                  />
                  {on ? (
                    <div {...stylex.props(styles.card)}>
                      <div {...stylex.props(styles.row, styles.cardRow)}>
                        {ring}
                        <div {...stylex.props(styles.text)}>
                          <input
                            value={s.note ?? ""}
                            placeholder="写一句备注"
                            aria-label="备注"
                            onChange={(e) => editor.setNote(s.key, e.target.value)}
                            {...stylex.props(styles.input)}
                          />
                          <span {...stylex.props(styles.sub, styles.cardSub)}>
                            {madeBy(s)} · {stepState(s)}
                          </span>
                        </div>
                      </div>
                      {tooled && (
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
                        </div>
                      )}
                      <p {...stylex.props(ui.note, styles.hint, !tooled && styles.hintAlone)}>
                        {hint(editor, s, number)}
                      </p>
                      <div {...stylex.props(styles.foot)}>
                        <button
                          type="button"
                          onClick={() => editor.deleteStep(s.key)}
                          {...stylex.props(styles.tool, styles.remove)}
                        >
                          <Icon name="trash" size={14} />
                          删除这一段
                        </button>
                      </div>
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
            <li {...stylex.props(styles.item)}>
              <div {...stylex.props(styles.row, styles.next)}>
                <span aria-hidden {...stylex.props(styles.ring, styles.nextRing)}>
                  <Icon name="plus" size={12} />
                </span>
                <div role="group" aria-label="加一段" {...stylex.props(styles.kinds)}>
                  <button
                    type="button"
                    onClick={() => editor.addStep("walk")}
                    {...stylex.props(styles.kind, styles.kindWalk)}
                  >
                    步行
                  </button>
                  <button
                    type="button"
                    onClick={() => editor.addStep("drive")}
                    {...stylex.props(styles.kind, styles.kindDrive)}
                  >
                    开车
                  </button>
                  <button type="button" onClick={() => gpxFile.current?.click()} {...stylex.props(styles.kind)}>
                    导入 GPX
                  </button>
                  <input ref={gpxFile} type="file" accept=".gpx" hidden onChange={(e) => void importGpx(e)} />
                </div>
              </div>
            </li>
          </ol>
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
                <span aria-hidden {...stylex.props(styles.ring, styles.pin, on && styles.pinOn)}>
                  <span {...stylex.props(styles.pinDot)} />
                </span>
              );
              return (
                <li key={p.id} ref={on ? selectedRow : undefined} {...stylex.props(styles.item)}>
                  {on ? (
                    <div {...stylex.props(styles.card)}>
                      <div {...stylex.props(styles.row, styles.cardRow)}>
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
                      <p {...stylex.props(ui.note, styles.hint, styles.hintAlone)}>
                        拖动地图上的圆点可以移动这个打点。
                      </p>
                      <div {...stylex.props(styles.foot)}>
                        <button
                          type="button"
                          onClick={() => editor.deletePin(p.id)}
                          {...stylex.props(styles.tool, styles.remove)}
                        >
                          <Icon name="trash" size={14} />
                          删除这个打点
                        </button>
                      </div>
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

        <section {...stylex.props(styles.section)}>
          <h2 {...stylex.props(styles.head)}>
            照片
            <span {...stylex.props(styles.count)}>{photos.length} 张</span>
            <button
              type="button"
              disabled={picking}
              onClick={() => void addPhotos()}
              {...stylex.props(styles.add, styles.headAdd)}
            >
              <Icon name="plus" size={13} />
              照片
            </button>
          </h2>

          <ol {...stylex.props(styles.list, styles.photos)}>
            {photos.map((p, i) => {
              const on = p.id === selectedPhoto;
              const src = pictures[p.file];
              // Until its picture is read, a box of its size.
              const thumb = src ? (
                <img src={src} alt="" {...stylex.props(styles.thumb)} />
              ) : (
                <span aria-hidden {...stylex.props(styles.thumb)} />
              );
              return (
                <li key={p.id} ref={on ? selectedRow : undefined} {...stylex.props(styles.item)}>
                  {on ? (
                    <div {...stylex.props(styles.card)}>
                      <div {...stylex.props(styles.row, styles.cardRow, styles.photoCardRow)}>
                        {thumb}
                        <div {...stylex.props(styles.text, styles.photoText)}>
                          <input
                            value={p.caption ?? ""}
                            placeholder="写一句话"
                            aria-label="写在邮票上的一句话"
                            onChange={(e) => editor.setCaption(p.id, e.target.value)}
                            {...stylex.props(styles.input)}
                          />
                        </div>
                      </div>
                      <p {...stylex.props(ui.note, styles.hint, styles.hintAlone, styles.photoHint)}>{photoHint(p)}</p>
                      <div {...stylex.props(styles.foot, styles.photoHint)}>
                        <button
                          type="button"
                          onClick={() => editor.deletePhoto(p.id)}
                          {...stylex.props(styles.tool, styles.remove)}
                        >
                          <Icon name="trash" size={14} />
                          删除这张照片
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={p.caption?.trim() ? undefined : `第 ${i + 1} 张照片`}
                      onClick={() => editor.selectPhoto(p.id)}
                      {...stylex.props(styles.row, styles.pick, styles.photoRow)}
                    >
                      {thumb}
                      <span {...stylex.props(styles.text)}>
                        {p.caption?.trim() && <span {...stylex.props(styles.title)}>{p.caption}</span>}
                        {!placed(p) && <span {...stylex.props(styles.sub, styles.waiting)}>还没放到地图上</span>}
                      </span>
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      {problem && <p {...stylex.props(ui.error, styles.problem)}>{problem}</p>}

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

      {photoProblem && (
        <Dialog labelledBy="photo-error-title" onClose={() => setPhotoProblem(null)}>
          <div {...stylex.props(ui.dialogBody)}>
            <h2 id="photo-error-title" {...stylex.props(ui.dialogTitle)}>
              {typeof photoProblem === "string" ? "没能加照片" : `有 ${photoProblem.failed.length} 个文件没加上`}
            </h2>
            {typeof photoProblem === "string" ? (
              <p {...stylex.props(styles.message)}>{photoProblem}。</p>
            ) : (
              <div {...stylex.props(styles.failed)}>
                {photoProblem.failed.map((f, i) => (
                  <p key={i} {...stylex.props(styles.message)}>
                    <span {...stylex.props(styles.fileName)}>{f.name}</span>：{f.error}
                  </p>
                ))}
                {photoProblem.added > 0 && (
                  <p {...stylex.props(styles.message)}>
                    其他 {photoProblem.added} 张已经{photoProblem.waiting ? "加上" : "贴到地图上"}。
                  </p>
                )}
              </div>
            )}
            <div {...stylex.props(ui.dialogActions)}>
              <Button variant="primary" data-autofocus onClick={() => setPhotoProblem(null)}>
                好
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </aside>
  );
}
