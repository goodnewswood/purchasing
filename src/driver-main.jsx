import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { DriverView } from "./screens/Driver.jsx";

/* The driver's own page, opened from his private link (driver.html?t=...).
   It only talks to /api/driver with that link's token, so it carries no
   database key and none of the office app. */

const token = new URLSearchParams(location.search).get("t") || "";
const api = `/api/driver?t=${encodeURIComponent(token)}`;

async function call(init) {
  const res = await fetch(api, init);
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `Couldn't reach the office (${res.status}). Check your signal and try again.`);
  return out;
}

function DriverPage() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    call().then((d) => setState(d)).catch((e) => setState({ error: e.message }));
  }, []);
  if (state.loading) return <div className="h-full flex items-center justify-center text-faint font-mono text-sm">Loading your pickups…</div>;
  if (state.error) return (
    <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
      <img src="/logos/gnws.png" alt="" className="h-16 w-16" />
      <div className="font-bold">{state.error}</div>
      <button className="underline text-sm" onClick={() => location.reload()}>Try again</button>
    </div>
  );
  const save = (body) => call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return <DriverView data={state.truck} progress={state.progress} save={save} />;
}

createRoot(document.getElementById("root")).render(<StrictMode><DriverPage /></StrictMode>);
