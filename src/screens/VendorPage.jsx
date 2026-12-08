import { useEffect, useState } from "react";
import { AlertTriangle, Camera, Check, Loader2, X, Trash2, Clock, Recycle, BookOpen, Receipt, Tag, Boxes } from "lucide-react";
import { money, num, longDate, formatPhone, telHref } from "../lib/format";
import { shrink } from "../lib/photos";
import { STOCK_KEYS, MAIN_STOCK_KEYS, stockLabel } from "../lib/vendorPage";

/* What a vendor sees on their phone: send us a count, see what it's worth at
   their prices, when we're coming, what we've paid, and their own numbers.
   The same page runs two ways: from their private link, where every change
   saves through /api/vendor, and as a preview in the office app, where
   nothing saves. */

const lines = (s) => String(s || "").split("\n").map((x) => x.trim()).filter(Boolean);
const day = (iso) => longDate(String(iso || "").slice(0, 10));
// Dates with the year, since history goes back years.
const sd = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const todayStr = () => new Date().toLocaleDateString("en-CA");

function Card({ icon: Icon, title, children, right }) {
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="font-bold text-[15px] flex items-center gap-2">{Icon && <Icon size={16} className="text-redwood" />}{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

const Tile = ({ label, value, sub, tone }) => (
  <div className={`rounded-lg p-3 ${tone === "dark" ? "bg-ink text-white" : "bg-white border border-kraft"}`}>
    <div className={`text-[10px] font-mono tracking-wider uppercase ${tone === "dark" ? "text-kraft-dark" : "text-faint"}`}>{label}</div>
    <div className="text-xl font-extrabold tracking-tight">{value}</div>
    {sub && <div className={`text-[11px] ${tone === "dark" ? "text-kraft-dark" : "text-faint"}`}>{sub}</div>}
  </div>
);

/* data: the vendor view (src/lib/vendorPage.js). save(body): sends one change
   and resolves to the fresh view; leave it out for the office preview. */
export function VendorView({ data: initial, save, preview, backHref }) {
  const [data, setData] = useState(initial);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (body, okMsg) => {
    if (!save) { setMsg("Preview only. Nothing was saved."); return false; }
    setBusy(true);
    try {
      setData(await save(body));
      setErr("");
      if (okMsg) { setMsg(okMsg); setTimeout(() => setMsg(""), 4000); }
      return true;
    } catch (e) {
      setErr(e.message || "Couldn't save. Check your signal and try again.");
      return false;
    } finally { setBusy(false); }
  };

  const s = data.stats;
  const c = data.contact;
  return (
    <div className="min-h-full bg-paper">
      <div className="max-w-xl mx-auto px-4 py-5 space-y-4">
        {preview && (
          <div className="rounded-lg bg-warn-light text-warn text-xs px-3 py-2 flex gap-2 items-start">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span><b>Preview.</b> This is the vendor's page. Nothing entered here is saved. {backHref && <a className="underline" href={backHref}>Back to the vendor</a>}</span>
          </div>
        )}
        {err && (
          <div className="sticky top-2 z-10 rounded-lg bg-redwood text-white text-sm px-3 py-2 flex gap-2 items-start shadow">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" /><span className="flex-1">{err}</span>
            <button onClick={() => setErr("")}><X size={15} /></button>
          </div>
        )}
        {msg && (
          <div className="sticky top-2 z-10 rounded-lg bg-moss text-white text-sm px-3 py-2 flex gap-2 items-center shadow">
            <Check size={15} /><span className="flex-1">{msg}</span>
          </div>
        )}

        <div className="flex items-center gap-3">
          <img src="/logos/gnws.png" alt="" className="h-12 w-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] tracking-[0.15em] text-kraft-dark font-mono">GOOD NEWS WOOD SALVATION</div>
            <h1 className="text-2xl font-extrabold tracking-tight leading-tight">{data.name}</h1>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Tile tone="dark" label={`Earned in ${s.year.label}`} value={money(s.year.earned)} sub={`${s.year.pickups} pickup${s.year.pickups === 1 ? "" : "s"}, ${num(s.year.boards)} boards`} />
          <Tile tone="dark" label="Earned all time" value={money(s.all.earned)} sub={`${s.all.pickups} pickup${s.all.pickups === 1 ? "" : "s"}, ${num(s.all.boards)} boards`} />
          <Tile label="On hand, at your prices" value={money(s.onHandValue)} sub={data.onHand ? `Counted ${sd(data.onHand.at)}` : "Send us a count below"} />
          <Tile label="Not paid yet" value={money(s.owed)} sub={s.owed > 0 ? "Picked up, payment on the way" : "You're all paid up"} />
        </div>

        <CountForm data={data} send={send} busy={busy} />
        <OnHand data={data} />
        <Prices data={data} />
        <Payments data={data} />
        <YourNumbers data={data} send={send} busy={busy} />
        <Guide data={data} />
        <Counts data={data} />

        <div className="text-center text-sm text-faint pt-2 pb-6 space-y-1">
          <div>Questions? {c?.phone ? <a className="underline font-semibold text-ink" href={telHref(c.phone)}>Call {c.name || "us"}, {formatPhone(c.phone)}</a> : "Call Good News Wood Salvation."}</div>
          <div className="text-xs">This page is just for you. Please don't share the link.</div>
        </div>
      </div>
    </div>
  );
}

// "Other" lines: another type of full unit, or a partial unit counted in boards.
const OTHER_KEYS = STOCK_KEYS.filter((k) => !MAIN_STOCK_KEYS.includes(k));

function CountForm({ data, send, busy }) {
  const blank = { stock: {}, extras: [], partials: [], readyBy: "", notes: "", photos: [] };
  /* What they've typed is kept on their phone until it's saved, so closing
     the page or losing signal doesn't lose a count. Photos are too big to
     keep this way. */
  const draftKey = `gnws-vendor-count-${data.id}`;
  const [f, setF] = useState(() => {
    try {
      const d = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (!d) return blank;
      // An older draft may hold other sizes in the main boxes; move them to their own lines.
      const stock = Object.fromEntries(Object.entries(d.stock || {}).filter(([k]) => MAIN_STOCK_KEYS.includes(k)));
      const moved = Object.entries(d.stock || {}).filter(([k, n]) => !MAIN_STOCK_KEYS.includes(k) && n !== "").map(([key, units]) => ({ key, units }));
      return { ...blank, ...d, stock, extras: [...(d.extras || []), ...moved], photos: [] };
    } catch { return blank; }
  });
  useEffect(() => {
    try {
      const { photos, ...rest } = f; // eslint-disable-line no-unused-vars
      const empty = !Object.values(rest.stock).some((x) => x !== "") && !rest.extras.length && !rest.partials.length && !rest.readyBy && !rest.notes;
      if (empty) localStorage.removeItem(draftKey); else localStorage.setItem(draftKey, JSON.stringify(rest));
    } catch { /* private browsing: no draft, still works */ }
  }, [f, draftKey]);
  const [shrinking, setShrinking] = useState(0);

  // The main boxes plus the extra lines, added up by size.
  const allUnits = () => {
    const out = {};
    MAIN_STOCK_KEYS.forEach((k) => { if (Number(f.stock[k]) > 0) out[k] = Number(f.stock[k]); });
    f.extras.forEach((x) => { if (Number(x.units) > 0) out[x.key] = (out[x.key] || 0) + Number(x.units); });
    return out;
  };
  const units = allUnits();
  const value = Object.entries(units).reduce((sum, [k, n]) => sum + n * (data.unitValues[k] || 0), 0)
    + f.partials.reduce((sum, p) => sum + (Number(p.boards) || 0) * (data.boardValues[p.key] || 0), 0);
  const setLine = (list, i, ch) => setF((x) => ({ ...x, [list]: x[list].map((p, j) => (j === i ? { ...p, ...ch } : p)) }));
  const dropLine = (list, i) => setF((x) => ({ ...x, [list]: x[list].filter((_, j) => j !== i) }));
  const addPhotos = async (files) => {
    for (const file of [...files]) {
      setShrinking((n) => n + 1);
      try { const d = await shrink(file); setF((x) => ({ ...x, photos: [...x.photos, d] })); } catch { /* skip a photo the phone can't read */ } finally { setShrinking((n) => n - 1); }
    }
  };
  const submit = async () => {
    const ok = await send({ action: "count", stock: allUnits(), partials: f.partials, readyBy: f.readyBy, notes: f.notes, photos: f.photos }, "Count saved. Thank you!");
    if (ok) setF(blank);
  };
  // Enter (or Go) on the keyboard saves too.
  const onEnter = (e) => { if (e.key === "Enter" && any && !busy && !shrinking) { e.preventDefault(); e.currentTarget.blur(); submit(); } };
  const any = Object.keys(units).length > 0 || f.partials.some((p) => Number(p.boards) > 0) || !!f.notes.trim() || f.photos.length > 0;
  const lineRow = (list, i, key, val, placeholder, field) => (
    <div key={`${list}${i}`} className="flex items-center gap-2">
      <select className="field py-2 flex-1 min-w-0" value={key} onChange={(e) => setLine(list, i, { key: e.target.value })}>
        {(list === "extras" ? OTHER_KEYS : STOCK_KEYS).map((k) => <option key={k} value={k}>{stockLabel(k)}</option>)}
      </select>
      <input type="number" inputMode="numeric" enterKeyHint="done" min="0" className="field py-2 w-24" placeholder={placeholder} value={val} onKeyDown={onEnter}
        onChange={(e) => setLine(list, i, { [field]: e.target.value })} />
      <button aria-label="Remove line" className="text-faint" onClick={() => dropLine(list, i)}><X size={16} /></button>
    </div>
  );
  return (
    <Card icon={Boxes} title="Send us your count">
      <p className="text-xs text-faint mb-3">How many full units do you have of each? Leave a box empty if none.</p>
      <div className="grid grid-cols-3 gap-2">
        {MAIN_STOCK_KEYS.map((k) => (
          <label key={k} className="block">
            <span className="text-xs font-semibold">{stockLabel(k)}</span>
            <input type="number" inputMode="numeric" enterKeyHint="done" min="0" className="field py-2" value={f.stock[k] ?? ""} placeholder="0" onKeyDown={onEnter}
              onChange={(e) => setF({ ...f, stock: { ...f.stock, [k]: e.target.value } })} />
          </label>
        ))}
      </div>
      <div className="text-[11px] text-faint mt-1">Full units</div>

      {f.extras.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="text-xs font-semibold">Other units</div>
          {f.extras.map((x, i) => lineRow("extras", i, x.key, x.units, "Units", "units"))}
        </div>
      )}
      {/* A partial unit is counted in boards instead. */}
      {f.partials.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="text-xs font-semibold">Partial units</div>
          {f.partials.map((p, i) => lineRow("partials", i, p.key, p.boards, "Boards", "boards"))}
        </div>
      )}
      <div className="mt-3 flex flex-col items-start gap-1.5">
        <button className="text-sm font-semibold text-redwood underline underline-offset-2"
          onClick={() => setF((x) => ({ ...x, extras: [...x.extras, { key: "164", units: "" }] }))}>
          + Add another type of unit (4 ft, painted, ...)
        </button>
        <button className="text-sm font-semibold text-redwood underline underline-offset-2"
          onClick={() => setF((x) => ({ ...x, partials: [...x.partials, { key: "185", boards: "" }] }))}>
          + Add a partial unit (count boards)
        </button>
      </div>
      {value > 0 && <div className="mt-3 rounded-lg bg-paper px-3 py-2 text-sm">Worth about <b>{money(value)}</b> at your prices.</div>}
      <label className="block mt-3">
        <span className="text-xs font-semibold">Ready by (if it's not ready yet)</span>
        <input type="date" className="field" value={f.readyBy} onChange={(e) => setF({ ...f, readyBy: e.target.value })} />
      </label>
      <label className="block mt-3">
        <span className="text-xs font-semibold">Anything we should know?</span>
        <textarea rows={2} className="field" value={f.notes} placeholder="Wet, mixed lengths, partial units, gate code..." onChange={(e) => setF({ ...f, notes: e.target.value })} />
      </label>
      <div className="mt-3">
        <div className="text-xs font-semibold mb-1.5">Photos (optional)</div>
        <div className="flex flex-wrap gap-2">
          {f.photos.map((p, i) => (
            <div key={i} className="relative">
              <img src={p} alt={`Photo ${i + 1}`} className="h-20 w-20 rounded-md object-cover" />
              <button aria-label="Remove photo" className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-ink text-white flex items-center justify-center"
                onClick={() => setF((x) => ({ ...x, photos: x.photos.filter((_, j) => j !== i) }))}><X size={12} /></button>
            </div>
          ))}
          {shrinking > 0 && <div className="h-20 w-20 rounded-md bg-kraft/40 flex items-center justify-center"><Loader2 size={18} className="animate-spin text-faint" /></div>}
          {f.photos.length < 8 && (
            <label className="h-20 w-20 rounded-md border-2 border-dashed border-kraft flex flex-col items-center justify-center text-xs text-faint cursor-pointer">
              <Camera size={18} /> Add
              <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
            </label>
          )}
        </div>
      </div>
      <button className="btn-big w-full bg-redwood text-white mt-3 disabled:opacity-40" disabled={busy || shrinking > 0 || !any} onClick={submit}>
        {busy ? "Saving…" : "Save count"}
      </button>
      {any && <div className="text-[11px] text-faint text-center mt-1.5">We don't see it until you press Save count. What you've typed stays here if you leave.</div>}
    </Card>
  );
}

function OnHand({ data }) {
  const o = data.onHand;
  if (!o) return null;
  return (
    <Card icon={Boxes} title="What you have on hand" right={<span className="text-xs text-faint">Counted {sd(o.at)}</span>}>
      <table className="w-full text-sm">
        <tbody className="divide-y divide-kraft">
          {o.lines.map((l) => (
            <tr key={l.key}>
              <td className="py-1.5">{l.label}</td>
              <td className="py-1.5 text-right whitespace-nowrap">{l.qty}</td>
              <td className="py-1.5 text-right font-semibold">{l.priced ? money(l.value) : <span className="text-faint text-xs font-normal">no price yet</span>}</td>
            </tr>
          ))}
          <tr><td className="pt-2 font-bold" colSpan={2}>Total, at your prices</td><td className="pt-2 text-right font-extrabold">{money(o.value)}</td></tr>
        </tbody>
      </table>
      {o.readyBy && <div className="text-xs text-faint mt-2">Ready by {longDate(o.readyBy)}</div>}
      <div className="text-[11px] text-faint mt-2">An estimate. What we pay comes from the count when we pick up.</div>
    </Card>
  );
}

function Prices({ data }) {
  if (!data.prices.length) return null;
  return (
    <Card icon={Tag} title="Your prices">
      <table className="w-full text-sm">
        <thead><tr className="text-[10px] font-mono uppercase text-faint text-left"><th className="pb-1">Size</th><th className="pb-1 text-right">Per board</th><th className="pb-1 text-right">Per unit</th></tr></thead>
        <tbody className="divide-y divide-kraft">
          {data.prices.map((p) => (
            <tr key={`${p.size}-${p.finish}`}>
              <td className="py-1.5">{p.label} <span className="text-faint">{p.finish.toLowerCase()}</span></td>
              <td className="py-1.5 text-right">{money(p.perBoard)}{p.per !== "board" && <span className="text-faint text-xs"> /bf</span>}</td>
              <td className="py-1.5 text-right font-semibold">{money(p.perUnit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-[11px] text-faint mt-2">A full unit is {data.unitSizes.map((u) => `${u.boards} boards of ${u.label}`).join(", ")}.</div>
    </Card>
  );
}

function Payments({ data }) {
  const [all, setAll] = useState(false);
  const list = all ? data.pickups : data.pickups.slice(0, 8);
  return (
    <Card icon={Receipt} title="Pickups and payments">
      {data.payMethod && <div className="rounded-lg bg-paper px-3 py-2 text-sm mb-3">We pay you by <b>{data.payMethod}</b>. If that should change, give us a call.</div>}
      {!data.pickups.length ? <div className="text-sm text-faint">No pickups yet.</div> : (
        <div className="divide-y divide-kraft text-sm">
          {list.map((p) => (
            <div key={p.id} className="py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{p.date ? sd(p.date) : "Date unknown"}{p.ref && <span className="font-mono text-xs text-faint ml-1.5">{p.ref}</span>}</span>
                <span className="font-bold">{money(p.amount)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-faint truncate">{p.detail || (p.boards ? `${num(p.boards)} boards` : "")}</span>
                {p.coming ? <span className="shrink-0 rounded-full bg-kraft/60 text-gold px-2 py-0.5 font-semibold">Ordered</span>
                  : p.paid ? <span className="shrink-0 rounded-full bg-moss-light text-moss px-2 py-0.5 font-semibold">Paid{p.paidVia ? `, ${p.paidVia}` : ""}</span>
                    : <span className="shrink-0 rounded-full bg-warn-light text-warn px-2 py-0.5 font-semibold">Not paid yet</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {data.pickups.length > 8 && <button className="text-xs underline text-faint mt-2" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${data.pickups.length}`}</button>}
      {data.payments.length > 0 && (
        <>
          <div className="text-[10px] font-mono uppercase tracking-wider text-faint mt-4 mb-1">Checks we've sent</div>
          <div className="divide-y divide-kraft text-sm">
            {data.payments.slice(0, all ? 100 : 6).map((c) => (
              <div key={c.id} className="py-1.5 flex items-center justify-between gap-2">
                <span>Check #{c.number} <span className="text-faint text-xs">{sd(c.date)}</span></span>
                <span className="font-semibold">{money(c.amount)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

function YourNumbers({ data, send, busy }) {
  const y = data.stats.year;
  const a = data.stats.all;
  const [h, setH] = useState({ date: todayStr(), hours: "", people: "", note: "" });
  const [wage, setWage] = useState(data.wage ?? "");
  const [rate, setRate] = useState(String(data.dumpRate));
  const add = async () => { if (await send({ action: "hours", ...h }, "Hours saved.")) setH({ date: h.date, hours: "", people: "", note: "" }); };
  return (
    <>
      <Card icon={Clock} title="Your time and costs">
        <p className="text-xs text-faint mb-3">Just for you, so you can see what the wood is really earning. Log the hours your crew spends pulling, denailing and stacking.</p>
        <div className="grid grid-cols-2 gap-2 mb-3">
          <Tile label={`Hours in ${y.label}`} value={num(y.hours, 1)} sub={y.labor ? `${money(y.labor)} in labor` : "Add your hourly cost below"} />
          <Tile label={`Your take in ${y.label}`} value={money(y.net)} sub={y.laborPerBoard != null ? `Labor ${money(y.laborPerBoard)} a board` : "Earned minus labor"} />
        </div>
        <div className="grid grid-cols-[1fr_5rem] gap-2">
          <input type="date" className="field py-2" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} />
          <input type="number" inputMode="decimal" min="0" step="0.25" className="field py-2" placeholder="Hours" value={h.hours} onChange={(e) => setH({ ...h, hours: e.target.value })} />
          <input className="field py-2" placeholder="What was done (optional)" value={h.note} onChange={(e) => setH({ ...h, note: e.target.value })} />
          <input type="number" inputMode="numeric" min="0" className="field py-2" placeholder="People" value={h.people} onChange={(e) => setH({ ...h, people: e.target.value })} />
        </div>
        <div className="text-[11px] text-faint mt-1">Hours are total for the crew: 2 people for 3 hours is 6.</div>
        <button className="btn-big w-full bg-ink text-white mt-2 disabled:opacity-40" disabled={busy || !(Number(h.hours) > 0)} onClick={add}>Add hours</button>
        {data.hours.length > 0 && (
          <div className="divide-y divide-kraft text-sm mt-3">
            {data.hours.slice(0, 10).map((x) => (
              <div key={x.id} className="py-1.5 flex items-center gap-2">
                <span className="w-24 shrink-0 whitespace-nowrap text-xs text-faint">{sd(x.date)}</span>
                <span className="flex-1 truncate">{x.note || ""}{x.people ? <span className="text-faint text-xs"> ({x.people} people)</span> : null}</span>
                <span className="font-semibold">{num(x.hours, 2)} h</span>
                <button aria-label="Delete" className="text-faint" disabled={busy} onClick={() => { if (confirm("Delete this entry?")) send({ action: "unhours", id: x.id }); }}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
        <label className="flex items-center gap-2 mt-3 text-sm">
          <span className="flex-1">Your labor cost per hour</span>
          <span className="text-faint">$</span>
          <input type="number" inputMode="decimal" min="0" className="field py-1.5 w-24" value={wage} onChange={(e) => setWage(e.target.value)}
            onBlur={() => { if (String(wage) !== String(data.wage ?? "")) send({ action: "costs", wage }, "Saved."); }} />
        </label>
        <div className="text-[11px] text-faint mt-1">All time: {num(a.hours, 1)} hours, {money(a.labor)} labor, {money(a.net)} after labor.</div>
      </Card>

      <Card icon={Recycle} title="Kept out of the dump">
        <div className="grid grid-cols-2 gap-2">
          <Tile label={`Wood saved in ${y.label}`} value={`${num(y.tons, 1)} tons`} sub={`${money(y.dumpSaved)} in dump fees`} />
          <Tile label="All time" value={`${num(a.tons, 1)} tons`} sub={`${money(a.dumpSaved)} in dump fees`} />
        </div>
        <p className="text-xs text-faint mt-2">If this wood had gone to the landfill instead of to us, that's roughly what hauling it in would have cost, before your truck and time. Weights are estimates.</p>
        <label className="flex items-center gap-2 mt-2 text-sm">
          <span className="flex-1">Your local dump fee per ton</span>
          <span className="text-faint">$</span>
          <input type="number" inputMode="decimal" min="0" className="field py-1.5 w-24" value={rate} onChange={(e) => setRate(e.target.value)}
            onBlur={() => { if (Number(rate) !== Number(data.dumpRate)) send({ action: "costs", dumpRate: rate }, "Saved."); }} />
        </label>
      </Card>
    </>
  );
}

function Guide({ data }) {
  const buy = lines(data.guide.buy);
  const units = lines(data.guide.units);
  return (
    <Card icon={BookOpen} title="What we buy and how to stack it">
      {buy.length > 0 && (
        <>
          <div className="text-[10px] font-mono uppercase tracking-wider text-faint mb-1">What we buy</div>
          <ul className="list-disc pl-5 text-sm space-y-1 mb-3">{buy.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </>
      )}
      <div className="text-[10px] font-mono uppercase tracking-wider text-faint mb-1">Building a unit</div>
      <ul className="list-disc pl-5 text-sm space-y-1">
        {data.unitSizes.map((u) => <li key={u.code}>{u.label}: {u.boards} boards to a full unit</li>)}
        {units.map((x, i) => <li key={`u${i}`}>{x}</li>)}
      </ul>
    </Card>
  );
}

function Counts({ data }) {
  if (data.counts.length < 2) return null;
  return (
    <Card icon={Clock} title="Count history">
      <div className="divide-y divide-kraft text-sm">
        {data.counts.map((c) => (
          <div key={c.id} className="py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{day(c.at)} <span className="text-xs text-faint font-normal">{c.fromYou ? "from you" : "by phone"}</span></span>
              <span className="font-semibold">{money(c.value)}</span>
            </div>
            <div className="text-xs text-faint">{[...STOCK_KEYS.filter((k) => Number(c.stock[k]) > 0).map((k) => `${c.stock[k]} × ${stockLabel(k)}`), ...c.partials.map((p) => `${p.boards} boards of ${stockLabel(p.key)}`)].join(", ")}</div>
            {c.photos.length > 0 && (
              <div className="flex gap-1.5 mt-1.5">{c.photos.map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="" className="h-12 w-12 rounded object-cover" /></a>)}</div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
