import { SIZES, FINISHES, sizeOf, priceFor, skuKey } from "./catalog.js";
import { poGoods, poBoards } from "./po.js";

/* The vendor's own page and the office preview both build the vendor's view
   here, so they always match. A vendor only ever gets their own prices,
   counts, pickups and payments. Nothing about other vendors, freight or
   what we sell for. */

// A vendor link is a pur_settings row keyed "vendor:<token>".
export const VENDOR_PREFIX = "vendor:";
// What the vendor enters on their page (hours, costs, counts with photos,
// ready for pickup) lives in one row per vendor, so a new link keeps it.
export const VENDOR_WORK_PREFIX = "vendorwork:";

export function vendorLinksFor(settings, supplierId) {
  return Object.entries(settings || {})
    .filter(([k, v]) => k.startsWith(VENDOR_PREFIX) && v?.supplierId === supplierId)
    .map(([k, v]) => ({ token: k.slice(VENDOR_PREFIX.length), ...v }))
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}
export const vendorWorkFor = (settings, supplierId) => settings?.[VENDOR_WORK_PREFIX + supplierId] || {};

// Units by size, P for painted. The first ones are the same boxes we fill in
// when logging a call; the vendor page shows the main three up front and the
// rest (4 ft, painted, ...) when the vendor adds another type.
export const STOCK_KEYS = ["165", "185", "186", "164", "166", "184", "165P", "185P", "186P", "164P", "166P", "184P"];
export const MAIN_STOCK_KEYS = ["165", "185", "186"];
// A stock count is any logged entry with numbers in it. Usually that means
// some units, but when a truck takes everything, the count left behind is
// all zeros, and that still counts: it's how we know they're empty now.
export const hasCount = (a) => !!a?.stock && Object.keys(a.stock).length > 0;
// The stock box a truck line comes out of: 185, or 185P when painted.
// Douglas fir isn't counted by the unit, so it has none.
export const stockKeyFor = (line) => (line.size === "DF" ? null : `${line.size}${line.finish === "painted" ? "P" : ""}`);
export const stockSize = (k) => String(k).replace(/P$/, "");
export const stockFinish = (k) => (/P$/.test(k) ? "painted" : "natural");
// "150 boards of 1x8 x 5'" lines, for the activity log.
export const partialText = (list) => list.map((p) => `${p.boards} boards of ${stockLabel(p.key)}`).join(", ");
export const stockLabel = (k) => `${sizeOf(stockSize(k)).label}${/P$/.test(k) ? " painted" : ""}`;

// Who can be a vendor's point of contact on our side. Their phone numbers
// are saved in Settings (pointPhones), not here, since this code is public.
export const POINTS = ["Leo", "Michael", "Ero"];

// Who a vendor calls with questions: their point of contact, else whoever the link names.
export function vendorContact(supplier, settings, fallback) {
  const owner = String(supplier?.accountOwner || "").trim();
  if (owner) return { name: owner, phone: settings?.pointPhones?.[owner] || null };
  return fallback ? { name: fallback.name || null, phone: fallback.phone || null } : null;
}

// Landfill fee per ton when nobody has set one. Only used for the "kept out of the dump" estimate.
export const DEFAULT_DUMP_RATE = 100;
const DEFAULT_BF_PER_BOARD = 3.25; // a mix of 1x6 and 1x8 at 5 and 6 ft

const isPaid = (s) => /^paid/i.test(String(s || ""));
const yearOf = (d) => String(d || "").slice(0, 4);

// Board feet in a PO line, from the size code inside its SKU when there is one.
function lineBf(l) {
  const boards = (Number(l.boardCount) || 0) * (Number(l.copies) || 1);
  const code = (String(l.sizeLabel || "").match(/\b(16[456]|18[456])/) || [])[1];
  if (/doug|DF/i.test(l.sizeLabel || "")) return boards; // DF lines count board feet already
  return boards * (code ? sizeOf(code).bfPerBoard : DEFAULT_BF_PER_BOARD);
}

/* inputs:
   supplier: the shared vendor record; pv: its pur_vendors row
   pos, purchases, checks, activities, truckloads: already narrowed to this vendor or not, either works
   settings: needs truck, vendorGuide; work: the vendorwork row; contact: who they call */
export function vendorData({ supplier, pv = {}, pos = [], purchases = [], checks = [], activities = [], truckloads = [], settings = {}, work = {}, contact = null, today }) {
  const id = supplier.id;
  const day = today || new Date().toISOString().slice(0, 10);
  const year = day.slice(0, 4);
  const lbsPerBf = Number(settings.truck?.lbsPerBf) || 1.5;

  // Prices: every size and finish we have a price for, per board and per unit.
  const prices = [];
  SIZES.forEach((s) => FINISHES.forEach((f) => {
    const p = priceFor(pv, s.code, f.id);
    if (!p) return;
    const perUnit = s.code === "DF" ? p * s.bfPerUnit : p * s.boardsPerUnit;
    prices.push({ size: s.code, label: s.label, finish: f.label, perBoard: p, perUnit, per: s.code === "DF" ? "board foot" : "board", boardsPerUnit: s.boardsPerUnit });
  }));

  const unitValue = (k) => {
    const s = sizeOf(stockSize(k));
    return priceFor(pv, s.code, stockFinish(k)) * s.boardsPerUnit;
  };
  // Partial units are counted in boards, so a board is worth its share of a unit.
  const boardValue = (k) => priceFor(pv, stockSize(k), stockFinish(k));
  const valueOf = (stock, partials = []) => Object.entries(stock || {}).reduce((sum, [k, n]) => sum + (Number(n) || 0) * unitValue(k), 0)
    + partials.reduce((sum, p) => sum + (Number(p.boards) || 0) * boardValue(p.key), 0);

  // Counts, newest first. A count sent from this page carries its photos and
  // any partial units, which only live with it (the activity log holds full units).
  const myActs = activities.filter((a) => a.supplier_id === id).sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  const sent = work.counts || [];
  const sentFor = (a) => sent.find((c) => c.activityId === a.id);
  const counts = myActs.filter((a) => hasCount(a) || sentFor(a)?.partials?.length).slice(0, 25).map((a) => {
    const mine = sentFor(a);
    const partials = mine?.partials || [];
    return {
      id: a.id, at: a.at, stock: a.stock || {}, partials, readyBy: a.restock_date || null, value: valueOf(a.stock, partials),
      fromYou: !!mine, notes: mine?.notes || null, photos: mine?.photos || [],
    };
  });
  const latest = counts[0] || null;
  const onHand = latest ? {
    at: latest.at, readyBy: latest.readyBy, value: latest.value, photos: latest.photos,
    lines: [
      ...STOCK_KEYS.filter((k) => Number(latest.stock[k]) > 0).map((k) => ({ key: k, label: stockLabel(k), qty: `${latest.stock[k]} unit${Number(latest.stock[k]) === 1 ? "" : "s"}`, priced: unitValue(k) > 0, value: Number(latest.stock[k]) * unitValue(k) })),
      ...latest.partials.map((p, i) => ({ key: `p${i}`, label: `${stockLabel(p.key)}, partial`, qty: `${p.boards} boards`, priced: boardValue(p.key) > 0, value: p.boards * boardValue(p.key) })),
    ],
  } : null;

  // Pickups: POs, plus rows from the old tracking sheet that never became a PO.
  const myPOs = pos.filter((p) => p.supplierId === id && !p.archived);
  const sheet = purchases.filter((p) => p.supplier_id === id && !myPOs.some((po) => p.cost != null && Math.abs(poGoods(po) - Number(p.cost)) < 1));
  const pickups = [
    ...myPOs.map((p) => ({
      id: p.id, date: p.date || null, ref: p.number, boards: poBoards(p),
      lbs: (p.lines || []).reduce((s, l) => s + lineBf(l), 0) * lbsPerBf,
      detail: (p.lines || []).map((l) => `${l.copies || 1} × ${skuKey(l.sizeLabel).replace(/\s*RAW$/i, "")}${l.finish && l.finish !== "natural" ? ` ${l.finish}` : ""}`).join(", "),
      amount: poGoods(p), paid: isPaid(p.paymentStatus), paidVia: p.paidVia || null, coming: p.status === "ordered",
    })),
    ...sheet.map((p) => ({
      id: p.id, date: p.date || null, ref: null, boards: Number(p.boards) || 0,
      lbs: (Number(p.boards) || 0) * DEFAULT_BF_PER_BOARD * lbsPerBf,
      detail: p.pricing || "", amount: Number(p.cost) || 0, paid: isPaid(p.payment_status), paidVia: p.paid_via || null, coming: false,
    })),
  ].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  const payments = checks
    .filter((c) => c.supplier_id === id && c.status !== "void")
    .map((c) => ({ id: c.id, number: c.number, date: c.date, amount: Number(c.amount) || 0, memo: c.memo || "" }))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  // Money and wood, this year and all time. Orders not picked up yet don't count as earned.
  const done = pickups.filter((p) => !p.coming);
  const hours = (work.hours || []).map((h) => ({ ...h, hours: Number(h.hours) || 0 })).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const wage = Number(work.wage) || 0;
  const dumpRate = Number(work.dumpRate) || Number(settings.vendorGuide?.dumpRate) || DEFAULT_DUMP_RATE;
  const tally = (list, hrs) => {
    const earned = list.reduce((s, p) => s + p.amount, 0);
    const boards = list.reduce((s, p) => s + p.boards, 0);
    const tons = list.reduce((s, p) => s + p.lbs, 0) / 2000;
    const h = hrs.reduce((s, x) => s + x.hours, 0);
    const labor = h * wage;
    return { earned, boards, pickups: list.length, tons, dumpSaved: tons * dumpRate, hours: h, labor, net: earned - labor, laborPerBoard: boards && labor ? labor / boards : null };
  };
  const stats = {
    year: { label: year, ...tally(done.filter((p) => yearOf(p.date) === year), hours.filter((h) => yearOf(h.date) === year)) },
    all: tally(done, hours),
    owed: done.filter((p) => !p.paid).reduce((s, p) => s + p.amount, 0),
    onHandValue: onHand?.value || 0,
  };

  // The next truck with a stop here, or an ordered PO with a pickup date.
  const trucks = truckloads
    // Planning or booked only: once picked up it's no longer coming.
    .filter((t) => ["planning", "booked"].includes(t.status || "planning") && t.date && t.date >= day && (t.picks || []).some((p) => p.supplierId === id && Number(p.units) > 0))
    .map((t) => ({ date: t.date, ref: t.number, units: (t.picks || []).filter((p) => p.supplierId === id).reduce((s, p) => s + (Number(p.units) || 0), 0) }));
  const poDates = myPOs.filter((p) => p.status === "ordered" && p.pickupDate && p.pickupDate >= day).map((p) => ({ date: p.pickupDate, ref: p.number, units: (p.lines || []).reduce((s, l) => s + (Number(l.copies) || 0), 0) }));
  const nextPickup = [...trucks, ...poDates].sort((a, b) => a.date.localeCompare(b.date))[0] || null;

  const guide = settings.vendorGuide || {};
  return {
    id,
    name: supplier.name || "Vendor",
    today: day,
    contact: vendorContact(supplier, settings, contact),
    // How we pay them (Check, Zelle, ...), from their vendor record.
    payMethod: supplier.payMethod || null,
    prices,
    unitValues: Object.fromEntries(STOCK_KEYS.map((k) => [k, unitValue(k)])),
    boardValues: Object.fromEntries(STOCK_KEYS.map((k) => [k, boardValue(k)])),
    onHand,
    counts,
    pickups,
    payments,
    stats,
    nextPickup,
    ready: work.ready || null,
    hours: hours.slice(0, 60),
    wage: work.wage ?? null,
    dumpRate,
    pickupInfo: { address: pv.pickup_address || null, hours: pv.hours || null, dockNotes: pv.dock_notes || null },
    guide: { buy: guide.buy || "", units: guide.units || "" },
    unitSizes: ["165", "166", "185", "186"].map((c) => ({ code: c, label: sizeOf(c).label, boards: sizeOf(c).boardsPerUnit })),
  };
}
