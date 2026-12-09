// The hand-drawn map with zoom and pan. Trackpad: pinch zooms, two
// fingers pan. Mouse: drag pans.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { select } from "d3-selection";
import { zoom, zoomIdentity, zoomTransform, type D3ZoomEvent, type ZoomBehavior } from "d3-zoom";
import { renderBaseMap, trailName } from "../map/basemap";
import { TrailIndex } from "../map/hit";
import { expandBBox } from "../map/projection";
import { crayon } from "../map/styles";
import type { Park } from "../map/types";
import { Icon } from "../ui";
import { colors, shadows } from "../tokens.stylex";

const DOWNLOAD_MARGIN_M = 500;
const HOVER_PX = 8;
const MAX_ZOOM = 4;

// Zoomed out below 1, lines keep their zoom-1 width on screen and labels
// their zoom-1 size (see `keepLabelSize`), so the whole park stays
// readable; from 1 up the map scales as drawn, which is what exports
// show. Plain CSS because StyleX cannot reach into the generated SVG.
const ZOOMED_OUT_CSS = ".zoomed-out path { vector-effect: non-scaling-stroke; }";

/**
 * Scales each label by 1/k about its own anchor. WebKit ignores
 * `transform-box` on SVG text, so CSS would scale them about the map's
 * corner instead.
 */
function keepLabelSize(view: SVGGElement) {
  const labels = [...view.querySelectorAll<SVGTextElement>('[data-layer="labels"] text')].map((el) => ({
    el,
    x: el.getAttribute("x"),
    y: el.getAttribute("y"),
  }));
  let last = 1;
  return (k: number) => {
    const s = Math.max(1, 1 / k);
    if (s === last) return;
    last = s;
    for (const { el, x, y } of labels) {
      if (s === 1) el.removeAttribute("transform");
      else el.setAttribute("transform", `translate(${x} ${y}) scale(${s}) translate(${-x!} ${-y!})`);
    }
  };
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

export function MapCanvas({ park }: { park: Park }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  const base = useMemo(() => renderBaseMap(park, expandBBox(park.bbox, DOWNLOAD_MARGIN_M), crayon), [park]);
  const index = useMemo(() => new TrailIndex(park, base.proj), [park, base]);
  const hovered = useMemo(() => {
    const f = hover && park.features.find((f) => f.id === hover.id);
    return f?.geometry.type === "LineString" ? f.geometry.coordinates.map(base.proj.project) : null;
  }, [hover, park, base]);

  const fit = () => {
    const svg = svgRef.current!;
    const { width, height } = svg.getBoundingClientRect();
    const fitK = Math.min(width / base.proj.width, height / base.proj.height);
    const t = zoomIdentity
      .translate((width - base.proj.width * fitK) / 2, (height - base.proj.height * fitK) / 2)
      .scale(fitK);
    return { fitK, t };
  };

  // Fits before the first paint; with useEffect the map showed for one
  // frame unscaled in the top-left corner, then jumped.
  useLayoutEffect(() => {
    const svgEl = svgRef.current!;
    const svg = select(svgEl);
    const sizeLabels = keepLabelSize(viewRef.current!);
    const { fitK, t } = fit();
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([fitK * 0.8, MAX_ZOOM])
      // Wheel events zoom only when pinching (ctrlKey); scrolling pans below.
      .filter((e: Event) => (e.type === "wheel" ? (e as WheelEvent).ctrlKey : !(e as MouseEvent).button))
      .on("zoom", (e: D3ZoomEvent<SVGSVGElement, unknown>) => {
        const view = viewRef.current;
        if (view) {
          view.setAttribute("transform", e.transform.toString());
          view.classList.toggle("zoomed-out", e.transform.k < 1);
        }
        sizeLabels(e.transform.k);
        setHover(null);
      });
    zoomRef.current = behavior;
    svg.call(behavior).on("dblclick.zoom", null);
    behavior.transform(svg, t);
    const pan = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      const { k } = zoomTransform(svgEl);
      behavior.translateBy(svg, -e.deltaX / k, -e.deltaY / k);
    };
    svgEl.addEventListener("wheel", pan, { passive: false });
    return () => {
      svgEl.removeEventListener("wheel", pan);
      svg.on(".zoom", null);
    };
    // `fit` reads only refs and `base`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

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
        aria-label={`${park.name} 的手绘地图`}
        {...stylex.props(styles.svg)}
      >
        <style>{ZOOMED_OUT_CSS}</style>
        <g ref={viewRef}>
          <g dangerouslySetInnerHTML={{ __html: base.svg }} />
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
