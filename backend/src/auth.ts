import { availableCourses } from "./scope.js";
import express from "express";
import { randomBytes, randomInt, randomUUID, createHmac } from "node:crypto";
import { writeFile, mkdir, rm } from "node:fs/promises";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import type { MongoClient, Document } from "mongodb";
import { limiter, normalizeLogin, permits, validPassword } from "./policy.js";

type Row = Document & { _id: string };
const institutionId = "INS001";
const issuer = "campus-sentinel";
const audience = "campus-web";
const minute = 60000;
function supportedAccount(user: Row | null): user is Row {
  return (
    !!user &&
    ["ADMIN", "TEACHER", "STUDENT"].includes(user.role) &&
    typeof user.sourceId === "string" &&
    !!user.sourceId
  );
}

// Local synthetic demo only. A restart deliberately invalidates outstanding tokens.
export async function authRouter(client: MongoClient) {
  if (process.env.AUTH_MODE !== "mock" || process.env.NODE_ENV === "production") {
    throw Error("Only isolated mock authentication is configured");
  }
  const secret = randomBytes(32);
  const pepper = randomBytes(32);
  const digest = (id: string, code: string) =>
    createHmac("sha256", pepper)
      .update(id + ":" + code)
      .digest("hex");
  const db = client.db("campus_sentinel");
  const collection = (name: string) => db.collection<Row>(name);
  const erp = (name: string) => client.db("college_erp").collection<Row>(name);
  const users = collection("users"),
    sessions = collection("sessions");
  const challenges = collection("otp_challenges");
  const dummy = await bcrypt.hash(randomUUID(), 12);
  const router = express.Router();
  const allow = limiter(10, 5 * minute);
  const traffic = limiter(120, minute);
  const inbox = "/tmp/mock-sms";
  await mkdir(inbox, { recursive: true, mode: 0o700 });
  const timers = new Map<string, NodeJS.Timeout>();
  function expireMock(id: string) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    return rm(inbox + "/" + id, { force: true });
  }
  router.use(express.json({ limit: "4kb" }));
  router.use((req, res, next) => {
    if (!traffic(req.socket.remoteAddress ?? "local")) {
      res.sendStatus(429);
      return;
    }
    if (req.method === "POST" && req.path !== "/logout") {
      const id = normalizeLogin(req.body?.loginId);
      if (!id) {
        res.sendStatus(400);
        return;
      }
      if (!allow(req.path.toLowerCase().replace(/\/+$/, "") + ":" + id)) {
        res.sendStatus(429);
        return;
      }
      res.locals.id = id;
    }
    next();
  });

  router.post("/otp", async (req, res) => {
    const purpose = req.body.purpose;
    if (purpose !== "activate" && purpose !== "reset") {
      res.sendStatus(400);
      return;
    }
    const accepted = () => res.status(202).json({ message: "If eligible, a code will be sent." });
    const user = await users.findOne({
      institutionId,
      loginId: res.locals.id,
      enabled: true,
      status: purpose === "activate" ? "PENDING_ACTIVATION" : "ACTIVE",
    });
    if (!user || user.mobileRef !== "mock:" + user.sourceId) {
      accepted();
      return;
    }
    const code = String(randomInt(100000, 1000000));
    const now = Date.now();
    try {
      await challenges.updateOne(
        { _id: user._id, resendAt: { $lte: new Date(now) } },
        {
          $set: {
            institutionId,
            userId: user._id,
            purpose,
            version: user.version,
            mobileRef: user.mobileRef,
            digest: digest(user._id, code),
            attempts: 0,
            expiresAt: new Date(now + 5 * minute),
            resendAt: new Date(now + minute),
          },
        },
        { upsert: true },
      );
    } catch (err) {
      // The unique _id also locks concurrent sends during the cooldown.
      if ((err as { code?: number }).code !== 11000) throw err;
      accepted();
      return;
    }
    // Private container-only mock delivery. Never return codes through HTTP.
    await writeFile(inbox + "/" + user.loginId, code, { mode: 0o600 });
    clearTimeout(timers.get(user.loginId));
    timers.set(
      user.loginId,
      setTimeout(() => {
        void expireMock(user.loginId).catch(() => console.warn("Mock inbox cleanup failed"));
      }, 5 * minute).unref(),
    );
    accepted();
  });

  router.post("/password", async (req, res) => {
    const { purpose, code, password } = req.body;
    if (
      !validPassword(password) ||
      typeof code !== "string" ||
      !/^\d{6}$/.test(code) ||
      !["activate", "reset"].includes(purpose)
    ) {
      res.sendStatus(400);
      return;
    }
    const user = await users.findOne({
      institutionId,
      loginId: res.locals.id,
      enabled: true,
      status: purpose === "activate" ? "PENDING_ACTIVATION" : "ACTIVE",
    });
    if (!user) {
      res.sendStatus(401);
      return;
    }
    const filter = {
      _id: user._id,
      purpose,
      version: user.version,
      mobileRef: user.mobileRef,
      attempts: { $lt: 5 },
      expiresAt: { $gt: new Date() },
    };
    const challenge = await challenges.findOneAndDelete({
      ...filter,
      digest: digest(user._id, code),
    });
    if (!challenge) {
      await challenges.updateOne(filter, { $inc: { attempts: 1 } });
      res.sendStatus(401);
      return;
    }
    await expireMock(user.loginId);
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await users.updateOne(
      {
        _id: user._id,
        enabled: true,
        version: user.version,
        mobileRef: user.mobileRef,
        status: user.status,
      },
      { $set: { status: "ACTIVE", passwordHash }, $inc: { version: 1 } },
    );
    if (!result.modifiedCount) {
      res.sendStatus(409);
      return;
    }
    await sessions.deleteMany({ userId: user._id, version: user.version });
    await collection("audit_logs").insertOne({
      _id: randomUUID(),
      institutionId,
      actorId: user._id,
      action: purpose,
      requestId: res.get("X-Request-Id"),
      createdAt: new Date(),
    });
    res.sendStatus(204);
  });

  router.post("/login", async (req, res) => {
    const user = await users.findOne({
      institutionId,
      loginId: res.locals.id,
      status: "ACTIVE",
      enabled: true,
    });
    const password = req.body.password;
    const correct = await bcrypt.compare(
      validPassword(password) ? password : "",
      user?.passwordHash ?? dummy,
    );
    if (!correct || !supportedAccount(user) || !validPassword(password)) {
      res.sendStatus(401);
      return;
    }
    const sid = randomUUID();
    await sessions.insertOne({
      _id: sid,
      institutionId,
      userId: user._id,
      version: user.version,
      expiresAt: new Date(Date.now() + 15 * minute),
    });
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(user._id)
      .setJti(sid)
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(secret);
    res.json({ token, role: user.role, expiresIn: 900 });
  });

  const authenticate: express.RequestHandler = async (req, res, next) => {
    const token = req.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) {
      res.sendStatus(401);
      return;
    }
    const verified = await jwtVerify(token, secret, {
      issuer,
      audience,
      algorithms: ["HS256"],
    }).catch(() => null);
    const payload = verified?.payload;
    if (!payload?.jti || !payload.sub) {
      res.sendStatus(401);
      return;
    }
    const session = await sessions.findOne({
      _id: payload.jti,
      institutionId,
      userId: payload.sub,
      expiresAt: { $gt: new Date() },
    });
    if (!session) {
      res.sendStatus(401);
      return;
    }
    const user = await users.findOne(
      {
        _id: payload.sub,
        institutionId,
        enabled: true,
        status: "ACTIVE",
        version: session.version,
      },
      { projection: { passwordHash: 0 } },
    );
    if (!supportedAccount(user)) {
      res.sendStatus(401);
      return;
    }
    res.locals.user = user;
    res.locals.sid = session._id;
    next();
  };
  router.use(authenticate);
  router.get("/workspace", async (req, res) => {
    const actor = res.locals.user;
    const term = await erp("academic_terms").findOne({ institutionId, active: true });
    if (!term) {
      res.sendStatus(404);
      return;
    }
    const filter = { institutionId, termId: term._id };
    const sections = await erp("sections").find(filter).sort({ _id: 1 }).toArray();
    const courses = await erp("subject_offerings").find(filter).toArray();
    let enrollment: string | undefined;
    let assignments: string[] = [],
      batches: string[] = [];
    if (actor.role === "STUDENT") {
      enrollment = (await erp("enrollments").findOne({ ...filter, studentId: actor.sourceId }))
        ?.sectionId;
    } else if (actor.role === "TEACHER") {
      const departments = await erp("departments").distinct("_id", {
        institutionId,
        hodId: actor.sourceId,
      });
      const programs = await erp("programs").distinct("_id", {
        institutionId,
        departmentId: { $in: departments },
      });
      batches = await erp("batches").distinct("_id", {
        institutionId,
        programId: { $in: programs },
      });
      assignments = await erp("teaching_assignments").distinct("offeringId", {
        institutionId,
        teacherId: actor.sourceId,
        offeringId: { $in: courses.map((c) => c._id) },
      });
    }
    const options = availableCourses(
      actor,
      sections.map(({ _id, coordinatorId, batchId }) => ({ _id, coordinatorId, batchId })),
      courses.map(({ _id, sectionId, subjectId }) => ({ _id, sectionId, subjectId })),
      assignments,
      batches,
      enrollment,
    );
    res.json({ termId: term._id, options, compact: req.cookies?.density === "compact" });
  });
  router.put("/density", (req, res) => {
    const density = req.body?.density;
    if (density !== "compact" && density !== "comfortable") {
      res.sendStatus(400);
      return;
    }
    res
      .cookie("density", density, {
        httpOnly: true,
        sameSite: "strict",
        secure: req.secure,
        path: "/api/v1/auth",
        maxAge: 30 * 86400000,
      })
      .sendStatus(204);
  });
  router.get("/me", (_req, res) => {
    const { loginId, role, sourceId } = res.locals.user;
    res.json({ loginId, role, sourceId });
  });
  router.post("/logout", async (_req, res) => {
    await sessions.deleteOne({ _id: res.locals.sid });
    res.sendStatus(204);
  });

  router.get("/students/:studentId", async (req, res) => {
    const actor = res.locals.user;
    const studentId = req.params.studentId;
    const term = await erp("academic_terms").findOne({ institutionId, active: true });
    const enrollment =
      term && (await erp("enrollments").findOne({ institutionId, studentId, termId: term._id }));
    const section =
      enrollment && (await erp("sections").findOne({ institutionId, _id: enrollment.sectionId }));
    const student = await erp("students").findOne({ institutionId, _id: studentId });
    if (!student || !section) {
      res.sendStatus(403);
      return;
    }
    const batch = await erp("batches").findOne({ institutionId, _id: section.batchId });
    const program =
      batch && (await erp("programs").findOne({ institutionId, _id: batch.programId }));
    const dept =
      program && (await erp("departments").findOne({ institutionId, _id: program.departmentId }));
    const ids = await erp("subject_offerings").distinct("_id", {
      institutionId,
      sectionId: section._id,
    });
    const assignment = await erp("teaching_assignments").findOne({
      institutionId,
      teacherId: actor.sourceId,
      offeringId: { $in: ids },
    });
    if (
      !permits(
        actor,
        {
          institutionId,
          studentId,
          subjectTeacher: assignment?.teacherId,
          coordinator: section.coordinatorId,
          mentor: student.mentorId,
          hod: dept?.hodId,
        },
        "profile",
      )
    ) {
      res.sendStatus(403);
      return;
    }
    res.json({
      studentId,
      name: student.name,
      collegeId: student.collegeId,
      sectionId: section._id,
    });
  });
  return { router, authenticate };
}
