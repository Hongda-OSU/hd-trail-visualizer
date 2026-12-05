import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
// The crayon style's hand-written faces (OFL), bundled with the app.
import "@fontsource/caveat/400.css";
import "@fontsource/caveat/700.css";
import "@fontsource/zcool-kuaile/chinese-simplified-400.css";
import "@fontsource/zcool-kuaile/latin-400.css";
import "./global.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
