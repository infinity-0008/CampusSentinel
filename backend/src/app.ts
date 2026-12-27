import cookieParser from "cookie-parser";
import { isReady } from "./probe.js";
import express from "express";
import { randomUUID } from "node:crypto";

export function createApp(gateway: string, request = fetch) {
  const app = express();
  app.disable("x-powered-by");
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
