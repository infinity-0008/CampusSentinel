import { createApp } from "./app.js";

const gateway = process.env.GATEWAY_URL;
if (!gateway) throw new Error("Missing GATEWAY_URL");
createApp(gateway).listen(3000, "0.0.0.0");
