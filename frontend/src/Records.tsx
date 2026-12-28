import { useEffect, useState, type ReactNode } from "react";
import { api, money, percent, recordPath, type Session } from "./api";

type RequestProps<T> = {
  path: string;
  token: string;
  children: (data: T, refresh: () => void) => ReactNode;
};

export function Load<T>(props: RequestProps<T>) {
  return <Request key={props.path} {...props} />;
}
function Request<T>({ path, token, children }: RequestProps<T>) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  function retry() {
    setError("");
    setValue(undefined);
    setAttempt((n) => n + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    api<T>(path, token, undefined, signal).then(
      (data) => {
        if (!signal.aborted) setValue(data);
      },
      (reason) => {
        if (!signal.aborted) setError(reason.message);
      },
    );
    return () => controller.abort();
  }, [path, token, attempt]);
  if (error)
    return (
      <article role="alert">
        {error} <button onClick={retry}>Retry</button>
      </article>
    );
  return value === undefined ? <p role="status">Reading register…</p> : children(value, retry);
}

type Result<T> = {
  data: T;
  evidence: { collection: string; ids: string[] }[];
  metadata: { generatedAt: string; asOf?: string; cache: string };
};
type Part<T> = ({ success: true } & Result<T>) | { success: false; error: string };
type Student = { studentId: string; name: string; collegeId: string };
type Attendance = { present: number; held: number; unresolved: number; percentage: number | null };
type Summary = {
  partial: boolean;
  incomplete: string[];
  requestId: string;
  data: {
    profile: Result<Student & { sectionId: string }>;
    attendance: Part<Attendance>;
    academics: Part<{
      percentage: number | null;
      earned: number | null;
      maximum: number;
      missing: string[];
    }>;
    fees?: Part<{ balancePaise: number; paidPaise: number; billedPaise: number }>;
  };
};
type Details = {
  months?: (Attendance & { month: string })[];
  assessments?: { kind: string; marks: number | null; maximum: number }[];
  payments?: { invoiceId: string; paidOn: string; amountPaise: number }[];
};

function Evidence({ result }: { result: Result<unknown> }) {
  const { metadata, evidence } = result;
  return (
    <details>
      <summary>Sources · {metadata.cache === "hit" ? "Cached" : "Register"}</summary>
      <p>{new Date(metadata.asOf ?? metadata.generatedAt).toLocaleString("en-IN")}</p>
      {evidence.map((entry, i) => (
        <p key={i}>
          {entry.collection} · {entry.ids.join(", ") || "No entries"}
        </p>
      ))}
    </details>
  );
}

export type Scope = { session: Session; term: string; section: string; subject: string };
export function Profile({ scope, id }: { scope: Scope; id: string }) {
  const { session, term, subject } = scope;
  const finance = session.role === "ADMIN" || session.role === "STUDENT";
  const [view, setView] = useState("attendance-trend");
  const path = (name: string) => recordPath(id, name, term, subject);
  return (
    <Load<Summary> path={path("summary")} token={session.token}>
      {({ data, partial, incomplete, requestId }, retry) => {
        const { profile, attendance, academics, fees } = data;
        const student = profile.data;
        return (
          <section>
            <div className="row">
              <div>
                <small>
                  {student.collegeId} / {student.sectionId}
                </small>
                <h2>{student.name}</h2>
              </div>
              <button onClick={retry}>Refresh</button>
            </div>
            <Evidence result={profile} />
            {partial && (
              <p role="status">Incomplete records · {incomplete.join(", ")}. Refresh to retry.</p>
            )}
            <div className="gridCards">
              <article>
                <small>Attendance</small>
                {attendance.success ? (
                  <>
                    <strong>{percent(attendance.data.percentage)}</strong>
                    {attendance.data.present} of {attendance.data.held} present ·{" "}
                    {attendance.data.unresolved} unresolved
                    <Evidence result={attendance} />
                  </>
                ) : (
                  "Unavailable"
                )}
              </article>
              <article>
                <small>Academic score</small>
                {academics.success ? (
                  <>
                    <strong>{percent(academics.data.percentage)}</strong>
                    {academics.data.earned ?? "—"} / {academics.data.maximum} points
                    {academics.data.missing.length > 0 && (
                      <p>Pending · {academics.data.missing.join(", ")}</p>
                    )}
                    <Evidence result={academics} />
                  </>
                ) : (
                  "Unavailable"
                )}
              </article>
              {finance && (
                <article>
                  <small>Fee balance</small>
                  {fees?.success ? (
                    <>
                      <strong>{money(fees.data.balancePaise)}</strong>
                      {money(fees.data.paidPaise)} paid of {money(fees.data.billedPaise)}
                      <Evidence result={fees} />
                    </>
                  ) : (
                    "Unavailable"
                  )}
                </article>
              )}
            </div>
            <article>
              <div className="tabs">
                {[
                  ["attendance-trend", "Attendance register"],
                  ["marks", "Academic transcript"],
                  ...(finance ? [["payments", "Fee ledger"]] : []),
                ].map(([key, label]) => (
                  <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>
                    {label}
                  </button>
                ))}
              </div>
              <Load<Result<Details>> path={path(view)} token={session.token}>
                {(result) => (
                  <>
                    {result.data.months?.map((m) => (
                      <div className="line" key={m.month}>
                        {m.month}
                        <span>
                          {m.present} / {m.held}
                        </span>
                        <b>{percent(m.percentage)}</b>
                      </div>
                    ))}
                    {result.data.assessments?.map((a) => (
                      <div className="line" key={a.kind}>
                        {a.kind.replaceAll("_", " ")}
                        <b>
                          {a.marks ?? "Pending"} / {a.maximum}
                        </b>
                      </div>
                    ))}
                    {result.data.payments?.map((p, i) => (
                      <div className="line" key={i}>
                        {p.paidOn}
                        <span>{p.invoiceId}</span>
                        <b>{money(p.amountPaise)}</b>
                      </div>
                    ))}
                    {result.data.payments?.length === 0 && <p>No posted payments.</p>}
                    <Evidence result={result} />
                  </>
                )}
              </Load>
            </article>
            <small>Request / {requestId}</small>
          </section>
        );
      }}
    </Load>
  );
}

type ListProps = { scope: Scope; select: (id: string) => void };
export function Directory({ scope, select }: ListProps) {
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const params = new URLSearchParams({ section_id: scope.section, query });
  return (
    <article>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(text.trim());
        }}
      >
        <label>
          Student name or college ID
          <input value={text} required maxLength={64} onChange={(e) => setText(e.target.value)} />
        </label>
        <button className="primary" disabled={!text.trim()}>
          Search
        </button>
      </form>
      {query && (
        <Load<Result<{ total: number; students: Student[] }>>
          path={"students?" + params}
          token={scope.session.token}
        >
          {({ data }) => (
            <>
              <p>
                {data.total} matches for “{query}”{" "}
                {data.total > 50 && "· Showing 50. Narrow your search."}
              </p>
              {data.students.map((s) => (
                <button className="line" key={s.studentId} onClick={() => select(s.studentId)}>
                  {s.name}
                  <span>{s.collegeId} ↗</span>
                </button>
              ))}
            </>
          )}
        </Load>
      )}
    </article>
  );
}

type Review = {
  matches: { studentId: string; percentage: number; balancePaise: number }[];
  incomplete?: string[];
  missingInvoices?: string[];
};
export function ReviewList({ scope, select }: ListProps) {
  const [fees, setFees] = useState(false);
  const path =
    "sections/" +
    encodeURIComponent(scope.section) +
    "/" +
    (fees
      ? "pending-fees"
      : "low-attendance?threshold=75&subject_id=" + encodeURIComponent(scope.subject));
  return (
    <article>
      <div className="tabs">
        <button aria-pressed={!fees} onClick={() => setFees(false)}>
          Attendance below 75%
        </button>
        {scope.session.role === "ADMIN" && (
          <button aria-pressed={fees} onClick={() => setFees(true)}>
            Pending fees
          </button>
        )}
      </div>
      <Load<Result<Review>> path={path} token={scope.session.token}>
        {(result) => (
          <>
            <p>{result.data.matches.length} matching records</p>
            {result.data.matches.map((r) => (
              <button className="line" key={r.studentId} onClick={() => select(r.studentId)}>
                {r.studentId}
                <span>{fees ? money(r.balancePaise) : percent(r.percentage)} ↗</span>
              </button>
            ))}
            {!!result.data.missingInvoices?.length && (
              <p role="status">
                Missing invoices · {result.data.missingInvoices.join(", ")}. Balances unknown.
              </p>
            )}
            {!!result.data.incomplete?.length && (
              <p>Unresolved · {result.data.incomplete.join(", ")}</p>
            )}
            <Evidence result={result} />
          </>
        )}
      </Load>
    </article>
  );
}
