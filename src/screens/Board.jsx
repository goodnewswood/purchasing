import { useMemo, useState } from "react";
import { Truck, ArrowRight } from "lucide-react";
import { useData, useMe } from "../store.jsx";
import { priceFor, lineBf, lineLbs } from "../lib/catalog";
import { money, num, shortDate, daysSince } from "../lib/format";
import { uid, nextNumber } from "../lib/db";
import { go } from "../lib/nav";
import { PageHeader, TierBadge } from "../ui.jsx";
import { STOCK_KEYS, stockKeyFor, stockLabel, stockSize, stockFinish } from "../lib/vendorPage";
import RigPicture from "../RigPicture.jsx";
import { rigFor, placeOnRig, spanOf, isOurTruck } from "../lib/rigs";
import { STATUSES, statusOf, isOut, takeOffAtPickup, truckVendors, owedFor, paymentFor, isCleared, stationChecks, nextStatusOf, freightFor } from "../lib/trucks";

const VENDOR_COLORS = ["#7E2F21", "#4A5D3A", "#B8862B", "#3F5A7A", "#7A4A6E", "#A65D21"];
// Paid trucks pile up, so only the newest show.
const PAID_SHOWN = 8;

/* The board (Leo, Dec 15): vendors with wood on the left as little shops,
   then a column per truck status. Drag a shop onto a truck to put their
   units on it, or onto Planning to start a new truck. Drag a truck to the
   next column to move it along. On a phone, the menu on each card does the
   same thing, since phones don't drag. */
export default function Board() {
  const { vendors, truckloads, activities, settings, pos, saveTruckload, logActivity } = useData();
  const [me] = useMe();
  const [over, setOver] = useState(null);
  const [busy, setBusy] = useState(false);
  const truck = settings.truck || { maxLbs: 48000, spots: 32, lbsPerBf: 1.5, wetFactor: 1 };
  const vName = (sid) => vendors.find((v) => v.id === sid)?.name || "Vendor";

  const open = truckloads.filter((t) => !isOut(t.status));
  // Units already on a truck that hasn't picked up yet, so they aren't offered twice.
  const planned = (sid, key) => open.reduce((s, t) => s + (t.picks || [])
    .filter((p) => p.supplierId === sid && !p.takenAt && stockKeyFor(p) === key)
    .reduce((x, p) => x + (Number(p.units) || 0), 0), 0);

  const shops = useMemo(() => vendors
    .filter((v) => !v.hidden && v.lastStock)
    .map((v) => {
      const stock = v.lastStock.stock || {};
      const keys = STOCK_KEYS.filter((k) => Number(stock[k]) > 0);
      const avail = Object.fromEntries(keys.map((k) => [k, Math.max(0, (Number(stock[k]) || 0) - planned(v.id, k))]));
      return { v, keys, stock, avail, free: keys.reduce((s, k) => s + avail[k], 0), total: keys.reduce((s, k) => s + Number(stock[k]), 0) };
    })
    .filter((x) => x.total > 0)
    .sort((a, b) => b.free - a.free || (a.v.pv.tier || 9) - (b.v.pv.tier || 9)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [vendors, truckloads]);

  // A vendor's available units as truck lines, at their prices.
  const linesFor = (shop) => shop.keys.filter((k) => shop.avail[k] > 0).map((k) => {
    const size = stockSize(k), finish = stockFinish(k);
    return { key: uid(), supplierId: shop.v.id, size, finish, units: String(shop.avail[k]), perUnit: "", bfPerUnit: "", price: priceFor(shop.v.pv, size, finish) || "", wet: shop.v.storage === "uncovered" };
  });
  const withStop = (t, v) => {
    const route = Array.isArray(t.route) ? t.route : t.route?.order || [];
    const order = route.includes(v.id) ? route : [...route, v.id];
    return {
      route: Array.isArray(t.route) || !t.route ? order : { ...t.route, order },
      zone_ids: [...new Set([...(t.zone_ids || []), v.pv.zone_id].filter(Boolean))],
    };
  };

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (e) { alert(`That didn't save: ${e?.message || e}`); } finally { setBusy(false); }
  };

  const putOnTruck = (shop, t) => run(async () => {
    if (isOut(t.status)) { alert(`${t.number} has already left. Put them on a truck in Planning or Booked.`); return; }
    const add = linesFor(shop);
    if (!add.length) { alert(`Everything ${shop.v.name} has is already on a truck.`); return; }
    // Same size and finish from the same vendor adds to that line.
    const picks = [...(t.picks || [])];
    add.forEach((l) => {
      const i = picks.findIndex((p) => p.supplierId === l.supplierId && p.size === l.size && p.finish === l.finish && !p.takenAt);
      if (i >= 0) picks[i] = { ...picks[i], units: String((Number(picks[i].units) || 0) + Number(l.units)) };
      else picks.push(l);
    });
    await saveTruckload({ ...t, picks, ...withStop(t, shop.v) });
  });

  const newTruck = (shop) => run(async () => {
    const add = linesFor(shop);
    if (!add.length) { alert(`Everything ${shop.v.name} has is already on a truck.`); return; }
    await saveTruckload({
      number: nextNumber(truckloads, "TL"), date: null, status: "planning", freight: null, notes: null,
      picks: add, po_ids: [], broker: null, ...withStop({}, shop.v),
    });
  });

  const moveTruck = (t, status) => run(async () => {
    if (t.status === status) return;
    if (isOut(t.status) && !isOut(status) && !confirm(`${t.number}'s units already came off the vendors' counts. Moving it back won't put them back. Move it anyway?`)) return;
 // Moving ahead with this station's steps left undone asks first, listing them.
    const ahead = STATUSES.findIndex((s) => s.id === status) > STATUSES.findIndex((s) => s.id === (t.status || "planning"));
    const undone = ahead ? stationChecks(t, { vendors, pos, settings }).filter((c) => !c.done) : [];
    if (undone.length && !confirm(`${t.number}: these aren't done yet at ${statusOf(t.status).label}:\n\n${undone.map((c) => `• ${c.label}`).join("\n")}\n\nMove it to ${statusOf(status).label} anyway?`)) return;
    const saved = await saveTruckload({ ...t, status });
    // Leaving a vendor's lot takes the units off their count, once.
    if (!isOut(t.status) && isOut(status)) await takeOffAtPickup(saved, { activities, settings, logActivity, saveTruckload, me });
  });

  // Drag and drop. What's being dragged rides along as text.
  const drag = (e, what) => { e.dataTransfer.setData("text/plain", JSON.stringify(what)); e.dataTransfer.effectAllowed = "move"; };
  const read = (e) => { try { return JSON.parse(e.dataTransfer.getData("text/plain")); } catch { return null; } };
  const dropOnColumn = (e, status) => {
    e.preventDefault(); setOver(null);
    const w = read(e);
    if (w?.truck) { const t = truckloads.find((x) => x.id === w.truck); if (t) moveTruck(t, status); }
    if (w?.vendor && status === "planning") { const s = shops.find((x) => x.v.id === w.vendor); if (s) newTruck(s); }
  };
  const dropOnTruck = (e, t) => {
    const w = read(e);
    if (!w?.vendor) return; // a truck dropped on a truck falls through to its column
    e.preventDefault(); e.stopPropagation(); setOver(null);
    const s = shops.find((x) => x.v.id === w.vendor);
    if (s) putOnTruck(s, t);
  };

  const byStatus = (id) => truckloads
    .filter((t) => (t.status || "planning") === id)
    .sort((a, b) => (id === "paid" ? String(b.date || b.created_at).localeCompare(String(a.date || a.created_at)) : String(a.date || "9999").localeCompare(String(b.date || "9999"))));

  const columnCls = (id) => `shrink-0 w-64 min-h-[70vh] rounded-xl p-2 flex flex-col gap-2 transition ${over === id ? "bg-kraft-dark/60" : "bg-kraft/60"}`;
  const head = (label, n, sub) => (
    <div className="px-1 pt-1 pb-0.5">
      <div className="flex items-center justify-between"><span className="font-bold text-sm">{label}</span><span className="text-xs font-mono text-faint">{n}</span></div>
      {sub && <div className="text-[11px] text-faint">{sub}</div>}
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Board" sub="Drag a vendor onto a truck, and a truck along as it moves">
        {busy && <span className="text-sm text-faint self-center">Saving…</span>}
      </PageHeader>
      <div className="flex gap-3 overflow-x-auto pb-4 -mx-4 px-4 items-start">
        <div className={columnCls("vendors")}>
          {head("Vendors with wood", shops.length, "Drag onto a truck, or onto Planning for a new one")}
          {shops.map((s) => (
            <ShopCard key={s.v.id} shop={s} trucks={open} onDrag={(e) => drag(e, { vendor: s.v.id })}
              onPick={(tid) => (tid === "new" ? newTruck(s) : putOnTruck(s, open.find((t) => t.id === tid)))} />
          ))}
        </div>
        {STATUSES.map((st) => {
          const list = byStatus(st.id);
          const shown = st.id === "paid" ? list.slice(0, PAID_SHOWN) : list;
          const owed = st.id === "needs_payment" ? list.reduce((s, t) => s + truckVendors(t).filter((sid) => !paymentFor(t, sid)).reduce((x, sid) => x + owedFor(t, sid), 0), 0) : 0;
          return (
            <div key={st.id} data-status={st.id} className={columnCls(st.id)}
              onDragOver={(e) => { e.preventDefault(); setOver(st.id); }} onDragLeave={() => setOver((o) => (o === st.id ? null : o))} onDrop={(e) => dropOnColumn(e, st.id)}>
              {head(st.label, list.length, owed > 0 ? `${money(owed)} to pay` : null)}
              {shown.map((t) => (
                <TruckCard key={t.id} t={t} truck={truck} vName={vName} freight={freightFor(settings, t.id)} checks={stationChecks(t, { vendors, pos, settings })} rig={rigFor(t, settings)}
                  onDrag={(e) => drag(e, { truck: t.id })} onDrop={(e) => dropOnTruck(e, t)} onMove={(status) => moveTruck(t, status)} />
              ))}
              {list.length > shown.length && <div className="text-xs text-faint px-1">{list.length - shown.length} older paid trucks. See Truckloads.</div>}
              {st.id === "planning" && list.length === 0 && <div className="text-xs text-faint px-1 py-6 text-center border-2 border-dashed border-kraft-dark rounded-lg">Drop a vendor here to start a truck</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* A little redwood miner's shack for each vendor (Leo, Dec 15): board and
   batten walls, a rusty tin roof, a plank door and a window. */
function Shack({ size = 44 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
      {/* chimney pipe */}
      <rect x="33" y="5" width="3.5" height="9" fill="#5b5650" />
      <rect x="32.2" y="4" width="5" height="2" rx="0.6" fill="#3d3934" />
      {/* walls: redwood boards with darker battens */}
      <rect x="8" y="20" width="32" height="23" fill="#9a3f2b" />
      {[12, 17, 22, 27, 32, 37].map((x) => <rect key={x} x={x} y="20" width="1.6" height="23" fill="#6e2a1c" />)}
      {/* gable */}
      <path d="M8 20 L24 9 L40 20 Z" fill="#a8492f" />
      <path d="M16 20 L24 14.5 L32 20" fill="none" stroke="#6e2a1c" strokeWidth="1.2" />
      {/* tin roof, a little crooked */}
      <path d="M4.5 21.5 L24 7 L43.5 21.5 L41.5 22.6 L24 9.6 L6.5 22.6 Z" fill="#8f8a80" />
      <path d="M24 7 L43.5 21.5 L41.5 22.6 L24 9.6 Z" fill="#a46a3c" opacity="0.55" />
      {/* door */}
      <rect x="19" y="29" width="9" height="14" fill="#5e2317" />
      <rect x="19" y="29" width="9" height="14" fill="none" stroke="#3f160d" strokeWidth="0.8" />
      <path d="M19.5 33 L27.5 39" stroke="#3f160d" strokeWidth="0.8" />
      <circle cx="26.2" cy="36.5" r="0.8" fill="#d9b26a" />
      {/* window with a warm light */}
      <rect x="30.5" y="26" width="6.5" height="6" fill="#f2cf7a" stroke="#3f160d" strokeWidth="0.9" />
      <path d="M33.75 26 V32 M30.5 29 H37" stroke="#3f160d" strokeWidth="0.7" />
      {/* porch step and ground */}
      <rect x="17.5" y="43" width="12" height="2" fill="#6e2a1c" />
      <rect x="2" y="44.6" width="44" height="1.6" rx="0.8" fill="#a9c48f" />
    </svg>
  );
}

// A vendor with wood, drawn as a little shack.
function ShopCard({ shop, trucks, onDrag, onPick }) {
  const { v, keys, stock, avail, free } = shop;
  const at = v.lastStock.at;
  const age = daysSince(at);
  return (
    <div draggable={free > 0} onDragStart={onDrag}
      className={`card p-3 ${free > 0 ? "cursor-grab active:cursor-grabbing" : "opacity-60"}`}>
      <div className="flex items-start gap-2">
        <Shack size={44} />
        <div className="min-w-0 flex-1">
          <a href={`#/vendors/${v.id}`} className="font-bold text-sm leading-tight hover:underline block truncate">{v.name}</a>
          <div className="flex items-center gap-1 mt-0.5"><TierBadge tier={v.pv.tier} /><span className={`text-[11px] ${age > 30 ? "text-warn" : "text-faint"}`}>counted {shortDate(at.slice(0, 10))}</span></div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 mt-2">
        {keys.map((k) => (
          <span key={k} className={`text-[11px] font-mono rounded px-1.5 py-0.5 ${avail[k] > 0 ? "bg-paper" : "bg-paper text-faint line-through"}`} title={stockLabel(k)}>
            {avail[k] < Number(stock[k]) ? `${num(avail[k])} of ${num(stock[k])}` : num(stock[k])} × {k}
          </span>
        ))}
      </div>
      {free > 0 ? (
        <select className="field py-1 text-xs mt-2" value="" onChange={(e) => e.target.value && onPick(e.target.value)} aria-label={`Put ${v.name} on a truck`}>
          <option value="">Put on a truck…</option>
          {trucks.map((t) => <option key={t.id} value={t.id}>{t.number}{t.date ? ` · ${shortDate(t.date)}` : ""}</option>)}
          <option value="new">New truck</option>
        </select>
      ) : <div className="text-[11px] text-faint mt-2">All of it is on a truck already</div>}
    </div>
  );
}

// A truck with its load drawn as a little truck with a pill per unit, colored by vendor, and a weight bar.
function TruckCard({ t, truck, rig, vName, freight, checks, onDrag, onDrop, onMove }) {
  const live = (t.picks || []).filter((p) => p.supplierId && Number(p.units) > 0);
  const sids = truckVendors(t);
  const color = (sid) => VENDOR_COLORS[sids.indexOf(sid) % VENDOR_COLORS.length];
  const spots = rig.spots;
  const deck = placeOnRig(sids.map((id) => ({ id })), live, rig);
  const used = live.reduce((s, p) => s + Math.ceil(Number(p.units) || 0) * spanOf(p), 0);
  const maxLbs = rig.maxLbs;
  const lbs = live.reduce((s, p) => s + lineLbs(p, truck), 0);
  const bf = live.reduce((s, p) => s + lineBf(p), 0);
  const heavy = maxLbs > 0 && lbs > maxLbs, full = used > spots;
  const paying = ["delivered", "needs_payment", "paid"].includes(t.status);
  const paidN = sids.filter((sid) => isCleared(paymentFor(t, sid))).length;
  const sentN = sids.filter((sid) => paymentFor(t, sid) && !isCleared(paymentFor(t, sid))).length;
  const goods = sids.reduce((s, sid) => s + owedFor(t, sid), 0);
  const canTake = !isOut(t.status);

  return (
    <div draggable onDragStart={onDrag} onDragOver={(e) => { if (canTake) e.preventDefault(); }} onDrop={onDrop}
      className="card p-3 cursor-grab active:cursor-grabbing">
      <div className="flex items-center gap-2">
        <div className="shrink-0 w-8 h-8 rounded-md bg-ink text-white flex items-center justify-center"><Truck size={17} /></div>
        <div className="min-w-0 flex-1">
          <button onClick={() => go(`truckloads/${t.id}`)} className="font-mono font-bold text-sm hover:underline">{t.number}</button>
          <div className="text-[11px] text-faint">{t.date ? shortDate(t.date) : "No date yet"}{Number(t.freight) ? ` · ${money(t.freight)} freight` : ""}</div>
        </div>
      </div>

      {/* The rig with a pill per unit, nearest the cab first, like the truck page. */}
      <div className="mt-2 flex items-end gap-1" title={`${used} of ${spots} spots`}>
        <RigPicture rig={rig} cells={deck.cells} colorOf={color} />
        {deck.overflow > 0 && <span className="text-[10px] font-bold text-warn shrink-0">+{deck.overflow}</span>}
      </div>
      {maxLbs > 0 && <div className="mt-1.5 h-1.5 rounded-full bg-kraft overflow-hidden"><div className={`h-full ${heavy ? "bg-warn" : "bg-moss"}`} style={{ width: `${Math.min(100, (lbs / maxLbs) * 100)}%` }} /></div>}
      <div className={`flex justify-between text-[11px] mt-1 ${heavy || full ? "text-warn font-semibold" : "text-faint"}`}>
        <span>{used}/{spots} spots</span><span>{maxLbs > 0 ? `${num(Math.round(lbs / 1000))}k / ${num(Math.round(maxLbs / 1000))}k lbs` : `${num(Math.round(lbs / 1000))}k lbs`}</span>
      </div>

      <div className="mt-2 space-y-0.5">
        {sids.map((sid) => {
          const units = live.filter((p) => p.supplierId === sid).reduce((s, p) => s + (Number(p.units) || 0), 0);
          const paid = paymentFor(t, sid);
          return (
            <div key={sid} className="flex items-center gap-1.5 text-xs">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color(sid) }} />
              <span className="truncate flex-1">{vName(sid)}</span>
              <span className="font-mono text-faint">{num(units)}u</span>
              {paying && <span className={paid ? (isCleared(paid) ? "text-moss font-semibold" : "text-[#7a5a17] font-semibold") : "text-faint"}>{paid ? (isCleared(paid) ? "paid" : "sent") : money(owedFor(t, sid))}</span>}
            </div>
          );
        })}
        {!sids.length && <div className="text-xs text-faint">Empty. Drop a vendor here.</div>}
      </div>
      {paying && sids.length > 0 && <div className="text-[11px] mt-1.5 text-faint">{paidN} of {sids.length} paid{sentN ? `, ${sentN} sent` : ""} · {money(goods)} for the wood · {num(Math.round(bf))} bf</div>}

      {/* Freight at a glance: broker, cost, invoice in. */}
      {(t.broker || Number(t.freight) > 0) && (
        <div className="text-[11px] text-faint mt-1.5 truncate">{isOurTruck(t) ? `Our truck: the Allison${Number(t.freight) ? ` · ${money(t.freight)} trip` : ""}` : <>Freight: {t.broker ? t.broker.trim() : "no broker"}{Number(t.freight) ? ` · ${money(t.freight)}` : ""}{paying ? ((freight.invoices || []).length ? " · invoice in" : " · no invoice yet") : ""}{freight.paid ? (isCleared(freight.paid) ? " · paid" : " · sent") : ""}</>}</div>
      )}
      {nextStatusOf(t.status) && (
        <button onClick={() => onMove(nextStatusOf(t.status))} className="mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-ink text-white px-2 py-1.5 text-xs font-semibold hover:bg-ink-2">
          Move to {statusOf(nextStatusOf(t.status)).label} <ArrowRight size={13} />
          {checks.some((c) => !c.done) && <span className="ml-1 rounded-full bg-warn px-1.5 text-[10px]">{checks.filter((c) => !c.done).length} left</span>}
        </button>
      )}
      <select className="field py-1 text-xs mt-1.5" value="" onChange={(e) => e.target.value && onMove(e.target.value)} aria-label={`Move ${t.number}`}>
        <option value="">Move to…</option>
        {STATUSES.filter((s) => s.id !== t.status).map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
    </div>
  );
}
