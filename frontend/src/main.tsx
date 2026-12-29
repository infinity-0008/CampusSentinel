import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { ArrowRight, ArrowLeft, ShieldCheck, Layers, ScanSearch, LockKeyhole } from "lucide-react";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/great-vibes/400.css";
import "./style.css";
import { api, onSessionExpiry, type Identity, type Session } from "./api";
import Status from "./Status";
import Portal from "./Portal";

function Landing({ enter }: { enter: () => void }) {
  return (
    <main className="landing">
      <header>
        <b>
          <ShieldCheck /> CampusSentinel
        </b>
        <button onClick={enter}>
          Portal login <ArrowRight />
        </button>
      </header>
      <section className="hero">
        <div className="orbit" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => (
            <i key={i} style={{ transform: "rotateY(" + i * 7.5 + "deg)" }} />
          ))}
        </div>
        <div>
          <small>Release 2026.12 / Policy v2.4</small>
          <h1>
            Institutional
            <br />
            <em>Clarity</em>
          </h1>
          <p>Student records, verified in real time.</p>
          <button className="primary" onClick={enter}>
            Enter workspace <ArrowRight />
          </button>
        </div>
      </section>
      <section className="chapters">
        <small>01 / The register</small>
        <h2>
          Every summary backed by its <em>raw register.</em>
        </h2>
        <div className="gridCards">
          <article>
            <Layers />
            <h3>Student standing</h3>Check attendance, assessment scores and posted payments in one
            place.
          </article>
          <article>
            <ScanSearch />
            <h3>Investigations</h3>Find low attendance within assigned sections. See unresolved
            entries separately.
          </article>
          <article>
            <LockKeyhole />
            <h3>Role-based access</h3>Students see their own records. Faculty work within assigned
            courses. Administrators can review fees.
          </article>
        </div>
      </section>
      <footer>
        CampusSentinel · Obsidian <a href="/status">System status ↗</a>
      </footer>
    </main>
  );
}

const modes = { login: "Sign in", activate: "Activate account", reset: "Reset password" };
type Mode = keyof typeof modes;
function Login({
  back,
  signedIn,
  notice,
}: {
  back: () => void;
  signedIn: (session: Session) => void;
  notice: string;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const [id, setId] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  useEffect(() => setMessage(notice), [notice]);
  const [wait, setWait] = useState(0);
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);
  function change(next: Mode) {
    setMode(next);
    setSent(false);
    setMessage("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    const loginId = id.trim();
    setBusy(true);
    setMessage("");
    try {
      if (mode === "login") {
        const start = Date.now();
        const { token, expiresIn } = await api<{ token: string; expiresIn: number }>(
          "auth/login",
          undefined,
          { loginId, password },
        );
        const me = await api<Identity>("auth/me", token);
        signedIn({ ...me, token, expires: start + expiresIn * 1000 });
      } else if (!sent) {
        await api("auth/otp", undefined, { loginId, purpose: mode });
        setSent(true);
        setWait(60);
        setMessage("If eligible, your code will appear in the demo SMS inbox.");
      } else {
        if ([...password].length < 15 || new TextEncoder().encode(password).length > 72)
          throw Error("Use at least 15 characters and at most 72 UTF-8 bytes.");
        await api("auth/password", undefined, {
          loginId,
          purpose: mode,
          code: fields.get("code"),
          password,
        });
        change("login");
        setMessage("Password saved. Sign in with your new password.");
      }
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <div>
        <button onClick={back} disabled={busy}>
          <ArrowLeft /> CampusSentinel
        </button>
        <h1>
          One portal.
          <br />
          <em>Your scope.</em>
        </h1>
        <p>Your college ID determines which records you can view.</p>
      </div>
      <article>
        <small>Institutional access / Demo</small>
        <h2>{modes[mode]}</h2>
        <form key={mode + sent} onSubmit={submit}>
          <label>
            College or employee ID
            <input
              required
              autoComplete="username"
              maxLength={40}
              value={id}
              readOnly={sent || busy}
              onChange={(e) => setId(e.target.value)}
            />
          </label>
          {sent && (
            <label>
              Six-digit code
              <input
                required
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
              />
            </label>
          )}
          {(sent || mode === "login") && (
            <label>
              {sent ? "New password · 15+ characters" : "Password"}
              <input
                required
                name="password"
                type="password"
                autoComplete={sent ? "new-password" : "current-password"}
              />
            </label>
          )}
          <p role="status">{message}</p>
          <button disabled={busy || (mode !== "login" && !sent && wait > 0)} className="primary">
            {busy
              ? "Please wait…"
              : sent
                ? "Save password"
                : mode === "login"
                  ? "Sign in"
                  : wait
                    ? "Retry in " + wait + "s"
                    : "Request code"}{" "}
            <ArrowRight />
          </button>
        </form>
        {sent && (
          <button disabled={busy} onClick={() => change(mode)}>
            Change ID or request another code
          </button>
        )}
        {(Object.keys(modes) as Mode[])
          .filter((m) => m !== mode)
          .map((m) => (
            <button disabled={busy} key={m} onClick={() => change(m)}>
              {modes[m]}
            </button>
          ))}
      </article>
    </main>
  );
}

function App() {
  const [login, setLogin] = useState(false);
  const [session, setSession] = useState<Session>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!session) return;
    function expire() {
      setNotice("Session expired. Sign in again.");
      setSession(undefined);
    }
    const unsubscribe = onSessionExpiry(session.token, expire);
    const checkTime = () => {
      if (Date.now() >= session.expires) expire();
    };
    const timer = setTimeout(expire, session.expires - Date.now());
    window.addEventListener("pageshow", checkTime);
    document.addEventListener("visibilitychange", checkTime);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("pageshow", checkTime);
      document.removeEventListener("visibilitychange", checkTime);
    };
  }, [session]);
  if (location.pathname === "/status") return <Status />;
  if (session)
    return (
      <Portal
        session={session}
        logout={() => {
          setSession(undefined);
          setNotice("Signed out on this device.");
          void api("auth/logout", session.token, {}).catch(() =>
            setNotice("Local session cleared. Server logout could not be confirmed."),
          );
        }}
      />
    );
  if (login) return <Login signedIn={setSession} notice={notice} back={() => setLogin(false)} />;
  return (
    <Landing
      enter={() => {
        window.scrollTo(0, 0);
        setLogin(true);
      }}
    />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
