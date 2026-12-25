import { createClient } from "@supabase/supabase-js";
import { botLogin } from "./_bot.js";
import { validToken } from "../src/lib/driver.js";
import { VENDOR_PREFIX, VENDOR_WORK_PREFIX, STOCK_KEYS, vendorData, partialText } from "../src/lib/vendorPage.js";

/* The vendor's page talks only to this. A link's token opens one vendor:
   this sends their prices, counts, pickups and payments, and saves what they
   enter (counts with photos, ready for pickup, hours, costs). Their phone
   never gets the database key or anything about other vendors. */

const sb = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const BUCKET = "wo-photos";
const KV_SUPPLIERS = "gnws-shared-suppliers-v1";
const KV_POS = "gnws-shared-pos-v1";

const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);

async function getSetting(key) {
  const { data, error } = await sb.from("pur_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw error;
  return data?.value || null;
}
async function putSetting(key, value) {
  const { error } = await sb.from("pur_settings").upsert({ key, value }, { onConflict: "key" });
  if (error) throw error;
}

async function view(link) {
  const id = link.supplierId;
  const q = await Promise.all([
    sb.from("kv").select("value").eq("key", KV_SUPPLIERS).maybeSingle(),
    sb.from("kv").select("value").eq("key", KV_POS).maybeSingle(),
    sb.from("pur_vendors").select("*").eq("supplier_id", id).maybeSingle(),
    sb.from("pur_purchases").select("*").eq("supplier_id", id),
    sb.from("pur_checks").select("*").eq("supplier_id", id),
    sb.from("pur_activities").select("*").eq("supplier_id", id),
    sb.from("pur_truckloads").select("id,number,date,status,picks"),
    sb.from("pur_settings").select("key,value").in("key", ["truck", "vendorGuide", "pointPhones", VENDOR_WORK_PREFIX + id]),
  ]);
  const bad = q.find((r) => r.error);
  if (bad) throw bad.error;
  const [sup, pos, pv, purchases, checks, activities, truckloads, sets] = q.map((r) => r.data);
  const supplier = (sup ? parse(sup.value) : []).find((s) => s.id === id);
  if (!supplier) return null;
  const settings = Object.fromEntries((sets || []).map((r) => [r.key, r.value]));
  return vendorData({
    supplier, pv: pv || {}, pos: pos ? parse(pos.value) : [], purchases: purchases || [], checks: checks || [],
    activities: activities || [], truckloads: truckloads || [], settings, work: settings[VENDOR_WORK_PREFIX + id] || {}, contact: link.contact,
  });
}

async function upload(token, dataUrl) {
  const m = /^data:(image\/(jpeg|png));base64,(.+)$/.exec(String(dataUrl || ""));
  if (!m) throw new Error("Not an image");
  const buf = Buffer.from(m[3], "base64");
  if (buf.length > 6 * 1024 * 1024) throw new Error("Image too big");
  const path = `vendor/${token.slice(0, 8)}/count-${crypto.randomUUID()}.${m[2] === "png" ? "png" : "jpg"}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, buf, { contentType: m[1], cacheControl: "31536000" });
  if (error) throw error;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

const cleanDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) ? d : null);
const text = (s, n = 500) => String(s || "").trim().slice(0, n) || null;

export default async function handler(req, res) {
  await botLogin(sb);
  res.setHeader("Cache-Control", "no-store");
  const token = String(req.query?.t || "");
  if (!validToken(token)) return res.status(404).json({ error: "This link isn't valid." });
  try {
    const link = await getSetting(VENDOR_PREFIX + token);
    if (!link?.supplierId) return res.status(404).json({ error: "This link isn't valid." });
    if (!link.active) return res.status(410).json({ error: "This link has been turned off. Call Good News Wood Salvation for a new one." });

    if (req.method === "GET") {
      const data = await view(link);
      if (!data) return res.status(404).json({ error: "This link isn't valid." });
      // So the office can see they've looked. Only written every few minutes.
      const now = new Date();
      if (!link.lastSeenAt || now - new Date(link.lastSeenAt) > 5 * 60000) {
        await putSetting(VENDOR_PREFIX + token, { ...link, openedAt: link.openedAt || now.toISOString(), lastSeenAt: now.toISOString(), views: (link.views || 0) + 1 });
      }
      return res.status(200).json(data);
    }

    if (req.method !== "POST") return res.status(405).json({ error: "Not allowed" });
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const workKey = VENDOR_WORK_PREFIX + link.supplierId;
    // Read fresh right before writing, so two saves don't undo each other.
    const work = (await getSetting(workKey)) || {};
    const now = new Date().toISOString();

    if (body.action === "count") {
      const stock = {};
      STOCK_KEYS.forEach((k) => { const n = Math.round(Number(body.stock?.[k])); if (n > 0 && n < 10000) stock[k] = n; });
      // Partial units, in boards.
      const partials = (Array.isArray(body.partials) ? body.partials : []).slice(0, 20)
        .map((p) => ({ key: String(p?.key || ""), boards: Math.round(Number(p?.boards)) }))
        .filter((p) => STOCK_KEYS.includes(p.key) && p.boards > 0 && p.boards < 100000);
      const photos = Array.isArray(body.photos) ? body.photos.slice(0, 8) : [];
      if (!Object.keys(stock).length && !partials.length && !photos.length && !text(body.notes)) return res.status(400).json({ error: "Enter a count, a note or a photo first." });
      const urls = [];
      for (const p of photos) urls.push({ url: await upload(token, p), at: now });
      const notes = text(body.notes);
      const { data: act, error } = await sb.from("pur_activities").insert({
        supplier_id: link.supplierId, kind: "note", by: "Vendor page",
        summary: ["Count sent from their vendor page.", partials.length ? `Partial units: ${partialText(partials)}.` : null, notes, urls.length ? `${urls.length} photo${urls.length === 1 ? "" : "s"}.` : null, body.ready ? "Ready for pickup." : null].filter(Boolean).join(" "),
        stock: Object.keys(stock).length ? stock : null, restock_date: cleanDate(body.readyBy),
      }).select().single();
      if (error) throw error;
      const counts = [{ id: crypto.randomUUID(), activityId: act.id, at: now, notes, photos: urls, partials }, ...(work.counts || [])].slice(0, 100);
      await putSetting(workKey, { ...work, counts, ...(body.ready ? { ready: { at: now, note: notes } } : {}) });
    } else if (body.action === "ready") {
      await putSetting(workKey, { ...work, ready: body.on ? { at: now, note: text(body.note) } : null });
    } else if (body.action === "hours") {
      const date = cleanDate(body.date);
      const h = Number(body.hours);
      if (!date || !(h > 0 && h < 1000)) return res.status(400).json({ error: "Enter a date and the hours." });
      const entry = { id: crypto.randomUUID(), date, hours: Math.round(h * 100) / 100, people: Number(body.people) > 0 ? Math.round(Number(body.people)) : null, note: text(body.note, 200) };
      await putSetting(workKey, { ...work, hours: [entry, ...(work.hours || [])].slice(0, 500) });
    } else if (body.action === "unhours") {
      await putSetting(workKey, { ...work, hours: (work.hours || []).filter((x) => x.id !== body.id) });
    } else if (body.action === "costs") {
      const num = (v) => (v === "" || v == null ? null : Math.max(0, Math.min(10000, Number(v) || 0)));
      await putSetting(workKey, { ...work, ...(body.wage !== undefined ? { wage: num(body.wage) } : {}), ...(body.dumpRate !== undefined ? { dumpRate: num(body.dumpRate) } : {}) });
    } else {
      return res.status(400).json({ error: "Unknown action" });
    }
    return res.status(200).json(await view(link));
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Something went wrong saving that. Try again in a minute." });
  }
}
