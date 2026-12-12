import { useState } from "react";
import type { ParkSummary } from "./api";
import { Home, type Section } from "./components/Home";
import { ParkMap } from "./components/ParkMap";
import { TripView } from "./components/TripView";
import { useParks } from "./hooks/useParks";

type View = { page: "home" } | { page: "park"; park: ParkSummary } | { page: "trip"; file: string };

export default function App() {
  const parks = useParks();
  const [view, setView] = useState<View>({ page: "home" });
  const [section, setSection] = useState<Section>("all");
  const home = () => setView({ page: "home" });

  if (view.page === "park") {
    const summary = parks.parks.find((p) => p.id === view.park.id) ?? view.park;
    return <ParkMap summary={summary} parks={parks} onBack={home} />;
  }
  if (view.page === "trip") {
    return <TripView file={view.file} parks={parks} onBack={home} />;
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
