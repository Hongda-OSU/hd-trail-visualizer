// The hand-drawn map, with a trip over it if one is given, and zoom
// and pan. Trackpad: pinch zooms, two fingers pan. Mouse: drag pans.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { select } from "d3-selection";
import { zoom, zoomIdentity, zoomTransform, type D3ZoomEvent, type ZoomBehavior } from "d3-zoom";
import { renderBaseMap, trailName } from "../map/basemap";
import { TrailIndex } from "../map/hit";
import { expandBBox, makeProjection } from "../map/projection";
import { crayon } from "../map/styles";
import type { Park, Trip } from "../map/types";
import { Icon } from "../ui";
import { colors, shadows } from "../tokens.stylex";

const DOWNLOAD_MARGIN_M = 500;
const HOVER_PX = 8;
const MAX_ZOOM = 4;

/** How long zooming must stop before the map is redrawn, so a run of clicks redraws once. */
const REDRAW_DELAY_MS = 150;

/**
 * The zoom to draw the map at for a zoom on screen: the nearest power of
 * √2, so lines and names show within a fifth of their drawn size, and
 * names stay put while zooming within a step.
 */
function drawZoom(k: number): number {
  return Math.min(MAX_ZOOM, 2 ** (Math.round(Math.log2(k) * 2) / 2));
}

const styles = stylex.create({
  root: {
    position: "relative",
    flexGrow: "1",
    flexShrink: "1",
    flexBasis: "auto",
    minHeight: 0,
    overflow: "hidden",
    backgroundColor: colors.paper,
  },
  svg: { display: "block", width: "100%", height: "100%", cursor: "grab" },
  tip: {
    position: "absolute",
    pointerEvents: "none",
    paddingBlock: 4,
    paddingInline: 8,
    borderRadius: 6,
    backgroundColor: "rgba(28, 28, 30, 0.86)",
    color: "#ffffff",
    fontSize: 12,
    whiteSpace: "nowrap",
    transform: "translate(12px, -130%)",
  },
  zoom: {
    position: "absolute",
    right: 16,
    top: 16,
    display: "flex",
    flexDirection: "column",
    borderRadius: 10,
    backgroundColor: colors.surface,
    boxShadow: shadows.lifted,
    overflow: "hidden",
  },
  zoomButton: {
    width: 40,
    height: 40,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 0,
    borderBottomWidth: { default: 1, ":last-child": 0 },
    borderStyle: "solid",
    borderColor: colors.surface2,
    backgroundColor: { default: colors.surface, ":hover": colors.surface2 },
    cursor: "pointer",
  },
});

interface Hover {
  id: string;
  name: string | null;
  x: number;
  y: number;
}

export function MapCanvas({ park, trip }: { park: Park; trip?: Trip }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [drawing, setDrawing] = useState<{ zoom: number; svg: string } | null>(null);

  const frame = useMemo(() => expandBBox(park.bbox, DOWNLOAD_MARGIN_M), [park]);
  // Zoom 1's pixels: the zoom transform, hit testing and the hover line
  // work in them whatever zoom the map is drawn at.
  const proj = useMemo(() => makeProjection(frame), [frame]);
  const index = useMemo(() => new TrailIndex(park, proj), [park, proj]);
  const hovered = useMemo(() => {
    const f = hover && park.features.find((f) => f.id === hover.id);
    return f?.geometry.type === "LineString" ? f.geometry.coordinates.map(proj.project) : null;
  }, [hover, park, proj]);

  const fit = () => {
    const svg = svgRef.current!;
    const { width, height } = svg.getBoundingClientRect();
    const fitK = Math.min(width / proj.width, height / proj.height);
    const t = zoomIdentity.translate((width - proj.width * fitK) / 2, (height - proj.height * fitK) / 2).scale(fitK);
    return { fitK, t };
  };

  // Fits and draws before the first paint; with useEffect the map showed
  // for one frame unscaled in the top-left corner, then jumped.
  useLayoutEffect(() => {
    const svgEl = svgRef.current!;
    const svg = select(svgEl);
    const drawings = new Map<number, string>();
    const drawAt = (k: number) => {
      const z = drawZoom(k);
      let markup = drawings.get(z);
      if (markup === undefined) {
        markup = renderBaseMap(park, frame, crayon, { zoom: z, trip }).svg;
        drawings.set(z, markup);
      }
      setDrawing((d) => (d?.zoom === z && d.svg === markup ? d : { zoom: z, svg: markup }));
    };
    let redraw = 0;
    const { fitK, t } = fit();
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([fitK * 0.8, MAX_ZOOM])
      // Wheel events zoom only when pinching (ctrlKey); scrolling pans below.
      .filter((e: Event) => (e.type === "wheel" ? (e as WheelEvent).ctrlKey : !(e as MouseEvent).button))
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
    drawAt(fitK);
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
  }, [park, frame, proj, trip]);

  const zoomBy = (factor: number) => {
    if (zoomRef.current) select(svgRef.current!).call(zoomRef.current.scaleBy, factor);
  };
  const reset = () => {
    if (zoomRef.current) select(svgRef.current!).call(zoomRef.current.transform, fit().t);
  };

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.buttons) return;
    const rect = svgRef.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - rect.left, e.clientY - rect.top];
    const t = zoomTransform(svgRef.current!);
    const id = index.nearest(t.invert([x, y]), HOVER_PX / t.k);
    setHover(id ? { id, name: trailName(park, id), x, y } : null);
  };

  return (
    <div {...stylex.props(styles.root)}>
      <svg
        ref={svgRef}
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={trip ? `${trip.title}：${park.name} 的手绘路线图` : `${park.name} 的手绘地图`}
        {...stylex.props(styles.svg)}
      >
        <g ref={viewRef}>
          {drawing && <g transform={`scale(${1 / drawing.zoom})`} dangerouslySetInnerHTML={{ __html: drawing.svg }} />}
          {hovered && (
            <polyline
              points={hovered.map((p) => p.join(",")).join(" ")}
              fill="none"
              stroke={crayon.walk.stroke}
              strokeOpacity={0.55}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </g>
      </svg>
      {hover?.name && (
        <div {...stylex.props(styles.tip)} style={{ left: hover.x, top: hover.y }}>
          {hover.name}
        </div>
      )}
      <div {...stylex.props(styles.zoom)}>
        <button aria-label="放大" onClick={() => zoomBy(1.5)} {...stylex.props(styles.zoomButton)}>
          <Icon name="plus" />
        </button>
        <button aria-label="缩小" onClick={() => zoomBy(1 / 1.5)} {...stylex.props(styles.zoomButton)}>
          <Icon name="minus" />
        </button>
        <button aria-label="显示整个公园" onClick={reset} {...stylex.props(styles.zoomButton)}>
          <Icon name="fit" />
        </button>
      </div>
    </div>
  );
}
