import cookieParser from "cookie-parser";
import { isReady } from "./probe.js";
import express from "express";
import { randomUUID } from "node:crypto";

export function createApp(gateway: string, request = fetch) {
  const app = express();
  app.disable("x-powered-by");
  app.disable("etag");
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.set("X-Request-Id", randomUUID()).set("Cache-Control", "no-store");
    next();
  });
  app.get("/api/v1/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/api/v1/ready", async (_req, res) => {
    if (await isReady(gateway, request)) {
      res.json({ status: "ok" });
      return;
    }
    res.status(503).json({ status: "unavailable" });
  });
  return app;
}

// Express's development error handler includes stack traces. Keep them off the wire.
export const handleApiError: express.ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error?.status === 413 ? 413 : error?.status === 400 ? 400 : 503;
  res.status(status).json({
    success: false,
    error: status === 503 ? "SERVICE_UNAVAILABLE" : "INVALID_INPUT",
    requestId: res.get("X-Request-Id"),
  });
};
