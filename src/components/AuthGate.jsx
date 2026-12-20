import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { sb } from "../lib/db";
import { Btn, Field } from "../ui.jsx";
import TeamAccessModal from "./TeamAccessModal.jsx";

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx) || {};

const NAME_KEY = "gnws-purchasing-full-name";
const APP = "purchasing";

const savedName = () => {
  try { return localStorage.getItem(NAME_KEY) || ""; } catch { return ""; }
};
const saveName = (name) => {
  try { localStorage.setItem(NAME_KEY, name); } catch { /* storage blocked */ }
};

const asRow = (data) => (Array.isArray(data) ? data[0] : data) || null;
const canUsePurchasing = (row) => row?.status === "approved" && (row.can_purchasing || row.is_admin);

function GateShell({ children }) {
  return (
    <div className="min-h-full flex items-center justify-center p-4 bg-paper">
      <div className="card w-full max-w-md p-5 sm:p-6">
        <div className="flex items-center gap-3 mb-5">
          <img src="/logos/beaver-holiday.png" alt="" className="h-14 w-auto" />
          <div>
            <div className="text-[11px] tracking-[0.2em] text-faint font-mono">GNWS</div>
            <div className="text-xl font-extrabold tracking-tight">Purchasing</div>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function SignInForm() {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState(savedName);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const sendLink = async (e) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;
    setBusy(true);
    setError("");
    saveName(fullName.trim());
    const { error: err } = await sb.auth.signInWithOtp({
      email: trimmed,
      options: { emailRedirectTo: window.location.origin },
    });
    setBusy(false);
    if (err) setError(err.message);
    else { setEmail(trimmed); setSent(true); }
  };

  const verifyCode = async (e) => {
    e.preventDefault();
    const token = code.replace(/\s/g, "");
    if (token.length !== 6) { setError("Enter the 6-digit code from the email."); return; }
    setBusy(true);
    setError("");
    const { error: err } = await sb.auth.verifyOtp({ email, token, type: "email" });
    setBusy(false);
    if (err) setError(err.message);
  };

  return (
    <GateShell>
      <h1 className="text-lg font-bold mb-1">Sign in</h1>
      <p className="text-sm text-faint mb-4">We'll email you a sign-in link and a 6-digit code. New people wait for Ero or Leo to approve them.</p>
      <form onSubmit={sendLink} className="space-y-3">
        <Field label="Email">
          <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </Field>
        <Field label="Full name (optional)">
          <input className="field" type="text" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name" />
        </Field>
        <Btn kind="primary" className="w-full" type="submit" disabled={busy}>{busy && !sent ? "Sending…" : "Send sign-in link"}</Btn>
      </form>
      {sent && (
        <form onSubmit={verifyCode} className="mt-5 pt-4 border-t border-kraft space-y-3">
          <p className="text-sm">Check <span className="font-semibold">{email}</span> for the link, or type the 6-digit code here.</p>
          <Field label="6-digit code">
            <input className="field tracking-[0.3em] text-center font-mono" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" />
          </Field>
          <Btn kind="dark" className="w-full" type="submit" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Sign in with code"}</Btn>
        </form>
      )}
      {error && <p className="text-sm text-warn mt-3">{error}</p>}
    </GateShell>
  );
}

function StatusScreen({ title, body, email, onRetry, onSignOut, retryLabel }) {
  return (
    <GateShell>
      <h1 className="text-lg font-bold mb-2">{title}</h1>
      <p className="text-sm text-ink-2 mb-2">{body}</p>
      {email && <p className="text-sm font-mono text-faint mb-4">{email}</p>}
      <div className="flex flex-col sm:flex-row gap-2">
        {onRetry && <Btn kind="primary" className="flex-1" onClick={onRetry}>{retryLabel || "Check again"}</Btn>}
        <Btn className="flex-1" onClick={onSignOut}>Sign out</Btn>
      </div>
    </GateShell>
  );
}

export default function AuthGate({ children }) {
  const [session, setSession] = useState(undefined);
  const [appUser, setAppUser] = useState(null);
  const [gate, setGate] = useState("loading");
  const [error, setError] = useState("");
  const [teamOpen, setTeamOpen] = useState(false);

  const signOut = useCallback(async () => {
    setTeamOpen(false);
    await sb.auth.signOut();
    setAppUser(null);
    setSession(null);
    setGate("signed_out");
  }, []);

  const loadAccess = useCallback(async (nextSession) => {
    if (!nextSession) {
      setAppUser(null);
      setGate("signed_out");
      setError("");
      return;
    }
    setGate("checking");
    setError("");
    const { data, error: err } = await sb.rpc("request_gnws_access", {
      p_full_name: savedName(),
      p_app: APP,
    });
    if (err) {
      setError(err.message);
      setGate("error");
      return;
    }
    const row = asRow(data);
    setAppUser(row);
    if (canUsePurchasing(row)) setGate("ok");
    else if (row?.status === "pending") setGate("pending");
    else setGate("denied");
  }, []);

  useEffect(() => {
    let alive = true;
    sb.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session ?? null);
      loadAccess(data.session ?? null);
    });
    const { data: sub } = sb.auth.onAuthStateChange((event, next) => {
      setSession(next);
      // Token refresh keeps the same person signed in, so skip a second access check.
      if (event === "TOKEN_REFRESHED") return;
      // Don't call other Supabase methods inside this callback; it can stall the client.
      setTimeout(() => { if (alive) loadAccess(next); }, 0);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [loadAccess]);

  const openTeamAccess = useCallback(() => {
    if (appUser?.is_admin) setTeamOpen(true);
  }, [appUser]);

  const value = useMemo(() => ({
    appUser,
    session,
    signOut,
    openTeamAccess,
  }), [appUser, session, signOut, openTeamAccess]);

  if (session === undefined || gate === "loading" || gate === "checking") {
    return <div className="h-full flex items-center justify-center text-faint font-mono text-sm">Checking sign-in…</div>;
  }
  if (gate === "signed_out") return <SignInForm />;
  if (gate === "error") {
    return (
      <StatusScreen
        title="Couldn't check access"
        body={error || "Try again in a moment."}
        email={session?.user?.email}
        onRetry={() => loadAccess(session)}
        onSignOut={signOut}
        retryLabel="Try again"
      />
    );
  }
  if (gate === "pending") {
    return (
      <StatusScreen
        title="Access requested"
        body="Waiting for Ero or Leo to approve. You can close this page and come back later."
        email={session?.user?.email || appUser?.email}
        onRetry={() => loadAccess(session)}
        onSignOut={signOut}
      />
    );
  }
  if (gate !== "ok") {
    return (
      <StatusScreen
        title="You don't have access to GNWS Purchasing"
        body="Ask Ero or Leo if you need this app."
        email={session?.user?.email || appUser?.email}
        onSignOut={signOut}
      />
    );
  }

  return (
    <AuthCtx.Provider value={value}>
      {children}
      {teamOpen && appUser?.is_admin && (
        <TeamAccessModal currentUser={appUser} onClose={() => setTeamOpen(false)} />
      )}
    </AuthCtx.Provider>
  );
}
