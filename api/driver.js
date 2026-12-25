import { createClient } from "@supabase/supabase-js";
import { botLogin } from "./_bot.js";
import { DRIVER_PREFIX, validToken, driverData } from "../src/lib/driver.js";

/* The driver's page talks only to this. A link's token opens one truck: this
   sends that truck's stops (no prices) and saves what the driver records
   there. The driver's phone never gets the database key or anything else. */

const sb = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
// Photos and signatures go in the bucket Ops already uses for pictures, in their own folder.
const BUCKET = "wo-photos";
const SUPPLIERS = "gnws-shared-suppliers-v1";

async function readLink(token) {
  const { data, error } = await sb.from("pur_settings").select("value").eq("key", DRIVER_PREFIX + token).maybeSingle();
  if (error) throw error;
  return data?.value || null;
}

async function writeLink(token, value) {
  const { error } = await sb.from("pur_settings").upsert({ key: DRIVER_PREFIX + token, value }, { onConflict: "key" });
  if (error) throw error;
}

async function truckView(link) {
  const [{ data: t, error: e1 }, { data: kv, error: e2 }, { data: sets, error: e3 }] = await Promise.all([
    sb.from("pur_truckloads").select("*").eq("id", link.truckId).maybeSingle(),
    sb.from("kv").select("value").eq("key", SUPPLIERS).maybeSingle(),
    sb.from("pur_settings").select("key,value").in("key", ["shop", "truck"]),
  ]);
  if (e1 || e2 || e3) throw e1 || e2 || e3;
  if (!t) return null;
  const ids = [...new Set((t.picks || []).map((p) => p.supplierId).filter(Boolean))];
  const { data: pvs, error: e4 } = ids.length ? await sb.from("pur_vendors").select("*").in("supplier_id", ids) : { data: [] };
  if (e4) throw e4;
  const suppliers = kv ? (typeof kv.value === "string" ? JSON.parse(kv.value) : kv.value) : [];
  const vendors = ids.map((id) => {
    const s = suppliers.find((x) => x.id === id) || { id };
    return { id, name: s.name, contact: s.contact, phone: s.phone, pv: (pvs || []).find((p) => p.supplier_id === id) || {} };
  });
  const settings = Object.fromEntries((sets || []).map((r) => [r.key, r.value]));
  return driverData(t, vendors, settings, link.contact);
}

async function upload(token, kind, dataUrl) {
  const m = /^data:(image\/(jpeg|png));base64,(.+)$/.exec(String(dataUrl || ""));
  if (!m) throw new Error("Not an image");
  const buf = Buffer.from(m[3], "base64");
  if (buf.length > 6 * 1024 * 1024) throw new Error("Image too big");
  const path = `driver/${token.slice(0, 8)}/${kind}-${crypto.randomUUID()}.${m[2] === "png" ? "png" : "jpg"}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, buf, { contentType: m[1], cacheControl: "31536000" });
  if (error) throw error;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export default async function handler(req, res) {
  await botLogin(sb);
  res.setHeader("Cache-Control", "no-store");
  const token = String(req.query?.t || "");
  if (!validToken(token)) return res.status(404).json({ error: "This link isn't valid." });
  try {
    const link = await readLink(token);
    if (!link?.truckId) return res.status(404).json({ error: "This link isn't valid." });
    if (!link.active) return res.status(410).json({ error: "This link has been turned off. Call the office for a new one." });

    if (req.method === "GET") {
      const truck = await truckView(link);
      if (!truck) return res.status(404).json({ error: "This truck is no longer in the system." });
      return res.status(200).json({ truck, progress: link.progress || {} });
    }

    if (req.method !== "POST") return res.status(405).json({ error: "Not allowed" });
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const truck = await truckView(link);
    if (!truck) return res.status(404).json({ error: "This truck is no longer in the system." });
    const stopIds = truck.stops.map((s) => s.sid);
    const sid = body.stop;
    if (body.action !== "order" && !stopIds.includes(sid)) return res.status(400).json({ error: "Unknown stop" });

    // Upload first, then read the row fresh and change only this stop, so two quick saves don't undo each other.
    let url = null;
    if (body.action === "photo") url = await upload(token, "load", body.data);
    if (body.action === "sign") url = await upload(token, "signature", body.data);

    const fresh = (await readLink(token)) || link;
    const progress = { ...(fresh.progress || {}), stops: { ...(fresh.progress?.stops || {}) } };
    const cur = { ...(progress.stops[sid] || {}) };
    const now = new Date().toISOString();

    if (body.action === "order") {
      const order = (body.order || []).filter((x) => stopIds.includes(x));
      progress.order = order.length ? order : null;
    } else if (body.action === "stop") {
      // Only the fields the driver fills in. Counts are whole numbers or blank.
      if (body.loaded && typeof body.loaded === "object") {
        const keys = new Set(truck.stops.find((s) => s.sid === sid).lines.map((l) => l.key));
        cur.loaded = Object.fromEntries(Object.entries(body.loaded).filter(([k]) => keys.has(k)).map(([k, v]) => [k, v === "" ? "" : Math.max(0, Math.round(Number(v) || 0))]));
      }
      if ("signer" in body) cur.signer = String(body.signer || "").slice(0, 120);
      if (body.done === true) cur.doneAt = cur.doneAt || now;
      if (body.done === false) cur.doneAt = null;
      if (body.onMyWay) cur.textedAt = now;
    } else if (body.action === "photo") {
      cur.photos = [...(cur.photos || []), { url, at: now }];
    } else if (body.action === "unphoto") {
      cur.photos = (cur.photos || []).filter((p) => p.url !== body.url);
    } else if (body.action === "sign") {
      cur.sig = url;
      cur.signedAt = now;
      if ("signer" in body) cur.signer = String(body.signer || "").slice(0, 120);
    } else if (body.action === "unsign") {
      cur.sig = null;
      cur.signedAt = null;
    } else {
      return res.status(400).json({ error: "Unknown action" });
    }

    if (body.action !== "order") progress.stops[sid] = cur;
    progress.updatedAt = now;
    await writeLink(token, { ...fresh, progress });
    return res.status(200).json({ progress, url });
  } catch (e) {
    return res.status(500).json({ error: e.message || "Something went wrong" });
  }
}
