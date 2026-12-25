import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { DataProvider } from "./store.jsx";
import { sb } from "./lib/db.js";
import LoginGate from "./LoginGate.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <LoginGate sb={sb} appName="GNWS Purchasing">
      <DataProvider>
        <App />
      </DataProvider>
    </LoginGate>
  </StrictMode>
);
