import * as stylex from "@stylexjs/stylex";
import { ui } from "../ui";
import type { Download } from "../hooks/useParks";
import { useElapsed } from "../hooks/useElapsed";
import { colors } from "../tokens.stylex";

const styles = stylex.create({
  // One line in a toolbar; the full text shows on hover.
  oneLine: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  bar: {
    position: "relative",
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.surface2,
    overflow: "hidden",
  },
  // Overpass gives no progress, so the bar only shows that work goes on.
  sweep: {
    position: "absolute",
    insetBlock: 0,
    width: "30%",
    borderRadius: 2,
    backgroundColor: colors.accent,
    animationName: stylex.keyframes({
      from: { left: "-30%" },
      to: { left: "100%" },
    }),
    animationDuration: "1.4s",
    animationIterationCount: "infinite",
    animationTimingFunction: "ease-in-out",
  },
});

/** "正在下载… 12 秒" with a moving bar, or the error once it failed. */
export function DownloadStatus({ download, oneLine = false }: { download: Download; oneLine?: boolean }) {
  const seconds = useElapsed(download.error ? undefined : download.startedAt);
  if (download.error) {
    const text = `下载失败：${download.error}`;
    return (
      <p title={text} {...stylex.props(ui.error, oneLine && styles.oneLine)}>
        {text}
      </p>
    );
  }
  const text = `正在下载步道、湖和道路… ${seconds} 秒（通常半分钟左右）`;
  return (
    <div>
      <p title={text} {...stylex.props(ui.note, oneLine && styles.oneLine)}>
        {text}
      </p>
      <div {...stylex.props(styles.bar)}>
        <div {...stylex.props(styles.sweep)} />
      </div>
    </div>
  );
}
