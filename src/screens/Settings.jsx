import { useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { useData } from "../store.jsx";
import { brokerList } from "../lib/brokers";
import { POINTS } from "../lib/vendorPage";
import { PageHeader, Section, Field, Btn } from "../ui.jsx";
import { LoginsPanel } from "../LoginGate.jsx";
import { sb } from "../lib/db.js";

function SettingForm({ title, keyName, fields, help }) {
  const { settings, saveSetting } = useData();
  const [v, setV] = useState(settings[keyName] || {});
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const out = { ...v };
    fields.forEach((f) => { if (f.type === "number" && out[f.key] !== "" && out[f.key] != null) out[f.key] = Number(out[f.key]); });
    await saveSetting(keyName, out);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <Section title={title} action={<Btn kind="primary" onClick={save}>{saved ? <><Check size={14} /> Saved</> : "Save"}</Btn>}>
      {help && <p className="text-xs text-faint mb-3">{help}</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        {fields.map((f) => (
          <Field key={f.key} label={f.label} className={f.wide ? "sm:col-span-2" : ""}>
            {f.type === "textarea"
              ? <textarea rows={5} className="field" value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} placeholder={f.placeholder} />
              : <input type={f.type || "text"} step={f.step} className="field" value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} placeholder={f.placeholder} />}
          </Field>
        ))}
      </div>
    </Section>
  );
}

function Zones() {
  const { zones, saveZone, vendors } = useData();
  const [drafts, setDrafts] = useState({});
  const [newName, setNewName] = useState("");
  const count = (id) => vendors.filter((v) => !v.hidden && v.pv.zone_id === id).length;
  return (
    <Section title="Zones" action={null}>
      <p className="text-xs text-faint mb-3">A vendor lands in a zone when its pickup address names one of these cities. Truck costs are tracked by zone.</p>
      <div className="space-y-3">
        {zones.map((z) => {
          const d = drafts[z.id] ?? (z.cities || []).join(", ");
          const changed = d !== (z.cities || []).join(", ");
          return (
            <div key={z.id} className="rounded-lg border border-kraft p-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold">{z.name}</span>
                <span className="text-xs text-faint">{count(z.id)} vendor{count(z.id) === 1 ? "" : "s"}</span>
              </div>
              <div className="flex gap-2">
                <input className="field text-sm" value={d} onChange={(e) => setDrafts({ ...drafts, [z.id]: e.target.value })} />
                {changed && <Btn kind="primary" onClick={async () => {
                  await saveZone({ ...z, cities: d.split(",").map((c) => c.trim()).filter(Boolean) });
                  setDrafts((x) => { const n = { ...x }; delete n[z.id]; return n; });
                }}>Save</Btn>}
              </div>
            </div>
          );
        })}
        <div className="flex gap-2">
          <input className="field" placeholder="New zone name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Btn disabled={!newName.trim()} onClick={async () => {
            const id = newName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
            await saveZone({ id, name: newName.trim(), cities: [], sort: zones.length + 1 });
            setNewName("");
          }}>Add zone</Btn>
        </div>
      </div>
    </Section>
  );
}

/* Who a driver calls about the delivery. Picked per truck when the driver link is made. */
function DeliveryContacts() {
  const { settings, saveSetting } = useData();
  const [list, setList] = useState(() => (settings.deliveryContacts || []).map((c) => ({ ...c })));
  const [saved, setSaved] = useState(false);
  const edit = (i, k, val) => setList((cur) => cur.map((c, j) => (j === i ? { ...c, [k]: val } : c)));
  const save = async () => {
    const clean = list.map((c) => ({ name: (c.name || "").trim(), phone: (c.phone || "").trim() })).filter((c) => c.name);
    await saveSetting("deliveryContacts", clean);
    setList(clean);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <Section title="Delivery contacts" action={<Btn kind="primary" onClick={save}>{saved ? <><Check size={14} /> Saved</> : "Save"}</Btn>}>
      <p className="text-xs text-faint mb-3">Who drivers call about the delivery. You pick one when you make a truck's driver link; the first is picked by default.</p>
      <div className="space-y-2">
        {list.map((c, i) => (
          <div key={i} className="flex gap-2 items-end">
            <Field label="Name" className="flex-1"><input className="field" value={c.name ?? ""} onChange={(e) => edit(i, "name", e.target.value)} /></Field>
            <Field label="Phone" className="flex-1"><input className="field" type="tel" value={c.phone ?? ""} onChange={(e) => edit(i, "phone", e.target.value)} /></Field>
            <button aria-label="Remove" onClick={() => setList((cur) => cur.filter((_, j) => j !== i))} className="pb-2.5 text-faint hover:text-redwood"><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
      <Btn className="mt-3" onClick={() => setList((cur) => [...cur, { name: "", phone: "" }])}><Plus size={14} /> Add contact</Btn>
    </Section>
  );
}

/* The phone vendors see on their page for each point of contact. Kept here,
   not in the code, because the code is public. */
function PointPhones() {
  const { settings, saveSetting } = useData();
  const [v, setV] = useState(() => ({ ...(settings.pointPhones || {}) }));
  const [saved, setSaved] = useState(false);
  const save = async () => {
    await saveSetting("pointPhones", Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x || "").trim()]).filter(([, x]) => x)));
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <Section title="Points of contact" action={<Btn kind="primary" onClick={save}>{saved ? <><Check size={14} /> Saved</> : "Save"}</Btn>}>
      <p className="text-xs text-faint mb-3">Each vendor's profile picks one of these as our point of contact. Their vendor page says "Questions? Call" that person at this number. Two people can share a number.</p>
      <div className="grid sm:grid-cols-3 gap-3">
        {POINTS.map((n) => (
          <Field key={n} label={`${n}'s phone`}><input className="field" type="tel" value={v[n] ?? ""} onChange={(e) => setV({ ...v, [n]: e.target.value })} /></Field>
        ))}
      </div>
    </Section>
  );
}

const BROKER_FIELDS = [{ key: "name", label: "Name" }, { key: "company", label: "Company" }, { key: "email", label: "Email" }, { key: "phone", label: "Phone" }];

function Brokers() {
  const { settings, saveSetting } = useData();
  const [list, setList] = useState(() => brokerList(settings).map((b) => ({ ...b })));
  const [saved, setSaved] = useState(false);
  const edit = (i, k, val) => setList((cur) => cur.map((b, j) => (j === i ? { ...b, [k]: val } : b)));
  const save = async () => {
    const clean = list.map((b) => ({ ...b, name: (b.name || "").trim(), email: (b.email || "").trim() })).filter((b) => b.name || b.email);
    await saveSetting("brokers", clean);
    // The first broker also stays in the old single setting, so anything still reading it keeps working.
    await saveSetting("broker", clean[0] || {});
    setList(clean);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  return (
    <Section title="Freight brokers" action={<Btn kind="primary" onClick={save}>{saved ? <><Check size={14} /> Saved</> : "Save"}</Btn>}>
      <p className="text-xs text-faint mb-3">Who a truckload booking email can go to. You pick one each time you email; the first one is picked by default.</p>
      <div className="space-y-3">
        {list.map((b, i) => (
          <div key={i} className="rounded-lg border border-kraft p-3">
            <div className="grid sm:grid-cols-4 gap-3">
              {BROKER_FIELDS.map((f) => (
                <Field key={f.key} label={f.label}>
                  <input className="field" value={b[f.key] ?? ""} onChange={(e) => edit(i, f.key, e.target.value)} />
                </Field>
              ))}
            </div>
            <div className="flex justify-end mt-2">
              <button onClick={() => setList((cur) => cur.filter((_, j) => j !== i))} className="text-xs text-faint hover:text-redwood inline-flex items-center gap-1"><Trash2 size={13} /> Remove</button>
            </div>
          </div>
        ))}
      </div>
      <Btn className="mt-3" onClick={() => setList((cur) => [...cur, { name: "", company: "", email: "", phone: "" }])}><Plus size={14} /> Add broker</Btn>
    </Section>
  );
}

export default function Settings() {
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" />
      {/* Who's logged in, PINs, log out (Ero, Dec 25). */}
      <Section title="Login"><LoginsPanel sb={sb} /></Section>
      <Brokers />
      <DeliveryContacts />
      <PointPhones />
      <SettingForm title="Truck" keyName="truck" help="Nominal limits for a 53 ft trailer. Wet factor multiplies the weight of any line marked wet, so 1.3 means 30% heavier."
        fields={[
          { key: "maxLbs", label: "Max weight (lbs)", type: "number" }, { key: "spots", label: "Unit spots", type: "number" },
          { key: "courses", label: "Courses", type: "number" }, { key: "perCourse", label: "Units per course", type: "number" },
          { key: "lbsPerBf", label: "Lbs per board foot", type: "number", step: "0.05" }, { key: "wetFactor", label: "Wet factor", type: "number", step: "0.05" },
        ]} />
      <SettingForm title="Our truck (the Allison + red trailer)" keyName="allison" help="For loads we haul ourselves: 12 units on the Allison, 6 on the red trailer. Max weight is checked once it's set. Wear per mile adds to the trip cost on top of fuel; leave it blank to count fuel and costs only."
        fields={[{ key: "maxLbs", label: "Max weight (lbs)", type: "number" }, { key: "perMile", label: "Wear per mile ($)", type: "number", step: "0.01" }]} />
      <SettingForm title="Shop (delivery)" keyName="shop" help="Where every truck delivers. The contact and phone print on bills of lading. Latitude and longitude place the shop for routing."
        fields={[{ key: "address", label: "Address", wide: true }, { key: "contact", label: "Receiving contact" }, { key: "phone", label: "Receiving phone" }, { key: "hours", label: "Receiving hours", placeholder: "Mon to Fri, 8:00 am to 4:30 pm" }, { key: "lat", label: "Latitude", type: "number", step: "0.0001" }, { key: "lng", label: "Longitude", type: "number", step: "0.0001" },
          { key: "directions", label: "Directions for drivers, one step per line", type: "textarea", wide: true, placeholder: "Turn off the highway at the second gravel road, not the first\nGo through the green gate and keep left\nUnload by the big barn" }]} />
      <SettingForm title="Checks" keyName="checks" help="Offsets nudge everything printed on the check, in inches. Positive moves right and down. Print the test page from the Checks screen to dial it in."
        fields={[{ key: "nextNumber", label: "Next check number", type: "number" }, { key: "offsetX", label: "Offset right (in)", type: "number", step: "0.01" }, { key: "offsetY", label: "Offset down (in)", type: "number", step: "0.01" }]} />
      <SettingForm title="Vendor page" keyName="vendorGuide" help="Shown on every vendor's private page. One point per line. Boards per unit for each size are listed automatically."
        fields={[{ key: "buy", label: "What we buy", type: "textarea", wide: true, placeholder: "Redwood fence boards, 1x6 and 1x8, 5 and 6 ft\nNo rot, no nails left in\nPainted is fine, kept separate" },
          { key: "units", label: "How to build a unit", type: "textarea", wide: true, placeholder: "6 inch: rows of 8 boards across\n8 inch: rows of 6 boards across\nStickers every 2 ft, strap both ends" },
          { key: "dumpRate", label: "Dump fee per ton ($), until a vendor sets their own", type: "number" }]} />
      <Zones />
    </div>
  );
}
