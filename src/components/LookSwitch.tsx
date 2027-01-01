// The switch on a map page's toolbar between the looks maps are shown in.
import { useLook } from "../hooks/useLook";
import { LOOKS } from "../map/styles";
import { Segmented } from "../ui";

const OPTIONS = LOOKS.map((l) => ({ value: l.id, label: l.name }));

export function LookSwitch() {
  const [look, setLook] = useLook();
  return <Segmented label="地图外观" options={OPTIONS} value={look.id} onChange={setLook} />;
}
