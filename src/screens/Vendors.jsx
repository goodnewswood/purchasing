import { useMemo, useState } from "react";
import { Search, Plus, ChevronLeft, MapPin, Phone, Mail, Trash2, Check, Loader2, Navigation } from "lucide-react";
import { useData } from "../store.jsx";
import { SIZES, MAIN_SIZES, FINISHES, TIERS, STORAGE, skuKey, sizeOf, priceFor } from "../lib/catalog";
import { geocode, zoneForAddress } from "../lib/route";
import { money, shortDate, daysSince, num, formatPhone, telHref } from "../lib/format";
import { today } from "../lib/db";
import { go } from "../lib/nav";
import { poGoods } from "../lib/po";
import { PageHeader, Section, Field, Btn, Pill, TierBadge, Empty, Modal } from "../ui.jsx";
import VendorPagePanel from "./VendorPagePanel.jsx";
import { isOut, PAY_METHODS, PAY_METHOD_NAMES } from "../lib/trucks";
import { vendorWorkFor, POINTS, STOCK_KEYS, hasCount, stockKeyFor, stockLabel, stockSize, stockFinish } from "../lib/vendorPage.js";

export default function Vendors({ id, me }) {
  return id ? <VendorDetail id={id} me={me} /> : <VendorList />;
}

function VendorList() {
  const { vendors, zones, addVendor, settings } = useData();
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("all");
  const [zone, setZone] = useState("all");
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");

  const zoneName = (zid) => zones.find((z) => z.id === zid)?.name;
  const list = vendors.filter((v) => {
    if (!showArchived && v.hidden) return false;
    if (tier !== "all" && String(v.pv.tier || "none") !== tier) return false;
    if (zone !== "all" && (v.pv.zone_id || "none") !== zone) return false;
    const hay = [v.name, v.contact, v.phone, v.code, v.pv.pickup_address].join(" ").toLowerCase();
    return !q || hay.includes(q.toLowerCase());
  })
    // Straight A to Z here so a vendor is easy to find by name; the tier filter still narrows it
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base", numeric: true }));
  const missingAddress = vendors.filter((v) => !v.hidden && v.pv.tier && v.pv.tier <= 2 && !v.pv.pickup_address);

  const create = async () => {
    if (!newName.trim()) return;
    const newId = await addVendor(newName.trim());
    setAdding(false);
    setNewName("");
    go(`vendors/${newId}`);
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Vendors" sub={`${vendors.filter((v) => !v.hidden).length} active`}>
        <Btn kind="primary" onClick={() => setAdding(true)}><Plus size={15} /> New vendor</Btn>
      </PageHeader>

      {missingAddress.length > 0 && (
        <div className="rounded-lg bg-warn-light text-warn px-4 py-3 text-sm">
          <b>Missing pickup address:</b> {missingAddress.map((v) => v.name).join(", ")}. Routing and the broker email need these.
        </div>
      )}

      <div className="card p-3 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-48">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className="field pl-9" placeholder="Search name, contact, phone, address" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="field w-auto" value={tier} onChange={(e) => setTier(e.target.value)}>
          <option value="all">All tiers</option>
          {TIERS.map((t) => <option key={t.id} value={String(t.id)}>{t.label}</option>)}
          <option value="none">No tier</option>
        </select>
        <select className="field w-auto" value={zone} onChange={(e) => setZone(e.target.value)}>
          <option value="all">All zones</option>
          {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          <option value="none">No zone</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm text-faint px-1">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Archived
        </label>
      </div>

      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper text-left">
            <tr className="text-[11px] uppercase tracking-wider text-faint font-mono">
              <th className="px-4 py-2.5">Vendor</th>
              <th className="px-2 py-2.5 hidden sm:table-cell">Zone</th>
              <th className="px-2 py-2.5 text-center">Crews</th>
              <th className="px-2 py-2.5 hidden md:table-cell">Contact</th>
              <th className="px-2 py-2.5 hidden lg:table-cell">Prices ($/bd)</th>
              <th className="px-4 py-2.5 text-right">Last contact</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-kraft">
            {list.map((v) => (
              <tr key={v.id} onClick={() => go(`vendors/${v.id}`)} className={`cursor-pointer hover:bg-paper/70 ${v.hidden ? "opacity-50" : ""}`}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{v.name}</span>
                    <TierBadge tier={v.pv.tier} />
                    {v.storage === "uncovered" && <Pill tone="warn">Wet</Pill>}
                    {v.storage === "covered" && <Pill tone="moss">Dry</Pill>}
                    {/* They tapped "ready for pickup" on their vendor page. */}
                    {vendorWorkFor(settings, v.id).ready && <Pill tone="moss">Ready for pickup</Pill>}
                  </div>
                  {!v.pv.pickup_address && <div className="text-xs text-faint mt-0.5">No pickup address</div>}
                </td>
                <td className="px-2 py-3 hidden sm:table-cell text-ink-2">{zoneName(v.pv.zone_id) || <span className="text-faint">None</span>}</td>
                {/* How many crews pull wood for them: the number on their profile,
                    or the older note from Office when no number is set yet. */}
                <td className="px-2 py-3 text-center">
                  {v.pv.crews != null && v.pv.crews !== ""
                    ? <span className="font-bold">{v.pv.crews}</span>
                    : v.crews ? <span className="text-xs text-faint">{v.crews}</span> : <span className="text-faint">-</span>}
                </td>
                <td className="px-2 py-3 hidden md:table-cell">
                  <div>{v.contact || <span className="text-faint">None</span>}</div>
                  <div className="text-xs text-faint font-mono">{formatPhone(v.phone)}</div>
                </td>
                <td className="px-2 py-3 hidden lg:table-cell">
                  <div className="flex gap-1 flex-wrap">
                    {MAIN_SIZES.filter((s) => v.pv.prices?.[`${s}:natural`]).map((s) => (
                      <Pill key={s}>{s} ${Number(v.pv.prices[`${s}:natural`]).toFixed(2)}</Pill>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-right text-xs text-faint whitespace-nowrap">
                  {v.lastActivity ? `${daysSince(v.lastActivity.at)}d ago` : "Never"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <Empty>No vendors match.</Empty>}
      </div>

      {adding && (
        <Modal title="New vendor" onClose={() => setAdding(false)}>
          <Field label="Company name"><input autoFocus className="field" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} /></Field>
          <div className="text-xs text-faint mt-2">Adds them to the shared vendor list, so Office sees them too.</div>
          <div className="flex justify-end gap-2 mt-4">
            <Btn onClick={() => setAdding(false)}>Cancel</Btn>
            <Btn kind="primary" onClick={create} disabled={!newName.trim()}>Create</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* Text fields save when you leave them, so typing never waits on the network. */
function Blur({ value, onSave, className = "field", multiline, format, ...rest }) {
  const [v, setV] = useState(value ?? "");
  const [orig, setOrig] = useState(value ?? "");
  if ((value ?? "") !== orig) { setOrig(value ?? ""); setV(value ?? ""); }
  const commit = () => {
    const out = format ? format(v) : v;
    if (out !== v) setV(out);
    if (out !== (value ?? "")) onSave(out);
  };
  const Tag = multiline ? "textarea" : "input";
  return <Tag className={className} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} {...rest} />;
}

function VendorDetail({ id, me }) {
  const { vendors, zones, pos, purchases, activities, truckloads, saveProfile, saveSupplier } = useData();
  const v = vendors.find((x) => x.id === id);
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState("");
  if (!v) return <div className="text-faint">Vendor not found. <a className="underline" href="#/vendors">Back to vendors</a></div>;
  const pv = v.pv;

  const setPv = (changes, label) => saveProfile(v.id, changes, { label });
  const setCore = (changes) => saveSupplier(v.id, changes);

  /* A new address is looked up on the map straight away, then saved in one
     go with its zone and coordinates, so there's nothing to press after.
     The address is always saved exactly as typed; the lookup only adds the
     map pin. A pin set by hand is left alone when the address is retyped
     (Ero, Nov 16: the lookup kept getting rural yards wrong), unless you
     press Find on map. */
  const pinnedByHand = pv.geocoded_address === HAND_PIN;
  const saveAddress = async (addr, { lookup = !pinnedByHand } = {}) => {
    const clean = (addr || "").trim();
    const zone_id = zoneForAddress(clean, zones) || pv.zone_id || null;
    if (!clean) { await setPv({ pickup_address: null, lat: null, lng: null, geocoded_address: null }); return; }
    if (!lookup) { await setPv({ pickup_address: clean, zone_id }, "address"); return; }
    setLocating(true); setLocMsg("");
    let hit = null;
    try { hit = await geocode(clean); } catch (e) { setLocMsg(e.message); }
    if (!hit) setLocMsg((m) => m || "Couldn't find that address on the map. Check the street and city, then press Find on map.");
    await setPv({ pickup_address: clean, zone_id, lat: hit?.lat ?? null, lng: hit?.lng ?? null, geocoded_address: hit?.display ?? null }, "address");
    setLocating(false);
  };

  const theirPOs = pos.filter((p) => p.supplierId === v.id && !p.archived);
  const theirPurchases = purchases.filter((p) => p.supplier_id === v.id);
  const acts = activities.filter((a) => a.supplier_id === v.id);
  // Sheet rows plus POs, skipping sheet rows that were later entered as a PO.
  const sheetOnly = theirPurchases.filter((p) => !theirPOs.some((po) => p.cost != null && Math.abs(poGoods(po) - Number(p.cost)) < 1));
  const boughtBoards = sheetOnly.reduce((s, p) => s + (Number(p.boards) || 0), 0)
    + theirPOs.reduce((s, p) => s + (p.lines || []).reduce((x, l) => x + (Number(l.boardCount) || 0) * (Number(l.copies) || 1), 0), 0);
  const spent = sheetOnly.reduce((s, p) => s + (Number(p.total) || 0), 0) + theirPOs.reduce((s, p) => s + poGoods(p) + (Number(p.shippingCost) || 0), 0);

  return (
    <div className="space-y-5">
      <a href="#/vendors" className="inline-flex items-center gap-1 text-sm text-faint hover:text-ink"><ChevronLeft size={15} /> All vendors</a>

      <div className="rounded-xl bg-ink text-white p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <Blur value={v.name} onSave={(name) => setCore({ name })} className="bg-transparent text-2xl sm:text-3xl font-extrabold tracking-tight w-full outline-none border-b border-transparent focus:border-white/30" />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-sm text-kraft-dark">
              {v.contact && <span>{v.contact}{v.contactRole ? `, ${v.contactRole}` : ""}</span>}
              {v.phone && <a href={telHref(v.phone)} className="flex items-center gap-1 hover:text-white"><Phone size={13} /> {formatPhone(v.phone)}</a>}
              {v.email && <a href={`mailto:${v.email}`} className="flex items-center gap-1 hover:text-white"><Mail size={13} /> {v.email}</a>}
            </div>
          </div>
          <div className="flex flex-col sm:items-end gap-2">
          <div className="flex flex-wrap sm:justify-end gap-1.5">
            {TIERS.map((t) => (
              <button key={t.id} onClick={() => setPv({ tier: pv.tier === t.id ? null : t.id })} title={t.blurb}
                className={`rounded-md px-3 py-1.5 text-sm font-bold border transition ${pv.tier === t.id ? "bg-redwood border-redwood text-white" : "border-white/20 text-kraft-dark hover:text-white"}`}>
                {t.label}
              </button>
            ))}
          </div>
          {/* Covered or not: tap again to clear. Feeds the wet setting on truckloads. */}
          <div className="flex flex-wrap sm:justify-end gap-1.5">
            {STORAGE.map((s) => (
              <button key={s.id} onClick={() => setCore({ storage: v.storage === s.id ? "" : s.id })}
                className={`rounded-md px-3 py-1.5 text-sm font-bold border transition ${v.storage === s.id ? (s.id === "uncovered" ? "bg-warn border-warn text-white" : "bg-moss border-moss text-white") : "border-white/20 text-kraft-dark hover:text-white"}`}>
                {s.label}
              </button>
            ))}
          </div>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3 mt-5 text-sm">
          <div><div className="text-[11px] font-mono text-kraft-dark">BOARDS BOUGHT</div><div className="text-lg font-bold">{num(boughtBoards)}</div></div>
          <div><div className="text-[11px] font-mono text-kraft-dark">SPENT</div><div className="text-lg font-bold">{money(spent)}</div></div>
          <div><div className="text-[11px] font-mono text-kraft-dark">OPEN POS</div><div className="text-lg font-bold">{theirPOs.filter((p) => p.status === "ordered").length}</div></div>
        </div>
      </div>

      <Inventory vendor={v} acts={acts} truckloads={truckloads} me={me} />

      <div className="grid lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3 space-y-5">
          <ActivityLog vendor={v} acts={acts} me={me} />
          <PriceGrid vendor={v} onSave={(prices) => setPv({ prices })} />
        </div>

        <div className="lg:col-span-2 space-y-5">
          <VendorPagePanel v={v} />
          {/* Open POs up top so you see what's already coming from this vendor. */}
          {theirPOs.some((p) => p.status === "ordered") && (
            <Section title="Open POs">
              <div className="divide-y divide-kraft text-sm">
                {theirPOs.filter((p) => p.status === "ordered").map((p) => (
                  <a key={p.id} href={`#/po/${p.id}`} className="block py-2 hover:bg-paper -mx-2 px-2 rounded">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-redwood underline underline-offset-2">{p.number}</span>
                      <Pill tone={p.pickupDate ? "gold" : "warn"}>{p.pickupDate ? `Pickup ${shortDate(p.pickupDate)}` : "Ordered"}</Pill>
                      <span className="font-semibold">{money(poGoods(p))}</span>
                    </div>
                    <div className="text-xs text-faint mt-0.5">{(p.lines || []).map((l) => `${l.copies} × ${skuKey(l.sizeLabel).replace(/RAW$/i, "")}`).join(", ")}</div>
                  </a>
                ))}
              </div>
            </Section>
          )}

          <Section title="Pickup">
            <div className="space-y-3">
              <AddressField value={pv.pickup_address} onSave={saveAddress} onFind={(a) => saveAddress(a, { lookup: true })} locating={locating} located={pv.lat != null} />
              {locMsg && <div className="text-xs text-warn">{locMsg}</div>}
              {pv.geocoded_address && !pinnedByHand && <div className="text-xs text-faint">Map found: {pv.geocoded_address}</div>}
              <HandPin pv={pv} onSave={(lat, lng) => { setLocMsg(""); return setPv(lat == null ? { lat: null, lng: null, geocoded_address: null } : { lat, lng, geocoded_address: HAND_PIN }, "map pin"); }} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="Zone">
                  <select className="field" value={pv.zone_id || ""} onChange={(e) => setPv({ zone_id: e.target.value || null })}>
                    <option value="">No zone</option>
                    {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                  </select>
                </Field>
                <Field label="Crews"><Blur type="number" value={pv.crews ?? ""} onSave={(x) => setPv({ crews: x === "" ? null : Number(x) })} /></Field>
              </div>
              <Field label="Pickup hours"><Blur value={pv.hours} onSave={(hours) => setPv({ hours })} placeholder="e.g. M-F 7am to 3pm" /></Field>
              <Field label="Dock and loading notes"><Blur multiline rows={2} value={pv.dock_notes} onSave={(dock_notes) => setPv({ dock_notes })} placeholder="Forklift on site? Gate code? Where the units sit" /></Field>
            </div>
          </Section>

          <Section title="Contacts">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Main contact"><Blur value={v.contact} onSave={(contact) => setCore({ contact })} /></Field>
                <Field label="Role"><Blur value={v.contactRole} onSave={(contactRole) => setCore({ contactRole })} placeholder="Owner, ops manager…" /></Field>
              </div>
              <Field label="Phone"><Blur value={formatPhone(v.phone)} format={formatPhone} onSave={(phone) => setCore({ phone })} placeholder="(408) 555-1234" /></Field>
              <Field label="Email"><Blur value={v.email} onSave={(email) => setCore({ email })} /></Field>
              {/* Who on our side looks after this vendor. Same field Office shows as "Account owner". */}
              <Field label="Our point of contact">
                <select className="field" value={v.accountOwner || ""} onChange={(e) => setCore({ accountOwner: e.target.value })}>
                  <option value="">Not set</option>
                  {[...POINTS, ...(v.accountOwner && !POINTS.includes(v.accountOwner) ? [v.accountOwner] : [])].map((n) => <option key={n}>{n}</option>)}
                </select>
              </Field>
              <Contacts list={pv.contacts || []} onSave={(contacts) => setPv({ contacts })} />
            </div>
          </Section>

          <Section title="Paying them">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Pay method">
                  <select className="field" value={v.payMethod || ""} onChange={(e) => setCore({ payMethod: e.target.value })}>
                    <option value="">Not set</option>
                    {[...PAY_METHOD_NAMES, ...(v.payMethod && !PAY_METHODS[v.payMethod] ? [v.payMethod] : [])].map((m) => <option key={m}>{m}</option>)}
                  </select>
                </Field>
                <Field label="1099 on file">
                  <select className="field" value={v.has1099 ? "yes" : "no"} onChange={(e) => setCore({ has1099: e.target.value === "yes" })}>
                    <option value="no">No</option><option value="yes">Yes</option>
                  </select>
                </Field>
              </div>
              {/* What paying them takes, by method. Details live on the shared
                  vendor record so the truck's pay step can show them. */}
              {PAY_METHODS[v.payMethod] && <div className="text-xs text-faint">{PAY_METHODS[v.payMethod].how}</div>}
              {PAY_METHODS[v.payMethod]?.details && (
                <Field label={PAY_METHODS[v.payMethod].details}><Blur value={v.payDetails} onSave={(payDetails) => setCore({ payDetails })} /></Field>
              )}
              <Field label="Make checks payable to"><Blur value={pv.check_payee} onSave={(check_payee) => setPv({ check_payee })} placeholder={v.name} /></Field>
              <Field label="Mailing address for checks"><Blur multiline rows={2} value={pv.mailing_address} onSave={(mailing_address) => setPv({ mailing_address })} placeholder="If different from pickup" /></Field>
            </div>
          </Section>

          <Section title="Purchases">
            {theirPOs.length + sheetOnly.length === 0 ? <Empty>Nothing bought yet.</Empty> : (
              <div className="divide-y divide-kraft text-sm">
                {theirPOs.slice(0, 12).map((p) => (
                  <a key={p.id} href={`#/po/${p.id}`} className="flex items-center justify-between py-2 hover:bg-paper -mx-2 px-2 rounded">
                    <span className="font-mono text-xs text-redwood underline underline-offset-2">{p.number}</span>
                    <span className="text-faint text-xs">{shortDate(p.date)}</span>
                    <Pill tone={p.status === "ordered" ? "warn" : "moss"}>{p.status === "ordered" ? "Ordered" : "Received"}</Pill>
                    <span className="font-semibold">{money(poGoods(p))}</span>
                  </a>
                ))}
                {sheetOnly.map((p) => (
                  <div key={p.id} className="flex items-center justify-between py-2">
                    <span className="text-xs text-faint">{p.date ? shortDate(p.date) : "No date"}</span>
                    <span className="text-xs">{p.boards ? `${num(p.boards)} bd` : ""}</span>
                    <span className="font-semibold">{money(p.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <div className="flex gap-2">
            <Btn onClick={() => setCore({ hidden: !v.hidden })}>{v.hidden ? "Restore vendor" : "Archive vendor"}</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

// Marks a map pin someone set by hand, so retyping the address keeps it.
const HAND_PIN = "Pinned by hand";

/* Coordinates out of whatever gets pasted: a Google Maps link (the @lat,lng
   in the address bar, or the !3d..!4d.. form), a ?q=lat,lng link, or just
   "38.98, -121.04" copied from a right-click on the map. */
function parseLatLng(text) {
  const t = String(text || "").trim();
  // The !3d form is the place itself; @ is just where the map was centered.
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /[?&](?:q|ll|query)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/];
  for (const re of pats) {
    const m = t.match(re);
    if (m) {
      const lat = Number(m[1]), lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

/* Put the map pin exactly where the yard is when the address lookup can't
   find it or lands in the wrong spot. Paste a Google Maps link or the
   numbers from right-clicking the spot in Google Maps. */
function HandPin({ pv, onSave }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const hit = parseLatLng(text);
  const pinned = pv.geocoded_address === HAND_PIN;
  return (
    <div className="text-xs">
      {pinned && (
        <div className="flex items-center gap-2 text-moss">
          <MapPin size={11} /> Pinned by hand at {Number(pv.lat).toFixed(5)}, {Number(pv.lng).toFixed(5)}
          <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${pv.lat},${pv.lng}`}>check it</a>
          <button className="underline text-faint" onClick={() => onSave(null, null)}>clear pin</button>
        </div>
      )}
      {!open ? (
        <button className="underline text-faint" onClick={() => setOpen(true)}>{pinned ? "Move the pin" : "Map spot wrong or missing? Pin it by hand"}</button>
      ) : (
        <div className="space-y-1.5 mt-1">
          <input className="field text-sm py-1.5" autoFocus value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Paste a Google Maps link, or 38.98, -121.04" />
          <div className="flex items-center gap-2">
            <Btn kind="soft" className="py-1 text-xs" disabled={!hit} onClick={async () => { await onSave(hit.lat, hit.lng); setOpen(false); setText(""); }}>
              <MapPin size={12} /> Save pin
            </Btn>
            <button className="underline text-faint" onClick={() => { setOpen(false); setText(""); }}>cancel</button>
            {text && !hit && <span className="text-warn">Can't find coordinates in that. In Google Maps, right-click the yard and click the numbers to copy them.</span>}
            {hit && <span className="text-faint">{hit.lat.toFixed(5)}, {hit.lng.toFixed(5)}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

/* The address box keeps what you type until you leave it or press the
   button. The button doesn't steal focus first, so it never races the save. */
function AddressField({ value, onSave, onFind, locating, located }) {
  const [v, setV] = useState(value ?? "");
  const [orig, setOrig] = useState(value ?? "");
  if ((value ?? "") !== orig) { setOrig(value ?? ""); setV(value ?? ""); }
  const changed = v.trim() !== (value ?? "");
  return (
    <div className="space-y-2">
      <Field label="Pickup address">
        <input className="field" value={v} placeholder="Street, city, zip" onChange={(e) => setV(e.target.value)}
          onBlur={() => { if (changed) onSave(v); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
      </Field>
      <div className="flex items-center gap-2 text-xs">
        {locating
          ? <Pill><Loader2 size={11} className="animate-spin" /> Finding on map…</Pill>
          : located && !changed
            ? <Pill tone="moss"><MapPin size={11} /> On the map</Pill>
            : <Pill tone="warn"><MapPin size={11} /> Not on the map</Pill>}
        <Btn kind="soft" className="py-1 text-xs" disabled={!v.trim() || locating}
          onMouseDown={(e) => e.preventDefault()} onClick={() => (onFind || onSave)(v)}>
          <Navigation size={12} /> {located && !changed ? "Find again" : "Find on map"}
        </Btn>
      </div>
    </div>
  );
}

function Contacts({ list, onSave }) {
  const [draft, setDraft] = useState({ name: "", role: "", phone: "" });
  const add = () => {
    if (!draft.name.trim()) return;
    onSave([...list, { ...draft, phone: formatPhone(draft.phone) }]);
    setDraft({ name: "", role: "", phone: "" });
  };
  return (
    <div>
      <span className="label">Other people</span>
      {list.map((c, i) => (
        <div key={i} className="flex items-center gap-2 text-sm py-1">
          <span className="font-semibold">{c.name}</span>
          {c.role && <span className="text-faint">{c.role}</span>}
          {c.phone && <a className="font-mono text-xs ml-auto" href={telHref(c.phone)}>{formatPhone(c.phone)}</a>}
          <button onClick={() => onSave(list.filter((_, j) => j !== i))} className="text-faint hover:text-redwood"><Trash2 size={13} /></button>
        </div>
      ))}
      <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-1.5 mt-1">
        <input className="field text-sm py-1.5" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <input className="field text-sm py-1.5" placeholder="Role" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })} />
        <input className="field text-sm py-1.5" placeholder="Phone" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} onBlur={() => setDraft((d) => ({ ...d, phone: formatPhone(d.phone) }))} />
        <Btn kind="soft" className="px-2" onClick={add}><Plus size={14} /></Btn>
      </div>
    </div>
  );
}

function PriceGrid({ vendor, onSave }) {
  const prices = vendor.pv.prices || {};
  const set = (key, val) => {
    const next = { ...prices };
    if (val === "" || Number(val) === 0) delete next[key];
    else next[key] = Number(val);
    onSave(next);
  };
  return (
    <Section title="Prices per board">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-faint font-mono text-left">
              <th className="py-1.5 pr-2">Size</th>
              {FINISHES.map((f) => <th key={f.id} className="py-1.5 px-1">{f.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {SIZES.map((s) => (
              <tr key={s.code} className="border-t border-kraft">
                <td className="py-1.5 pr-2 whitespace-nowrap"><b>{s.code}</b> <span className="text-xs text-faint">{s.code === "DF" ? "per bf" : s.label}</span></td>
                {FINISHES.map((f) => (
                  <td key={f.id} className="py-1 px-1">
                    <Blur type="number" step="0.01" className="field py-1.5 text-sm font-mono" value={prices[`${s.code}:${f.id}`] ?? ""} onSave={(x) => set(`${s.code}:${f.id}`, x)} placeholder="" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-xs text-faint mt-2">Truckloads fill prices in from here. You can still change a price on the truck.</div>
    </Section>
  );
}

/* What the vendor has right now, up top. It's their newest count: one
   they logged or sent, or what was left after a truck took units (see
   takeOffAtPickup in Truckloads). Update count is for when we hear a new
   number, or buy from them some other way. */
function Inventory({ vendor, acts, truckloads, me }) {
  const { logActivity } = useData();
  const last = acts.filter(hasCount).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
  const stock = last?.stock || {};
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const unitValue = (k) => priceFor(vendor.pv, stockSize(k), stockFinish(k)) * sizeOf(stockSize(k)).boardsPerUnit;
  const lines = STOCK_KEYS.filter((k) => Number(stock[k]) > 0);
  const value = lines.reduce((s, k) => s + Number(stock[k]) * unitValue(k), 0);
  // Trucks booked to pick up here that haven't taken their units yet.
  const coming = (truckloads || [])
    .filter((t) => !isOut(t.status))
    .map((t) => ({ t, picks: (t.picks || []).filter((p) => p.supplierId === vendor.id && Number(p.units) > 0 && !p.takenAt) }))
    .filter((x) => x.picks.length);
  const how = !last ? "" : last.kind === "pickup" ? "after a truck picked up" : last.kind === "count" ? "updated by hand" : `from a ${last.kind}`;

  // The editor shows the usual sizes plus anything they have now.
  const editKeys = [...new Set(["165", "166", "185", "186", "185P", "186P", ...lines])].sort((a, b) => STOCK_KEYS.indexOf(a) - STOCK_KEYS.indexOf(b));
  const open = () => setEdit(Object.fromEntries(editKeys.map((k) => [k, stock[k] != null ? String(stock[k]) : ""])));
  const save = async () => {
    setSaving(true);
    try {
      // A full count: blanks are zero, so sold-out sizes drop off.
      const next = Object.fromEntries(Object.entries(edit).map(([k, n]) => [k, Math.max(0, Number(n) || 0)]));
      const text = (st) => Object.entries(st || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${n} × ${stockLabel(k)}`).join(", ") || "none";
      await logActivity({
        supplier_id: vendor.id, kind: "count", by: me || null,
        summary: `Count updated. Was ${text(stock)}, now ${text(next)}.`,
        stock: next,
      });
      setEdit(null);
    } finally { setSaving(false); }
  };

  return (
    <Section
      title="Current inventory"
      action={!edit && <Btn kind="soft" onClick={open}>Update count</Btn>}
    >
      {edit ? (
        <div className="space-y-3">
          <div className="text-sm text-faint">Units they have now. Leave a size blank if they have none.</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {Object.keys(edit).map((k) => (
              <label key={k} className="block">
                <span className="text-[11px] font-mono text-faint"><b className="text-ink">{k}</b> {stockLabel(k)}</span>
                <input type="number" min="0" step="any" inputMode="decimal" className="field py-1.5" aria-label={`Units of ${k}`}
                  value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
              </label>
            ))}
          </div>
          {/* Any other size, natural or painted (Leo, Dec 16: 165P and the rest). */}
          {STOCK_KEYS.some((k) => !(k in edit)) && (
            <select className="field py-1.5 w-auto text-sm" value="" aria-label="Add a size"
              onChange={(e) => e.target.value && setEdit({ ...edit, [e.target.value]: "" })}>
              <option value="">+ Add a size…</option>
              {STOCK_KEYS.filter((k) => !(k in edit)).map((k) => <option key={k} value={k}>{k} · {stockLabel(k)}</option>)}
            </select>
          )}
          <div className="flex justify-end gap-2">
            <Btn onClick={() => setEdit(null)} disabled={saving}>Cancel</Btn>
            <Btn kind="primary" onClick={save} disabled={saving}>{saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save count</Btn>
          </div>
        </div>
      ) : !last ? (
        <Empty>No count yet. Press Update count when they tell you what they have.</Empty>
      ) : (
        <div>
          {lines.length ? (
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {lines.map((k) => (
                <div key={k}>
                  <div className="text-2xl font-extrabold leading-tight">{num(stock[k])}</div>
                  <div className="text-xs text-faint">{stockLabel(k)} unit{Number(stock[k]) === 1 ? "" : "s"}</div>
                </div>
              ))}
              {value > 0 && (
                <div className="sm:ml-auto sm:text-right">
                  <div className="text-2xl font-extrabold leading-tight">{money(value)}</div>
                  <div className="text-xs text-faint">at their prices</div>
                </div>
              )}
            </div>
          ) : <div className="text-lg font-bold">Nothing on hand</div>}
          <div className="text-xs text-faint mt-2">As of {shortDate(last.at.slice(0, 10))}, {how}{last.by ? ` (${last.by})` : ""}.</div>
          {coming.map(({ t, picks }) => (
            <div key={t.id} className="text-xs mt-1">
              <a href={`#/truckloads/${t.id}`} className="font-mono text-redwood underline underline-offset-2">{t.number}</a>
              {" "}will take {picks.map((p) => `${p.units} × ${p.size === "DF" ? "Douglas fir" : stockLabel(stockKeyFor(p))}`).join(", ")}{t.date ? ` on ${shortDate(t.date)}` : ""}. They come off when it's marked Picked up.
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

const KINDS = [{ id: "call", label: "Call" }, { id: "text", label: "Text" }, { id: "visit", label: "Visit" }, { id: "email", label: "Email" }, { id: "note", label: "Note" }];

function ActivityLog({ vendor, acts, me }) {
  const { logActivity, updateActivity, deleteActivity } = useData();
  const blank = () => ({ kind: "call", summary: "", stock: {}, restock_date: "", follow_up: "" });
  const [f, setF] = useState(blank);
  const [saving, setSaving] = useState(false);
  const hasStock = Object.values(f.stock).some((x) => Number(x) > 0);
  const canSave = f.summary.trim() || hasStock || f.restock_date || f.follow_up;

  const save = async () => {
    setSaving(true);
    const stock = Object.fromEntries(Object.entries(f.stock).filter(([, n]) => Number(n) > 0).map(([k, n]) => [k, Number(n)]));
    await logActivity({
      supplier_id: vendor.id, kind: f.kind, by: me || null, summary: f.summary.trim() || null,
      stock: Object.keys(stock).length ? stock : null,
      restock_date: f.restock_date || null, follow_up: f.follow_up || null,
    });
    setF(blank());
    setSaving(false);
  };

  // The usual sizes, plus any other size or painted version added from the dropdown.
  const stockKeys = [...new Set(["165", "166", "185", "186", "185P", "186P", ...Object.keys(f.stock)])];

  return (
    <Section title="Activity">
      <div className="rounded-lg bg-paper p-3 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {KINDS.map((k) => (
            <button key={k.id} onClick={() => setF({ ...f, kind: k.id })}
              className={`rounded-full px-3 py-1 text-xs font-semibold border ${f.kind === k.id ? "bg-ink text-white border-ink" : "bg-white border-kraft-dark"}`}>{k.label}</button>
          ))}
          {!me && <span className="text-xs text-warn ml-auto self-center">Pick your name in the menu so entries show who logged them</span>}
        </div>
        <textarea className="field" rows={2} placeholder="What did they say?" value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} />
        <div>
          <span className="label">Units they have now</span>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {stockKeys.map((k) => (
              <label key={k} className="block">
                <span className="text-[11px] font-mono text-faint" title={stockLabel(k)}>{k}</span>
                <input type="number" min="0" className="field py-1.5 text-sm" aria-label={`Units of ${k}`} value={f.stock[k] ?? ""} onChange={(e) => setF({ ...f, stock: { ...f.stock, [k]: e.target.value } })} />
              </label>
            ))}
          </div>
          {STOCK_KEYS.some((k) => !stockKeys.includes(k)) && (
            <select className="field py-1.5 w-auto text-sm mt-1.5" value="" aria-label="Add a size"
              onChange={(e) => e.target.value && setF({ ...f, stock: { ...f.stock, [e.target.value]: "" } })}>
              <option value="">+ Add a size…</option>
              {STOCK_KEYS.filter((k) => !stockKeys.includes(k)).map((k) => <option key={k} value={k}>{k} · {stockLabel(k)}</option>)}
            </select>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Expect more by"><input type="date" className="field" value={f.restock_date} onChange={(e) => setF({ ...f, restock_date: e.target.value })} /></Field>
          <Field label="Follow up on"><input type="date" className="field" min={today()} value={f.follow_up} onChange={(e) => setF({ ...f, follow_up: e.target.value })} /></Field>
        </div>
        <div className="flex justify-end">
          <Btn kind="primary" onClick={save} disabled={!canSave || saving}>{saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Log it</Btn>
        </div>
      </div>

      <div className="mt-4 space-y-0 divide-y divide-kraft">
        {acts.length === 0 && <Empty>No activity yet. Log the first call above.</Empty>}
        {acts.map((a) => (
          <div key={a.id} className="py-3 group">
            <div className="flex items-center gap-2 text-xs text-faint">
              <Pill>{KINDS.find((k) => k.id === a.kind)?.label || { pickup: "Pickup", count: "Count" }[a.kind] || a.kind}</Pill>
              <span>{new Date(a.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
              {a.by && <span>· {a.by}</span>}
              <button onClick={() => { if (confirm("Delete this entry?")) deleteActivity(a.id); }} className="ml-auto opacity-0 group-hover:opacity-100 hover:text-redwood"><Trash2 size={13} /></button>
            </div>
            {a.summary && <div className="mt-1.5 text-sm whitespace-pre-wrap">{a.summary}</div>}
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {a.stock && Object.entries(a.stock).map(([k, n]) => <Pill key={k} tone="moss">{n} × {k}</Pill>)}
              {a.restock_date && <Pill tone="gold">More by {shortDate(a.restock_date)}</Pill>}
              {a.follow_up && (
                <button onClick={() => updateActivity(a.id, { follow_up_done: !a.follow_up_done })}>
                  <Pill tone={a.follow_up_done ? "plain" : "warn"}>{a.follow_up_done ? <><Check size={11} /> Followed up</> : `Follow up ${shortDate(a.follow_up)}`}</Pill>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Section>
  );
}
