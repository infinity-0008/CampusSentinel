import { mountRecords } from "./records.js";
import { MongoClient } from "mongodb";
import { createApp, handleApiError } from "./app.js";
import { authRouter } from "./auth.js";

const { GATEWAY_URL, MONGO_URI } = process.env;
if (!GATEWAY_URL || !MONGO_URI) throw Error("Missing gateway or database configuration");
const client = await new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 5000 }).connect();
const app = createApp(GATEWAY_URL);
const { router, authenticate } = await authRouter(client);
app.use("/api/v1/auth", router);
mountRecords(app, client, GATEWAY_URL, process.env.GATEWAY_SERVICE_KEY ?? "", authenticate);
app.use(handleApiError);
app.listen(3000, "0.0.0.0");
