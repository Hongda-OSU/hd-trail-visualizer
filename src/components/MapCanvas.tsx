// The hand-drawn map, with a trip over it if one is given, and zoom
// and pan. Trackpad: pinch zooms, two fingers pan. Mouse: drag pans,
// or draws a stroke when `onStroke` is given, or rubs out when
// `onErase` is given, and then pans with Space held; a click without a
// drag places a point when `onPick` is given; dragging a handle moves it.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { select } from "d3-selection";
import { zoom, zoomIdentity, zoomTransform, type D3ZoomEvent, type ZoomBehavior } from "d3-zoom";
import { groundMarkup, renderBaseMap, trailName } from "../map/basemap";
import { spreadDots } from "../map/dots";
import { TrailIndex } from "../map/hit";
import { expandBBox, makeProjection } from "../map/projection";
import { isDark } from "../map/styles";
import { fontFamily } from "../map/svg";
import type { TripDrawing } from "../map/trip";
import type { BBox, LngLat, Park } from "../map/types";
import { useGround } from "../hooks/useGround";
import { useLook } from "../hooks/useLook";
import { colors } from "../tokens.stylex";

const DOWNLOAD_MARGIN_M = 500;
const HOVER_PX = 8;
const MAX_ZOOM = 4;
/** A placed point snaps to trails this many pixels away on screen. */
const PICK_PX = 25;
/**
 * A stroke snaps to trails this many pixels away: a hand tracing a long
 * walk zoomed out strays farther than it places a point, as much as 47
 * pixels in a 10 km loop traced at Brown County.
 */
const STROKE_PICK_PX = 50;
/** The eraser's reach on screen, in pixels. */
const ERASE_PX = 12;
/** A press that moves less than this is still a click. */
const CLICK_PX = 4;
/** A stroke keeps a point once the pointer is this far from the last one kept. */
const STROKE_STEP_PX = 2;

/** How long zooming must stop before the map is redrawn, so a run of clicks redraws once. */
const REDRAW_DELAY_MS = 150;

/**
 * Swallows the click that may follow a release, as d3's drag does. The
 * browser sends it in the same turn as the mouseup, or not at all when
 * the press and the release were on different elements; a flag kept
 * for it would then eat the next real click.
 */
function swallowClick() {
  const stop = (e: MouseEvent) => e.stopPropagation();
  window.addEventListener("click", stop, true);
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

/**
 * Lines, step numbers and handles show at this share of their drawn
 * size at every zoom, as names do at theirs: zooming in shows more of
 * the ground, not a thicker pen. At full size a whole park in a small
 * window would be covered in lines.
 */
const INK = 0.7;
/**
 * Names show at this share of their drawn size in every park and at
 * every zoom: a big park opens far out and a small one close in, and
 * their names should still be one size.
 */
const NAME_SHARE = 0.85;
/**
 * Step numbers show at this share of their drawn size, 22 pixels
 * across: the digit is then about as big as a route's name.
 */
const NUMBER_SHARE = 0.58;
/** How wide a numbered dot shows, in pixels, and the room kept between two of them. */
const DOT_PX = 17;
const DOT_GAP_PX = 1.5;
/** The most drawings kept for zooms already shown. */
const MAX_DRAWINGS = 24;

/** The zoom to draw the map at for a zoom on screen, so that shown there its lines are at `INK` of their size. */
function drawZoom(k: number): number {
  return k / INK;
}

/**
 * The zoom that decides what is drawn at a zoom on screen: the one the
 * map would be drawn at were its lines at full size from zoom 1 up and
 * at `INK` of it far out, to the nearest power of √2. A park that opens
 * near zoom 1 draws what M0 drew; from about 0.6 down small things are
 * left out, and from about 1.2 up minor roads and ditches join.
 */
function detailZoom(k: number): number {
  const full = k / Math.min(1, Math.max(INK, k));
  return 2 ** (Math.round(Math.log2(full) * 2) / 2);
}

/** How much bigger to draw names at zoom `z` so they show at `NAME_SHARE` of their size at `k` on screen. */
function nameScale(k: number, z: number): number {
  return Math.round(((NAME_SHARE * z) / k) * 100) / 100;
}

/** How much smaller to draw step numbers so they show at `NUMBER_SHARE` of their size. */
const NUMBER_SCALE = Math.round((NUMBER_SHARE / INK) * 100) / 100;

/** Whether two trips draw the same, with each line compared by identity. */
function sameDrawing(a: TripDrawing | undefined, b: TripDrawing | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.pins !== b.pins || a.steps.length !== b.steps.length) return false;
  return a.steps.every((s, i) => {
    const t = b.steps[i];
    return s.mode === t.mode && s.path === t.path && s.freeRanges === t.freeRanges;
  });
}

/** A dot drawn over the map, the same size on screen at any zoom. */
export interface Mark {
  at: LngLat;
  color: string;
}

/**
 * A place drawn as a ring with its number in it, as a list beside the
 * map numbers it: the same size on screen at any zoom, and moved off
 * another dot it would cover.
 */
export interface Dot {
  at: LngLat;
  label: string;
  /** Filled with the walk colour, as the way to it is lit. */
  lit?: boolean;
}

/** A point that can be dragged; drawn as a ring, the same size on screen at any zoom. */
export type Handle = Mark;

/** A box in zoom 1's pixels: left, top, right, bottom. */
type Box = [number, number, number, number];

/** Whether a pointer event began on a handle. */
const onHandle = (e: Event) => e.target instanceof Element && !!e.target.closest("[data-handle]");

const styles = stylex.create({
  root: {
    position: "relative",
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minHeight: 0,
    overflow: "hidden",
  },
  // Past the park's frame the look's paper goes on.
  ground: (paper: string) => ({ backgroundColor: paper }),
  // The attribution, in the map's corner.
  credit: {
    position: "absolute",
    right: 8,
    bottom: 6,
    paddingBlock: 1,
    paddingInline: 6,
    borderRadius: 4,
    backgroundColor: "rgba(251, 247, 238, 0.9)",
    color: colors.window,
    fontSize: 11,
    pointerEvents: "none",
  },
  creditOnDark: { backgroundColor: "rgba(37, 34, 27, 0.86)", color: colors.text },
  svg: { display: "block", width: "100%", height: "100%", cursor: "grab" },
  picking: { cursor: "crosshair" },
  panning: { cursor: "grab" },
  handle: { cursor: "move" },
  tip: {
    position: "absolute",
    pointerEvents: "none",
    paddingBlock: 4,
    paddingInline: 8,
    borderRadius: 6,
    // Dark on a light map, like the chrome around it.
    backgroundColor: colors.window,
    color: colors.text,
    fontSize: 12,
    // A trail on two routes names each on a line of its own.
    whiteSpace: "pre",
    transform: "translate(12px, -130%)",
  },
  // Light on a dark map, where the chrome's own dark would not show.
  tipOnDark: { backgroundColor: colors.text, color: colors.window },
});

interface Hover {
  id: string;
  name: string | null;
  x: number;
  y: number;
}

export function MapCanvas({
  park,
  trip,
  marks = [],
  dots = [],
  onPick,
  onStroke,
  handles = [],
  onDragHandle,
  onErase,
  focus,
  credit = false,
  highlight,
  trace,
}: {
  park: Park;
  trip?: TripDrawing;
  marks?: Mark[];
  /** Numbered places, given nearest first: where two meet, the nearer is drawn on top. */
  dots?: Dot[];
  /** Called with where a click landed and how far, in metres, it may snap. */
  onPick?: (at: LngLat, snapM: number) => void;
  /**
   * Called with a line drawn by dragging and how far, in metres, it may
   * snap; the line shows until the trip's lines change, or until the
   * returned promise settles.
   */
  onStroke?: (drawn: LngLat[], snapM: number) => void | Promise<void>;
  handles?: Handle[];
  /** Called with handle `i`, where it is dragged to and how far it may snap, once a frame; `done` as it is let go. */
  onDragHandle?: (i: number, at: LngLat, snapM: number, done: boolean) => void;
  /**
   * Called with the line the eraser was dragged along, or the spot it was
   * clicked, how far it reaches and how far a point may snap, all in
   * metres; what it rubs out shows faded until the returned promise settles.
   */
  onErase?: (track: LngLat[], radiusM: number, snapM: number) => void | Promise<void>;
  /** Where the map opens, such as a park's waymarked routes; else the whole park. */
  focus?: BBox;
  /** Write the OpenStreetMap attribution in the map's corner. */
  credit?: boolean;
  /** Ways to light up as the pointer does a trail, such as a route picked from a list. */
  highlight?: string[];
  /** A line to light up the same way, such as the way to a place picked from a list. */
  trace?: LngLat[];
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [drawing, setDrawing] = useState<{ zoom: number; svg: string } | null>(null);
  // The zoom on screen when the map was last drawn; numbered dots are sized and spread for it.
  const [shownK, setShownK] = useState(1);
  const tripRef = useRef(trip);
  const [picked] = useLook();
  // The look as this park can show it, with its picture of the ground once that is read.
  const { look, ground } = useGround(park, picked);
  // Read as the map is drawn; a new look or picture redraws without refitting.
  const lookRef = useRef({ look, ground });
  const dark = isDark(look);
  // Whose picture it is, beside the map's own attribution.
  const pictureCredit = ground && (look.ground?.kind === "aerial" ? "影像 USGS" : "地形 USGS");
  // Read by the zoom behaviour, which is set up once per park.
  const tracing = useRef(false);
  const space = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  // The stroke being drawn, or just drawn and not yet on the map, in zoom 1's pixels.
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  // Where the eraser is being dragged, until what it rubs out is gone, and where the pointer is; in zoom 1's pixels.
  const [rub, setRub] = useState<[number, number][] | null>(null);
  const [eraser, setEraser] = useState<[number, number] | null>(null);
  // The drawings of `trip` at each zoom drawn so far.
  // Drawings by draw zoom and name scale.
  const drawn = useRef<{ trip?: TripDrawing; byZoom: Map<string, string> }>({ byZoom: new Map() });

  const frame = useMemo(() => expandBBox(park.bbox, DOWNLOAD_MARGIN_M), [park]);
  // Zoom 1's pixels: the zoom transform, hit testing and the hover line
  // work in them whatever zoom the map is drawn at.
  const proj = useMemo(() => makeProjection(frame), [frame]);
  // Laid once under the lines, in zoom 1's pixels, and left there as they are redrawn.
  const groundSvg = useMemo(() => (ground ? groundMarkup(look, proj, ground) : ""), [look, proj, ground]);
  const index = useMemo(() => new TrailIndex(park, proj), [park, proj]);
  const hovered = useMemo(() => {
    const f = hover && park.features.find((f) => f.id === hover.id);
    return f?.geometry.type === "LineString" ? f.geometry.coordinates.map(proj.project) : null;
  }, [hover, park, proj]);
  const lit = useMemo(() => {
    const ids = new Set(highlight);
    const ways = park.features.flatMap((f) =>
      ids.has(f.id) && f.geometry.type === "LineString" ? [f.geometry.coordinates.map(proj.project)] : [],
    );
    return trace ? [...ways, trace.map(proj.project)] : ways;
  }, [highlight, trace, park, proj]);

  // The numbered dots in zoom 1's pixels, spread apart as far as they show now.
  const dotsAt = useMemo(() => {
    const onScreen = dots.map((d): [number, number] => {
      const [x, y] = proj.project(d.at);
      return [x * shownK, y * shownK];
    });
    return spreadDots(onScreen, DOT_PX + DOT_GAP_PX).map(([x, y]) => [x / shownK, y / shownK]);
  }, [dots, proj, shownK]);

  // Where the map opens, in zoom 1's pixels.
  const focusBox = useMemo((): Box | undefined => {
    if (!focus) return undefined;
    const [x0, y0] = proj.project([focus[0], focus[3]]);
    const [x1, y1] = proj.project([focus[2], focus[1]]);
    return [x0, y0, x1, y1];
  }, [focus, proj]);

  /**
   * The transform that shows `box`, in zoom 1's pixels, as big as fits
   * and centred, and the zoom that shows the whole park, the default box.
   */
  const fit = (box: Box = [0, 0, proj.width, proj.height]) => {
    const { width, height } = svgRef.current!.getBoundingClientRect();
    const fitK = Math.min(width / proj.width, height / proj.height);
    const [x0, y0, x1, y1] = box;
    const k = Math.min(MAX_ZOOM, width / (x1 - x0), height / (y1 - y0));
    const t = zoomIdentity.translate(width / 2 - ((x0 + x1) / 2) * k, height / 2 - ((y0 + y1) / 2) * k).scale(k);
    return { fitK, t };
  };

  const drawAt = useCallback(
    (k: number) => {
      const z = drawZoom(k);
      const names = nameScale(k, z);
      const key = `${z}/${names}`;
      const { byZoom } = drawn.current;
      let markup = byZoom.get(key);
      if (markup === undefined) {
        markup = renderBaseMap(park, frame, lookRef.current.look, {
          zoom: z,
          detail: detailZoom(k),
          nameScale: names,
          numberScale: NUMBER_SCALE,
          trip: tripRef.current,
          ground: lookRef.current.ground && { ...lookRef.current.ground, laid: true },
        }).svg;
        if (byZoom.size >= MAX_DRAWINGS) byZoom.clear();
        byZoom.set(key, markup);
      }
      setDrawing((d) => (d?.zoom === z && d.svg === markup ? d : { zoom: z, svg: markup }));
      setShownK(k);
    },
    [park, frame],
  );

  // Fits and draws before the first paint; with useEffect the map showed
  // for one frame unscaled in the top-left corner, then jumped.
  useLayoutEffect(() => {
    const svgEl = svgRef.current!;
    const svg = select(svgEl);
    drawn.current = { trip: tripRef.current, byZoom: new Map() };
    let redraw = 0;
    const { fitK, t } = fit(focusBox);
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([fitK * 0.8, MAX_ZOOM])
      .clickDistance(CLICK_PX)
      // Wheel events zoom only when pinching (ctrlKey); scrolling pans below.
      // A drag draws instead when tracing, unless Space is held, and on
      // a handle moves the handle.
      .filter((e: Event) =>
        e.type === "wheel"
          ? (e as WheelEvent).ctrlKey
          : !(e as MouseEvent).button && (space.current || (!tracing.current && !onHandle(e))),
      )
      .on("zoom", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
        viewRef.current?.setAttribute("transform", e.transform.toString());
        setHover(null);
      })
      .on("end", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
        clearTimeout(redraw);
        redraw = window.setTimeout(() => drawAt(e.transform.k), REDRAW_DELAY_MS);
      });
    zoomRef.current = behavior;
    svg.call(behavior).on("dblclick.zoom", null);
    behavior.transform(svg, t);
    clearTimeout(redraw);
    drawAt(t.k);
    const pan = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      const { k } = zoomTransform(svgEl);
      behavior.translateBy(svg, -e.deltaX / k, -e.deltaY / k);
    };
    svgEl.addEventListener("wheel", pan, { passive: false });
    return () => {
      clearTimeout(redraw);
      svgEl.removeEventListener("wheel", pan);
      svg.on(".zoom", null);
    };
    // `fit` reads only refs and `proj`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [park, frame, proj, focusBox, drawAt]);

  // An edited trip redraws where the map is now, without refitting it;
  // a stroke just drawn shows until then.
  useLayoutEffect(() => {
    tripRef.current = trip;
    if (sameDrawing(drawn.current.trip, trip)) return;
    drawn.current = { trip, byZoom: new Map() };
    drawAt(zoomTransform(svgRef.current!).k);
    setStroke(null);
  }, [trip, drawAt]);

  // Another look redraws where the map is now, too.
  useLayoutEffect(() => {
    if (lookRef.current.look === look && lookRef.current.ground === ground) return;
    lookRef.current = { look, ground };
    drawn.current = { trip: drawn.current.trip, byZoom: new Map() };
    drawAt(zoomTransform(svgRef.current!).k);
  }, [look, ground, drawAt]);

  useLayoutEffect(() => {
    tracing.current = !!onStroke || !!onErase;
  }, [onStroke, onErase]);

  // As the window resizes, the map keeps its zoom and the ground at its
  // centre, and can still zoom out to a little less than the whole park.
  useEffect(() => {
    const svgEl = svgRef.current!;
    let { width, height } = svgEl.getBoundingClientRect();
    const observer = new ResizeObserver(() => {
      const now = svgEl.getBoundingClientRect();
      const behavior = zoomRef.current;
      if (!behavior || !now.width || !now.height || (now.width === width && now.height === height)) return;
      const t = zoomTransform(svgEl);
      const moved = zoomIdentity.translate(t.x + (now.width - width) / 2, t.y + (now.height - height) / 2).scale(t.k);
      [width, height] = [now.width, now.height];
      behavior.scaleExtent([Math.min(width / proj.width, height / proj.height) * 0.8, MAX_ZOOM]);
      select(svgEl).call(behavior.transform, moved);
    });
    observer.observe(svgEl);
    return () => observer.disconnect();
  }, [proj]);

  // Space held with the pointer over the map pans it; elsewhere, and in
  // a text box, Space does what it always does.
  const overMap = useRef(false);
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest("input, textarea, select");
    const hold = (held: boolean) => {
      space.current = held;
      setSpaceHeld(held);
    };
    const down = (e: KeyboardEvent) => {
      if (e.key !== " " || typing(e) || !overMap.current) return;
      e.preventDefault();
      if (!space.current) hold(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== " " || !space.current) return;
      e.preventDefault();
      hold(false);
    };
    const blur = () => space.current && hold(false);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const zoomBy = (factor: number) => {
    if (zoomRef.current) select(svgRef.current!).call(zoomRef.current.scaleBy, factor);
  };
  const reset = () => {
    if (zoomRef.current) select(svgRef.current!).call(zoomRef.current.transform, fit().t);
  };

  // ⌘+ and ⌘− zoom in and out and ⌘0 shows the whole park, as in
  // Preview and Maps; the map keeps no buttons for them.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "=" || e.key === "+") zoomBy(1.5);
      else if (e.key === "-") zoomBy(1 / 1.5);
      else if (e.key === "0") reset();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
    // `zoomBy` and `reset` read only refs and `proj`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proj]);

  /** Where a pointer event is, in zoom 1's pixels. */
  const mapPoint = (e: { clientX: number; clientY: number }): [number, number] => {
    const rect = svgRef.current!.getBoundingClientRect();
    return zoomTransform(svgRef.current!).invert([e.clientX - rect.left, e.clientY - rect.top]);
  };
  const snapM = (px = PICK_PX) => px / (proj.pxPerM * zoomTransform(svgRef.current!).k);

  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (onPick) onPick(proj.invert(mapPoint(e)), snapM());
  };

  // Moves handle `i` with the pointer while the button is down, anywhere
  // in the window; a press that does not move leaves it be.
  const dragHandle = (i: number, e: React.MouseEvent, onDrag: NonNullable<typeof onDragHandle>) => {
    const start = [e.clientX, e.clientY];
    let moved = false;
    let frame = 0;
    let latest: MouseEvent | null = null;
    const move = (ev: MouseEvent) => {
      moved ||= Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) >= CLICK_PX;
      if (!moved) return;
      latest = ev;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (latest) onDrag(i, proj.invert(mapPoint(latest)), snapM(), false);
      });
    };
    const up = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      cancelAnimationFrame(frame);
      // Pressing a handle never places a point, moved or not.
      swallowClick();
      if (moved) onDrag(i, proj.invert(mapPoint(ev)), snapM(), true);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Rubs out along the pointer while the button is down, anywhere in
  // the window; a press that does not move rubs out where it is.
  const rubOut = (e: React.MouseEvent, erase: NonNullable<typeof onErase>) => {
    const start = [e.clientX, e.clientY];
    let points = [mapPoint(e)];
    let moved = false;
    setRub(points);
    const move = (ev: MouseEvent) => {
      moved ||= Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) >= CLICK_PX;
      const p = mapPoint(ev);
      setEraser(p);
      const [x, y] = points[points.length - 1];
      if (Math.hypot(p[0] - x, p[1] - y) * zoomTransform(svgRef.current!).k < STROKE_STEP_PX) return;
      points = [...points, p];
      setRub(points);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      if (moved) swallowClick();
      void Promise.resolve(erase(points.map(proj.invert), snapM(ERASE_PX), snapM())).finally(() => setRub(null));
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Draws a stroke while the button is down, anywhere in the window.
  const onMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button || space.current) return;
    const handle = e.target instanceof Element && e.target.closest("[data-handle]");
    if (handle && onDragHandle) return dragHandle(Number(handle.getAttribute("data-handle")), e, onDragHandle);
    if (onErase) return rubOut(e, onErase);
    if (!onStroke) return;
    setStroke(null);
    const start = [e.clientX, e.clientY];
    let points = [mapPoint(e)];
    let drawing = false;
    const add = (ev: MouseEvent) => {
      const p = mapPoint(ev);
      const [x, y] = points[points.length - 1];
      if (Math.hypot(p[0] - x, p[1] - y) * zoomTransform(svgRef.current!).k < STROKE_STEP_PX) return;
      points = [...points, p];
      setStroke(points);
    };
    const move = (ev: MouseEvent) => {
      drawing ||= Math.hypot(ev.clientX - start[0], ev.clientY - start[1]) >= CLICK_PX;
      if (drawing) add(ev);
    };
    const up = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      if (!drawing) return;
      add(ev);
      swallowClick();
      if (points.length < 2) return;
      const shown = points;
      const done = onStroke(points.map(proj.invert), snapM(STROKE_PICK_PX));
      if (done) void done.finally(() => setStroke((now) => (now === shown ? null : now)));
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.buttons) return;
    if (onErase) setEraser(mapPoint(e));
    const rect = svgRef.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - rect.left, e.clientY - rect.top];
    const t = zoomTransform(svgRef.current!);
    const id = index.nearest(t.invert([x, y]), HOVER_PX / t.k);
    setHover(id ? { id, name: trailName(park, id), x, y } : null);
  };

  return (
    <div {...stylex.props(styles.root, styles.ground(look.paper))}>
      <svg
        ref={svgRef}
        onClick={onClick}
        onMouseDown={onMouseDown}
        onMouseMove={onMove}
        onMouseEnter={() => (overMap.current = true)}
        onMouseLeave={() => {
          overMap.current = false;
          setHover(null);
          setEraser(null);
        }}
        role="img"
        aria-label={`${park.name} 的手绘地图`}
        {...stylex.props(styles.svg, (onPick || onStroke || onErase) && styles.picking, spaceHeld && styles.panning)}
      >
        <g ref={viewRef}>
          {groundSvg && <g dangerouslySetInnerHTML={{ __html: groundSvg }} />}
          {drawing && <g transform={`scale(${1 / drawing.zoom})`} dangerouslySetInnerHTML={{ __html: drawing.svg }} />}
          {[...lit, ...(hovered ? [hovered] : [])].map((line, i) => (
            <polyline
              key={i}
              points={line.map((p) => p.join(",")).join(" ")}
              fill="none"
              stroke={look.walk.stroke}
              strokeOpacity={0.9}
              // The trail under it shows at `INK` of its width, so the highlight does too.
              strokeWidth={6 * INK}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {dots
            .map((d, i) => ({ ...d, i }))
            // The far ones first and the lit one last, so it is never under another.
            .sort((a, b) => Number(!!a.lit) - Number(!!b.lit) || b.i - a.i)
            .map((d) => {
              const [x, y] = dotsAt[d.i];
              // On a dark map the walk colour is bright, and white on it would not read.
              const text = d.lit ? (dark ? look.paper : "#ffffff") : look.ink;
              return (
                <g
                  key={d.i}
                  transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(1 / shownK).toFixed(4)})`}
                  pointerEvents="none"
                >
                  <circle
                    r={DOT_PX / 2}
                    fill={d.lit ? look.walk.stroke : look.paper}
                    stroke={d.lit ? look.paper : look.ink}
                    strokeWidth={1.2}
                  />
                  <text
                    y={3.9}
                    textAnchor="middle"
                    fontFamily={fontFamily(look, d.label)}
                    fontSize={d.label.length > 1 ? 11.5 : 12.5}
                    fill={text}
                  >
                    {d.label}
                  </text>
                </g>
              );
            })}
          {stroke && (
            <polyline
              points={stroke.map((p) => p.join(",")).join(" ")}
              fill="none"
              stroke={look.walk.stroke}
              strokeOpacity={0.7}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {rub && (
            // Paper over what is being rubbed out; a click's one point is a dot.
            <path
              d={`M${rub.map((p) => p.join(" ")).join("L")}${rub.length === 1 ? "h0.001" : ""}`}
              fill="none"
              stroke={look.paper}
              strokeOpacity={0.75}
              strokeWidth={2 * ERASE_PX}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {onErase && eraser && !spaceHeld && (
            <path
              d={`M${eraser.join(" ")}h0.001`}
              stroke={look.ink}
              strokeOpacity={0.2}
              strokeWidth={2 * ERASE_PX}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
            />
          )}
          {marks.map((m, i) => {
            const [x, y] = proj.project(m.at);
            // A zero-length line with round caps is a dot that keeps its size.
            return (
              <path
                key={i}
                d={`M${x} ${y}h0`}
                stroke={m.color}
                strokeWidth={12 * INK}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          {handles.map((h, i) => {
            const [x, y] = proj.project(h.at);
            // Not quite zero long, so its round caps take the pointer too.
            const d = `M${x} ${y}h0.001`;
            return (
              <g key={i} data-handle={i} {...stylex.props(styles.handle)}>
                <path
                  d={d}
                  stroke={h.color}
                  strokeWidth={16 * INK}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d={d}
                  stroke="#ffffff"
                  strokeWidth={8 * INK}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </g>
      </svg>
      {(credit || pictureCredit) && (
        <span {...stylex.props(styles.credit, dark && styles.creditOnDark)}>
          {[credit && "© OpenStreetMap contributors", pictureCredit].filter(Boolean).join(" · ")}
        </span>
      )}
      {hover?.name && (
        <div {...stylex.props(styles.tip, dark && styles.tipOnDark)} style={{ left: hover.x, top: hover.y }}>
          {hover.name}
        </div>
      )}
    </div>
  );
}
