// Stroke icons, 16 px by default, drawn in the current text colour.
const PATHS = {
  back: "M15 6l-6 6 6 6",
  forward: "M9 6l6 6-6 6",
  chevron: "M6 9l6 6 6-6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  trips: "M4 18c3-1 4-8 8-8s4 6 8 4",
  overview: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z",
  parks: "M12 3l7 12H5z M12 15v6",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14z M16 16l4 4",
  download: "M12 4v11 M7 10l5 5 5-5 M5 20h14",
  refresh: "M20 12a8 8 0 1 0-2.3 5.7 M20 5v7h-7",
  fit: "M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5",
  close: "M6 6l12 12 M18 6L6 18",
  undo: "M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3",
  scissors:
    "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M20 4L8.1 15.9 M14.5 14.5L20 20 M8.1 8.1L12 12",
  eraser: "M3 14l8-8 7 7-8 8z M7 10l7 7 M10 21h11",
  pencil: "M4 20h4L19 9l-4-4L4 16z M13 7l4 4",
  share: "M12 3v12 M7 8l5-5 5 5 M5 13v7h14v-7",
  copy: "M9 9h11v11H9z M5 15V4h11",
  calendar: "M5 6h14v14H5z M5 10h14 M9 3v4 M15 3v4",
  check: "M5 12.5l4.5 4.5L19 7.5",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5",
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
