import { useState } from "react";
import { LayoutDashboard, Users, ScanSearch, Settings, LogOut, ShieldCheck } from "lucide-react";
import { api, type Session, type Workspace } from "./api";
import { Load, Profile, Directory, ReviewList } from "./Records";

type Props = { session: Session; logout: () => void };
export default function Portal(props: Props) {
  return (
    <main className="portal">
      <header>
        <b>
          <ShieldCheck /> CampusSentinel
        </b>
        <button onClick={props.logout}>
          Sign out <LogOut />
        </button>
      </header>
      <Load<Workspace> path="auth/workspace" token={props.session.token}>
        {(workspace) => <Console {...props} workspace={workspace} />}
      </Load>
    </main>
  );
}

function Console({ session, workspace }: Props & { workspace: Workspace }) {
  const self = session.role === "STUDENT";
  const [page, setPage] = useState("Overview");
  const [id, setId] = useState("");
  const [sectionIndex, setSectionIndex] = useState(0);
  const [subjectIndex, setSubjectIndex] = useState(0);
  const [compact, setCompact] = useState(workspace.compact);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const current = workspace.options[sectionIndex];
  const scope = {
    session,
    term: workspace.termId,
    section: current?.sectionId,
    subject: current?.subjects[subjectIndex],
  };
  const title = self
    ? "Student Standing"
    : session.role === "ADMIN"
      ? "Institutional Overview"
      : "Faculty Workspace";
  const [first, second] = (page === "Overview" ? title : page).split(" ");
  const nav = [
    { label: "Overview", Icon: LayoutDashboard },
    ...(!self
      ? [
          { label: "Student Records", Icon: Users },
          { label: "Register Investigations", Icon: ScanSearch },
        ]
      : []),
    { label: "Account Settings", Icon: Settings },
  ];
  async function toggle() {
    setSaving(true);
    try {
      await api(
        "auth/density",
        session.token,
        { density: compact ? "comfortable" : "compact" },
        undefined,
        "PUT",
      );
      setCompact(!compact);
      setMessage("Display preference saved on this browser.");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setSaving(false);
    }
  }
  const select = (value: string) => {
    setId(value);
    window.scrollTo(0, 0);
  };
  return (
    <div className={compact ? "shell compact" : "shell"}>
      <aside>
        <small>Policy v2.4 · Obsidian</small>
        <nav>
          {nav.map(({ label, Icon }) => (
            <button
              key={label}
              aria-pressed={page === label}
              onClick={() => {
                setPage(label);
                setId("");
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <div>
          <b>{session.loginId}</b>
          <small>{session.role}</small>
        </div>
      </aside>
      <section className="workspace">
        <small>Academic term / {scope.term}</small>
        <h1>
          {first} <em>{second}</em>
        </h1>
        {page === "Account Settings" ? (
          <article>
            <h3>{session.loginId}</h3>
            <p>
              {session.role} · {session.sourceId}
            </p>
            <button disabled={saving} aria-pressed={compact} onClick={toggle}>
              Compact rows · {compact ? "On" : "Off"}
            </button>
            <p role="status">{message}</p>
            <p>Sign out to reset your password with a registered mobile code.</p>
          </article>
        ) : !current ? (
          <article>No courses assigned for this term. Contact the college office.</article>
        ) : (
          <>
            <div className="filters">
              <label>
                Section
                <select
                  value={sectionIndex}
                  onChange={(e) => {
                    setSectionIndex(Number(e.target.value));
                    setSubjectIndex(0);
                    setId("");
                  }}
                >
                  {workspace.options.map((o, i) => (
                    <option key={o.sectionId} value={i}>
                      {o.sectionId}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Subject
                <select
                  value={subjectIndex}
                  onChange={(e) => setSubjectIndex(Number(e.target.value))}
                >
                  {current.subjects.map((s, i) => (
                    <option key={s} value={i}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {self ? (
              <Profile scope={scope} id={session.sourceId} />
            ) : (
              <>
                {page === "Overview" && !id && (
                  <div className="gridCards">
                    <article>
                      <small>Available sections</small>
                      <strong>{workspace.options.length}</strong>
                    </article>
                    <article>
                      <small>Subjects in section</small>
                      <strong>{current.subjects.length}</strong>
                    </article>
                    <article>
                      <small>Student directory</small>
                      <button onClick={() => setPage("Student Records")}>Find a student ↗</button>
                    </article>
                  </div>
                )}
                <div hidden={!!id}>
                  {page === "Student Records" ? (
                    <Directory key={scope.section} scope={scope} select={select} />
                  ) : (
                    <ReviewList scope={scope} select={select} />
                  )}
                </div>
                {id && (
                  <>
                    <button onClick={() => setId("")}>← Back to results</button>
                    <Profile scope={scope} id={id} />
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
