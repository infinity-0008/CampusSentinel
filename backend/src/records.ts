import type { Express, RequestHandler } from "express";
import type { MongoClient, Document } from "mongodb";
import { randomUUID } from "node:crypto";

const root = "/api/v1";
const student = "/students/:student_id";
type Route = { path: string; operation: string; query: string[] };
export const routes: Route[] = [
  { path: "/students", operation: "search", query: ["section_id", "query"] },
  ...["profile", "fees", "payments"].map((operation) => ({
    path: student + "/" + operation,
    operation,
    query: ["term_id"],
  })),
  ...["attendance", "attendance-trend", "marks", "academics", "academic-trend", "summary"].map(
    (operation) => ({
      path: student + "/" + operation,
      operation,
      query: ["term_id", "subject_id"],
    }),
  ),
  {
    path: "/sections/:section_id/low-attendance",
    operation: "low-attendance",
    query: ["subject_id", "threshold"],
  },
  { path: "/sections/:section_id/pending-fees", operation: "pending-fees", query: [] },
];

export function inputs(route: Route, path: Record<string, string>, query: Record<string, unknown>) {
  if (Object.keys(query).some((k) => !route.query.includes(k))) return null;
  const params: Record<string, string | number> = {};
  for (const k of [...Object.keys(path), ...route.query]) {
    const v = Object.hasOwn(path, k) ? path[k] : query[k];
    if (k === "threshold" && v === undefined) {
      params[k] = 75;
      continue;
    }
    if (typeof v !== "string") return null;
    if (k === "threshold") {
      if (!/^(100|[1-9]?\d)$/.test(v)) return null;
      params[k] = Number(v);
    } else if (k === "query") {
      if (!v.trim() || v.length > 64) return null;
      params[k] = v.trim();
    } else {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(v)) return null;
      params[k] = v;
    }
  }
  return params;
}

export function specification() {
  const paths = Object.fromEntries(
    routes.map((route) => {
      const path = root + route.path.replace(/:(\w+)/g, "{$1}");
      const parameters = [...route.path.matchAll(/:(\w+)/g)]
        .map((m) => m[1])
        .concat(route.query)
        .map((name) => ({
          name,
          in: route.query.includes(name) ? "query" : "path",
          required: name !== "threshold",
          schema:
            name === "threshold"
              ? { type: "integer", minimum: 0, maximum: 100, default: 75 }
              : { type: "string", minLength: 1, maxLength: 64 },
        }));
      return [
        path,
        {
          get: {
            operationId: route.operation.replaceAll("-", "_"),
            parameters,
            responses: {
              200: {
                description:
                  "Scoped records with evidence. Check partial and incomplete on summaries.",
              },
              400: { description: "Invalid parameters" },
              401: { description: "Session required" },
              403: { description: "Out of scope" },
              404: { description: "No records" },
              409: { description: "Conflicting records" },
              422: { description: "Narrow the scope" },
              429: { description: "Rate limit" },
              503: { description: "Unavailable" },
              504: { description: "Timed out" },
            },
          },
        },
      ];
    }),
  );
  return {
    openapi: "3.0.3",
    info: { title: "CampusSentinel records", version: "1.0.0" },
    paths,
    security: [{ bearer: [] }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    },
  };
}

type Context = { sid: string; role: string };
export async function read(
  gateway: string,
  key: string,
  actor: Context,
  operation: string,
  args: ReturnType<typeof inputs>,
  request = fetch,
) {
  const fail = (status: number, error: string) => ({
    status,
    body: { success: false, error, partial: false },
  });
  if (!args) return fail(400, "INVALID_INPUT");
  if (key.length < 32) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    const response = await request(new URL("/internal/records/" + operation, gateway), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(7500),
      headers: {
        "content-type": "application/json",
        "x-gateway-service": key,
        "x-campus-session": actor.sid,
        "x-campus-role": actor.role,
      },
      body: JSON.stringify(args),
    });
    const body = (await response.json()) as {
      success: boolean;
      error?: string;
      partial?: boolean;
      data?: unknown;
    };
    if (response.status === 200 && body.success === true && body.data != null) {
      return { status: 200, body };
    }
    const errors: Record<number, string> = {
      400: "INVALID_INPUT",
      401: "UNAUTHORIZED",
      403: "FORBIDDEN",
      404: "NO_DATA",
      409: "CONFLICT",
      422: "SCOPE_TOO_LARGE",
      504: "TIMEOUT",
    };
    if (errors[response.status]) return fail(response.status, errors[response.status]);
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") return fail(504, "TIMEOUT");
  }
  return fail(503, "SERVICE_UNAVAILABLE");
}

export function mountRecords(
  app: Express,
  client: MongoClient,
  gateway: string,
  key: string,
  authenticate: RequestHandler,
) {
  const audit = client.db("campus_sentinel").collection<Document & { _id: string }>("audit_logs");
  app.get(root + "/records/openapi.json", (_req, res) => {
    res.json(specification());
  });
  for (const route of routes) {
    app.get(root + route.path, authenticate, async (req, res) => {
      const { user, sid } = res.locals;
      const args = inputs(route, req.params as Record<string, string>, req.query);
      const { status, body } = await read(
        gateway,
        key,
        { role: user.role, sid },
        route.operation,
        args,
      );
      const requestId = res.get("X-Request-Id");
      try {
        await audit.insertOne({
          _id: randomUUID(),
          institutionId: user.institutionId,
          actorId: user._id,
          action: "records." + route.operation,
          requestId,
          createdAt: new Date(),
          status,
          outcome: body.success ? (body.partial ? "partial" : "ok") : body.error,
          studentId: args?.student_id,
          sectionId: args?.section_id,
          termId: args?.term_id,
          subjectId: args?.subject_id,
        });
      } catch {
        res.status(503).json({ success: false, error: "AUDIT_UNAVAILABLE", requestId });
        return;
      }
      res.status(status).json({ ...body, requestId });
    });
  }
}
