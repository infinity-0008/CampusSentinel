import React, { useEffect, useState } from "react";
import "./style.css";

async function check(path: string) {
  try {
    const response = await fetch("/api/v1/" + path, { signal: AbortSignal.timeout(10000) });
    return response.ok && (await response.json()).status === "ok";
  } catch {
    return false;
  }
}

export default function Status() {
  const [results, setResults] = useState<boolean[] | null>(null);
  async function refresh() {
    setResults(null);
    setResults(await Promise.all([check("health"), check("ready")]));
  }
  useEffect(() => {
    void refresh();
  }, []);
  return (
    <main className="min-h-screen bg-slate-950 px-6 py-24 text-slate-100">
      <section className="mx-auto max-w-xl">
        <p className="font-mono text-sm text-teal-300">CampusSentinel / Local development</p>
        <h1 className="mt-6 text-4xl font-semibold tracking-tight">System status</h1>
        <ul aria-live="polite" className="my-8 divide-y divide-slate-700 border-y border-slate-700">
          {["Express API", "Student service database connection"].map((label, i) => (
            <li key={label} className="flex justify-between gap-4 py-5">
              <span>{label}</span>
              <strong
                className={
                  !results ? "text-slate-400" : results[i] ? "text-teal-300" : "text-amber-300"
                }
              >
                {!results ? "Checking…" : results[i] ? "Ready" : "Unavailable"}
              </strong>
            </li>
          ))}
        </ul>
        <p className="mb-6">
          These checks cover connectivity only. Academic records, fee services and sign-in require
          separate verification.
        </p>
        <button
          onClick={refresh}
          disabled={!results}
          className="rounded-lg bg-teal-300 px-5 py-3 font-semibold text-slate-950 disabled:opacity-50"
        >
          Check again
        </button>
      </section>
    </main>
  );
}
