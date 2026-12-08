import { useEffect, useRef, useState } from "react";
import { MapPin, Navigation, Phone, MessageSquare, Camera, Check, Printer, ChevronDown, AlertTriangle, Route, X, ArrowUp, ArrowDown, Loader2 } from "lucide-react";
import { mapsLink, miles } from "../lib/route";
import { num, longDate, formatPhone } from "../lib/format";

/* What the truck driver sees on his phone: the stops in order, how to reach
   each vendor, what to load, photos, and the bill of lading for the vendor to
   sign. No prices anywhere. The same page runs two ways: from his private
   link, where every change saves through /api/driver, and as a preview in
   the office app, where nothing saves. */

const telLink = (phone) => `tel:${String(phone || "").replace(/[^\d+]/g, "")}`;
// Google Maps directions to one place, by its pin when it has one.
const navLink = (place) => place.lat != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`
  : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place.address || "")}`;
const MPH = 45; // rough average for a loaded truck on mixed roads

/* Just the town from an address, so the driver can see at a glance where each
   stop is. "9235 San Leandro St, Oakland, CA 94603" gives "Oakland". */
export function cityOf(address) {
  const parts = String(address || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) return "";
  const statePart = /^[A-Za-z]{2}\.?(\s+\d{5}(-\d{4})?)?$/;
  let i = parts.length - 1;
  if (/^(usa|us|united states)$/i.test(parts[i])) i -= 1;
  if (statePart.test(parts[i])) i -= 1;
  // "Oakland CA 94603" written without a comma before the state.
  return i >= 1 ? parts[i].replace(/\s+[A-Za-z]{2}\.?(\s+\d{5}(-\d{4})?)?$/, "") : "";
}

function CityTag({ address }) {
  const city = cityOf(address);
  return city ? <span className="shrink-0 rounded-full bg-kraft/50 px-2 py-0.5 text-[11px] font-semibold text-ink">{city}</span> : null;
}
const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/* Phone photos are several megabytes. Shrink to 1600 px on the long side as a
   JPEG before sending, which is plenty to see a load and quick on one bar. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.75));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

/* data: the driver view of the truck (src/lib/driver.js). progress: what's been
   saved so far. save(body): sends one change and resolves to {progress, url};
   leave it out for the office preview. */
export function DriverView({ data, progress: initial, save, preview, backHref, bolHref }) {
  const [progress, setProgress] = useState(initial || {});
  const [open, setOpen] = useState(null);
  const [reordering, setReordering] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(0);
  const shop = data.shop || {};

  // Every change goes through here: show it right away, then save it.
  const send = async (body, local) => {
    if (local) setProgress(local);
    // "noop" only updates the screen (a count while he's still typing, or the preview).
    if (!save || body.action === "noop") return { progress: local };
    setBusy((n) => n + 1);
    try {
      const out = await save(body);
      setProgress(out.progress);
      setErr("");
      return out;
    } catch (e) {
      setErr(e.message || "Couldn't save. Check your signal and try again.");
      throw e;
    } finally {
      setBusy((n) => n - 1);
    }
  };
  const stopState = (sid) => progress.stops?.[sid] || {};
  const withStop = (sid, p) => ({ ...progress, stops: { ...(progress.stops || {}), [sid]: { ...stopState(sid), ...p } } });

  // The driver knows the roads and the vendors' hours, so his order wins over the plan.
  const ids = data.stops.map((s) => s.sid);
  const myOrder = progress.order;
  const ordered = myOrder ? [...myOrder.filter((x) => ids.includes(x)), ...ids.filter((x) => !myOrder.includes(x))] : ids;
  const stops = ordered.map((sid) => data.stops.find((s) => s.sid === sid));
  const setOrder = (order) => send({ action: "order", order }, { ...progress, order }).catch(() => {});
  const move = (i, by) => { const r = [...ordered]; [r[i], r[i + by]] = [r[i + by], r[i]]; setOrder(r); };

  const units = data.stops.reduce((s, x) => s + x.lines.reduce((a, l) => a + l.units, 0), 0);
  const lbs = data.stops.reduce((s, x) => s + x.lines.reduce((a, l) => a + l.units * l.lbsPerUnit, 0), 0);
  const current = open ?? stops.find((s) => !stopState(s.sid).doneAt)?.sid ?? null;
  const allDone = stops.length > 0 && stops.every((s) => stopState(s.sid).doneAt);

  return (
    <div className="min-h-full bg-paper">
      <div className="max-w-md mx-auto px-4 py-5 space-y-4">
        {preview && (
          <div className="rounded-lg bg-warn-light text-warn text-xs px-3 py-2 flex gap-2 items-start">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span><b>Preview.</b> This is the driver's page. Nothing entered here is saved. Send him the driver link from the truck instead. {backHref && <a className="underline" href={backHref}>Back to the truck</a>}</span>
          </div>
        )}
        {err && (
          <div className="sticky top-2 z-10 rounded-lg bg-redwood text-white text-sm px-3 py-2 flex gap-2 items-start shadow">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" /><span className="flex-1">{err}</span>
            <button onClick={() => setErr("")}><X size={15} /></button>
          </div>
        )}

        <div className="flex items-center gap-3">
          <img src="/logos/gnws.png" alt="" className="h-12 w-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] tracking-[0.15em] text-kraft-dark font-mono">GOOD NEWS WOOD SALVATION</div>
            <h1 className="text-2xl font-extrabold tracking-tight leading-tight">Pickup run <span className="font-mono text-lg text-faint">{data.number}</span></h1>
            <div className="text-sm text-faint">{data.date ? longDate(data.date) : "Pickup date to be set"}</div>
          </div>
          {busy > 0 && <Loader2 size={18} className="animate-spin text-faint shrink-0" aria-label="Saving" />}
        </div>

        <div className="card p-4 grid grid-cols-3 gap-2 text-center">
          <div><div className="text-xl font-bold">{stops.length}</div><div className="text-[11px] text-faint">stops</div></div>
          <div><div className="text-xl font-bold">{units}</div><div className="text-[11px] text-faint">units</div></div>
          <div><div className="text-xl font-bold">{num(lbs)}</div><div className="text-[11px] text-faint">lbs, about</div></div>
          <a className="col-span-3 mt-2 inline-flex items-center justify-center gap-2 rounded-lg bg-redwood text-white font-semibold py-2.5" target="_blank" rel="noreferrer"
            href={mapsLink([...stops.map((s) => s.address), shop.address])}>
            <Route size={16} /> Open full route
          </a>
        </div>

        {stops.length > 1 && (
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-mono tracking-wider text-kraft-dark">{myOrder ? "STOPS, IN YOUR ORDER" : "STOPS, IN PLANNED ORDER"}</div>
            <button className="text-sm font-semibold text-redwood underline underline-offset-2" onClick={() => setReordering(!reordering)}>
              {reordering ? "Done" : "Change order"}
            </button>
          </div>
        )}

        {reordering ? (
          <div className="card divide-y divide-kraft">
            {stops.map((s, i) => (
              <div key={s.sid} className="flex items-center gap-3 p-3">
                <span className={`h-7 w-7 shrink-0 rounded-full text-white text-xs font-bold flex items-center justify-center ${stopState(s.sid).doneAt ? "bg-moss" : "bg-redwood"}`}>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 min-w-0"><span className="font-semibold truncate">{s.name}</span><CityTag address={s.address} /></div>
                  <div className="text-xs text-faint truncate">{s.address || "No address"}</div>
                </div>
                <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="btn-big px-3 py-2 disabled:opacity-25"><ArrowUp size={16} /></button>
                <button aria-label="Move down" disabled={i === stops.length - 1} onClick={() => move(i, 1)} className="btn-big px-3 py-2 disabled:opacity-25"><ArrowDown size={16} /></button>
              </div>
            ))}
            {myOrder && (
              <button className="w-full p-3 text-sm text-faint underline" onClick={() => setOrder(null)}>Back to the planned order</button>
            )}
          </div>
        ) : stops.map((s, i) => (
          <Stop key={s.sid} n={i + 1} s={s} prev={i > 0 ? stops[i - 1] : null} state={stopState(s.sid)} live={!!save}
            isOpen={current === s.sid} onToggle={() => setOpen(current === s.sid ? "" : s.sid)} bolHref={bolHref}
            send={(body, p) => send({ ...body, stop: s.sid }, p ? withStop(s.sid, p) : null)}
            onDone={async () => {
              const st = stopState(s.sid);
              await send({ action: "stop", stop: s.sid, done: true, loaded: st.loaded || {}, signer: st.signer || "" }, withStop(s.sid, { doneAt: new Date().toISOString() })).catch(() => {});
              setOpen(stops[i + 1]?.sid ?? "");
            }} />
        ))}

        {allDone && <div className="rounded-lg bg-moss-light text-moss text-sm font-semibold px-4 py-3">All pickups done. Head to the shop.</div>}

        <Delivery shop={shop} />
      </div>
    </div>
  );
}

/* Photos for the drive in, in order, from public/directions. The last stretch to
   the shop is easy to miss, so each photo shows a turn or landmark. */
const DIRECTION_PHOTOS = [];

function Delivery({ shop }) {
  const [open, setOpen] = useState(false);
  const steps = String(shop.directions || "").split("\n").map((x) => x.trim()).filter(Boolean);
  const has = steps.length > 0 || DIRECTION_PHOTOS.length > 0;
  return (
    <div className="card p-4">
      <div className="flex items-center gap-3">
        <img src="/logos/gnws.png" alt="Good News Wood Salvation" className="h-14 w-14 shrink-0" />
        <div className="min-w-0">
          <div className="font-bold">Deliver to Good News Wood Salvation</div>
          <div className="text-sm text-faint">{shop.address || "Address to come"}</div>
          {shop.hours && <div className="text-sm text-faint">Open {shop.hours}</div>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <a className="btn-big" target="_blank" rel="noreferrer" href={navLink(shop)}><Navigation size={15} /> Navigate</a>
        {shop.phone
          ? <a className="btn-big" href={telLink(shop.phone)}><Phone size={15} /> Call {shop.contact || "shop"}</a>
          : <span className="btn-big opacity-40"><Phone size={15} /> No phone</span>}
        <button className="btn-big col-span-2" onClick={() => setOpen(!open)}>
          <MapPin size={15} /> How to get here <ChevronDown size={15} className={`transition ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="text-sm text-faint">It's a little tricky to find. GPS gets you close, then follow these.</div>
          {steps.length > 0 && (
            <ol className="space-y-2">
              {steps.map((x, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span className="h-6 w-6 shrink-0 rounded-full bg-ink text-white text-xs font-bold flex items-center justify-center">{i + 1}</span>
                  <span className="pt-0.5">{x}</span>
                </li>
              ))}
            </ol>
          )}
          {DIRECTION_PHOTOS.map((p) => (
            <figure key={p.src}>
              <img src={p.src} alt={p.caption} className="w-full rounded-lg" loading="lazy" />
              <figcaption className="text-sm mt-1">{p.caption}</figcaption>
            </figure>
          ))}
          {!has && <div className="rounded-md bg-paper px-3 py-2 text-sm">Directions and photos coming soon. If you're unsure, call {shop.contact || "the shop"} before the last turn.</div>}
        </div>
      )}
    </div>
  );
}

function Stop({ n, s, prev, state, live, isOpen, onToggle, send, onDone, bolHref }) {
  const loaded = state.loaded || {};
  const countOf = (l) => (loaded[l.key] ?? String(l.units));
  const diffs = s.lines.filter((l) => countOf(l) !== "" && Number(countOf(l)) !== l.units);
  const [texting, setTexting] = useState(false);
  const [signer, setSigner] = useState(state.signer || "");
  const countTimer = useRef(null);

  // Counts save a moment after he stops typing, so each tap isn't its own save.
  const setCount = (key, val) => {
    const next = { ...loaded, [key]: val };
    clearTimeout(countTimer.current);
    send({ action: "noop" }, { loaded: next }).catch(() => {});
    countTimer.current = setTimeout(() => send({ action: "stop", loaded: next }, { loaded: next }).catch(() => {}), 700);
  };
  useEffect(() => () => clearTimeout(countTimer.current), []);

  // ETA from where the phone is now, else from the stop before. Straight-line miles with a road factor.
  const textOnMyWay = () => {
    const go = (mins) => {
      const eta = mins ? ` I'm about ${mins} minutes out.` : "";
      const body = `Hi, this is the driver picking up for Good News Wood Salvation. I'm on my way to you now.${eta}`;
      send({ action: "stop", onMyWay: true }).catch(() => {});
      window.location.href = `sms:${String(s.phone || "").replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`;
      setTexting(false);
    };
    const minsFrom = (from) => {
      const d = miles(from, s);
      return d ? Math.max(5, Math.round((d / MPH) * 60 / 5) * 5) : null;
    };
    setTexting(true);
    if (s.lat != null && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => go(minsFrom({ lat: pos.coords.latitude, lng: pos.coords.longitude })),
        () => go(prev ? minsFrom(prev) : null),
        { timeout: 8000, maximumAge: 60000 },
      );
    } else go(prev && s.lat != null ? minsFrom(prev) : null);
  };

  const lbsHere = s.lines.reduce((x, l) => x + (Number(countOf(l)) || 0) * l.lbsPerUnit, 0);

  return (
    <div className={`card overflow-hidden ${state.doneAt ? "opacity-85" : ""}`}>
      <button className="w-full flex items-center gap-3 p-4 text-left" onClick={onToggle}>
        <span className={`h-8 w-8 shrink-0 rounded-full text-white text-sm font-bold flex items-center justify-center ${state.doneAt ? "bg-moss" : "bg-redwood"}`}>
          {state.doneAt ? <Check size={16} /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0"><span className="font-bold truncate">{s.name}</span><CityTag address={s.address} /></div>
          <div className="text-xs text-faint truncate">
            {state.doneAt ? `Loaded at ${clock(state.doneAt)}` : s.lines.map((l) => `${l.units} × ${l.size}`).join(", ")}
          </div>
        </div>
        <ChevronDown size={18} className={`text-faint transition ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="px-4 pb-4 space-y-4 border-t border-kraft pt-4">
          <div className="text-sm space-y-1">
            <div>{s.address || <span className="text-warn">No pickup address yet. Call ahead.</span>}</div>
            {(s.contact || s.phone) && <div className="text-faint">{[s.contact, formatPhone(s.phone)].filter(Boolean).join(" · ")}</div>}
            {s.hours && <div className="text-faint">Hours: {s.hours}</div>}
            {s.dockNotes && <div className="rounded-md bg-paper px-3 py-2 text-ink">{s.dockNotes}</div>}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <a className="btn-big" target="_blank" rel="noreferrer" href={navLink(s)}><Navigation size={15} /> Navigate</a>
            {s.phone
              ? <a className="btn-big" href={telLink(s.phone)}><Phone size={15} /> Call</a>
              : <span className="btn-big opacity-40"><Phone size={15} /> No phone</span>}
            {s.phone && (
              <button className="btn-big col-span-2" onClick={textOnMyWay} disabled={texting}>
                <MessageSquare size={15} /> {texting ? "Working out your ETA…" : state.textedAt ? `Text them again (sent ${clock(state.textedAt)})` : "Text them I'm on my way"}
              </button>
            )}
          </div>

          {/* Planned vs what actually went on. Starts at the plan; change only what's different. */}
          <div>
            <div className="text-[11px] font-mono tracking-wider text-kraft-dark mb-2">WHAT YOU LOADED HERE</div>
            <div className="space-y-2">
              {s.lines.map((l) => {
                const c = countOf(l);
                const d = Number(c) - l.units;
                return (
                  <div key={l.key} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold">{l.size}{l.spotsPerUnit > 1 ? <span className="text-faint font-normal"> · long ({l.spotsPerUnit} spots each)</span> : ""}</div>
                      <div className="text-xs text-faint">Planned {l.units} units{l.desc ? ` · ${l.desc}` : ""}</div>
                    </div>
                    <input type="number" inputMode="numeric" min="0" className="field w-20 text-center text-lg font-bold" value={c} disabled={!!state.doneAt}
                      onChange={(e) => setCount(l.key, e.target.value)} />
                    <div className={`w-14 text-xs font-semibold ${d ? "text-warn" : "text-moss"}`}>{c === "" ? "" : d === 0 ? "As planned" : d < 0 ? `${-d} short` : `${d} extra`}</div>
                  </div>
                );
              })}
            </div>
            {diffs.length > 0 && <div className="text-xs text-warn mt-2">Different from the plan. The office will see this flagged.</div>}
          </div>

          <Photos photos={state.photos || []} live={live} send={send} />

          <div>
            <div className="text-[11px] font-mono tracking-wider text-kraft-dark mb-2">BILL OF LADING</div>
            <div className="rounded-lg border border-kraft p-3 space-y-2 text-sm bg-white">
              <div><span className="text-faint">From:</span> {s.name}{s.address ? `, ${s.address}` : ""}</div>
              <div className="text-faint">Loaded: {s.lines.map((l) => `${countOf(l) || 0} × ${l.size}`).join(", ")} · about {num(lbsHere)} lbs</div>
              <input className="field" placeholder="Vendor's name (printed)" value={signer} disabled={!!state.doneAt}
                onChange={(e) => setSigner(e.target.value)}
                onBlur={() => { if (signer !== (state.signer || "")) send({ action: "stop", signer }, { signer }).catch(() => {}); }} />
              {state.sig
                ? (
                  <div>
                    <img src={state.sig} alt="Vendor signature" className="w-full h-32 object-contain rounded-md border border-kraft bg-paper" />
                    <div className="flex justify-between text-xs text-faint mt-1">
                      <span>Signed{state.signedAt ? ` at ${clock(state.signedAt)}` : ""}</span>
                      {!state.doneAt && <button className="underline" onClick={() => send({ action: "unsign" }, { sig: null, signedAt: null }).catch(() => {})}>Clear and sign again</button>}
                    </div>
                  </div>
                )
                : <SignaturePad onSigned={(dataUrl) => send({ action: "sign", data: dataUrl, signer }, live ? null : { sig: dataUrl, signer }).catch(() => {})} />}
              {bolHref && <a className="inline-flex items-center gap-1.5 text-xs underline text-faint" target="_blank" rel="noreferrer" href={bolHref}><Printer size={12} /> Print the full bill of lading</a>}
              {!bolHref && <button className="inline-flex items-center gap-1.5 text-xs underline text-faint" onClick={() => window.print()}><Printer size={12} /> Print this page</button>}
            </div>
          </div>

          {state.doneAt
            ? (
              <button className="w-full rounded-lg border border-kraft font-semibold py-3 text-faint" onClick={() => send({ action: "stop", done: false }, { doneAt: null }).catch(() => {})}>
                Done at {clock(state.doneAt)}. Tap to reopen
              </button>
            )
            : (
              <button className="w-full rounded-lg bg-moss text-white font-bold py-3 inline-flex items-center justify-center gap-2 disabled:opacity-40"
                disabled={!state.sig} onClick={onDone}>
                <Check size={17} /> {state.sig ? "Done at this stop" : "Get the vendor's signature first"}
              </button>
            )}
        </div>
      )}
    </div>
  );
}

/* Load photos from the phone camera. On the real link each one uploads right away. */
function Photos({ photos, live, send }) {
  const [uploading, setUploading] = useState(0);
  const add = async (files) => {
    for (const f of [...files]) {
      if (!live) { send({ action: "noop" }, { photos: [...photos, { url: URL.createObjectURL(f) }] }).catch(() => {}); continue; }
      setUploading((n) => n + 1);
      try { await send({ action: "photo", data: await shrink(f) }); } catch { /* error banner shows */ } finally { setUploading((n) => n - 1); }
    }
  };
  return (
    <div>
      <div className="text-[11px] font-mono tracking-wider text-kraft-dark mb-2">PHOTOS OF THE LOAD</div>
      <div className="flex flex-wrap gap-2">
        {photos.map((p, i) => (
          <div key={p.url} className="relative">
            <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Load photo ${i + 1}`} className="h-20 w-20 rounded-md object-cover" /></a>
            <button aria-label="Remove photo" className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-ink text-white flex items-center justify-center"
              onClick={() => send({ action: "unphoto", url: p.url }, { photos: photos.filter((x) => x !== p) }).catch(() => {})}><X size={12} /></button>
          </div>
        ))}
        {uploading > 0 && <div className="h-20 w-20 rounded-md bg-kraft/40 flex items-center justify-center"><Loader2 size={18} className="animate-spin text-faint" /></div>}
        <label className="h-20 w-20 rounded-md border-2 border-dashed border-kraft flex flex-col items-center justify-center text-xs text-faint cursor-pointer">
          <Camera size={18} /> Add
          <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
    </div>
  );
}

/* Finger signature. Draws on a canvas, and once the vendor lifts their finger
   for a moment, hands back a picture of it. */
function SignaturePad({ onSigned }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const inked = useRef(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const c = ref.current;
    const r = c.getBoundingClientRect();
    c.width = r.width * 2; c.height = r.height * 2;
    const ctx = c.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#231d19";
  }, []);
  const at = (e) => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const ctx = () => ref.current.getContext("2d");
  const clear = () => { const c = ref.current; ctx().clearRect(0, 0, c.width, c.height); inked.current = false; setReady(false); };
  return (
    <div>
      <canvas ref={ref} className="w-full h-32 rounded-md border border-kraft bg-paper touch-none"
        onPointerDown={(e) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const [x, y] = at(e); ctx().beginPath(); ctx().moveTo(x, y); }}
        onPointerMove={(e) => { if (!drawing.current) return; const [x, y] = at(e); ctx().lineTo(x, y); ctx().stroke(); inked.current = true; }}
        onPointerUp={() => { drawing.current = false; if (inked.current) setReady(true); }} />
      <div className="flex justify-between items-center text-xs text-faint mt-1">
        <span>Vendor signs here with a finger</span>
        <span className="flex gap-3">
          <button className="underline" onClick={clear}>Clear</button>
          <button className="rounded-md bg-ink text-white px-2.5 py-1 font-semibold disabled:opacity-30" disabled={!ready}
            onClick={() => { onSigned(ref.current.toDataURL("image/png")); }}>Save signature</button>
        </span>
      </div>
    </div>
  );
}
