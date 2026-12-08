import { lineLbs } from "./catalog.js";

/* The driver's page and the office preview both build the driver's view of a
   truck here, so they always match. It leaves out every price and cost: the
   driver only gets names, addresses, contacts, what to load and the shop. */

// A driver link is a pur_settings row keyed "driver:<token>".
export const DRIVER_PREFIX = "driver:";

export function newDriverToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const validToken = (t) => /^[A-Za-z0-9_-]{16,64}$/.test(String(t || ""));

// The active link for a truck, from the settings rows the office app already loads.
export function driverLinkFor(settings, truckId) {
  const hit = Object.entries(settings || {}).find(([k, v]) => k.startsWith(DRIVER_PREFIX) && v?.truckId === truckId && v?.active);
  return hit ? { token: hit[0].slice(DRIVER_PREFIX.length), ...hit[1] } : null;
}

// Every link ever made for a truck, newest first, so progress stays visible after a link is turned off.
export function driverLinksFor(settings, truckId) {
  return Object.entries(settings || {})
    .filter(([k, v]) => k.startsWith(DRIVER_PREFIX) && v?.truckId === truckId)
    .map(([k, v]) => ({ token: k.slice(DRIVER_PREFIX.length), ...v }))
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
}

/* vendors: [{ id, name, contact, phone, pv }] where pv is the pur_vendors row. */
/* contact: the delivery contact picked on the driver link, if any. It replaces
   the shop's receiving contact on the driver's page. */
export function driverData(t, vendors, settings, contact) {
  const truck = settings.truck || { lbsPerBf: 1.5, wetFactor: 1 };
  const shop = settings.shop || {};
  const picks = (t.picks || []).filter((p) => p.supplierId && Number(p.units) > 0);
  // Pickup order is the saved route, then any vendor the route doesn't list yet.
  const routeIds = Array.isArray(t.route) ? t.route : t.route?.order || [];
  const ids = [...new Set([...routeIds.filter((r) => picks.some((p) => p.supplierId === r)), ...picks.map((p) => p.supplierId)])];
  return {
    id: t.id,
    number: t.number,
    date: t.date || null,
    stops: ids.map((sid) => {
      const v = vendors.find((x) => x.id === sid);
      const pv = v?.pv || {};
      return {
        sid,
        name: v?.name || "Vendor",
        contact: v?.contact || null,
        phone: v?.phone || null,
        address: pv.pickup_address || null,
        lat: pv.lat ?? null,
        lng: pv.lng ?? null,
        hours: pv.hours || null,
        dockNotes: pv.dock_notes || null,
        lines: picks.filter((p) => p.supplierId === sid).map((p) => ({
          key: p.key,
          size: p.size,
          finish: p.finish || null,
          units: Number(p.units),
          spotsPerUnit: Number(p.spotsPerUnit) || 1,
          desc: p.desc || null,
          lbsPerUnit: Number(p.units) ? lineLbs(p, truck) / Number(p.units) : 0,
        })),
      };
    }),
    shop: {
      address: shop.address || null,
      contact: contact?.name || shop.contact || null,
      phone: contact?.phone || shop.phone || null,
      lat: shop.lat ?? null,
      lng: shop.lng ?? null,
      hours: shop.hours || null,
      directions: shop.directions || "",
    },
  };
}
