export type Identity = { loginId: string; sourceId: string; role: "STUDENT" | "ADMIN" | "TEACHER" };
export type Session = Identity & { token: string; expires: number };
export type Workspace = {
  termId: string;
  options: { sectionId: string; subjects: string[] }[];
  compact: boolean;
};

// Keep the bearer token inside this module and React state, off the DOM event bus.
const expiryHandlers = new Map<string, () => void>();
export function onSessionExpiry(token: string, handler: () => void) {
  expiryHandlers.set(token, handler);
  return () => {
    expiryHandlers.delete(token);
  };
}

const messages: Record<number, string> = {
  400: "Check the fields and try again.",
  401: "Invalid credentials or expired code. Please try again.",
  403: "Access denied. This record is outside your assigned scope.",
  404: "No records found for this selection.",
  409: "Conflicting records. Contact the college office.",
  422: "Choose a smaller group.",
  429: "Too many attempts. Please wait before trying again.",
  504: "The register timed out. Please retry.",
};

export async function api<T>(
  path: string,
  token?: string,
  body?: object,
  signal?: AbortSignal,
  method = body ? "POST" : "GET",
): Promise<T> {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch("/api/v1/" + path, {
    method,
    cache: "no-store",
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    headers: {
      ...(token && { Authorization: "Bearer " + token }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: JSON.stringify(body),
  }).catch(() => {
    throw Error("Connection interrupted. Check the API and retry.");
  });
  if (!response.ok) {
    if (response.status === 401 && token && !signal?.aborted) {
      expiryHandlers.get(token)?.();
    }
    throw Error(messages[response.status] ?? "Service unavailable. Please try again.");
  }
  if (response.status === 204) return undefined as T;
  return response.json().catch(() => {
    throw Error("The service returned an unreadable response. Please retry.");
  });
}

export function recordPath(id: string, view: string, term: string, subject: string) {
  const query = new URLSearchParams({ term_id: term });
  if (view !== "payments" && view !== "fees") query.set("subject_id", subject);
  return "students/" + encodeURIComponent(id) + "/" + view + "?" + query;
}

export function percent(value: number | null) {
  return value == null ? "Pending" : value + "%";
}
export function money(paise: number | null) {
  return paise == null
    ? "Pending"
    : (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
}
