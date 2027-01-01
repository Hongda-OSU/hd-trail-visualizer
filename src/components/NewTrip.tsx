// The 新建出行 dialog: pick a park and a date, and give a title or leave
// it to be the park's name. Esc or 取消 closes it; 新建 saves the empty
// trip and hands it back with its file.
import { useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, day, errorText, type ParkSummary, type TripEntry, type TripFile } from "../api";
import { Button, DateField, Dialog, Select, ui } from "../ui";

const styles = stylex.create({
  form: { display: "flex", flexDirection: "column", gap: 10 },
  // The heading stands a little off the rows.
  heading: { marginBottom: 6 },
  actions: { paddingTop: 8 },
});

export function NewTrip({
  parks,
  trips,
  onCreated,
  onClose,
}: {
  parks: ParkSummary[];
  /** The trips there are, to say how often each park was visited. */
  trips: TripEntry[];
  onCreated: (created: TripFile) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [parkId, setParkId] = useState(parks[0]?.id ?? "");
  const [date, setDate] = useState(() => day(new Date().toISOString()));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const park = parks.find((p) => p.id === parkId);
  const ready = !!park && !!date && !busy;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      // A trip always has a title: its park's name when none is given.
      onCreated(await api.createTrip(park.id, date, title.trim() || park.name));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const options = parks.map((p) => {
    const visits = trips.filter((t) => !("error" in t) && t.parkId === p.id).length;
    return { value: p.id, label: p.name, note: visits ? `${visits} 次出行` : "还没去过" };
  });
  return (
    <Dialog ref={ref} labelledBy="new-trip-title" onClose={onClose}>
      <form onSubmit={submit} {...stylex.props(styles.form)}>
        <h2 id="new-trip-title" {...stylex.props(ui.dialogTitle, styles.heading)}>
          新建出行
        </h2>
        <Select label="公园" value={parkId} options={options} onChange={setParkId} />
        <DateField label="日期" value={date} onChange={setDate} />
        <label {...stylex.props(ui.field)}>
          <span {...stylex.props(ui.fieldLabel)}>标题</span>
          <input
            data-autofocus
            placeholder={park ? `不填就叫 ${park.name}` : undefined}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            {...stylex.props(ui.control)}
          />
        </label>
        {error && <p {...stylex.props(ui.error)}>没有建成：{error}</p>}
        <div {...stylex.props(ui.dialogActions, styles.actions)}>
          <Button onClick={() => ref.current?.close()}>取消</Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            新建
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
