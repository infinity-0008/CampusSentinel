export type Actor = { role: string; sourceId: string; institutionId: string };
export type Resource = {
  institutionId: string;
  studentId: string;
  subjectTeacher?: string;
  coordinator?: string;
  mentor?: string;
  hod?: string;
};
export type Permission = "profile" | "fees" | "academic" | "editAcademic" | "editFees";

// Resolve relationships from current ERP records, never from the request body.
export function permits(actor: Actor, resource: Resource, permission: Permission) {
  if (!actor.sourceId || actor.institutionId !== resource.institutionId) return false;
  if (permission === "editFees") return false;
  if (actor.role === "ADMIN") return true;
  if (actor.role === "STUDENT") {
    return actor.sourceId === resource.studentId && permission !== "editAcademic";
  }
  if (actor.role !== "TEACHER" || permission === "fees") return false;
  if (permission === "editAcademic") return actor.sourceId === resource.subjectTeacher;
  return [resource.subjectTeacher, resource.coordinator, resource.mentor, resource.hod].includes(
    actor.sourceId,
  );
}

export function validPassword(value: unknown): value is string {
  return typeof value === "string" && [...value].length >= 15 && Buffer.byteLength(value) <= 72;
}

export function normalizeLogin(value: unknown) {
  if (typeof value !== "string") return "";
  const id = value.trim().toUpperCase();
  return /^[A-Z0-9_-]{2,40}$/.test(id) ? id : "";
}

export function limiter(max: number, windowMs: number) {
  const buckets = new Map<string, { start: number; count: number }>();
  return (key: string, now = Date.now()) => {
    if (buckets.size >= 10000) {
      for (const [k, v] of buckets) if (now - v.start >= windowMs) buckets.delete(k);
      if (!buckets.has(key) && buckets.size >= 10000) return false;
    }
    const bucket = buckets.get(key);
    if (!bucket || now - bucket.start >= windowMs) {
      buckets.set(key, { start: now, count: 1 });
      return true;
    }
    return ++bucket.count <= max;
  };
}
