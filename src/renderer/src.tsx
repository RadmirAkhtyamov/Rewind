import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import "./style.css";
import "./snapshots.css";
import "./machine.css";
import "./visual/visual.css";
import { App } from "./App";
import "./audit.css";
import "./ark/tokens.css";
import type { Bridge } from "../shared";
declare global {
  interface Window {
    ark: Bridge;
  }
}
createRoot(document.getElementById("root")!).render(<App />);

import "./ark/desk.css";
import "./ark/rail.css";

import "./ai/context.css";

import "./picker/picker.css";
