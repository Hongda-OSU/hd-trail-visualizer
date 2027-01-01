// The switch between the looks maps are shown in. It floats over the
// top right corner of the map it changes, as a map app's does; the box
// the map is in must be positioned.
import * as stylex from "@stylexjs/stylex";
import { useLook } from "../hooks/useLook";
import { LOOKS } from "../map/styles";
import { shadows } from "../tokens.stylex";
import { Segmented } from "../ui";

const OPTIONS = LOOKS.map((l) => ({ value: l.id, label: l.name }));

const styles = stylex.create({
  // Over the map, under the page's windows and menus.
  float: {
    position: "absolute",
    top: 12,
    right: 12,
    zIndex: 1,
    display: "flex",
    borderRadius: 8,
    boxShadow: shadows.lifted,
  },
});

export function LookSwitch() {
  const [look, setLook] = useLook();
  return (
    <div {...stylex.props(styles.float)}>
      <Segmented label="地图外观" options={OPTIONS} value={look.id} onChange={setLook} />
    </div>
  );
}
