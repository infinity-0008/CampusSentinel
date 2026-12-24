import { MongoClient } from "mongodb";
import { createApp } from "./app.js";
import { authRouter } from "./auth.js";

const { GATEWAY_URL, MONGO_URI } = process.env;
if (!GATEWAY_URL || !MONGO_URI) throw Error("Missing gateway or database configuration");
const client = await new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 5000 }).connect();
const app = createApp(GATEWAY_URL);
app.use("/api/v1/auth", await authRouter(client));
app.listen(3000, "0.0.0.0");
