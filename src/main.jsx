import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { DataProvider } from "./store.jsx";
import AuthGate from "./components/AuthGate.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    {/* Sign-in wraps the office app only. Driver and vendor pages stay open. */}
    <AuthGate>
      <DataProvider>
        <App />
      </DataProvider>
    </AuthGate>
  </StrictMode>
);
