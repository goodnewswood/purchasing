import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { VendorView } from "./screens/VendorPage.jsx";

/* A vendor's own page, opened from their private link (vendor.html?t=...).
   It only talks to /api/vendor with that link's token, so it carries no
   database key and none of the office app. */

const token = new URLSearchParams(location.search).get("t") || "";
const api = `/api/vendor?t=${encodeURIComponent(token)}`;

async function call(init) {
  const res = await fetch(api, init);
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `Couldn't reach Good News Wood Salvation (${res.status}). Check your signal and try again.`);
  return out;
}

function VendorPageApp() {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    call().then((d) => setState({ data: d })).catch((e) => setState({ error: e.message }));
  }, []);
  if (state.loading) return <div className="h-full flex items-center justify-center text-faint font-mono text-sm">Loading your page…</div>;
  if (state.error) return (
    <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
      <img src="/logos/gnws.png" alt="" className="h-16 w-16" />
      <div className="font-bold">{state.error}</div>
      <button className="underline text-sm" onClick={() => location.reload()}>Try again</button>
    </div>
  );
  const save = (body) => call({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return <VendorView data={state.data} save={save} />;
}

createRoot(document.getElementById("root")).render(<StrictMode><VendorPageApp /></StrictMode>);
