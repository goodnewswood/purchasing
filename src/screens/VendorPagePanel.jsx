import { useMemo, useState } from "react";
import { Check, Copy, Store } from "lucide-react";
import { useData } from "../store.jsx";
import { sb } from "../lib/db";
import { newDriverToken } from "../lib/driver.js";
import { VENDOR_PREFIX, VENDOR_WORK_PREFIX, vendorLinksFor, vendorWorkFor, vendorData } from "../lib/vendorPage.js";
import { formatPhone } from "../lib/format";
import { Section, Btn } from "../ui.jsx";
import { VendorView } from "./VendorPage.jsx";

const when = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

// Read a row fresh before writing, so the vendor's latest saves aren't written over.
async function fresh(key) {
  const { data } = await sb.from("pur_settings").select("value").eq("key", key).maybeSingle();
  return data?.value || {};
}

/* On the vendor's profile: make and manage their private page, and see what
   they've sent from it. */
export default function VendorPagePanel({ v }) {
  const { settings, saveSetting, reload } = useData();
  const links = vendorLinksFor(settings, v.id);
  const link = links.find((l) => l.active);
  const work = vendorWorkFor(settings, v.id);
  const url = link ? `${location.origin}/vendor.html?t=${link.token}` : "";
  const contacts = settings.deliveryContacts || [];
  // Start on the vendor's point of contact when they're in the delivery contacts list.
  const [pick, setPick] = useState(() => String(Math.max(0, contacts.findIndex((c) => (c.name || "").toLowerCase() === (v.accountOwner || "").toLowerCase()))));
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const run = async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  const contactName = (c) => [c?.name, c?.phone && formatPhone(c.phone)].filter(Boolean).join(", ");

  const make = () => run(() => saveSetting(VENDOR_PREFIX + newDriverToken(), { supplierId: v.id, active: true, createdAt: new Date().toISOString(), contact: contacts[Number(pick)] || null }));
  const turnOff = () => {
    if (!confirm(`Turn off ${v.name}'s page? The link stops working right away. What they entered stays.`)) return;
    run(async () => saveSetting(VENDOR_PREFIX + link.token, { ...(await fresh(VENDOR_PREFIX + link.token)), active: false, offAt: new Date().toISOString() }));
  };
  const clearReady = () => run(async () => saveSetting(VENDOR_WORK_PREFIX + v.id, { ...(await fresh(VENDOR_WORK_PREFIX + v.id)), ready: null }));
  const lastSent = (work.counts || [])[0];
  const yearHours = (work.hours || []).filter((h) => String(h.date || "").startsWith(String(new Date().getFullYear()))).reduce((s, h) => s + (Number(h.hours) || 0), 0);

  return (
    <Section title={<span className="flex items-center gap-2"><Store size={16} /> Vendor page</span>}
      action={link && <Btn kind="soft" onClick={() => run(reload)} disabled={busy}>Check for updates</Btn>}>
      <div className="space-y-3 text-sm">
        {work.ready && (
          <div className="rounded-lg bg-moss-light text-moss px-3 py-2 flex items-center justify-between gap-2">
            <span><b>Ready for pickup</b>, they said {when(work.ready.at)}{work.ready.note ? `: ${work.ready.note}` : ""}</span>
            <button className="text-xs underline shrink-0" onClick={clearReady} disabled={busy}>Clear</button>
          </div>
        )}
        {!link ? (
          <div className="space-y-2">
            <p className="text-xs text-faint">A private page for {v.name}: send a count with photos, see their prices, what it's worth, pickups, payments and their own numbers. Nothing about other vendors.</p>
            {contacts.length > 0 && (
              <label className="flex items-center gap-2">
                <span className="text-faint">Their contact here</span>
                <select className="field py-1.5 w-auto" value={pick} onChange={(e) => setPick(e.target.value)}>
                  {contacts.map((c, i) => <option key={i} value={String(i)}>{contactName(c)}</option>)}
                </select>
              </label>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Btn kind="primary" onClick={make} disabled={busy}><Store size={14} /> Make vendor link</Btn>
              <a className="text-xs underline text-faint" href={`#/vendors/${v.id}/page`}>See what they'll see</a>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <input readOnly className="field font-mono text-xs w-full" value={url} onFocus={(e) => e.target.select()} />
            <div className="flex flex-wrap gap-2">
              <Btn onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy link"}</Btn>
              <a href={`sms:${String(v.phone || "").replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(`Here's your page with Good News Wood Salvation. Send us counts and see your pickups and payments: ${url}`)}`}><Btn>Text it</Btn></a>
              <Btn onClick={turnOff} disabled={busy}>Turn off</Btn>
              <a href={`#/vendors/${v.id}/page`}><Btn kind="soft">Preview</Btn></a>
            </div>
            <div className="text-xs text-faint">
              Made {when(link.createdAt)}{link.contact?.name ? `, they call ${link.contact.name}` : ""}. {link.openedAt ? <>First opened {when(link.openedAt)}, last looked {when(link.lastSeenAt)}.</> : <b className="text-warn">Not opened yet.</b>}
            </div>
          </div>
        )}
        {lastSent && (
          <div>
            <div className="text-xs text-faint">Last count from their page: {when(lastSent.at)}. It's in the activity log.</div>
            {lastSent.photos?.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {lastSent.photos.map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="" className="h-14 w-14 rounded object-cover" /></a>)}
              </div>
            )}
          </div>
        )}
        {yearHours > 0 && <div className="text-xs text-faint">They've logged {yearHours} crew hours this year.</div>}
      </div>
    </Section>
  );
}

/* The office preview of the vendor's page, built from data already loaded. Nothing saves. */
export function VendorPagePreview({ id }) {
  const { vendors, pos, purchases, checks, activities, truckloads, settings } = useData();
  const v = vendors.find((x) => x.id === id);
  const data = useMemo(() => {
    if (!v) return null;
    const link = vendorLinksFor(settings, id).find((l) => l.active);
    return vendorData({ supplier: v, pv: v.pv, pos, purchases, checks, activities, truckloads, settings, work: vendorWorkFor(settings, id), contact: link?.contact || settings.deliveryContacts?.[0] });
  }, [v, id, pos, purchases, checks, activities, truckloads, settings]);
  if (!data) return <div className="p-6 text-faint">Vendor not found. <a className="underline" href="#/vendors">Back</a></div>;
  return <VendorView data={data} preview backHref={`#/vendors/${id}`} />;
}
