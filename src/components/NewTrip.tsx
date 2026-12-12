// The 新建出行 dialog: pick a park and a date, give a title. Esc or
// 取消 closes it; 新建 saves the empty trip and hands it back with its file.
import { useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, day, errorText, type ParkSummary, type TripFile } from "../api";
import { Button, Dialog, ui } from "../ui";
import { colors } from "../tokens.stylex";

const styles = stylex.create({
  field: { display: "flex", flexDirection: "column", gap: 6 },
  label: { fontSize: 12, fontWeight: 600, color: colors.muted },
  // Inputs and selects take the dialog's font, which a select does not by default.
  control: { fontFamily: "inherit", fontSize: "inherit", color: "inherit" },
});

export function NewTrip({
  parks,
  onCreated,
  onClose,
}: {
  parks: ParkSummary[];
  onCreated: (created: TripFile) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [parkId, setParkId] = useState(parks[0]?.id ?? "");
  const [date, setDate] = useState(() => day(new Date().toISOString()));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = !!parkId && !!date && !!title.trim() && !busy;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      onCreated(await api.createTrip(parkId, date, title.trim()));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog ref={ref} labelledBy="new-trip-title" onClose={onClose}>
      <form onSubmit={submit} {...stylex.props(ui.dialogBody)}>
        <h2 id="new-trip-title" {...stylex.props(ui.dialogTitle)}>
          新建出行
        </h2>
        <label {...stylex.props(styles.field)}>
          <span {...stylex.props(styles.label)}>公园</span>
          <select
            value={parkId}
            onChange={(e) => setParkId(e.target.value)}
            {...stylex.props(ui.textInput, styles.control)}
          >
            {parks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label {...stylex.props(styles.field)}>
          <span {...stylex.props(styles.label)}>日期</span>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            {...stylex.props(ui.textInput, styles.control)}
          />
        </label>
        <label {...stylex.props(styles.field)}>
          <span {...stylex.props(styles.label)}>标题</span>
          <input
            data-autofocus
            required
            placeholder="比如 Brown County 一日"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            {...stylex.props(ui.textInput, styles.control)}
          />
        </label>
        {error && <p {...stylex.props(ui.error)}>没有建成：{error}</p>}
        <div {...stylex.props(ui.dialogActions)}>
          <Button onClick={() => ref.current?.close()}>取消</Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            新建
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
