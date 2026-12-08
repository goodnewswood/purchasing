import { useEffect, useRef, useState } from "react";
import { MapPin, Navigation, Phone, MessageSquare, Camera, Check, Printer, ChevronDown, AlertTriangle, Route, X, ArrowUp, ArrowDown } from "lucide-react";
import { useData } from "../store.jsx";
import { lineLbs } from "../lib/catalog";
import { mapsLink, miles } from "../lib/route";
import { num, longDate, formatPhone } from "../lib/format";

/* What the truck driver sees on his phone: the stops in order, how to reach
   each vendor, what to load, photos, and the bill of lading for the vendor to
   sign. No prices anywhere. This is a preview inside the app for now: what
   he enters stays on the phone until the private driver link and saving are
   built. */

const spanOf = (p) => Math.max(1, Math.round(Number(p.spotsPerUnit) || 1));
const telLink = (phone) => `tel:${String(phone || "").replace(/[^\d+]/g, "")}`;
// Google Maps directions to one place, by its pin when it has one.
const navLink = (place) => place.lat != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`
  : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place.address || "")}`;
const MPH = 45; // rough average for a loaded truck on mixed roads

export default function Driver({ id }) {
  const { truckloads, vendors, settings } = useData();
  const t = truckloads.find((x) => x.id === id);
  const truck = settings.truck || { lbsPerBf: 1.5, wetFactor: 1 };
  const shop = settings.shop || {};
  const [open, setOpen] = useState(null);
  const [st, setSt] = useState({}); // per stop: loaded counts, photos, signature, done time
  const [myOrder, setMyOrder] = useState(null); // the driver's own stop order, once he changes it
  const [reordering, setReordering] = useState(false);

  if (!t) return <div className="p-6 text-faint">Truckload not found. <a className="underline" href="#/truckloads">Back</a></div>;

  const picks = (t.picks || []).filter((p) => p.supplierId && Number(p.units) > 0);
  // Pickup order is the saved route, then any vendor the route doesn't list yet.
  const routeIds = Array.isArray(t.route) ? t.route : t.route?.order || [];
  const ids = [...new Set([...routeIds.filter((r) => picks.some((p) => p.supplierId === r)), ...picks.map((p) => p.supplierId)])];
  // The driver knows the roads and the vendors' hours, so his order wins over the plan.
  const ordered = myOrder ? [...myOrder.filter((x) => ids.includes(x)), ...ids.filter((x) => !myOrder.includes(x))] : ids;
  const move = (i, by) => { const r = [...ordered]; [r[i], r[i + by]] = [r[i + by], r[i]]; setMyOrder(r); };
  const stops = ordered.map((sid) => {
    const v = vendors.find((x) => x.id === sid);
    return { sid, v, name: v?.name || "Vendor", address: v?.pv.pickup_address, lat: v?.pv.lat, lng: v?.pv.lng, lines: picks.filter((p) => p.supplierId === sid) };
  });
  const units = picks.reduce((s, p) => s + Number(p.units), 0);
  const lbs = picks.reduce((s, p) => s + lineLbs(p, truck), 0);
  const current = open ?? stops.find((s) => !st[s.sid]?.doneAt)?.sid ?? null;
  const patch = (sid, p) => setSt((cur) => ({ ...cur, [sid]: { ...cur[sid], ...p } }));

  return (
    <div className="min-h-full bg-paper">
      <div className="max-w-md mx-auto px-4 py-5 space-y-4">
        <div className="rounded-lg bg-warn-light text-warn text-xs px-3 py-2 flex gap-2 items-start">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span><b>Preview.</b> This is how the driver's page will look. Nothing entered here is saved yet. <a className="underline" href={`#/truckloads/${id}`}>Back to the truck</a></span>
        </div>

        <div>
          <div className="text-[11px] tracking-[0.2em] text-kraft-dark font-mono">GOOD NEWS WOOD SALVATION</div>
          <h1 className="text-2xl font-extrabold tracking-tight">Pickup run <span className="font-mono text-lg text-faint">{t.number}</span></h1>
          <div className="text-sm text-faint">{t.date ? longDate(t.date) : "Pickup date to be set"}</div>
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
                <span className={`h-7 w-7 shrink-0 rounded-full text-white text-xs font-bold flex items-center justify-center ${st[s.sid]?.doneAt ? "bg-moss" : "bg-redwood"}`}>{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{s.name}</div>
                  <div className="text-xs text-faint truncate">{s.address || "No address"}</div>
                </div>
                <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="btn-big px-3 py-2 disabled:opacity-25"><ArrowUp size={16} /></button>
                <button aria-label="Move down" disabled={i === stops.length - 1} onClick={() => move(i, 1)} className="btn-big px-3 py-2 disabled:opacity-25"><ArrowDown size={16} /></button>
              </div>
            ))}
            {myOrder && (
              <button className="w-full p-3 text-sm text-faint underline" onClick={() => setMyOrder(null)}>Back to the planned order</button>
            )}
          </div>
        ) : stops.map((s, i) => (
          <Stop key={s.sid} n={i + 1} s={s} prev={i > 0 ? stops[i - 1] : null} state={st[s.sid] || {}} truck={truck}
            isOpen={current === s.sid} onToggle={() => setOpen(current === s.sid ? "" : s.sid)}
            onPatch={(p) => patch(s.sid, p)} bolHref={`#/truckloads/${id}/bol`}
            onDone={() => { patch(s.sid, { doneAt: new Date() }); setOpen(stops[i + 1]?.sid ?? ""); }} />
        ))}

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

function Stop({ n, s, prev, state, truck, isOpen, onToggle, onPatch, onDone, bolHref }) {
  const v = s.v;
  const loaded = state.loaded || {};
  const countOf = (p) => (loaded[p.key] ?? String(p.units));
  const diffs = s.lines.filter((p) => Number(countOf(p)) !== Number(p.units));
  const [texting, setTexting] = useState(false);

  // ETA from where the phone is now, else from the stop before. Straight-line miles with a road factor.
  const textOnMyWay = () => {
    const send = (mins) => {
      const eta = mins ? ` I'm about ${mins} minutes out.` : "";
      const body = `Hi, this is the driver picking up for Good News Wood Salvation. I'm on my way to you now.${eta}`;
      window.location.href = `sms:${String(v?.phone || "").replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`;
      setTexting(false);
    };
    const minsFrom = (from) => {
      const d = miles(from, s);
      return d ? Math.max(5, Math.round((d / MPH) * 60 / 5) * 5) : null;
    };
    setTexting(true);
    if (s.lat != null && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => send(minsFrom({ lat: pos.coords.latitude, lng: pos.coords.longitude })),
        () => send(prev ? minsFrom(prev) : null),
        { timeout: 8000, maximumAge: 60000 },
      );
    } else send(prev && s.lat != null ? minsFrom(prev) : null);
  };

  return (
    <div className={`card overflow-hidden ${state.doneAt ? "opacity-80" : ""}`}>
      <button className="w-full flex items-center gap-3 p-4 text-left" onClick={onToggle}>
        <span className={`h-8 w-8 shrink-0 rounded-full text-white text-sm font-bold flex items-center justify-center ${state.doneAt ? "bg-moss" : "bg-redwood"}`}>
          {state.doneAt ? <Check size={16} /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-bold truncate">{s.name}</div>
          <div className="text-xs text-faint truncate">
            {state.doneAt ? `Loaded at ${state.doneAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : s.lines.map((p) => `${p.units} × ${p.size}`).join(", ")}
          </div>
        </div>
        <ChevronDown size={18} className={`text-faint transition ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {isOpen && (
        <div className="px-4 pb-4 space-y-4 border-t border-kraft pt-4">
          <div className="text-sm space-y-1">
            <div>{s.address || <span className="text-warn">No pickup address yet. Call ahead.</span>}</div>
            {(v?.contact || v?.phone) && <div className="text-faint">{[v?.contact, formatPhone(v?.phone)].filter(Boolean).join(" · ")}</div>}
            {v?.pv.hours && <div className="text-faint">Hours: {v.pv.hours}</div>}
            {v?.pv.dock_notes && <div className="rounded-md bg-paper px-3 py-2 text-ink">{v.pv.dock_notes}</div>}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <a className="btn-big" target="_blank" rel="noreferrer" href={navLink(s)}><Navigation size={15} /> Navigate</a>
            {v?.phone
              ? <a className="btn-big" href={telLink(v.phone)}><Phone size={15} /> Call</a>
              : <span className="btn-big opacity-40"><Phone size={15} /> No phone</span>}
            {v?.phone && (
              <button className="btn-big col-span-2" onClick={textOnMyWay} disabled={texting}>
                <MessageSquare size={15} /> {texting ? "Working out your ETA…" : "Text them I'm on my way"}
              </button>
            )}
          </div>

          {/* Planned vs what actually went on. Starts at the plan; change only what's different. */}
          <div>
            <div className="text-[11px] font-mono tracking-wider text-kraft-dark mb-2">WHAT YOU LOADED HERE</div>
            <div className="space-y-2">
              {s.lines.map((p) => {
                const c = countOf(p);
                const d = Number(c) - Number(p.units);
                return (
                  <div key={p.key} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold">{p.size}{spanOf(p) > 1 ? <span className="text-faint font-normal"> · long ({spanOf(p)} spots each)</span> : ""}</div>
                      <div className="text-xs text-faint">Planned {p.units} units{p.desc ? ` · ${p.desc}` : ""}</div>
                    </div>
                    <input type="number" inputMode="numeric" min="0" className="field w-20 text-center text-lg font-bold" value={c}
                      onChange={(e) => onPatch({ loaded: { ...loaded, [p.key]: e.target.value } })} />
                    <div className={`w-14 text-xs font-semibold ${d ? "text-warn" : "text-moss"}`}>{c === "" ? "" : d === 0 ? "As planned" : d < 0 ? `${-d} short` : `${d} extra`}</div>
                  </div>
                );
              })}
            </div>
            {diffs.length > 0 && <div className="text-xs text-warn mt-2">Different from the plan. The office will see this flagged.</div>}
          </div>

          <Photos photos={state.photos || []} onChange={(photos) => onPatch({ photos })} />

          <div>
            <div className="text-[11px] font-mono tracking-wider text-kraft-dark mb-2">BILL OF LADING</div>
            <div className="rounded-lg border border-kraft p-3 space-y-2 text-sm bg-white">
              <div><span className="text-faint">From:</span> {s.name}{s.address ? `, ${s.address}` : ""}</div>
              <div className="text-faint">Loaded: {s.lines.map((p) => `${countOf(p) || 0} × ${p.size}`).join(", ")} · about {num(s.lines.reduce((x, p) => x + lineLbs({ ...p, units: Number(countOf(p)) || 0 }, truck), 0))} lbs</div>
              <input className="field" placeholder="Vendor's name (printed)" value={state.signer || ""} onChange={(e) => onPatch({ signer: e.target.value })} />
              <SignaturePad value={state.sig} onChange={(sig) => onPatch({ sig })} />
              <a className="inline-flex items-center gap-1.5 text-xs underline text-faint" target="_blank" rel="noreferrer" href={bolHref}><Printer size={12} /> Print the full bill of lading</a>
            </div>
          </div>

          <button className="w-full rounded-lg bg-moss text-white font-bold py-3 inline-flex items-center justify-center gap-2 disabled:opacity-40"
            disabled={!state.sig} onClick={onDone}>
            <Check size={17} /> {state.sig ? "Done at this stop" : "Get the vendor's signature first"}
          </button>
        </div>
      )}
    </div>
  );
}

/* Load photos from the phone camera. Preview only: they stay on the phone for now. */
function Photos({ photos, onChange }) {
  const add = (files) => onChange([...photos, ...[...files].map((f) => ({ url: URL.createObjectURL(f), name: f.name }))]);
  return (
    <div>
      <div className="text-[11px] font-mono tracking-wider text-kraft-dark mb-2">PHOTOS OF THE LOAD</div>
      <div className="flex flex-wrap gap-2">
        {photos.map((p, i) => (
          <div key={p.url} className="relative">
            <img src={p.url} alt={`Load photo ${i + 1}`} className="h-20 w-20 rounded-md object-cover" />
            <button className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-ink text-white flex items-center justify-center" onClick={() => onChange(photos.filter((x) => x !== p))}><X size={12} /></button>
          </div>
        ))}
        <label className="h-20 w-20 rounded-md border-2 border-dashed border-kraft flex flex-col items-center justify-center text-xs text-faint cursor-pointer">
          <Camera size={18} /> Add
          <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </label>
      </div>
    </div>
  );
}

/* Finger signature. Draws on a canvas and hands back a picture of it. */
function SignaturePad({ value, onChange }) {
  const ref = useRef(null);
  const drawing = useRef(false);
  const setup = () => {
    const c = ref.current;
    const r = c.getBoundingClientRect();
    c.width = r.width * 2; c.height = r.height * 2;
    const ctx = c.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#231d19";
    return { ctx, r };
  };
  useEffect(() => {
    const { ctx, r } = setup();
    if (value) { const img = new Image(); img.onload = () => ctx.drawImage(img, 0, 0, r.width, r.height); img.src = value; }
    // Only when the pad first appears; later strokes draw straight onto it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const at = (e) => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const ctx = () => ref.current.getContext("2d");
  return (
    <div>
      <canvas ref={ref} className="w-full h-32 rounded-md border border-kraft bg-paper touch-none"
        onPointerDown={(e) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const [x, y] = at(e); ctx().beginPath(); ctx().moveTo(x, y); }}
        onPointerMove={(e) => { if (!drawing.current) return; const [x, y] = at(e); ctx().lineTo(x, y); ctx().stroke(); }}
        onPointerUp={() => { if (!drawing.current) return; drawing.current = false; onChange(ref.current.toDataURL("image/png")); }} />
      <div className="flex justify-between text-xs text-faint mt-1">
        <span>Vendor signs here with a finger</span>
        <button className="underline" onClick={() => { const { ctx: c, r } = setup(); c.clearRect(0, 0, r.width, r.height); onChange(null); }}>Clear</button>
      </div>
    </div>
  );
}
