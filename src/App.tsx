import { useState } from "react";
import type { ParkSummary } from "./api";
import { Home } from "./components/Home";
import { ParkMap } from "./components/ParkMap";
import { useParks } from "./hooks/useParks";

type View = { page: "home" } | { page: "park"; park: ParkSummary };

export default function App() {
  const parks = useParks();
  const [view, setView] = useState<View>({ page: "home" });

  if (view.page === "park") {
    const summary = parks.parks.find((p) => p.id === view.park.id) ?? view.park;
    return <ParkMap summary={summary} parks={parks} onBack={() => setView({ page: "home" })} />;
  }
  return <Home parks={parks} onOpenPark={(park) => setView({ page: "park", park })} />;
}
