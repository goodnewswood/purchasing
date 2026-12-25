import { useCallback, useEffect, useState } from "react";
import { sb } from "../lib/db";
import { Btn, Empty, Field, Modal, Pill } from "../ui.jsx";

const APPS = [
  { key: "can_operations", id: "operations", label: "Operations" },
  { key: "can_office", id: "office", label: "Office" },
  { key: "can_purchasing", id: "purchasing", label: "Purchasing" },
];

const when = (iso) => {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

const requestedDefaults = (app) => ({
  can_operations: app === "operations",
  can_office: app === "office",
  can_purchasing: app === "purchasing" || !app,
});

function AppChecks({ value, onChange, disabled }) {
  return (
    <div className="flex flex-wrap gap-3">
      {APPS.map((a) => (
        <label key={a.key} className="inline-flex items-center gap-1.5 text-sm">
          <input type="checkbox" disabled={disabled} checked={!!value[a.key]} onChange={(e) => onChange({ ...value, [a.key]: e.target.checked })} />
          {a.label}
        </label>
      ))}
    </div>
  );
}

export default function TeamAccessModal({ currentUser, onClose }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyEmail, setBusyEmail] = useState("");
  const [approveDrafts, setApproveDrafts] = useState({});
  const [invite, setInvite] = useState({ email: "", full_name: "", can_operations: false, can_office: false, can_purchasing: true });

  const me = (currentUser?.email || "").toLowerCase();

  const load = useCallback(async () => {
    setError("");
    const { data, error: err } = await sb.from("app_users").select("*").order("created_at", { ascending: false });
    if (err) { setError(err.message); setLoading(false); return; }
    const list = data || [];
    setRows(list);
    setApproveDrafts((cur) => {
      const next = { ...cur };
      list.filter((r) => r.status === "pending").forEach((r) => {
        if (!next[r.email]) next[r.email] = requestedDefaults(r.requested_app);
      });
      return next;
    });
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const patch = async (email, fields) => {
    setBusyEmail(email);
    setError("");
    const { error: err } = await sb.from("app_users").update(fields).eq("email", email);
    setBusyEmail("");
    if (err) { setError(err.message); return false; }
    await load();
    return true;
  };

  const approve = (row) => {
    const flags = approveDrafts[row.email] || requestedDefaults(row.requested_app);
    return patch(row.email, {
      status: "approved",
      can_operations: !!flags.can_operations,
      can_office: !!flags.can_office,
      can_purchasing: !!flags.can_purchasing,
      approved_at: new Date().toISOString(),
      approved_by: me,
    });
  };

  const inviteUser = async (e) => {
    e.preventDefault();
    const email = invite.email.trim().toLowerCase();
    if (!email) return;
    setBusyEmail("invite");
    setError("");
    const row = {
      email,
      full_name: invite.full_name.trim(),
      status: "approved",
      can_operations: !!invite.can_operations,
      can_office: !!invite.can_office,
      can_purchasing: !!invite.can_purchasing,
      approved_at: new Date().toISOString(),
      approved_by: me,
    };
    const { error: err } = await sb.from("app_users").upsert(row, { onConflict: "email" });
    setBusyEmail("");
    if (err) { setError(err.message); return; }
    setInvite({ email: "", full_name: "", can_operations: false, can_office: false, can_purchasing: true });
    await load();
  };

  const pending = rows.filter((r) => r.status === "pending");
  const others = rows.filter((r) => r.status !== "pending");

  return (
    <Modal title="Team Access" onClose={onClose} wide>
      {error && <p className="text-sm text-warn mb-3">{error}</p>}
      {loading ? <div className="text-sm text-faint font-mono py-6 text-center">Loading people…</div> : (
        <div className="space-y-6">
          <section>
            <h3 className="font-bold mb-2">Pending requests</h3>
            {pending.length === 0 ? <Empty>No one is waiting.</Empty> : (
              <div className="space-y-3">
                {pending.map((r) => {
                  const flags = approveDrafts[r.email] || requestedDefaults(r.requested_app);
                  return (
                    <div key={r.email} className="rounded-lg border border-kraft p-3 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold">{r.full_name || "No name yet"}</div>
                          <div className="text-sm font-mono text-faint">{r.email}</div>
                          <div className="text-xs text-faint mt-0.5">Asked for {r.requested_app || "an app"} · {when(r.created_at)}</div>
                        </div>
                        <Pill tone="warn">Pending</Pill>
                      </div>
                      <AppChecks value={flags} onChange={(next) => setApproveDrafts((cur) => ({ ...cur, [r.email]: next }))} />
                      <div className="flex flex-wrap gap-2">
                        <Btn kind="primary" disabled={busyEmail === r.email} onClick={() => approve(r)}>Approve</Btn>
                        <Btn disabled={busyEmail === r.email} onClick={() => patch(r.email, { status: "revoked" })}>Deny</Btn>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section>
            <h3 className="font-bold mb-2">Approved and revoked</h3>
            {others.length === 0 ? <Empty>No approved or revoked people yet.</Empty> : (
              <div className="space-y-3">
                {others.map((r) => {
                  const self = r.email === me;
                  const busy = busyEmail === r.email;
                  return (
                    <div key={r.email} className="rounded-lg border border-kraft p-3 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold">{r.full_name || r.email}{self ? " (you)" : ""}</div>
                          <div className="text-sm font-mono text-faint">{r.email}</div>
                        </div>
                        <Pill tone={r.status === "approved" ? "moss" : "plain"}>{r.status === "approved" ? "Approved" : "Revoked"}</Pill>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        {APPS.map((a) => (
                          <label key={a.key} className="inline-flex items-center gap-1.5 text-sm">
                            <input type="checkbox" disabled={busy} checked={!!r[a.key]} onChange={(e) => patch(r.email, { [a.key]: e.target.checked })} />
                            {a.label}
                          </label>
                        ))}
                        <label className="inline-flex items-center gap-1.5 text-sm">
                          <input type="checkbox" disabled={busy || self} checked={!!r.is_admin} onChange={(e) => patch(r.email, { is_admin: e.target.checked })} />
                          Admin
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {r.status === "approved"
                          ? <Btn disabled={busy || self} onClick={() => patch(r.email, { status: "revoked" })}>Revoke</Btn>
                          : <Btn kind="primary" disabled={busy} onClick={() => patch(r.email, { status: "approved", approved_at: new Date().toISOString(), approved_by: me })}>Re-approve</Btn>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section>
            <h3 className="font-bold mb-2">Pre-approve / Invite by email</h3>
            <p className="text-xs text-faint mb-3">They can sign in with this email and skip the waiting screen, as long as Purchasing is checked for this app.</p>
            <form onSubmit={inviteUser} className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Email">
                  <input className="field" type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} placeholder="name@example.com" />
                </Field>
                <Field label="Full name (optional)">
                  <input className="field" type="text" value={invite.full_name} onChange={(e) => setInvite({ ...invite, full_name: e.target.value })} />
                </Field>
              </div>
              <AppChecks value={invite} onChange={setInvite} />
              <Btn kind="primary" type="submit" disabled={busyEmail === "invite"}>{busyEmail === "invite" ? "Saving…" : "Pre-approve"}</Btn>
            </form>
          </section>
        </div>
      )}
    </Modal>
  );
}
