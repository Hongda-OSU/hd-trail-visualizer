import { useState } from "react";
import type { ParkSummary } from "./api";
import { Home, type Section } from "./components/Home";
import { ParkMap } from "./components/ParkMap";
import { TripView } from "./components/TripView";
import { useParks } from "./hooks/useParks";

type View = { page: "home" } | { page: "park"; park: ParkSummary } | { page: "trip"; file: string };

/** What the back button says: the home page's pane it goes back to. */
const BACK: Record<Section, string> = { all: "概览", trips: "出行", parks: "公园" };

export default function App() {
  const parks = useParks();
  const [view, setViewState] = useState<View>({ page: "home" });
  const [section, setSectionState] = useState<Section>("all");
  // A failed download's message lasts until the page it is on is left.
  const { clearFailed } = parks;
  const setView = (next: View) => {
    clearFailed();
    setViewState(next);
  };
  const setSection = (next: Section) => {
    clearFailed();
    setSectionState(next);
  };
  const home = () => setView({ page: "home" });

  if (view.page === "park") {
    const summary = parks.parks.find((p) => p.id === view.park.id) ?? view.park;
    return (
      <ParkMap
        summary={summary}
        parks={parks}
        back={BACK[section]}
        onBack={home}
        onOpenTrip={(file) => setView({ page: "trip", file })}
      />
    );
  }
  if (view.page === "trip") {
    return <TripView file={view.file} parks={parks} back={BACK[section]} onBack={home} />;
  }
  return (
    <Home
      parks={parks}
      section={section}
      onSection={setSection}
      onOpenPark={(park) => setView({ page: "park", park })}
      onOpenTrip={(file) => setView({ page: "trip", file })}
    />
  );
}
