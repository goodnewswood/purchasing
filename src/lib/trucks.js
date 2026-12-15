import { hasCount, stockKeyFor, stockLabel } from "./vendorPage";
import { driverLinksFor } from "./driver";
import { lineCost, sizeOf } from "./catalog";

/* A truck's life, left to right on the board. After it's delivered and
   the counts are confirmed it waits on paying the vendors, then it's paid
   (Leo, Dec 15). */
export const STATUSES = [
  { id: "planning", label: "Planning", tone: "plain" },
  { id: "booked", label: "Booked", tone: "gold" },
  { id: "picked_up", label: "Picked up", tone: "warn" },
  { id: "delivered", label: "Delivered", tone: "moss" },
  { id: "needs_payment", label: "Needs payment", tone: "warn" },
  { id: "paid", label: "Paid", tone: "moss" },
];
export const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];
// Off the vendor's lot: picked up or anything after.
export const isOut = (status) => ["picked_up", "delivered", "needs_payment", "paid"].includes(status);

/* ---------------- Taking units off vendor counts ---------------- */

export const round2 = (n) => Math.round(n * 100) / 100;
export const unitsText = (stock) => Object.entries(stock || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} × ${stockLabel(k)}`).join(", ") || "none";
export const latestCount = (activities, sid) => activities.filter((a) => a.supplier_id === sid && hasCount(a)).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
// Newest count the vendor gave us, leaving out the ones a truck made.
export const latestTold = (activities, sid) => activities.filter((a) => a.supplier_id === sid && hasCount(a) && a.kind !== "pickup").sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;

/* The first time a truck is saved as Picked up or Delivered, what it took
   comes off each vendor's count, once (Leo, Dec 14: buying 8 units from
   Fremont Fence left them still showing 8). It takes what the driver says
   he loaded, else the plan. A vendor who sent a new count after the pickup
   is left alone, since that count already leaves these out. Truck arrived
   later only fixes any difference from what came off here. */
export async function takeOffAtPickup(saved, { activities, settings, logActivity, saveTruckload, me }) {
  if (!isOut(saved.status)) return saved;
  const picks = saved.picks || [];
  if (picks.some((p) => p.takenAt || p.arrivedAt)) return saved;
  const lines = picks.filter((p) => p.supplierId && Number(p.units) > 0);
  if (!lines.length) return saved;
  const driver = driverLinksFor(settings, saved.id)[0]?.progress || {};
  const at = new Date().toISOString();
  const loadedOf = (p) => {
    const got = driver.stops?.[p.supplierId]?.loaded?.[p.key];
    return got !== undefined && got !== "" ? Number(got) || 0 : Number(p.units) || 0;
  };
  const pickedAt = (sid) => driver.stops?.[sid]?.doneAt || (saved.date ? `${saved.date}T23:59:59` : at);
  // Marked first, so if a log entry fails the units can't come off twice.
  const row = await saveTruckload({
    ...saved,
    picks: picks.map((p) => (lines.includes(p) ? { ...p, taken: loadedOf(p), takenAt: at } : p)),
  });
  for (const sid of [...new Set(lines.map((p) => p.supplierId))]) {
    const mine = lines.filter((p) => p.supplierId === sid);
    const last = latestCount(activities, sid);
    const told = latestTold(activities, sid);
    const fresh = !!told && told.at > pickedAt(sid);
    const took = mine.map((p) => `${loadedOf(p)} × ${p.size === "DF" ? "Douglas fir" : stockLabel(stockKeyFor(p))}`).join(", ");
    let next = null;
    if (last && !fresh) {
      next = { ...last.stock };
      mine.forEach((p) => {
        const k = stockKeyFor(p);
        if (k) next[k] = Math.max(0, round2((Number(next[k]) || 0) - loadedOf(p)));
      });
    }
    await logActivity({
      supplier_id: sid, kind: "pickup", by: me || null,
      summary: next
        ? `Truck ${saved.number} picked up ${took}. Count was ${unitsText(last.stock)}, now ${unitsText(next)}.`
        : `Truck ${saved.number} picked up ${took}. ${last ? "They sent a count after the pickup, so it was left as is." : "No stock count on record, so nothing came off."}`,
      stock: next,
    }, { record: false });
  }
  return row;
}

/* ---------------- Paying vendors for a truck ----------------
   What each vendor is owed for what actually arrived (the plan when the
   arrival wasn't confirmed), and whether they've been paid. A payment is
   kept on that vendor's lines of the truck as `paid`. */

export const arrivedUnits = (p) => {
  if (!p.arrivedAt) return Number(p.units) || 0;
  const per = Number(p.perUnit) || sizeOf(p.size).boardsPerUnit || 0;
  const odd = (p.arrivedOdd || []).reduce((s, b) => s + (per ? (Number(b) || 0) / per : 1), 0);
  return (Number(p.arrived) || 0) + odd;
};
export const truckVendors = (t) => [...new Set((t.picks || []).filter((p) => p.supplierId && Number(p.units) > 0).map((p) => p.supplierId))];
export const owedFor = (t, sid) => Math.round((t.picks || []).filter((p) => p.supplierId === sid).reduce((s, p) => s + lineCost({ ...p, units: arrivedUnits(p) }), 0) * 100) / 100;
export const paymentFor = (t, sid) => (t.picks || []).find((p) => p.supplierId === sid && p.paid)?.paid || null;
/* A payment is sent first (check written, Zelle sent), then cleared once
   it comes out of our account (Leo, Dec 15). The truck is Paid when every
   vendor's payment has cleared. Older payments without the split count as
   cleared. */
export const isCleared = (pay) => !!pay && (pay.clearedAt || !pay.sentAt);

// How each way of paying works, for the vendor page and the pay step.
export const PAY_METHODS = {
  Check: { details: "", how: "Write and print a check here. It goes in the check list. Mark it cleared when it's cashed." },
  "Mail Check": { details: "", how: "Write and print a check here, then mail it to the address below. Mark it cleared when it's cashed." },
  Zelle: { details: "Zelle phone or email", how: "Send it from the bank's Zelle, then mark it sent here with the confirmation number. Mark it cleared when it leaves our account." },
  Cash: { details: "Who picks it up, or other notes", how: "Hand over the cash and get a signature or photo, then mark it paid here." },
  Melio: { details: "Email Melio sends to", how: "Pay it in Melio, then mark it sent here. Mark it cleared when it leaves our account." },
  ACH: { details: "Notes (bank details stay with the bank, not here)", how: "Send it from the bank, then mark it sent here with the confirmation number. Mark it cleared when it leaves our account." },
};
export const PAY_METHOD_NAMES = Object.keys(PAY_METHODS);
