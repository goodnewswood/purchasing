import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, ChevronLeft, Mail, Copy, Check, MapPin, Route, FileText, AlertTriangle, ExternalLink, Save, Printer, Smartphone, Truck, ArrowRight, Pencil, ChevronDown, ChevronUp } from "lucide-react";
import { useData, useMe } from "../store.jsx";
import { SIZES, FINISHES, sizeOf, finishLabel, priceFor, lineBf, lineBoards, lineLbs, lineCost, skuFor, tierLabel } from "../lib/catalog";
import { bestRoute, mapsLink, miles } from "../lib/route";
import { money, num, shortDate, longDate, formatPhone } from "../lib/format";
import { today, uid, nextNumber, kvGet } from "../lib/db";
import { go } from "../lib/nav";
import { brokerList } from "../lib/brokers";
import { sb } from "../lib/db";
import { DRIVER_PREFIX, newDriverToken, driverLinksFor } from "../lib/driver";
import { PageHeader, Section, Field, Btn, Pill, TierBadge, Empty, Modal } from "../ui.jsx";
import BOL from "./BOL.jsx";
import { hasCount, stockKeyFor, stockLabel } from "../lib/vendorPage";
import { STATUSES, statusOf, isOut, takeOffAtPickup, latestTold, unitsText, truckVendors, owedFor, paymentFor, isCleared, PAY_METHODS, PAY_METHOD_NAMES, stationChecks, freightFor, FREIGHT_PREFIX, allPaid } from "../lib/trucks";
import { brokerFor } from "../lib/brokers";
import { shrink } from "../lib/photos";
import { WriteCheck } from "./Checks.jsx";
import RigPicture from "../RigPicture.jsx";
import { OUR_TRUCK, isOurTruck, rigFor, placeOnRig, spanOf, TRIP_PREFIX, tripFor, tripMiles, tripTotal } from "../lib/rigs";

const VENDOR_COLORS = ["#7E2F21", "#4A5D3A", "#B8862B", "#3F5A7A", "#7A4A6E", "#A65D21"];

export default function Truckloads({ id, sub }) {
  if (id && sub === "bol") return <BOL id={id} />;
  if (id === "new") return <Builder key="new" />;
  if (id) return <Builder key={id} id={id} />;
  return <TruckList />;
}

/* ---------------- List and lane costs ---------------- */

function TruckList() {
  const { truckloads, zones } = useData();
  const zName = (zid) => zones.find((z) => z.id === zid)?.name || zid;

  // What a truck from each zone (or mix of zones) has cost us.
  const lanes = useMemo(() => {
    const map = {};
    truckloads.filter((t) => Number(t.freight) > 0 && t.status !== "planning").forEach((t) => {
      const key = [...(t.zone_ids || [])].sort().join("+") || "unknown";
      const bf = (t.picks || []).reduce((s, p) => s + lineBf(p), 0);
      const m = (map[key] = map[key] || { key, zones: t.zone_ids || [], count: 0, freight: 0, bf: 0, last: null });
      m.count += 1; m.freight += Number(t.freight); m.bf += bf;
      if (!m.last || t.date > m.last) m.last = t.date;
    });
    return Object.values(map).sort((a, b) => b.count - a.count);
  }, [truckloads]);

  return (
    <div className="space-y-5">
      <PageHeader title="Truckloads" sub="Build a load, route the pickups, book it with a broker">
        <Btn kind="primary" onClick={() => go("truckloads/new")}><Plus size={15} /> New truckload</Btn>
      </PageHeader>

      <Section title="What a truck costs, by zone">
        {lanes.length ? (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-faint font-mono">
              <th className="py-2">Zones</th><th className="py-2 text-right">Trucks</th><th className="py-2 text-right">Avg freight</th><th className="py-2 text-right">Freight $/bf</th><th className="py-2 text-right">Last</th>
            </tr></thead>
            <tbody className="divide-y divide-kraft">
              {lanes.map((l) => (
                <tr key={l.key}>
                  <td className="py-2 font-semibold">{l.zones.map(zName).join(" + ") || "Unknown"}</td>
                  <td className="py-2 text-right">{l.count}</td>
                  <td className="py-2 text-right font-semibold">{money(l.freight / l.count)}</td>
                  <td className="py-2 text-right font-mono">{l.bf ? `$${(l.freight / l.bf).toFixed(3)}` : ""}</td>
                  <td className="py-2 text-right text-faint">{shortDate(l.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>Once a truck is booked with a freight cost, its zone and price show up here.</Empty>}
      </Section>

      <Section title="All truckloads">
        {truckloads.length === 0 ? <Empty>No truckloads yet.</Empty> : (
          <div className="divide-y divide-kraft">
            {truckloads.map((t) => {
              const units = (t.picks || []).reduce((s, p) => s + (Number(p.units) || 0), 0);
              const vendorsOn = new Set((t.picks || []).map((p) => p.supplierId)).size;
              return (
                <button key={t.id} onClick={() => go(`truckloads/${t.id}`)} className="w-full flex flex-wrap items-center gap-3 py-3 text-left hover:bg-paper/60 rounded px-1">
                  <span className="font-mono text-sm font-semibold">{t.number}</span>
                  <Pill tone={statusOf(t.status).tone}>{statusOf(t.status).label}</Pill>
                  <span className="text-sm text-faint">{t.date ? shortDate(t.date) : "No date"}</span>
                  <span className="text-sm">{units} units · {vendorsOn} vendor{vendorsOn === 1 ? "" : "s"}</span>
                  <span className="text-sm text-faint">{(t.zone_ids || []).map(zName).join(" + ")}</span>
                  <span className="ml-auto font-semibold">{t.freight ? money(t.freight) : ""}</span>
                </button>
              );
            })}
          </div>
        )}
      </Section>
    </div>
  );
}

/* ---------------- Paying the vendors ----------------
   After the counts are confirmed, each vendor on the truck gets paid their
   own way (their pay method on the vendor page). Checks are written and
   printed here; Zelle, cash, Melio and ACH happen outside the app and get
   marked paid with a reference. The payment is kept on that vendor's lines
   and their POs from this truck are marked paid too. When the last vendor
   is paid the truck moves to Paid. */
const NOT_SURE = "Not sure";

function PayPanel({ t, order, dirty, persist }) {
  const { vendors, pos, settings, saveSupplier, markPOsPaid } = useData();
  const [me] = useMe();
  const [checkFor, setCheckFor] = useState(null);
  const [marking, setMarking] = useState(null); // { sid, amount, ref, date }
  const [busy, setBusy] = useState(false);
  const sids = order.map((s) => s.id).filter((sid) => truckVendors(t).includes(sid));
  const posFor = (sid) => pos.filter((p) => (t.po_ids || []).includes(p.id) && p.supplierId === sid);

  // Sending records the payment; it's only paid once it clears our account.
  const record = async (sid, payment) => {
    const picks = (t.picks || []).map((p) => (p.supplierId === sid ? { ...p, paid: payment } : p));
    await persist({ picks, status: allPaid({ ...t, picks }, settings) ? "paid" : "needs_payment" });
    const ids = posFor(sid).map((p) => p.id);
    if (ids.length) await markPOsPaid(ids, payment.via);
  };
  // Take back a payment entered by mistake (a voided check, the wrong vendor).
  const undo = async (sid) => {
    if (!confirm("Take this payment off the truck? The check itself, if any, stays in Checks.")) return;
    setBusy(true);
    try {
      const picks = (t.picks || []).map((p) => (p.supplierId === sid ? { ...p, paid: null } : p));
      await persist({ picks, status: "needs_payment" });
    } finally { setBusy(false); }
  };
  const clear = async (sid) => {
    setBusy(true);
    try { await record(sid, { ...paymentFor(t, sid), clearedAt: new Date().toISOString(), clearedBy: me || null }); } finally { setBusy(false); }
  };
  const markPaid = async () => {
    setBusy(true);
    try {
      const v = vendors.find((x) => x.id === marking.sid);
      const method = marking.method || v?.payMethod || "Other";
      const at = new Date().toISOString();
      // Cash is paid the moment it's handed over. "Already paid" is for a
      // payment made some other time that has already left the account
      // (Leo, Dec 15), so it counts as cleared right away.
      const cleared = method === "Cash" || marking.already;
      // "Not sure" is for something we know was paid but not how (Leo, Dec 15).
      const via = method === NOT_SURE ? "not recorded" : marking.ref ? `${method} ${marking.ref}` : method;
      await record(marking.sid, { at, sentAt: at, clearedAt: cleared ? at : null, date: marking.date, by: me || null, method, via, ref: marking.ref || null, amount: Number(marking.amount) || 0, ...(marking.already ? { already: true } : {}) });
      setMarking(null);
    } finally { setBusy(false); }
  };

  const total = sids.reduce((s, sid) => s + owedFor(t, sid), 0);
  const left = sids.filter((sid) => !paymentFor(t, sid)).reduce((s, sid) => s + owedFor(t, sid), 0);
  const waiting = sids.filter((sid) => paymentFor(t, sid) && !isCleared(paymentFor(t, sid))).reduce((s, sid) => s + (Number(paymentFor(t, sid).amount) || 0), 0);

  return (
    <Section title="Pay the vendors" action={<span className="text-sm text-faint">{left > 0 ? `${money(left)} of ${money(total)} left to pay` : waiting > 0 ? `${money(waiting)} sent, waiting to clear` : `All ${money(total)} paid`}</span>}>
      {dirty && <div className="text-xs text-warn mb-2">Save the truck first.</div>}
      <div className="divide-y divide-kraft">
        {sids.map((sid) => {
          const v = vendors.find((x) => x.id === sid);
          const owed = owedFor(t, sid);
          const paid = paymentFor(t, sid);
          const method = v?.payMethod || "";
          const info = PAY_METHODS[method];
          const theirPOs = posFor(sid);
          return (
            <div key={sid} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <a href={`#/vendors/${sid}`} className="font-semibold hover:underline">{v?.name || "Vendor"}</a>
                {theirPOs.map((p) => <a key={p.id} href={`#/po/${p.id}`} className="font-mono text-xs text-redwood underline underline-offset-2">{p.number}</a>)}
                <span className="ml-auto font-bold">{money(owed)}</span>
              </div>
              <VendorInvoice t={t} sid={sid} owed={owed} />
              {paid ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  {isCleared(paid)
                    ? <Pill tone="moss"><Check size={11} /> Paid{Number(paid.amount) > 0 ? ` ${money(paid.amount)}` : ""}{paid.method === NOT_SURE ? ", how isn't recorded" : ` by ${paid.via}`}{paid.date ? ` on ${shortDate(paid.date)}` : ""}{paid.by ? `, ${paid.by}` : ""}</Pill>
                    : <>
                        <Pill tone="gold">Sent {money(paid.amount)} by {paid.via}{paid.date ? ` on ${shortDate(paid.date)}` : ""}{paid.by ? `, ${paid.by}` : ""}</Pill>
                        <Btn disabled={dirty || busy} onClick={() => clear(sid)}><Check size={14} /> Cleared the bank</Btn>
                      </>}
                  <button className="text-xs text-faint underline underline-offset-2 hover:text-ink" disabled={dirty || busy} onClick={() => undo(sid)}>Remove payment</button>
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <select className="field py-1.5 w-auto" value={method} aria-label={`How we pay ${v?.name}`} onChange={(e) => saveSupplier(sid, { payMethod: e.target.value })}>
                      <option value="">How do we pay them?</option>
                      {[...PAY_METHOD_NAMES, ...(method && !info ? [method] : [])].map((m) => <option key={m}>{m}</option>)}
                    </select>
                    {method === "Check" || method === "Mail Check" ? (
                      <Btn kind="primary" disabled={dirty || busy} onClick={() => setCheckFor(sid)}>Write check</Btn>
                    ) : method ? (
                      <Btn kind="primary" disabled={dirty || busy} onClick={() => setMarking({ sid, amount: owed.toFixed(2), ref: "", date: today() })}>{method === "Cash" ? "Mark paid" : "Mark sent"}</Btn>
                    ) : null}
                    <Btn disabled={dirty || busy} onClick={() => setMarking({ sid, already: true, method: method || NOT_SURE, amount: owed.toFixed(2), ref: "", date: today() })}>Already paid</Btn>
                  </div>
                  {info && <div className="text-xs text-faint">{info.how}</div>}
                  {method === "Zelle" && <div className="text-sm">Zelle to: <b>{v.payDetails || "not saved yet, add it on their vendor page"}</b></div>}
                  {method === "Mail Check" && <div className="text-sm">Mail to: <b className="whitespace-pre-wrap">{v.pv.mailing_address || v.pv.pickup_address || "no address saved"}</b></div>}
                  {["Cash", "Melio", "ACH"].includes(method) && v.payDetails && <div className="text-sm">{v.payDetails}</div>}
                  {marking?.sid === sid && (
                    <div className={`rounded-lg bg-paper p-3 grid grid-cols-2 gap-2 items-end ${marking.already ? "sm:grid-cols-5" : "sm:grid-cols-4"}`}>
                      {marking.already && (
                        <Field label="Paid how">
                          <select className="field" value={marking.method} onChange={(e) => setMarking({ ...marking, method: e.target.value })}>
                            {[...new Set([NOT_SURE, ...PAY_METHOD_NAMES, marking.method])].map((m) => <option key={m}>{m}</option>)}
                          </select>
                        </Field>
                      )}
                      <Field label="Amount"><input type="number" step="0.01" className="field" value={marking.amount} onChange={(e) => setMarking({ ...marking, amount: e.target.value })} /></Field>
                      <Field label="Date"><input type="date" className="field" value={marking.date} onChange={(e) => setMarking({ ...marking, date: e.target.value })} /></Field>
                      <Field label={marking.already ? (/Check/.test(marking.method) ? "Check #" : "Confirmation #") : method === "Cash" ? "Handed to" : "Confirmation #"}><input className="field" value={marking.ref} onChange={(e) => setMarking({ ...marking, ref: e.target.value })} /></Field>
                      <div className="flex gap-2"><Btn onClick={() => setMarking(null)}>Cancel</Btn><Btn kind="primary" disabled={busy || (!marking.already && !(Number(marking.amount) > 0))} onClick={markPaid}><Check size={14} /> {marking.already ? "Mark paid" : method === "Cash" ? "Paid" : "Sent"}</Btn></div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="text-xs text-faint mt-2">Freight is paid to the broker in Freight, below. QuickBooks isn't updated from here yet.</div>
      {checkFor && (
        <WriteCheck
          start={{ sid: checkFor, amount: owedFor(t, checkFor), memo: [t.number, ...posFor(checkFor).map((p) => p.number)].join(", "), poIds: posFor(checkFor).map((p) => p.id) }}
          onSaved={(row, n) => record(checkFor, { at: new Date().toISOString(), sentAt: new Date().toISOString(), clearedAt: null, date: row.date, by: me || null, method: "Check", via: `Check #${n}`, ref: String(n), amount: Number(row.amount) || 0, checkId: row.id })}
          onClose={() => setCheckFor(null)}
        />
      )}
    </Section>
  );
}

/* A vendor's invoice for this truck (Leo, Dec 15): their invoice number,
   amount and a photo or PDF of it, next to paying them. Kept per truck in
   one pur_settings row, "vinv:<truck id>", keyed by vendor. */
const VINV_PREFIX = "vinv:";
function VendorInvoice({ t, sid, owed }) {
  const { settings, saveSetting } = useData();
  const [me] = useMe();
  const [uploading, setUploading] = useState(false);
  const all = settings?.[VINV_PREFIX + t.id] || {};
  const inv = all[sid] || {};
  const save = (patch) => saveSetting(VINV_PREFIX + t.id, { ...all, [sid]: { ...inv, ...patch } });
  const attach = async (files) => {
    setUploading(true);
    try {
      const added = [];
      for (const f of files) added.push({ url: await uploadInvoice(f, t.number, "vendor-invoices"), name: f.name, at: new Date().toISOString(), by: me || null });
      await save({ files: [...(inv.files || []), ...added] });
    } catch (e) {
      alert(`That file didn't upload: ${e?.message || e}. A photo of the invoice works too.`);
    } finally { setUploading(false); }
  };
  const amt = Number(inv.amount);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-faint">Invoice</span>
      <input key={`n${inv.number || ""}`} className="field py-1 w-28" placeholder="#" aria-label="Their invoice number" defaultValue={inv.number || ""} onBlur={(e) => e.target.value.trim() !== (inv.number || "") && save({ number: e.target.value.trim() })} />
      <input key={`a${inv.amount ?? ""}`} type="number" step="0.01" className="field py-1 w-28" placeholder="Amount" aria-label="Invoice amount" defaultValue={inv.amount ?? ""} onBlur={(e) => { const v = e.target.value === "" ? null : Number(e.target.value); if (v !== (inv.amount ?? null)) save({ amount: v }); }} />
      <label className={`inline-flex items-center gap-1 cursor-pointer text-redwood underline underline-offset-2 ${uploading ? "opacity-50" : ""}`}>
        <Plus size={13} /> {uploading ? "Uploading…" : "Attach"}
        <input type="file" accept="image/*,application/pdf" multiple className="hidden" disabled={uploading} onChange={(e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) attach(f); }} />
      </label>
      {(inv.files || []).map((f, i) => (
        <span key={i} className="inline-flex items-center gap-1.5 rounded-md bg-paper px-2 py-1 text-xs">
          <a href={f.url} target="_blank" rel="noreferrer" className="underline">{f.name || `Invoice ${i + 1}`}</a>
          <button aria-label="Remove" className="text-faint hover:text-ink" onClick={() => { if (confirm("Remove this file from the truck?")) save({ files: inv.files.filter((_, j) => j !== i) }); }}><Trash2 size={12} /></button>
        </span>
      ))}
      {inv.qbBill && <Pill tone="moss">In QuickBooks</Pill>}
      {amt > 0 && Math.abs(amt - owed) >= 1 && <span className="text-xs text-warn">The invoice says {money(amt)}, the truck says {money(owed)}.</span>}
    </div>
  );
}

/* ---------------- Freight ----------------
   Who's hauling it and what it costs, picked while the load is being
   built; then the broker's invoice once it's delivered, and paying the
   broker (Leo, Dec 15). Broker and cost save with the truck. The invoice,
   its files and the payment save right away in the truck's freight row. */
async function uploadInvoice(file, number, folder = "freight-invoices") {
  let body = file, type = file.type || "application/octet-stream";
  let ext = (file.name.split(".").pop() || "bin").toLowerCase();
  // Phone photos are shrunk like the driver's; PDFs go up as they are.
  if (type.startsWith("image/")) { body = await (await fetch(await shrink(file))).blob(); type = "image/jpeg"; ext = "jpg"; }
  const path = `${folder}/${number}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from("wo-photos").upload(path, body, { contentType: type, cacheControl: "31536000" });
  if (error) throw error;
  return sb.storage.from("wo-photos").getPublicUrl(path).data.publicUrl;
}

/* Total owed for the whole truck, at the top of the page (Leo, Dec 15):
   every vendor for what's on the truck (what arrived, once confirmed), plus
   the broker (the invoice amount once it's in, the quote before), with how
   much is paid and how much is left. */
function TotalOwed({ t, settings, id }) {
  const fr = id ? freightFor(settings, id) : {};
  const ours = isOurTruck(t);
  const sids = truckVendors(t);
  const goods = sids.reduce((s, sid) => s + owedFor(t, sid), 0);
  const freight = Number(fr.invoiceAmount) > 0 ? Number(fr.invoiceAmount) : Number(t.freight) || 0;
  const goodsPaid = sids.filter((sid) => paymentFor(t, sid)).reduce((s, sid) => s + owedFor(t, sid), 0);
  // Trucks marked Paid before the broker was tracked here count the freight as paid.
  // Our own trip is fuel and costs already spent, so it shows but isn't owed.
  const freightPaid = !ours && (fr.paid || t.status === "paid") ? freight : 0;
  const total = goods + (ours ? 0 : freight);
  const left = Math.max(0, total - goodsPaid - freightPaid);
  if (!total) return null;
  return (
    <div className="card px-5 py-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
      <div>
        <div className="text-[11px] font-mono uppercase tracking-wider text-faint">Total owed</div>
        <div className="text-3xl font-bold">{money(total)}</div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span><span className="text-faint">Vendors</span> <b>{money(goods)}</b></span>
        <span><span className="text-faint">{ours ? "Our trip" : "Freight"}</span> <b>{freight ? money(freight) : ours ? "nothing yet" : "not set"}</b>{ours ? <span className="text-faint"> (already spent, not owed)</span> : Number(fr.invoiceAmount) > 0 ? <span className="text-faint"> (invoice)</span> : freight ? <span className="text-faint"> (quote)</span> : null}</span>
        <span><span className="text-faint">Paid</span> <b>{money(goodsPaid + freightPaid)}</b></span>
        <span className={left ? "text-redwood" : "text-moss"}><span className="opacity-80">Left to pay</span> <b>{money(left)}</b></span>
      </div>
    </div>
  );
}

function FreightPanel({ t, existing, set, stage, dirty, persist }) {
  const { settings, saveSetting } = useData();
  const [me] = useMe();
  const brokers = brokerList(settings);
  const fr = existing ? freightFor(settings, existing.id) : {};
  const [adding, setAdding] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [paying, setPaying] = useState(null); // { method, ref, date, amount }
  const [checkOpen, setCheckOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = (t.broker || "").trim();
  const known = brokers.find((b) => (b.name || "").trim() === current);
  const b = known || (current ? brokerFor(settings, current) : null);
  const cost = Number(t.freight) || 0;
  const ours = current === OUR_TRUCK;
  const afterDelivery = ["delivered", "needs_payment", "paid"].includes(stage);

  const saveFreight = (patch) => saveSetting(FREIGHT_PREFIX + existing.id, { ...fr, ...patch });
  const addBroker = async () => {
    const nb = { name: adding.name.trim(), company: adding.company.trim(), phone: adding.phone.trim(), email: adding.email.trim() };
    await saveSetting("brokers", [...brokers, nb]);
    set({ broker: nb.name });
    setAdding(null);
  };
  const attach = async (files) => {
    setUploading(true);
    try {
      const added = [];
      for (const f of files) added.push({ url: await uploadInvoice(f, existing.number), name: f.name, at: new Date().toISOString(), by: me || null });
      await saveFreight({ invoices: [...(fr.invoices || []), ...added] });
    } catch (e) {
      alert(`That file didn't upload: ${e?.message || e}. A photo of the invoice works too.`);
    } finally { setUploading(false); }
  };
  // Paid when every vendor and the broker have cleared.
  const settle = async (paid) => {
    await saveFreight({ paid });
    const nextSettings = { ...settings, [FREIGHT_PREFIX + existing.id]: { ...fr, paid } };
    if (stage === "needs_payment" && allPaid(existing, nextSettings)) await persist({ status: "paid" });
  };
  const markSent = async () => {
    setBusy(true);
    try {
      const at = new Date().toISOString();
      await settle({ at, sentAt: at, clearedAt: paying.method === "Cash" || paying.already ? at : null, ...(paying.already ? { already: true } : {}), date: paying.date, by: me || null, method: paying.method, via: paying.method === NOT_SURE ? "not recorded" : paying.ref ? `${paying.method} ${paying.ref}` : paying.method, ref: paying.ref || null, amount: Number(paying.amount) || 0 });
      setPaying(null);
    } finally { setBusy(false); }
  };

  return (
    <Section title="Freight" action={cost ? <span className="text-sm font-semibold">{money(cost)}</span> : null}>
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Broker">
          <select className="field" value={ours ? "__ours" : known ? known.name : current ? "__typed" : ""} onChange={(e) => {
            if (e.target.value === "__ours") set({ broker: OUR_TRUCK, freight: existing ? tripTotal(tripFor(settings, existing.id), rigFor({ broker: OUR_TRUCK }, settings)).total || "" : "" });
            else if (e.target.value === "__add") setAdding({ name: "", company: "", phone: "", email: "" });
            else if (e.target.value !== "__typed") set({ broker: e.target.value || null });
          }}>
            <option value="">Pick a broker</option>
            {brokers.map((x) => <option key={x.name} value={x.name}>{x.name}{x.company ? ` · ${x.company}` : ""}</option>)}
            <option value="__ours">We haul it: the Allison + red trailer</option>
            {current && !known && !ours && <option value="__typed">{current} (not in the broker list)</option>}
            <option value="__add">+ Add a broker…</option>
          </select>
        </Field>
        {ours
          ? <Field label="Trip cost"><div className="field bg-paper">{cost ? money(cost) : "Adds up from the trip below"}</div></Field>
          : <Field label="Freight cost ($)"><input type="number" className="field" value={t.freight ?? ""} onChange={(e) => set({ freight: e.target.value })} placeholder="What the broker quoted" /></Field>}
        <div className="text-sm self-end pb-2 min-w-0">
          {b?.company && <div className="font-semibold truncate">{b.company}</div>}
          {b?.phone && <a className="block underline truncate" href={`tel:${b.phone}`}>{formatPhone(b.phone)}</a>}
          {b?.email && <a className="block underline truncate" href={`mailto:${b.email}`}>{b.email}</a>}
          {ours && <div className="text-faint text-xs">12 units on the Allison, 6 on the red trailer</div>}
          {current && !known && !ours && <button className="text-xs underline text-faint" onClick={() => setAdding({ name: current, company: "", phone: "", email: "" })}>Save {current} to the broker list</button>}
        </div>
      </div>
      {dirty && (t.broker !== existing?.broker || String(t.freight ?? "") !== String(existing?.freight ?? "")) && <div className="text-xs text-warn mt-2">Press Save at the top to keep the broker and cost.</div>}

      {adding && (
        <div className="rounded-lg bg-paper p-3 mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
          <Field label="Name"><input className="field" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} /></Field>
          <Field label="Company"><input className="field" value={adding.company} onChange={(e) => setAdding({ ...adding, company: e.target.value })} /></Field>
          <Field label="Phone"><input className="field" value={adding.phone} onChange={(e) => setAdding({ ...adding, phone: e.target.value })} /></Field>
          <Field label="Email"><input className="field" value={adding.email} onChange={(e) => setAdding({ ...adding, email: e.target.value })} /></Field>
          <div className="col-span-2 sm:col-span-4 flex justify-end gap-2">
            <Btn onClick={() => setAdding(null)}>Cancel</Btn>
            <Btn kind="primary" disabled={!adding.name.trim()} onClick={addBroker}><Check size={14} /> Add broker</Btn>
          </div>
        </div>
      )}

      {ours && (existing
        ? <OurTrip t={existing} persist={persist} />
        : <div className="text-xs text-faint mt-3">Save the truck first, then the trip's miles and fuel go here.</div>)}

      {existing && afterDelivery && !ours && (
        <div className="mt-4 pt-4 border-t border-kraft space-y-3">
          <div className="font-semibold text-sm">Broker's invoice</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="Invoice #"><input className="field" defaultValue={fr.invoiceNumber || ""} onBlur={(e) => e.target.value !== (fr.invoiceNumber || "") && saveFreight({ invoiceNumber: e.target.value.trim() })} /></Field>
            <Field label="Invoice amount ($)"><input type="number" step="0.01" className="field" defaultValue={fr.invoiceAmount ?? ""} placeholder={cost ? String(cost) : ""} onBlur={(e) => String(e.target.value) !== String(fr.invoiceAmount ?? "") && saveFreight({ invoiceAmount: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
            <label className="self-end">
              <span className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-semibold cursor-pointer bg-white border-kraft-dark hover:bg-paper ${uploading ? "opacity-50" : ""}`}>
                <Plus size={14} /> {uploading ? "Uploading…" : "Attach invoice"}
              </span>
              <input type="file" accept="image/*,application/pdf" multiple className="hidden" disabled={uploading} onChange={(e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) attach(f); }} />
            </label>
          </div>
          {fr.invoiceAmount != null && cost > 0 && Math.abs(Number(fr.invoiceAmount) - cost) >= 1 && (
            <div className="text-xs text-warn">The invoice says {money(fr.invoiceAmount)}, the quote was {money(cost)}.</div>
          )}
          {(fr.invoices || []).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {fr.invoices.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1.5 rounded-md bg-paper px-2 py-1 text-xs">
                  <a href={f.url} target="_blank" rel="noreferrer" className="underline">{f.name || `Invoice ${i + 1}`}</a>
                  <button aria-label="Remove" className="text-faint hover:text-ink" onClick={() => { if (confirm("Remove this file from the truck?")) saveFreight({ invoices: fr.invoices.filter((_, j) => j !== i) }); }}><Trash2 size={12} /></button>
                </span>
              ))}
            </div>
          )}

          {cost > 0 && (
            <div className="pt-1">
              <div className="font-semibold text-sm mb-1.5">Paying the broker</div>
              {fr.paid ? (
                <div className="flex flex-wrap items-center gap-2">
                  {isCleared(fr.paid)
                    ? <Pill tone="moss"><Check size={11} /> Paid{Number(fr.paid.amount) > 0 ? ` ${money(fr.paid.amount)}` : ""}{fr.paid.method === NOT_SURE ? ", how isn't recorded" : ` by ${fr.paid.via}`}{fr.paid.date ? ` on ${shortDate(fr.paid.date)}` : ""}</Pill>
                    : <>
                        <Pill tone="gold">Sent {money(fr.paid.amount)} by {fr.paid.via}{fr.paid.date ? ` on ${shortDate(fr.paid.date)}` : ""}</Pill>
                        <Btn disabled={busy} onClick={() => settle({ ...fr.paid, clearedAt: new Date().toISOString(), clearedBy: me || null })}><Check size={14} /> Cleared the bank</Btn>
                      </>}
                  <button className="text-xs text-faint underline underline-offset-2 hover:text-ink" disabled={busy} onClick={async () => { if (confirm("Take the broker payment off the truck?")) { await saveFreight({ paid: null }); if (stage === "paid") await persist({ status: "needs_payment" }); } }}>Remove payment</button>
                </div>
              ) : paying ? (
                <div className="rounded-lg bg-paper p-3 grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                  <Field label="How">
                    <select className="field" value={paying.method} onChange={(e) => setPaying({ ...paying, method: e.target.value })}>
                      {(paying.already ? [NOT_SURE, ...PAY_METHOD_NAMES] : PAY_METHOD_NAMES).map((m) => <option key={m}>{m}</option>)}
                    </select>
                  </Field>
                  <Field label="Amount"><input type="number" step="0.01" className="field" value={paying.amount} onChange={(e) => setPaying({ ...paying, amount: e.target.value })} /></Field>
                  <Field label="Date"><input type="date" className="field" value={paying.date} onChange={(e) => setPaying({ ...paying, date: e.target.value })} /></Field>
                  <Field label={paying.already && /Check/.test(paying.method) ? "Check #" : "Confirmation #"}><input className="field" value={paying.ref} onChange={(e) => setPaying({ ...paying, ref: e.target.value })} /></Field>
                  <div className="flex gap-2">
                    <Btn onClick={() => setPaying(null)}>Cancel</Btn>
                    {paying.already
                      ? <Btn kind="primary" disabled={busy} onClick={markSent}><Check size={14} /> Mark paid</Btn>
                      : paying.method === "Check" || paying.method === "Mail Check"
                      ? <Btn kind="primary" onClick={() => setCheckOpen(true)}>Write check</Btn>
                      : <Btn kind="primary" disabled={busy || !(Number(paying.amount) > 0)} onClick={markSent}><Check size={14} /> {paying.method === "Cash" ? "Paid" : "Sent"}</Btn>}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Btn kind="primary" onClick={() => setPaying({ method: fr.method || "ACH", amount: String(fr.invoiceAmount ?? cost), date: today(), ref: "" })}>Pay the broker</Btn>
                  <Btn onClick={() => setPaying({ already: true, method: fr.method || "Check", amount: String(fr.invoiceAmount ?? cost), date: today(), ref: "" })}>Already paid</Btn>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {checkOpen && (
        <WriteCheck
          start={{ payee: b?.company || current, amount: Number(paying?.amount) || cost, memo: `Freight ${existing.number}${fr.invoiceNumber ? `, invoice ${fr.invoiceNumber}` : ""}` }}
          onSaved={(row, n) => settle({ at: new Date().toISOString(), sentAt: new Date().toISOString(), clearedAt: null, date: row.date, by: me || null, method: "Check", via: `Check #${n}`, ref: String(n), amount: Number(row.amount) || 0, checkId: row.id })}
          onClose={() => { setCheckOpen(false); setPaying(null); }}
        />
      )}
    </Section>
  );
}

/* Our own trip (Leo, Dec 17): when we haul it on the Allison, the freight is
   what the trip costs us: fuel and anything else bought on the road, plus a
   wear rate per mile if one is set in Settings. No driver rate. Each change
   saves right away and puts the new total on the truck as its freight. */
function OurTrip({ t, persist }) {
  const { settings, saveSetting } = useData();
  const [me] = useMe();
  const trip = tripFor(settings, t.id);
  const rig = rigFor(t, settings);
  const [fuel, setFuel] = useState(null); // { date, amount, gallons, where }
  const [other, setOther] = useState(null); // { label, amount }
  const [busy, setBusy] = useState(false);
  const mi = tripMiles(trip);
  const sum = tripTotal(trip, rig);

  const save = async (patch) => {
    setBusy(true);
    try {
      const next = { ...trip, ...patch };
      await saveSetting(TRIP_PREFIX + t.id, next);
      const total = tripTotal(next, rig).total;
      if (total !== (Number(t.freight) || 0)) await persist({ freight: total || null });
    } finally { setBusy(false); }
  };
  const addFuel = async (files) => {
    setBusy(true);
    try {
      const urls = [];
      for (const f of files || []) urls.push({ url: await uploadInvoice(f, t.number, "fuel-receipts"), name: f.name });
      await save({ fuel: [...(trip.fuel || []), { id: uid(), date: fuel.date, amount: Number(fuel.amount) || 0, gallons: Number(fuel.gallons) || null, where: fuel.where.trim(), files: urls, by: me || null }] });
      setFuel(null);
    } catch (e) {
      alert(`That receipt didn't upload: ${e?.message || e}.`);
    } finally { setBusy(false); }
  };
  const milesField = (key, label) => (
    <Field label={label}>
      <input type="number" className="field" defaultValue={trip[key] ?? ""} placeholder="Odometer"
        onBlur={(e) => { const v = e.target.value === "" ? null : Number(e.target.value); if (v !== (trip[key] ?? null)) save({ [key]: v }); }} />
    </Field>
  );

  return (
    <div className="mt-4 pt-4 border-t border-kraft space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <div className="font-semibold text-sm">Our trip</div>
        <div className="text-sm"><span className="text-faint">Trip cost</span> <b>{money(sum.total)}</b></div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {milesField("startMiles", "Starting mileage")}
        {milesField("endMiles", "Ending mileage")}
        <div className="self-end pb-2 text-sm">{mi ? <><b>{num(mi)}</b> miles{rig.perMile ? <span className="text-faint"> · {money(sum.wear)} wear</span> : null}</> : <span className="text-faint">Miles show once both are in</span>}</div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <div className="text-xs font-mono uppercase tracking-wider text-faint">Fuel {sum.fuel ? `· ${money(sum.fuel)}` : ""}</div>
          {!fuel && <Btn kind="soft" onClick={() => setFuel({ date: today(), amount: "", gallons: "", where: "" })}><Plus size={14} /> Add fuel</Btn>}
        </div>
        {(trip.fuel || []).map((f) => (
          <div key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm py-1 border-b border-kraft/60">
            <span className="text-faint w-16">{f.date ? shortDate(f.date) : ""}</span>
            <b>{money(f.amount)}</b>
            {f.gallons ? <span className="text-faint">{f.gallons} gal</span> : null}
            <span className="flex-1 truncate">{f.where}</span>
            {(f.files || []).map((x, i) => <a key={i} href={x.url} target="_blank" rel="noreferrer" className="underline text-xs">Receipt</a>)}
            <button aria-label="Remove fuel" className="text-faint hover:text-ink" disabled={busy} onClick={() => { if (confirm("Take this fuel stop off the trip?")) save({ fuel: trip.fuel.filter((x) => x.id !== f.id) }); }}><Trash2 size={13} /></button>
          </div>
        ))}
        {fuel && (
          <div className="rounded-lg bg-paper p-3 mt-2 grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
            <Field label="Date"><input type="date" className="field" value={fuel.date} onChange={(e) => setFuel({ ...fuel, date: e.target.value })} /></Field>
            <Field label="Amount ($)"><input type="number" step="0.01" className="field" value={fuel.amount} onChange={(e) => setFuel({ ...fuel, amount: e.target.value })} /></Field>
            <Field label="Gallons"><input type="number" step="0.01" className="field" value={fuel.gallons} onChange={(e) => setFuel({ ...fuel, gallons: e.target.value })} /></Field>
            <Field label="Where"><input className="field" value={fuel.where} onChange={(e) => setFuel({ ...fuel, where: e.target.value })} placeholder="Station, town" /></Field>
            <div className="flex flex-wrap gap-2 col-span-2 sm:col-span-1">
              <Btn onClick={() => setFuel(null)}>Cancel</Btn>
              <label>
                <span className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-semibold cursor-pointer bg-ink text-white border-ink ${busy || !(Number(fuel.amount) > 0) ? "opacity-50 pointer-events-none" : ""}`}>Add with receipt</span>
                <input type="file" accept="image/*,application/pdf" className="hidden" disabled={busy || !(Number(fuel.amount) > 0)} onChange={(e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) addFuel(f); }} />
              </label>
              <Btn disabled={busy || !(Number(fuel.amount) > 0)} onClick={() => addFuel([])}>Add fuel</Btn>
            </div>
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <div className="text-xs font-mono uppercase tracking-wider text-faint">Other costs {sum.other ? `· ${money(sum.other)}` : ""}</div>
          {!other && <Btn kind="soft" onClick={() => setOther({ label: "", amount: "" })}><Plus size={14} /> Add a cost</Btn>}
        </div>
        {(trip.other || []).map((f) => (
          <div key={f.id} className="flex items-center gap-3 text-sm py-1 border-b border-kraft/60">
            <span className="flex-1 truncate">{f.label}</span>
            <b>{money(f.amount)}</b>
            <button aria-label="Remove cost" className="text-faint hover:text-ink" disabled={busy} onClick={() => { if (confirm("Take this cost off the trip?")) save({ other: trip.other.filter((x) => x.id !== f.id) }); }}><Trash2 size={13} /></button>
          </div>
        ))}
        {other && (
          <div className="rounded-lg bg-paper p-3 mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
            <Field label="What" className="col-span-2"><input className="field" value={other.label} onChange={(e) => setOther({ ...other, label: e.target.value })} placeholder="Straps, tolls, a motel, food" /></Field>
            <Field label="Amount ($)"><input type="number" step="0.01" className="field" value={other.amount} onChange={(e) => setOther({ ...other, amount: e.target.value })} /></Field>
            <div className="flex gap-2">
              <Btn onClick={() => setOther(null)}>Cancel</Btn>
              <Btn kind="primary" disabled={busy || !other.label.trim() || !(Number(other.amount) > 0)} onClick={async () => { await save({ other: [...(trip.other || []), { id: uid(), label: other.label.trim(), amount: Number(other.amount) }] }); setOther(null); }}><Check size={14} /> Add</Btn>
            </div>
          </div>
        )}
      </div>
      <div className="text-xs text-faint">The trip cost is this truck's freight, so it counts in the landed cost. It isn't owed to anyone, so it doesn't add to what's left to pay.</div>
    </div>
  );
}

/* ---------------- Builder ---------------- */

const blankPick = () => ({ key: uid(), supplierId: "", size: "185", finish: "natural", units: "", perUnit: "", bfPerUnit: "", price: "", wet: false });

function Builder({ id }) {
  const data = useData();
  const { vendors, truckloads, products, settings, zones, activities, logActivity, saveTruckload, deleteTruckload, createPOs } = data;
  const [me] = useMe();
  const existing = id ? truckloads.find((t) => t.id === id) : null;
  const truck = settings.truck || { maxLbs: 48000, spots: 32, courses: 8, perCourse: 4, lbsPerBf: 1.5, wetFactor: 1 };
  const shop = settings.shop || {};
  const brokers = brokerList(settings);

  const [t, setT] = useState(() => existing
    // A hand-set order is saved as {locked, order}; otherwise route is just the ids.
    ? { ...existing, picks: existing.picks?.length ? existing.picks : [blankPick()],
        route_locked: !Array.isArray(existing.route) && !!existing.route?.locked,
        route: Array.isArray(existing.route) ? existing.route : existing.route?.order || [] }
    : { number: nextNumber(truckloads, "TL"), date: "", status: "planning", freight: "", notes: "", picks: [blankPick()], po_ids: [] });
  const [dirty, setDirty] = useState(!existing);
  const [saving, setSaving] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [poOpen, setPoOpen] = useState(false);
  const [flash, setFlash] = useState("");
  // The load builder, open or folded. Unset follows the station.
  const [loadOpen, setLoadOpen] = useState(null);
  // Asking before moving on with steps left undone.
  const [moveAsk, setMoveAsk] = useState(false);
  /* Lines fold down to one row (Leo, Dec 17): vendor, units, size, cost.
     Ones already filled in start folded; new ones start open. */
  const [openLines, setOpenLines] = useState(() => Object.fromEntries((existing?.picks || []).map((p) => [p.key, !(p.supplierId && Number(p.units) > 0)])));
  const lineOpen = (r) => openLines[r.key] ?? !(r.supplierId && Number(r.units) > 0);
  const toggleLine = (r) => setOpenLines((cur) => ({ ...cur, [r.key]: !lineOpen(r) }));

  if (id && !existing) return <div className="text-faint">Truckload not found. <a className="underline" href="#/truckloads">Back</a></div>;

  const set = (p) => { setT((cur) => ({ ...cur, ...p })); setDirty(true); };
  const setPick = (key, p) => set({ picks: t.picks.map((x) => (x.key === key ? { ...x, ...p } : x)) });
  const vendorOf = (sid) => vendors.find((v) => v.id === sid);
  const active = vendors.filter((v) => !v.hidden);

  const rows = t.picks.map((p) => ({ ...p, v: vendorOf(p.supplierId), bf: lineBf(p), boards: lineBoards(p), lbs: lineLbs(p, truck), cost: lineCost(p) }));
  const live = rows.filter((r) => r.supplierId && Number(r.units) > 0);
  const units = live.reduce((s, r) => s + Number(r.units), 0);
  // Long material takes more than one spot per unit, so space is counted in spots, not units.
  const spotsUsed = live.reduce((s, r) => s + Number(r.units) * spanOf(r), 0);
  const lbs = live.reduce((s, r) => s + r.lbs, 0);
  const bf = live.reduce((s, r) => s + r.bf, 0);
  const goods = live.reduce((s, r) => s + r.cost, 0);
  const freight = Number(t.freight) || 0;
  // The 53 ft flatbed, or our Allison and red trailer when we haul it.
  const rig = rigFor(t, settings);
  const overSpots = spotsUsed > rig.spots;
  const overWeight = rig.maxLbs > 0 && lbs > rig.maxLbs;

  // Route: one stop per vendor, shortest order ending at the shop.
  const stops = [...new Set(live.map((r) => r.supplierId))].map((sid) => {
    const v = vendorOf(sid);
    return { id: sid, name: v?.name, lat: v?.pv.lat, lng: v?.pv.lng, address: v?.pv.pickup_address, v };
  });
  const route = bestRoute(stops, shop);
  const order = t.route_locked && t.route?.length
    ? t.route.map((sid) => stops.find((s) => s.id === sid)).filter(Boolean).concat(stops.filter((s) => !t.route.includes(s.id)))
    : route.order;
  const colorOf = (sid) => VENDOR_COLORS[stops.findIndex((s) => s.id === sid) % VENDOR_COLORS.length];
  const zoneIds = [...new Set(stops.map((s) => s.v?.pv.zone_id).filter(Boolean))];
  const routeMiles = order.length ? order.reduce((sum, s, i) => {
    const next = order[i + 1] || shop;
    return sum + (miles(s, next) || 0);
  }, 0) : 0;

  const deck = placeOnRig(order, live, rig);
  // Units on the truck for each size and finish, most first.
  const bySize = Object.values(live.reduce((m, r) => {
    const key = `${r.size}|${r.finish || "natural"}`;
    m[key] = m[key] || { key, size: r.size, finish: r.finish || "natural", units: 0 };
    m[key].units += Number(r.units) || 0;
    return m;
  }, {})).sort((a, b) => b.units - a.units);

  /* POs go out one vendor at a time. A vendor that already has a PO from
     this truck is skipped, so someone can add more vendors later and make
     just their POs. */
  const { pos } = data;
  const hasPO = new Set(pos.filter((p) => (t.po_ids || []).includes(p.id)).map((p) => p.supplierId));
  const needPO = order.filter((s) => !hasPO.has(s.id));
  const needLines = live.filter((r) => !hasPO.has(r.supplierId));

  const persist = async (extra = {}) => {
    const name = (t.number || "").trim();
    if (!name) { alert("Give the truck a name before saving."); return existing; }
    if (truckloads.some((x) => x.id !== t.id && (x.number || "").trim() === name)) { alert(`Another truck is already called ${name}. Pick a different name.`); return existing; }
    setSaving(true);
    const row = {
      ...(t.id ? { id: t.id } : {}),
      number: name, date: t.date || null, status: t.status, freight: t.freight === "" ? null : Number(t.freight),
      notes: t.notes || null, picks: t.picks.filter((p) => p.supplierId), route: t.route_locked ? { locked: true, order: order.map((s) => s.id) } : order.map((s) => s.id),
      zone_ids: zoneIds, po_ids: t.po_ids || [], broker: t.broker || brokers[0]?.name || null, ...extra,
    };
    const wasOut = isOut(existing?.status);
    let saved = await saveTruckload(row);
    // Only on the save that moves it to Picked up or Delivered, so trucks
    // closed out before this existed don't take units off again.
    try { if (!wasOut) saved = await takeOffAtPickup(saved, { activities, settings, logActivity, saveTruckload, me }); }
    catch (e) { alert(`The truck saved, but its units didn't all come off the vendors' counts: ${e?.message || e}. Check their activity logs.`); }
    setT((cur) => ({ ...cur, ...saved, route: cur.route, route_locked: cur.route_locked, picks: saved.picks.length ? saved.picks : [blankPick()] }));
    setDirty(false);
    setSaving(false);
    if (!t.id) go(`truckloads/${saved.id}`);
    return saved;
  };

  const vendorOptions = (pickVendorId) => active.filter((v) => v.id === pickVendorId || !v.hidden);
  const missingInfo = stops.filter((s) => !s.address || s.lat == null);
  // Rough box around the western states; anything outside is almost surely a typo.
  const pinOff = (p) => p?.lat != null && (Number(p.lat) < 30 || Number(p.lat) > 50 || Number(p.lng) < -125 || Number(p.lng) > -110);
  const oddPins = [...stops.filter(pinOff).map((s) => s.name), ...(pinOff(shop) ? ["the shop (in Settings)"] : [])];

  /* Stations (Leo, Dec 15): the truck drives left to right through the
     same columns as the board, and each stop has its own job. The page
     leads with that job and its tools; the load builder folds away once
     the truck has left the vendors. */
  const stage = existing?.status || "planning";
  const showLoad = loadOpen ?? ["planning", "booked"].includes(stage);
  const stageIdx = STATUSES.findIndex((x) => x.id === stage);
  const nextStatus = STATUSES[stageIdx + 1]?.id;
  const advance = async () => { await persist({ status: nextStatus }); };
  const driverLinks = existing ? driverLinksFor(settings, existing.id) : [];
  const driverStops = driverLinks[0]?.progress?.stops || {};
  const arrived = (existing?.picks || []).some((p) => p.arrivedAt);
  const payVendors = existing ? truckVendors(existing) : [];
  const lineup = order.map((x) => x.id).filter((sid) => payVendors.includes(sid));
  const when = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const station = {
    planning: {
      job: "Build the load, route it and book a truck.",
      checks: [
        { done: live.length > 0, label: "Vendors and units on the truck" },
        { done: live.length > 0 && live.every((r) => Number(r.price) > 0), label: "A price on every line" },
        { done: !!t.date, label: "Pickup date set" },
        { done: !overSpots && !overWeight && live.length > 0, label: "Fits the truck (spots and weight)" },
        { done: stops.length > 0 && missingInfo.length === 0, label: "Every stop on the map" },
      ],
      // No broker to email when we haul it ourselves.
      go: isOurTruck(t) ? null : { label: "Email a broker", onClick: () => setEmailOpen(true), disabled: live.length === 0 },
    },
    booked: {
      job: "Lock in the freight, send the POs and get the driver his link.",
      checks: [
        { done: !!t.broker, label: `Broker${t.broker ? `: ${t.broker}` : ""}` },
        { done: Number(t.freight) > 0, label: "Freight cost entered" },
        { done: hasPO.size > 0 && needPO.length === 0, label: "POs made for every vendor" },
        { done: driverLinks.length > 0, label: "Driver link made" },
      ],
      go: needPO.length ? { label: hasPO.size ? `Create ${needPO.length} more PO${needPO.length === 1 ? "" : "s"}` : "Create POs", onClick: () => setPoOpen(true), disabled: needLines.some((r) => !(Number(r.price) > 0)) } : null,
    },
    picked_up: {
      job: "On the road. Follow the driver's stops.",
      checks: order.map((x) => ({ done: !!driverStops[x.id]?.doneAt, label: `Loaded at ${x.name}${driverStops[x.id]?.doneAt ? ` (${when(driverStops[x.id].doneAt)})` : ""}` })),
      note: driverLinks.length ? null : "No driver link, so stops can't be followed here.",
    },
    delivered: {
      job: "It's here. Count what came off and confirm it.",
      checks: [{ done: arrived, label: "Counts confirmed (Truck arrived, below)" }],
      note: "Confirming the counts moves it to Needs payment.",
    },
    needs_payment: {
      job: "Pay each vendor and the broker their way.",
      checks: lineup.map((sid) => {
        const pay = paymentFor(existing, sid);
        const name = vendorOf(sid)?.name || "Vendor";
        return { done: isCleared(pay), half: !!pay && !isCleared(pay), label: `${name}: ${pay ? (isCleared(pay) ? `paid by ${pay.via}` : `sent by ${pay.via}, waiting to clear`) : `${money(owedFor(existing, sid))} to pay`}` };
      }),
      note: "Turns Paid by itself once every payment, freight included, is sent or marked paid.",
    },
    paid: {
      job: "Everything's paid or sent. Mark each one cleared when it leaves our account.",
      checks: lineup.map((sid) => {
        const pay = paymentFor(existing, sid);
        return { done: true, label: `${vendorOf(sid)?.name || "Vendor"}: ${pay ? `${money(pay.amount)} by ${pay.via}` : "paid"}` };
      }),
    },
  }[stage] || { job: "", checks: [] };
  // The checklist itself is shared with the board, so both ask the same things.
  if (existing) station.checks = stationChecks({ ...t, id: existing.id, status: stage }, { vendors, pos, settings });
  const undone = station.checks.filter((c) => !c.done);
  const [asking, setAsking] = [moveAsk, setMoveAsk];
  const tryNext = () => (undone.length ? setAsking(true) : advance());

  // A paid truck that was never confirmed has nothing left to confirm.
  const arrivalPanel = existing && stage !== "planning" && !(stage === "paid" && !arrived) ? <ArrivalPanel t={existing} live={live} order={order} dirty={dirty} persist={persist} /> : null;
  const payPanel = existing && ["delivered", "needs_payment", "paid"].includes(stage) ? <PayPanel t={existing} order={order} dirty={dirty} persist={persist} /> : null;
  const freightPanel = <FreightPanel t={t} existing={existing} set={set} stage={stage} dirty={dirty} persist={persist} />;
  const driverPanel = existing ? <DriverPanel t={existing} live={live} order={order} dirty={dirty} /> : null;
  const loadBody = (
    <div className="space-y-5">
      {/* The truck and how full it is, in one place, above the lines (Leo, Dec 17). */}
      <Section title="The truck" action={<span className="text-xs text-faint">{rig.name}, cab on the right</span>}>
        <div className="flex items-center gap-2">
          <RigPicture rig={rig} cells={deck.cells} colorOf={colorOf} labels maxWidth={rig.kind === "allison" ? 560 : 760} className="mx-auto" />
          {deck.overflow > 0 && <div className="text-xs font-bold text-warn px-1 shrink-0">+{deck.overflow} won't fit</div>}
        </div>
        {order.length > 0 && (
          <div className="flex flex-wrap gap-3 mt-3 text-xs">
            {order.map((s) => <span key={s.id} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: colorOf(s.id) }} /> {s.name}</span>)}
          </div>
        )}
        {/* Units by size, so you can see how many 185s are on at a glance (Leo, Dec 18). */}
        {bySize.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-3">
            {bySize.map((x) => (
              <span key={x.key} className="inline-flex items-baseline gap-1.5 rounded-md bg-paper border border-kraft px-2.5 py-1 text-sm">
                <span className="font-mono font-bold">{x.size}</span>
                {x.finish !== "natural" && <span className="text-faint text-xs">{finishLabel(x.finish).toLowerCase()}</span>}
                <span className="font-semibold">{num(x.units)} unit{x.units === 1 ? "" : "s"}</span>
              </span>
            ))}
            {!overSpots && rig.spots - spotsUsed > 0 && <span className="text-xs text-faint">Room for {rig.spots - spotsUsed} more</span>}
          </div>
        )}
        <TruckGauge units={units} used={spotsUsed} lbs={lbs} truck={rig} overSpots={overSpots} overWeight={overWeight} />
      </Section>

      {existing && <CalcRecords truck={existing} />}

      <Section title="What goes on the truck" action={
        <div className="flex items-center gap-3">
          {rows.length > 1 && (
            <button className="whitespace-nowrap text-xs text-faint underline underline-offset-2 hover:text-ink" onClick={() => { const any = rows.some(lineOpen); setOpenLines(Object.fromEntries(rows.map((r) => [r.key, !any]))); }}>
              {rows.some(lineOpen) ? "Fold all" : "Open all"}
            </button>
          )}
          <Btn kind="soft" className="whitespace-nowrap" onClick={() => { const nb = blankPick(); setOpenLines((cur) => ({ ...cur, [nb.key]: true })); set({ picks: [...t.picks, nb] }); }}><Plus size={14} /> Add a line</Btn>
        </div>}>
        <div className="space-y-3">
          {rows.map((r) => {
            const s = sizeOf(r.size);
            const listed = r.v ? priceFor(r.v.pv, r.size, r.finish) : 0;
            const isDF = r.size === "DF";
            if (!lineOpen(r)) return (
              <button key={r.key} onClick={() => toggleLine(r)} className="w-full text-left rounded-lg border border-kraft px-3 py-2 flex items-center gap-3 hover:bg-paper">
                <span className="h-3 w-3 rounded-sm shrink-0" style={{ background: r.supplierId ? colorOf(r.supplierId) : "#ece6d9" }} />
                {/* Name over the units on a phone, side by side on a computer. */}
                <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                  <span className="block font-semibold truncate">{r.v?.name || "No vendor"}</span>
                  <span className="block text-sm text-faint truncate">{num(Number(r.units) || 0)} unit{Number(r.units) === 1 ? "" : "s"} · {r.size}{r.finish !== "natural" ? ` ${finishLabel(r.finish).toLowerCase()}` : ""}{r.desc ? ` · ${r.desc}` : ""}</span>
                  {r.supplierId && !(Number(r.price) > 0) && <span className="block text-xs text-warn">Needs a price</span>}
                </span>
                <span className="font-semibold text-sm shrink-0">{Number(r.units) > 0 ? money(r.cost) : ""}</span>
                <ChevronDown size={15} className="text-faint shrink-0" />
              </button>
            );
            return (
              <div key={r.key} className="rounded-lg border border-kraft p-3">
                {r.supplierId && Number(r.units) > 0 && (
                  <button onClick={() => toggleLine(r)} className="w-full flex items-center justify-end gap-1 text-xs text-faint hover:text-ink -mt-1 mb-1">Fold <ChevronUp size={13} /></button>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-end">
                  <Field label="Vendor" className="col-span-2 sm:col-span-3">
                    <select className="field" value={r.supplierId} onChange={(e) => {
                      const v = vendorOf(e.target.value);
                      setPick(r.key, { supplierId: e.target.value, price: v ? priceFor(v.pv, r.size, r.finish) || "" : "", ...(v?.storage ? { wet: v.storage === "uncovered" } : {}) });
                    }}>
                      <option value="">Pick vendor</option>
                      {[1, 2, 3, 4, null].map((tier) => {
                        const group = vendorOptions(r.supplierId).filter((v) => (v.pv.tier || null) === tier);
                        if (!group.length) return null;
                        return <optgroup key={String(tier)} label={tierLabel(tier)}>{group.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</optgroup>;
                      })}
                    </select>
                  </Field>
                  <Field label="Size" className="sm:col-span-2">
                    <select className="field" value={r.size} onChange={(e) => setPick(r.key, { size: e.target.value, perUnit: "", price: r.v ? priceFor(r.v.pv, e.target.value, r.finish) || "" : "" })}>
                      {SIZES.map((x) => <option key={x.code} value={x.code}>{x.code}{x.code !== "DF" ? ` · ${x.label}` : ""}</option>)}
                    </select>
                  </Field>
                  <Field label="Finish" className="sm:col-span-2">
                    <select className="field" value={r.finish} onChange={(e) => setPick(r.key, { finish: e.target.value, price: r.v ? priceFor(r.v.pv, r.size, e.target.value) || "" : "" })}>
                      {FINISHES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </select>
                  </Field>
                  <Field label="Units" className="sm:col-span-1"><input type="number" min="0" className="field" value={r.units} onChange={(e) => setPick(r.key, { units: e.target.value })} /></Field>
                  {isDF
                    ? <Field label="Bf/unit" className="sm:col-span-1"><input type="number" className="field" value={r.bfPerUnit} placeholder={String(s.bfPerUnit)} onChange={(e) => setPick(r.key, { bfPerUnit: e.target.value })} /></Field>
                    : <Field label="Bd/unit" className="sm:col-span-1"><input type="number" className="field" value={r.perUnit} placeholder={String(s.boardsPerUnit)} onChange={(e) => setPick(r.key, { perUnit: e.target.value })} /></Field>}
                  <Field label={isDF ? "$/bf" : "$/board"} className="sm:col-span-2"><input type="number" step="0.01" className="field font-mono" value={r.price} onChange={(e) => setPick(r.key, { price: e.target.value })} placeholder={listed ? listed.toFixed(2) : "price"} /></Field>
                  <div className="col-span-2 sm:col-span-1 flex sm:justify-end pb-2">
                    <button onClick={() => set({ picks: t.picks.length > 1 ? t.picks.filter((x) => x.key !== r.key) : [blankPick()] })} className="text-faint hover:text-redwood"><Trash2 size={16} /></button>
                  </div>
                </div>
                {/* Optional, for loads that aren't standard units (beams, framing). Prints on the PO. */}
                <input className="field mt-2 text-sm" value={r.desc || ""} placeholder="Description (optional), like 4x6, 10 to 17 ft" onChange={(e) => setPick(r.key, { desc: e.target.value })} />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-faint">
                  {r.supplierId && <TierBadge tier={r.v?.pv.tier} />}
                  {Number(r.units) > 0 && <span>{!isDF && `${num(r.boards)} boards · `}{num(r.bf)} bf · {num(r.lbs)} lbs</span>}
                  {Number(r.units) > 0 && <span className="font-semibold text-ink">{money(r.cost)}</span>}
                  {/* Starts from how the vendor stores their wood; change it per load if needed. */}
                  {/* Longer material runs down the trailer and covers more than one spot per unit. */}
                  <select className="ml-auto rounded border border-kraft bg-white px-1.5 py-0.5 text-xs text-ink" value={String(spanOf(r))} title="Deck space per unit"
                    onChange={(e) => setPick(r.key, { spotsPerUnit: Number(e.target.value) })}>
                    {SPANS.map((s) => <option key={s.n} value={String(s.n)}>{s.label}</option>)}
                  </select>
                  <select className="rounded border border-kraft bg-white px-1.5 py-0.5 text-xs text-ink" value={r.wet ? "uncovered" : "covered"} onChange={(e) => setPick(r.key, { wet: e.target.value === "uncovered" })}>
                    <option value="covered">Covered / dry</option>
                    <option value="uncovered">Uncovered / wet</option>
                  </select>
                  {r.supplierId && !(Number(r.price) > 0) && <span className="text-warn">Needs a price</span>}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <div>
        <Section title={<span className="flex items-center gap-2"><Route size={16} /> Pickup order</span>}
          action={order.length > 1 && <label className="flex items-center gap-1.5 text-xs text-faint"><input type="checkbox" checked={!!t.route_locked} onChange={(e) => set({ route_locked: e.target.checked, route: order.map((s) => s.id) })} /> Set by hand</label>}>
          {order.length === 0 ? <Empty>Add vendors to see the route.</Empty> : (
            <>
              <ol className="space-y-2">
                {order.map((s, i) => (
                  <li key={s.id} className="flex items-start gap-3">
                    <span className="mt-0.5 h-6 w-6 shrink-0 rounded-full text-white text-xs font-bold flex items-center justify-center" style={{ background: colorOf(s.id) }}>{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{s.name}</div>
                      <div className="text-xs text-faint truncate">{s.address || "No pickup address"}{s.v?.pv.hours ? ` · ${s.v.pv.hours}` : ""}</div>
                      {/* Each leg's miles and a link to the pin, so a pin in the wrong place is easy to spot. */}
                      {s.lat != null && (
                        <div className="text-xs text-faint">
                          {miles(s, order[i + 1] || shop) != null && <>About {num(Math.round(miles(s, order[i + 1] || shop)))} mi to {order[i + 1] ? order[i + 1].name : "the shop"} · </>}
                          <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${s.lat},${s.lng}`}>see pin</a>
                        </div>
                      )}
                    </div>
                    {t.route_locked && (
                      <div className="flex flex-col">
                        <button disabled={i === 0} className="text-xs disabled:opacity-20" onClick={() => { const r = order.map((x) => x.id); [r[i - 1], r[i]] = [r[i], r[i - 1]]; set({ route: r }); }}>▲</button>
                        <button disabled={i === order.length - 1} className="text-xs disabled:opacity-20" onClick={() => { const r = order.map((x) => x.id); [r[i + 1], r[i]] = [r[i], r[i + 1]]; set({ route: r }); }}>▼</button>
                      </div>
                    )}
                  </li>
                ))}
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 h-6 w-6 shrink-0 rounded-full bg-ink text-white flex items-center justify-center"><MapPin size={12} /></span>
                  <div><div className="font-semibold">Deliver to shop</div><div className="text-xs text-faint">{shop.address}</div>
                    {shop.lat != null && <div className="text-xs text-faint"><a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${shop.lat},${shop.lng}`}>see pin</a></div>}</div>
                </li>
              </ol>
              <div className="flex flex-wrap items-center gap-3 mt-4 text-sm">
                {/* A stop or the shop without a map spot counts as 0 miles, so only show a total that covers the whole drive. */}
                {routeMiles > 0 && missingInfo.length === 0 && shop.lat != null && oddPins.length === 0
                  ? <span className="text-faint">About {num(Math.round(routeMiles))} miles, first pickup to the shop</span>
                  : order.length > 0 && <span className="text-faint">Miles show once every stop and the shop are on the map</span>}
                <a className="inline-flex items-center gap-1 font-semibold text-redwood" target="_blank" rel="noreferrer" href={mapsLink([...order.map((s) => s.address), shop.address])}>Open in Google Maps <ExternalLink size={13} /></a>
              </div>
              {/* Without the shop on the map, the order can't account for the drive home and may come out backwards. */}
              {shop.lat == null && (
                <div className="mt-3 rounded-md bg-warn-light text-warn text-xs px-3 py-2 flex gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>The shop isn't on the map, so the pickup order ignores the drive home. Add the shop's latitude and longitude in Settings.</span>
                </div>
              )}
              {/* A pin far outside the West (often a longitude missing its minus sign) throws the whole order off. */}
              {oddPins.length > 0 && (
                <div className="mt-3 rounded-md bg-warn-light text-warn text-xs px-3 py-2 flex gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>These map pins look wrong, far from California: {oddPins.join(", ")}. Check that the longitude starts with a minus sign, like -121.10.</span>
                </div>
              )}
              {missingInfo.length > 0 && (
                <div className="mt-3 rounded-md bg-warn-light text-warn text-xs px-3 py-2 flex gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>Not on the map yet: {missingInfo.map((s) => s.name).join(", ")}. Add the address and press Find on map on the vendor, or set the order by hand.</span>
                </div>
              )}
            </>
          )}
        </Section>
      </div>

      <div className="rounded-xl bg-ink text-white p-5">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          <Num label="Board feet" value={num(bf)} />
          <Num label="Goods" value={money(goods)} />
          <Num label={isOurTruck(t) ? "Our trip" : "Freight"} value={freight ? money(freight) : "Not set"} />
          <Num label="Landed" value={money(goods + freight)} />
          <Num label="Landed $/bf" value={bf ? `$${((goods + freight) / bf).toFixed(3)}` : "n/a"} />
        </div>
      </div>

      <div className="flex flex-wrap justify-end items-center gap-2 pb-6">
        {/* POs already made from this truck: tap to open, edit or print. */}
        {pos.filter((p) => (t.po_ids || []).includes(p.id)).map((p) => (
          <a key={p.id} href={`#/po/${p.id}`} className="font-mono text-xs font-semibold text-redwood underline underline-offset-2 mr-1">{p.number}</a>
        ))}
        <Btn onClick={() => setEmailOpen(true)} disabled={live.length === 0}><Mail size={15} /> Email a broker</Btn>
        <Btn kind="primary" onClick={() => setPoOpen(true)} disabled={needPO.length === 0 || needLines.some((r) => !(Number(r.price) > 0))}>
          <FileText size={15} /> {needPO.length === 0 && hasPO.size ? `${hasPO.size} PO${hasPO.size === 1 ? "" : "s"} created` : hasPO.size ? `Create ${needPO.length} more PO${needPO.length === 1 ? "" : "s"}` : "Create POs"}
        </Btn>
      </div>

    </div>
  );
  const loadFold = (
    <div className="space-y-5">
      {existing && !["planning", "booked"].includes(stage) && (
        <button onClick={() => setLoadOpen(!showLoad)} className="w-full card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-paper/60">
          <span className="font-bold text-[15px]">The load</span>
          <span className="text-sm text-faint">{units} units · {stops.length} vendor{stops.length === 1 ? "" : "s"} · {num(Math.round(lbs))} lbs · {money(goods)} {showLoad ? "▲" : "▼"}</span>
        </button>
      )}
      {showLoad && loadBody}
    </div>
  );
  // What comes first at each station.
  const sections = {
    planning: [freightPanel, loadFold],
    booked: [freightPanel, loadFold, driverPanel],
    picked_up: [driverPanel, arrivalPanel, freightPanel, loadFold],
    delivered: [arrivalPanel, freightPanel, driverPanel, loadFold],
    needs_payment: [payPanel, freightPanel, arrivalPanel, loadFold, driverPanel],
    paid: [payPanel, freightPanel, arrivalPanel, loadFold, driverPanel],
  }[stage] || [freightPanel, loadFold, arrivalPanel, payPanel, driverPanel];

  return (
    <div className="space-y-5">
      <a href="#/truckloads" className="inline-flex items-center gap-1 text-sm text-faint hover:text-ink"><ChevronLeft size={15} /> All truckloads</a>

      <PageHeader title={<span className="flex items-center gap-3 flex-wrap">Truckload
        {/* The truck's name is editable (Leo, Dec 17). It saves with the truck. */}
        <label className="inline-flex items-center gap-1.5 rounded-md border border-transparent hover:border-kraft-dark focus-within:border-kraft-dark px-1.5 -mx-1.5" title="Rename this truck">
          <input aria-label="Truck name" className="font-mono text-lg text-faint bg-transparent outline-none min-w-0" size={Math.max(8, (t.number || "").length + 1)}
            value={t.number || ""} onChange={(e) => set({ number: e.target.value })} />
          <Pencil size={14} className="text-faint shrink-0" />
        </label></span>} sub={t.date ? longDate(t.date) : "No pickup date yet"}>
        {existing && <Btn onClick={() => go(`truckloads/${existing.id}/bol`)} disabled={dirty} title={dirty ? "Save first" : "Print bill of lading"}><Printer size={14} /> BOL</Btn>}
        {existing && <Btn onClick={() => go(`truckloads/${existing.id}/driver`)} disabled={dirty} title={dirty ? "Save first" : "See the driver's phone page"}><Smartphone size={14} /> Driver view</Btn>}
        {existing && <Btn onClick={() => { if (confirm("Delete this truckload? POs already created stay.")) { deleteTruckload(existing.id); go("truckloads"); } }}><Trash2 size={14} /></Btn>}
        <Btn kind={dirty ? "primary" : "ghost"} onClick={() => persist()} disabled={saving || live.length === 0}><Save size={14} /> {dirty ? "Save" : "Saved"}</Btn>
      </PageHeader>

      {flash && <div className="rounded-lg bg-moss-light text-moss px-4 py-3 text-sm font-semibold">{flash}</div>}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Field label="Pickup date"><input type="date" className="field" value={t.date || ""} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label="Status">
          <select className="field" value={t.status} onChange={(e) => set({ status: e.target.value })}>
            {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Zones"><div className="field bg-paper text-sm truncate">{zoneIds.map((z) => zones.find((x) => x.id === z)?.name).join(" + ") || "Set by vendors"}</div></Field>
      </div>

      <TotalOwed t={t} settings={settings} id={existing?.id} />

      {existing && <StationRoad stage={stage} />}
      {existing && <StationCard station={station} stage={stage} nextStatus={nextStatus} onNext={tryNext} busy={saving} />}
      {asking && (
        <Modal title={`Move ${t.number} to ${statusOf(nextStatus).label}?`} onClose={() => setAsking(false)}>
          <div className="text-sm mb-2">These aren't done yet:</div>
          <ul className="text-sm space-y-1 mb-4">{undone.map((c, i) => <li key={i} className="flex gap-2"><span className="text-warn">•</span>{c.label}</li>)}</ul>
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setAsking(false)}>Not yet</Btn>
            <Btn kind="primary" disabled={saving} onClick={async () => { setAsking(false); await advance(); }}>Move anyway <ArrowRight size={14} /></Btn>
          </div>
        </Modal>
      )}
      {sections.map((el, i) => el && <div key={i}>{el}</div>)}

      {emailOpen && <BrokerEmail t={t} order={order} live={live} shop={shop} brokers={brokers} current={t.broker} lbs={lbs} units={units} onClose={() => setEmailOpen(false)}
        // Only quote miles when every stop and the shop are on the map, or the number comes up short.
        routeMiles={missingInfo.length === 0 && shop.lat != null && oddPins.length === 0 && routeMiles > 0 ? routeMiles : null}
        onBooked={async (b) => {
          // Remember who this truck went to, so the bill of lading shows the right broker.
          const who = b.name || b.email || null;
          await persist({ status: t.status === "planning" ? "booked" : t.status, broker: who });
          setT((c) => ({ ...c, broker: who, status: c.status === "planning" ? "booked" : c.status }));
        }} />}
      {poOpen && <CreatePOs t={t} order={needPO} live={needLines} products={products} freight={freight} bf={bf} onClose={() => setPoOpen(false)}
        onCreate={async () => {
          const drafts = needPO.map((s) => {
            const lines = live.filter((r) => r.supplierId === s.id);
            const vbf = lines.reduce((x, r) => x + r.bf, 0);
            return {
              supplierId: s.id, date: t.date || today(), shipVia: "3PL",
              shippingCost: bf ? Math.round((freight * vbf / bf) * 100) / 100 : 0,
              lines: lines.map((r) => {
                const m = skuFor(r.size, products);
                const isDF = r.size === "DF";
                const perUnit = isDF ? Number(r.bfPerUnit) || sizeOf("DF").bfPerUnit : Number(r.perUnit) || sizeOf(r.size).boardsPerUnit;
                return { sizeLabel: m.sku, productId: m.productId, boardCount: perUnit, copies: Number(r.units), cost: Math.round(r.cost * 100) / 100, finish: r.finish, ...(r.desc ? { description: r.desc } : {}) };
              }),
              totalCost: Math.round(lines.reduce((x, r) => x + r.cost, 0) * 100) / 100,
              note: `Truckload ${t.number}. ${lines.map((r) => r.desc || `${r.units} x ${r.size} ${finishLabel(r.finish).toLowerCase()}`).join(", ")}`,
              truckloadNumber: t.number,
            };
          });
          const made = await createPOs(drafts);
          const ids = [...(t.po_ids || []), ...made.map((p) => p.id)];
          await persist({ po_ids: ids });
          setT((c) => ({ ...c, po_ids: ids }));
          setPoOpen(false);
          setFlash(`Created ${made.map((p) => p.number).join(", ")}. They show in Office and Ops as ordered.`);
        }} />}
    </div>
  );
}

/* The road across the top: one stop per status, the truck parked at the
   one it's at, checked off behind it. */
function StationRoad({ stage }) {
  const at = Math.max(0, STATUSES.findIndex((x) => x.id === stage));
  return (
    <div className="card px-3 sm:px-5 pt-4 pb-3">
      <div className="relative flex justify-between">
        <div className="absolute left-7 right-7 sm:left-10 sm:right-10 top-[14px] h-1 rounded bg-kraft" />
        {STATUSES.map((x, i) => (
          <div key={x.id} className="relative flex flex-col items-center w-14 sm:w-20">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center border-2 ${i < at ? "bg-moss border-moss text-white" : i === at ? "bg-ink border-ink text-white" : "bg-white border-kraft-dark text-faint"}`}>
              {i < at ? <Check size={15} /> : i === at ? <Truck size={15} /> : <span className="text-xs font-bold">{i + 1}</span>}
            </div>
            <div className={`mt-1 text-[10px] sm:text-xs text-center leading-tight ${i === at ? "font-bold" : "text-faint"}`}>{x.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// What this station needs, ticked off as it happens, and the way on.
function StationCard({ station, stage, nextStatus, onNext, busy }) {
  const next = STATUSES.find((x) => x.id === nextStatus);
  // Every station can move on; steps left undone get asked about first.
  const showNext = !!next;
  return (
    <div className="rounded-xl bg-ink text-white p-5">
      <div className="text-[11px] font-mono text-kraft-dark uppercase tracking-wider">{statusOf(stage).label}</div>
      <div className="text-lg font-bold mt-0.5">{station.job}</div>
      {station.checks.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {station.checks.map((c, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <span className={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center ${c.done ? "bg-moss" : c.half ? "bg-[#B8862B]" : "border border-white/30"}`}>{(c.done || c.half) && <Check size={12} />}</span>
              <span className={c.done ? "text-kraft-dark" : ""}>{c.label}</span>
            </div>
          ))}
        </div>
      )}
      {station.note && <div className="text-xs text-kraft-dark mt-3">{station.note}</div>}
      {(station.go || showNext) && (
        <div className="flex flex-wrap gap-2 mt-4">
          {station.go && <Btn kind="primary" onClick={station.go.onClick} disabled={station.go.disabled}>{station.go.label}</Btn>}
          {showNext && <Btn onClick={onNext} disabled={busy}>Move to {next.label} <ArrowRight size={14} /></Btn>}
        </div>
      )}
    </div>
  );
}

const Num = ({ label, value }) => (
  <div><div className="text-[11px] font-mono text-kraft-dark uppercase">{label}</div><div className="text-xl font-extrabold">{value}</div></div>
);

function TruckGauge({ units, used, lbs, truck, overSpots, overWeight }) {
  const bar = (val, max, over) => (
    <div className="h-2 rounded-full bg-kraft overflow-hidden"><div className={`h-full ${over ? "bg-warn" : "bg-moss"}`} style={{ width: `${Math.min(100, (val / max) * 100)}%` }} /></div>
  );
  // Our own truck has no weight limit until one is set in Settings.
  return (
    <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3 mt-4 pt-4 border-t border-kraft">
      <div>
        <div className="flex justify-between text-sm mb-1.5"><span className="font-semibold">Spots</span><span className={overSpots ? "text-warn font-bold" : "text-faint"}>{used} / {truck.spots}{used !== units ? ` · ${units} units` : ""}</span></div>
        {bar(used, truck.spots, overSpots)}
        <div className="text-xs mt-1 text-faint">{overSpots ? `${used - truck.spots} spots too many` : `${truck.spots - used} spots open`}</div>
      </div>
      <div>
        <div className="flex justify-between text-sm mb-1.5"><span className="font-semibold">Weight</span><span className={overWeight ? "text-warn font-bold" : "text-faint"}>{num(lbs)}{truck.maxLbs ? ` / ${num(truck.maxLbs)}` : ""} lbs</span></div>
        {truck.maxLbs ? bar(lbs, truck.maxLbs, overWeight) : null}
        <div className="text-xs mt-1 text-faint">{!truck.maxLbs ? `No max weight for ${truck.name} yet. Set it in Settings to have it checked.` : overWeight ? `${num(lbs - truck.maxLbs)} lbs over` : `${num(truck.maxLbs - lbs)} lbs of room`}</div>
      </div>
    </div>
  );
}

/* Deck space per unit. Standard units fill one spot; longer material runs
   down the trailer and covers that many courses in the same position. */
const SPANS = [
  { n: 1, label: "Standard length" },
  { n: 2, label: "Long: 2 spots each" },
  { n: 3, label: "Extra long: 3 spots each" },
  { n: 4, label: "Extra long: 4 spots each" },
];
/* ---------------- Driver link and progress ---------------- */

const at = (iso) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/* ---------------- Arrival ----------------
   When the truck gets to the shop, confirm what came off it. Each vendor's
   units then come off their stock count: a new "Pickup" entry goes in their
   activity log with what's left, so the vendor list, Home and Reports all
   show the lower number. What arrived is kept on the truck's lines
   (arrived, arrivedAt, arrivedBy), and the truck is marked Delivered.

   Starts from what the driver says he loaded, else the plan. A vendor
   whose last count came in after the pickup is left alone by default: that
   count probably already leaves out what we took.

   Not every unit is a full one. "Arrived" is full units; a partial unit, or
   one with some other number of boards, goes in as its own board count
   (arrivedOdd). It comes off the vendor's count as its share of a full
   unit, so 150 boards of a 300-board size is half a unit. */
function ArrivalPanel({ t, live, order, dirty, persist }) {
  const { activities, logActivity, settings } = useData();
  const [me] = useMe();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const arrival = (t.picks || []).find((p) => p.arrivedAt);

  // What the driver recorded at each stop, from his link.
  const driver = driverLinksFor(settings, t.id)[0]?.progress || {};
  const loadedOf = (r) => {
    const got = driver.stops?.[r.supplierId]?.loaded?.[r.key];
    return got !== undefined && got !== "" ? Number(got) : null;
  };
  const latestOf = (sid) => activities.filter((a) => a.supplier_id === sid && hasCount(a)).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;

  const [got, setGot] = useState({});
  const [odd, setOdd] = useState({}); // line key -> board counts of partial or odd-size units
  const [take, setTake] = useState({});
  // Boards in a full unit of this line, if the size has a standard.
  const perUnitOf = (r) => Number(r.perUnit) || sizeOf(r.size).boardsPerUnit || 0;
  const oddOf = (r) => (odd[r.key] || []).map((b) => Number(b) || 0).filter((b) => b > 0);
  // What came off the truck for a line, in units: full ones plus each odd one's share of a full unit.
  const unitsIn = (r) => {
    const per = perUnitOf(r);
    const part = oddOf(r).reduce((x, b) => x + (per ? b / per : 1), 0);
    return (Number(got[r.key]) || 0) + Math.round(part * 100) / 100;
  };
  const oddText = (r) => {
    const o = oddOf(r);
    return o.length ? ` + ${o.length} odd unit${o.length === 1 ? "" : "s"} (${o.map((b) => `${num(b)} bd`).join(", ")})` : "";
  };
  // Did this vendor send a count after we picked up from them?
  const countedSince = (sid) => {
    const last = latestTold(activities, sid);
    const pickedAt = driver.stops?.[sid]?.doneAt || (t.date ? `${t.date}T23:59:59` : "");
    return !!last && !!pickedAt && last.at > pickedAt;
  };
  const start = () => {
    const g = {}, k = {};
    live.forEach((r) => { g[r.key] = String(loadedOf(r) ?? r.units); });
    // Already taken off at pickup: left unset, so the box follows whether
    // what arrived differs from what came off (see takeOf).
    order.forEach((s) => { if (!live.some((r) => r.supplierId === s.id && r.takenAt)) k[s.id] = !!latestOf(s.id) && !countedSince(s.id); });
    setGot(g); setOdd({}); setTake(k); setOpen(true);
  };

  const takeOf = (sid) => take[sid] ?? (!!latestOf(sid) && live.some((r) => r.supplierId === sid && r.takenAt && unitsIn(r) !== (Number(r.taken) || 0)));
  // A vendor's count after this truck: their last count less what arrived.
  const afterFor = (sid) => {
    const last = latestOf(sid);
    if (!last) return null;
    const next = { ...last.stock };
    live.filter((r) => r.supplierId === sid).forEach((r) => {
      const key = stockKeyFor(r);
      if (!key) return;
      const already = r.takenAt ? Number(r.taken) || 0 : 0;
      next[key] = Math.max(0, Math.round(((Number(next[key]) || 0) - (unitsIn(r) - already)) * 100) / 100);
    });
    return { last, next };
  };
  const confirm = async () => {
    setSaving(true);
    try {
      const at = new Date().toISOString();
      // The truck is marked arrived first, so if anything after fails,
      // the button is gone and the units can't come off twice.
      const picks = (t.picks || []).filter((p) => p.supplierId).map((p) => (
        live.some((r) => r.key === p.key)
          ? { ...p, arrived: Number(got[p.key]) || 0, arrivedOdd: oddOf(p).length ? oddOf(p) : undefined, arrivedAt: at, arrivedBy: me || "" }
          : p
      ));
      const after = Object.fromEntries(order.map((s) => [s.id, takeOf(s.id) ? afterFor(s.id) : null]));
      // Counts confirmed, so next up is paying the vendors.
      await persist({ status: "needs_payment", picks });
      for (const s of order) {
        const lines = live.filter((r) => r.supplierId === s.id);
        const took = lines.map((r) => `${Number(got[r.key]) || 0} × ${r.size === "DF" ? "Douglas fir" : stockLabel(stockKeyFor(r))}${oddText(r)}`).join(", ");
        const a = after[s.id];
        await logActivity({
          supplier_id: s.id, kind: "pickup", by: me || null,
          summary: a
            ? `Truck ${t.number} arrived with ${took}. Count was ${unitsText(a.last.stock)}, now ${unitsText(a.next)}.`
            : `Truck ${t.number} arrived with ${took}. Stock count not changed.`,
          stock: a ? a.next : null,
        }, { record: false });
      }
      setOpen(false);
    } catch (e) {
      alert(`Couldn't finish saving the arrival: ${e?.message || JSON.stringify(e)}. Check the vendors' activity logs before trying again.`);
    } finally { setSaving(false); }
  };

  const at = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  if (arrival) {
    return (
      <Section title={<span className="flex items-center gap-2"><Check size={16} /> Arrived</span>}>
        <div className="text-sm text-faint mb-2">Confirmed {at(arrival.arrivedAt)}{arrival.arrivedBy ? ` by ${arrival.arrivedBy}` : ""}. The units came off each vendor's stock count (see their activity log).</div>
        <div className="space-y-0.5 text-sm">
          {(t.picks || []).filter((p) => p.arrivedAt).map((p) => {
            const oddN = (p.arrivedOdd || []).length;
            const d = Number(p.arrived) + oddN - Number(p.units);
            return (
              <div key={p.key} className="flex flex-wrap gap-3">
                <span className="w-44 font-semibold">{order.find((s) => s.id === p.supplierId)?.name || "Vendor"}</span>
                <span className="w-28">{p.size}{p.finish === "painted" ? " painted" : ""}</span>
                <span>{p.arrived} arrived{oddN ? ` + ${oddN} odd (${p.arrivedOdd.map((b) => `${num(b)} bd`).join(", ")})` : ""}</span>
                {d !== 0 && <span className="text-warn font-semibold">({d < 0 ? `${-d} short of` : `${d} more than`} the {p.units} planned)</span>}
              </div>
            );
          })}
        </div>
      </Section>
    );
  }

  return (
    <Section title={<span className="flex items-center gap-2"><Check size={16} /> Arrival</span>}>
      <div className="flex flex-wrap items-center gap-3">
        <Btn kind="primary" onClick={start} disabled={dirty} title={dirty ? "Save the truck first" : ""}><Check size={14} /> Truck arrived</Btn>
        <span className="text-xs text-faint">Confirm what came off the truck. Any difference from what came off at pickup is fixed on the vendors' counts, and the truck moves to Needs payment.</span>
      </div>
      {open && (
        <Modal title={`Truck ${t.number} arrived`} onClose={() => !saving && setOpen(false)} wide>
          <div className="text-sm text-faint mb-3">Check the units that actually came in. They start at what the driver loaded, or the plan if he didn't count.</div>
          <div className="space-y-3">
            {order.map((s) => {
              const lines = live.filter((r) => r.supplierId === s.id);
              const last = latestOf(s.id);
              const a = afterFor(s.id);
              return (
                <div key={s.id} className="rounded-lg border border-kraft p-3">
                  <div className="font-semibold">{s.name}</div>
                  <div className="mt-2 space-y-1.5">
                    {lines.map((r) => {
                      const loaded = loadedOf(r);
                      return (
                        <div key={r.key} className="flex flex-wrap items-center gap-3 text-sm">
                          <span className="w-36">{r.size === "DF" ? "Douglas fir" : stockLabel(stockKeyFor(r))}{r.desc ? ` · ${r.desc}` : ""}</span>
                          <span className="text-faint">Planned {r.units}{loaded !== null ? ` · driver loaded ${loaded}` : ""}</span>
                          <label className="flex items-center gap-2 ml-auto">
                            <span className="text-xs text-faint">Full units</span>
                            <input type="number" min="0" className="field py-1.5 w-20" aria-label={`Arrived from ${s.name}`} value={got[r.key] ?? ""} onChange={(e) => setGot({ ...got, [r.key]: e.target.value })} />
                          </label>
                          <div className="basis-full pl-4 space-y-1">
                            {(odd[r.key] || []).map((b, i) => (
                              <div key={i} className="flex items-center gap-2 justify-end">
                                <span className="text-xs text-faint">Partial or odd-size unit</span>
                                <input type="number" min="1" inputMode="numeric" className="field py-1.5 w-24" aria-label="Boards in this unit" placeholder="boards" autoFocus={b === ""}
                                  value={b} onChange={(e) => setOdd({ ...odd, [r.key]: odd[r.key].map((x, j) => (j === i ? e.target.value : x)) })} />
                                <span className="text-xs text-faint w-28">{perUnitOf(r) && Number(b) > 0 ? `boards (${Math.round((Number(b) / perUnitOf(r)) * 100) / 100} of a unit)` : `boards${perUnitOf(r) ? ` (full is ${perUnitOf(r)})` : ""}`}</span>
                                <button aria-label="Remove this unit" className="text-faint hover:text-ink" onClick={() => setOdd({ ...odd, [r.key]: odd[r.key].filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
                              </div>
                            ))}
                            <div className="flex justify-end">
                              <button className="text-xs underline text-faint" onClick={() => setOdd({ ...odd, [r.key]: [...(odd[r.key] || []), ""] })}>
                                <Plus size={12} className="inline -mt-0.5" /> Add a partial or odd-size unit
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-2 pt-2 border-t border-kraft text-sm">
                    {!last ? (
                      <span className="text-faint">No stock count on record for {s.name}, so there's nothing to take these off. The arrival still goes in their log.</span>
                    ) : (
                      <label className="flex items-start gap-2">
                        <input type="checkbox" className="mt-1" checked={takeOf(s.id)} onChange={(e) => setTake({ ...take, [s.id]: e.target.checked })} />
                        <span>
                          {lines.some((r) => r.takenAt)
                            ? <>Already taken off at pickup. Fix their count for any difference: <b>{unitsText(last.stock)}</b> → <b>{unitsText(a.next)}</b></>
                            : <>Take these off their count from {shortDate(last.at.slice(0, 10))}: <b>{unitsText(last.stock)}</b> → <b>{unitsText(a.next)}</b></>}
                          {countedSince(s.id) && <span className="block text-xs text-warn">Their last count came in after the pickup, so it may already leave these out. Left unticked for that reason.</span>}
                        </span>
                      </label>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <Btn kind="primary" onClick={confirm} disabled={saving}><Check size={14} /> {saving ? "Saving…" : "Confirm arrival"}</Btn>
            <Btn onClick={() => setOpen(false)} disabled={saving}>Cancel</Btn>
          </div>
        </Modal>
      )}
    </Section>
  );
}

/* Make the private link the driver opens on his phone, and watch what he
   records at each stop: counts, photos and the vendor's signature. */
function DriverPanel({ t, live, order, dirty }) {
  const { settings, saveSetting, reload } = useData();
  const links = driverLinksFor(settings, t.id);
  const link = links.find((l) => l.active);
  const shown = link || links[0];
  const url = link ? `${location.origin}/driver.html?t=${link.token}` : "";
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const contacts = settings.deliveryContacts || [];
  const [pick, setPick] = useState("0");
  const contactName = (c) => [c?.name, c?.phone && formatPhone(c.phone)].filter(Boolean).join(", ");

  const make = async () => {
    setBusy(true);
    try {
      const contact = contacts[Number(pick)] || null;
      await saveSetting(DRIVER_PREFIX + newDriverToken(), { truckId: t.id, active: true, createdAt: new Date().toISOString(), contact, progress: {} });
    } finally { setBusy(false); }
  };
  // Swap who the driver calls about the delivery, without a new link.
  const changeContact = async (i) => {
    setBusy(true);
    try {
      const { data } = await sb.from("pur_settings").select("value").eq("key", DRIVER_PREFIX + link.token).maybeSingle();
      await saveSetting(DRIVER_PREFIX + link.token, { ...(data?.value || {}), contact: contacts[Number(i)] || null });
    } finally { setBusy(false); }
  };
  const contactPicker = (value, onChange) => (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-faint">Delivery contact</span>
      <select className="field py-1.5 w-auto" value={value} onChange={(e) => onChange(e.target.value)} disabled={busy}>
        {value === "-1" && <option value="-1">Shop's receiving contact</option>}
        {contacts.map((c, i) => <option key={i} value={String(i)}>{contactName(c)}</option>)}
      </select>
    </label>
  );
  const turnOff = async () => {
    if (!confirm("Turn off this driver link? It stops working right away. What he recorded stays here.")) return;
    setBusy(true);
    try {
      // Read it fresh so the driver's latest saves aren't written over.
      const { data } = await sb.from("pur_settings").select("value").eq("key", DRIVER_PREFIX + link.token).maybeSingle();
      await saveSetting(DRIVER_PREFIX + link.token, { ...(data?.value || {}), active: false, offAt: new Date().toISOString() });
    } finally { setBusy(false); }
  };
  const refresh = async () => { setRefreshing(true); try { await reload(); } finally { setRefreshing(false); } };

  const progress = shown?.progress || {};
  const ids = order.map((s) => s.id);
  const runOrder = progress.order ? [...progress.order.filter((x) => ids.includes(x)), ...ids.filter((x) => !progress.order.includes(x))] : ids;
  const flags = live.filter((r) => {
    const got = progress.stops?.[r.supplierId]?.loaded?.[r.key];
    return got !== undefined && got !== "" && Number(got) !== Number(r.units);
  });
  const doneCount = runOrder.filter((sid) => progress.stops?.[sid]?.doneAt).length;

  return (
    <Section title={<span className="flex items-center gap-2"><Smartphone size={16} /> Driver</span>}
      action={shown && <Btn kind="soft" onClick={refresh} disabled={refreshing}>{refreshing ? "Checking…" : "Check for updates"}</Btn>}>
      {!link ? (
        <div className="flex flex-wrap items-center gap-3">
          {contacts.length > 0
            ? contactPicker(pick, setPick)
            : <span className="text-xs text-warn">Add delivery contacts in Settings so the driver knows who to call.</span>}
          <Btn kind="primary" onClick={make} disabled={busy || dirty} title={dirty ? "Save the truck first" : ""}><Smartphone size={14} /> Make driver link</Btn>
          <span className="text-xs text-faint">A private page for the driver's phone with this truck's stops, and nothing else. No prices.</span>
          <a className="text-xs underline text-faint" href={`#/truckloads/${t.id}/driver`}>See what he'll see</a>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input readOnly className="field font-mono text-xs flex-1 min-w-64" value={url} onFocus={(e) => e.target.select()} />
            <Btn onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy link"}</Btn>
            <a href={`sms:?&body=${encodeURIComponent(`Your pickup run for Good News Wood Salvation, truck ${t.number}: ${url}`)}`}><Btn>Text it</Btn></a>
            <Btn onClick={turnOff} disabled={busy}>Turn off</Btn>
          </div>
          {contacts.length > 0 && contactPicker(String(contacts.findIndex((c) => c.name === link.contact?.name && c.phone === link.contact?.phone)), changeContact)}
          <div className="text-xs text-faint">Made {at(link.createdAt)}. Anyone with this link sees this truck's stops, so send it only to the driver. Changes to the truck show on his page next time it loads.</div>
        </div>
      )}

      {shown && (progress.updatedAt || !link) && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-semibold">{doneCount} of {runOrder.length} stops done</span>
            {progress.updatedAt && <span className="text-faint">Last update {at(progress.updatedAt)}</span>}
            {progress.order && <Pill tone="gold">Driver changed the order</Pill>}
            {flags.length > 0 && <Pill tone="warn">{flags.length} line{flags.length === 1 ? "" : "s"} different from the plan</Pill>}
            {!link && <span className="text-faint">Link turned off{shown.offAt ? ` ${at(shown.offAt)}` : ""}</span>}
          </div>
          {runOrder.map((sid, i) => {
            const stop = order.find((s) => s.id === sid);
            const p = progress.stops?.[sid] || {};
            const lines = live.filter((r) => r.supplierId === sid);
            return (
              <div key={sid} className="rounded-lg border border-kraft p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`h-6 w-6 rounded-full text-white text-xs font-bold flex items-center justify-center ${p.doneAt ? "bg-moss" : "bg-kraft-dark"}`}>{p.doneAt ? <Check size={13} /> : i + 1}</span>
                  <span className="font-semibold">{stop?.name}</span>
                  <span className="text-xs text-faint">
                    {p.doneAt ? `Loaded ${at(p.doneAt)}` : p.textedAt ? `On his way, texted them ${at(p.textedAt)}` : "Not yet"}
                  </span>
                </div>
                <div className="mt-2 space-y-0.5 text-sm">
                  {lines.map((r) => {
                    const got = p.loaded?.[r.key];
                    const counted = got !== undefined && got !== "";
                    const d = counted ? Number(got) - Number(r.units) : 0;
                    return (
                      <div key={r.key} className="flex gap-3">
                        <span className="w-28">{r.size}{r.desc ? ` · ${r.desc}` : ""}</span>
                        <span className="text-faint">Planned {r.units}</span>
                        <span className={d ? "text-warn font-semibold" : ""}>{counted ? `Loaded ${got}${d ? ` (${d < 0 ? `${-d} short` : `${d} extra`})` : ""}` : p.doneAt ? `Loaded ${r.units}` : ""}</span>
                      </div>
                    );
                  })}
                </div>
                {(p.photos?.length > 0 || p.sig) && (
                  <div className="flex flex-wrap items-end gap-2 mt-2">
                    {(p.photos || []).map((ph, j) => (
                      <a key={ph.url} href={ph.url} target="_blank" rel="noreferrer"><img src={ph.url} alt={`Load photo ${j + 1}`} className="h-16 w-16 rounded-md object-cover" /></a>
                    ))}
                    {p.sig && (
                      <a href={p.sig} target="_blank" rel="noreferrer" className="ml-auto text-right">
                        <img src={p.sig} alt="Vendor signature" className="h-14 rounded-md border border-kraft bg-paper" />
                        <div className="text-[11px] text-faint">Signed by {p.signer || "vendor"}</div>
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {flags.length > 0 && <div className="text-xs text-warn">The POs weren't changed. Fix the counts on the POs by hand if the vendor should be paid for a different amount.</div>}
        </div>
      )}
    </Section>
  );
}

const OTHER = "__other";

function BrokerEmail({ t, order, live, shop, brokers, current, lbs, units, routeMiles, onClose, onBooked }) {
  const [copied, setCopied] = useState(false);
  // Start on the broker this truck already went to, else the first saved one.
  const start = brokers.findIndex((b) => b.name === current);
  const [pick, setPick] = useState(brokers.length ? String(start >= 0 ? start : 0) : OTHER);
  const [other, setOther] = useState({ name: "", email: "" });
  const broker = pick === OTHER ? other : brokers[Number(pick)] || {};
  const lines = [];
  lines.push(`Hi ${broker.name || "there"},`);
  lines.push("");
  lines.push(`Looking to book a full truckload${t.date ? ` for pickup ${longDate(t.date)}` : ""}. ${order.length} pickup${order.length === 1 ? "" : "s"}, delivering to our shop in North San Juan.`);
  lines.push("");
  order.forEach((s, i) => {
    const v = s.v;
    const mine = live.filter((r) => r.supplierId === s.id);
    const w = mine.reduce((x, r) => x + r.lbs, 0);
    lines.push(`PICKUP ${i + 1}: ${v?.name}`);
    lines.push(`Address: ${v?.pv.pickup_address || "TBD"}`);
    if (v?.contact || v?.phone) lines.push(`Contact: ${[v?.contact, formatPhone(v?.phone)].filter(Boolean).join(" ")}`);
    if (v?.pv.hours) lines.push(`Hours: ${v.pv.hours}`);
    lines.push(`Load: ${mine.map((r) => `${r.units} units ${r.size}${spanOf(r) > 1 ? ` (long, ${spanOf(r)} spots each)` : ""}`).join(", ")}, about ${num(w)} lbs`);
    if (v?.pv.dock_notes) lines.push(`Notes: ${v.pv.dock_notes}`);
    lines.push("");
  });
  lines.push(`DELIVER TO: ${shop.address}`);
  lines.push("");
  const hasLong = live.some((r) => spanOf(r) > 1);
  lines.push(hasLong
    ? `Total: ${units} units, about ${num(lbs)} lbs. Lumber on units, some long, double stacked, 53 ft trailer.`
    : `Total: ${units} units, about ${num(lbs)} lbs. Lumber on standard units, double stacked, 53 ft trailer.`);
  if (routeMiles) lines.push(`Mileage: about ${num(Math.round(routeMiles))} miles from the first pickup to our shop.`);
  if (t.notes) lines.push(t.notes);
  lines.push("");
  lines.push("Let me know the rate and timing.");
  lines.push("");
  lines.push("Thanks");
  const body = lines.join("\n");
  const subject = `Truckload ${t.number}${t.date ? ` pickup ${shortDate(t.date)}` : ""}, ${order.length} stop${order.length === 1 ? "" : "s"}`;
  const mailto = `mailto:${broker.email || ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <Modal title={`Email to ${broker.name || "broker"}`} onClose={onClose} wide>
      <div className="grid sm:grid-cols-3 gap-3 mb-3">
        <Field label="Send to">
          <select className="field" value={pick} onChange={(e) => setPick(e.target.value)}>
            {brokers.map((b, i) => <option key={i} value={String(i)}>{[b.name, b.company].filter(Boolean).join(", ") || b.email}</option>)}
            <option value={OTHER}>Someone else</option>
          </select>
        </Field>
        {pick === OTHER && <>
          <Field label="Name"><input className="field" value={other.name} onChange={(e) => setOther({ ...other, name: e.target.value })} /></Field>
          <Field label="Email"><input className="field" type="email" value={other.email} onChange={(e) => setOther({ ...other, email: e.target.value })} /></Field>
        </>}
      </div>
      {pick === OTHER && <div className="text-xs text-faint mb-3">To keep this broker for next time, add them under Freight brokers in Settings.</div>}
      {pick !== OTHER && !broker.email && <div className="rounded-md bg-warn-light text-warn text-xs px-3 py-2 mb-3">No email saved for {broker.name || "the broker"} yet. Add it in Settings, or type it in your mail app.</div>}
      <div className="text-xs text-faint mb-1">Subject</div>
      <div className="font-semibold mb-3">{subject}</div>
      <pre className="whitespace-pre-wrap text-sm bg-paper rounded-lg p-4 max-h-[50vh] overflow-auto font-sans">{body}</pre>
      <div className="flex flex-wrap justify-end gap-2 mt-4">
        <Btn onClick={async () => { await navigator.clipboard.writeText(`${subject}\n\n${body}`); setCopied(true); }}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}</Btn>
        <a href={mailto} onClick={() => onBooked(broker)}><Btn kind="primary"><Mail size={14} /> Open in mail</Btn></a>
      </div>
      <div className="text-xs text-faint mt-2 text-right">Opening it in mail marks the truck as booked.</div>
    </Modal>
  );
}

function CreatePOs({ order, live, products, freight, bf, onClose, onCreate }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Create ${order.length} purchase order${order.length === 1 ? "" : "s"}?`} onClose={onClose} wide>
      <div className="text-sm text-faint mb-3">One per vendor, placed as ordered. Nothing counts into inventory until the shop receives it in Ops. Freight is split by board feet.</div>
      <div className="space-y-3">
        {order.map((s) => {
          const mine = live.filter((r) => r.supplierId === s.id);
          const vbf = mine.reduce((x, r) => x + r.bf, 0);
          return (
            <div key={s.id} className="rounded-lg border border-kraft p-3">
              <div className="flex justify-between font-semibold">
                <span>{s.name}</span>
                <span>{money(mine.reduce((x, r) => x + r.cost, 0))}{freight ? <span className="text-faint font-normal"> + {money(bf ? freight * vbf / bf : 0)} freight</span> : ""}</span>
              </div>
              {mine.map((r) => {
                const m = skuFor(r.size, products);
                return (
                  <div key={r.key} className="flex justify-between text-sm mt-1">
                    <span>{r.units} × {m.sku} <span className="text-faint">{finishLabel(r.finish).toLowerCase()}</span>{!m.productId && <span className="text-warn"> (no matching SKU in inventory)</span>}</span>
                    <span className="font-mono">${Number(r.price).toFixed(2)} · {money(r.cost)}</span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <Btn onClick={onClose}>Back</Btn>
        <Btn kind="primary" disabled={busy} onClick={async () => { setBusy(true); try { await onCreate(); } finally { setBusy(false); } }}><Check size={15} /> Create</Btn>
      </div>
    </Modal>
  );
}

/* The calculator records in GNWS Office tied to this truck (Ero, Dec 14):
   linked to it directly, or to one of its POs. Read only here; they're
   built and edited in Office's Job costing tab. */
function CalcRecords({ truck }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    kvGet("gnws-office-jobestimates-v1").then((all) => setList(Array.isArray(all) ? all : [])).catch(() => setList([]));
  }, [truck.id]);
  const poIds = truck.po_ids || [];
  const mine = (list || []).filter((e) => {
    const l = e.links || {};
    return (l.truckloads || []).includes(truck.id) || (l.pos || []).some((p) => poIds.includes(p));
  });
  if (!list || !mine.length) return null;
  return (
    <Section title="Calculator records">
      <div className="space-y-1 text-sm">
        {mine.map((e) => (
          <a key={e.id} href="https://gnws-office.vercel.app/" target="_blank" rel="noreferrer" className="flex justify-between gap-2 hover:opacity-70">
            <span className="font-semibold">{e.name || "Untitled"}</span>
            <span className="text-xs text-faint">open in Office, Job costing</span>
          </a>
        ))}
      </div>
    </Section>
  );
}
