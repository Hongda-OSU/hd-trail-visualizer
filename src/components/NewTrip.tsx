// The 新建出行 dialog: pick a park and a date, give a title. Esc or
// 取消 closes it; 新建 saves the empty trip and hands back its file.
import { useEffect, useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { api, day, errorText, type ParkSummary } from "../api";
import { Button, ui } from "../ui";
import { colors, shadows } from "../tokens.stylex";

const styles = stylex.create({
  dialog: {
    width: 380,
    maxWidth: "calc(100vw - 48px)",
    padding: 0,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.bar,
    color: colors.text,
    boxShadow: shadows.lifted,
    "::backdrop": { backgroundColor: "rgba(0, 0, 0, 0.45)" },
  },
  form: { display: "flex", flexDirection: "column", gap: 14, padding: 20 },
  h2: { margin: 0, fontSize: 17, fontWeight: 700 },
  field: { display: "flex", flexDirection: "column", gap: 6 },
  label: { fontSize: 12, fontWeight: 600, color: colors.muted },
  // Inputs and selects take the dialog's font, which a select does not by default.
  control: { fontFamily: "inherit", fontSize: "inherit", color: "inherit" },
  actions: { display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 4 },
});

export function NewTrip({
  parks,
  onCreated,
  onClose,
}: {
  parks: ParkSummary[];
  onCreated: (file: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [parkId, setParkId] = useState(parks[0]?.id ?? "");
  const [date, setDate] = useState(() => day(new Date().toISOString()));
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // showModal focuses the first control, the park; the title is what to type.
    titleRef.current?.focus();
  }, []);

  const ready = !!parkId && !!date && !!title.trim() && !busy;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      onCreated((await api.createTrip(parkId, date, title.trim())).file);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="new-trip-title" {...stylex.props(styles.dialog)}>
      <form onSubmit={submit} {...stylex.props(styles.form)}>
        <h2 id="new-trip-title" {...stylex.props(styles.h2)}>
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
            ref={titleRef}
            required
            placeholder="比如 Brown County 一日"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            {...stylex.props(ui.textInput, styles.control)}
          />
        </label>
        {error && <p {...stylex.props(ui.error)}>没有建成：{error}</p>}
        <div {...stylex.props(styles.actions)}>
          <Button onClick={() => ref.current?.close()}>取消</Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            新建
          </Button>
        </div>
      </form>
    </dialog>
  );
}
