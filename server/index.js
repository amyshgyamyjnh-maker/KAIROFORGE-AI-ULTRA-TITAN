import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, createHash } from "node:crypto";
import { generateText, testProvider, textProviders, upstreamError, providerFetch, ProviderError } from "./providers.js";
import { geminiLiveSession, normalizeVoiceOptions, voiceInstructions, VOICE_PROFILES } from "./voice.js";
import { buildCodeLabPrompt, extractCode, lineDiff, syntaxCheck, CODE_LAB_FILE_LIMIT, CODE_LAB_INSTRUCTION_LIMIT } from "./codelab.js";
import { backupTools } from "./backup.js";
import { workspaceRoutes } from "./workspace.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const env = process.env;
const port = Number(env.PORT || 8787);
const isProduction = env.NODE_ENV === "production";
if (isProduction && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
  throw new Error("Production requires a JWT_SECRET of at least 32 characters");
}
// Railway provides the public domain, so APP_ORIGIN is only needed to override it.
const railwayOrigins = env.RAILWAY_PUBLIC_DOMAIN
  ? [`https://${env.RAILWAY_PUBLIC_DOMAIN}`,"https://localhost","capacitor://localhost"]
  : [];
// On a single-server install without APP_ORIGIN, production still restricts API
// access to the serving host itself (handled in the CORS middleware below).
const jwtSecret = env.JWT_SECRET || randomBytes(32).toString("base64url");
const allowedOrigins = env.APP_ORIGIN
  ? env.APP_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean)
  : railwayOrigins.length
    ? railwayOrigins
    : isProduction
      ? []
      : ["http://localhost:5173","http://127.0.0.1:5173","https://localhost","capacitor://localhost"];
// An attached Railway volume is used automatically so data survives redeploys.
const databasePath = path.resolve(root, env.DATABASE_PATH
  || (env.RAILWAY_VOLUME_MOUNT_PATH
    ? path.join(env.RAILWAY_VOLUME_MOUNT_PATH,"kairoforge.sqlite")
    : "./data/kairoforge.sqlite"));
// OpenAI retired its Videos API on 2026-09-24; only a compatible provider can serve video now.
const videoApiBase = (env.OPENAI_VIDEO_API_BASE || "").replace(/\/$/, "");
const videoAvailable = () => Boolean(env.OPENAI_API_KEY && videoApiBase);
const videoUnavailableMessage = "Video generation is unavailable: OpenAI retired its Videos API on 24 September 2026. A compatible provider (OPENAI_VIDEO_API_BASE) is required.";
const providerTimeout = () => AbortSignal.timeout(90_000);
const version = JSON.parse(fs.readFileSync(path.join(root,"package.json"),"utf8")).version;
fs.mkdirSync(path.dirname(databasePath), {recursive:true});
const db = new DatabaseSync(databasePath);
const backups = backupTools(databasePath);
// Copy an existing database before its schema is changed.
const columns = db.prepare("PRAGMA table_info(users)").all().map((column) => column.name);
if (columns.length && !columns.includes("token_version")) backups.create(db,"premigration");

db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT 'New conversation',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, date),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS monthly_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, month),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS video_jobs (
    job_id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    conversation_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER,
    action TEXT NOT NULL,
    target_id INTEGER,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS project_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    content BLOB NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS integration_tests (
    provider TEXT PRIMARY KEY,
    ok INTEGER NOT NULL,
    message TEXT NOT NULL,
    tested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS error_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    category TEXT NOT NULL,
    user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    prompt TEXT NOT NULL,
    url TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    size TEXT NOT NULL DEFAULT '1024x1024',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS voice_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    provider TEXT NOT NULL,
    voice TEXT NOT NULL,
    dialect TEXT NOT NULL,
    speed REAL NOT NULL DEFAULT 1,
    pitch INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

if (!db.prepare("PRAGMA table_info(users)").all().some((column) => column.name === "token_version")) {
  db.exec("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0");
}

const defaultSettings = {
  freeDailyLimit:"5",
  freeMonthlyLimit:"150",
  guestDailyLimit:"5",
  guestMonthlyLimit:"50",
};
for (const [key,value] of Object.entries(defaultSettings)) {
  db.prepare("INSERT OR IGNORE INTO system_settings(key,value) VALUES(?,?)").run(key,value);
}

// Creates the owner once. An existing account's password is never overwritten.
async function seedOwner() {
  if (!env.OWNER_EMAIL || !env.OWNER_PASSWORD) return;
  const email = env.OWNER_EMAIL.trim().toLowerCase();
  const existing = db.prepare("SELECT id,role,password_hash FROM users WHERE email = ?").get(email);
  if (existing) {
    if (existing.role === "owner") return;
    // Promote only when the account proves it knows the configured password.
    if (await bcrypt.compare(env.OWNER_PASSWORD,existing.password_hash)) {
      db.prepare("UPDATE users SET role = 'owner' WHERE id = ?").run(existing.id);
    } else {
      console.warn("OWNER_EMAIL belongs to an account with a different password; it was not promoted.");
    }
    return;
  }
  db.prepare(
    "INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)"
  ).run("Owner", email, await bcrypt.hash(env.OWNER_PASSWORD, 12), "owner");
}

const app = express();
app.disable("x-powered-by");
// Behind Railway's proxy, rate limits must key on the visitor, not on the proxy.
if (env.RAILWAY_ENVIRONMENT_ID) app.set("trust proxy",1);
app.use(helmet({
  crossOriginEmbedderPolicy:false,
  contentSecurityPolicy:{directives:{
    "img-src":["'self'","data:","blob:","https:"],
    "media-src":["'self'","blob:"],
    "connect-src":["'self'",env.OPENAI_REALTIME_API_BASE || "https://api.openai.com","https://generativelanguage.googleapis.com","wss://generativelanguage.googleapis.com"],
  }},
}));
// Same-host requests are allowed in production when no explicit origin list is set,
// so a self-hosted deployment works while other websites stay blocked.
app.use((req,res,next) => {
  const host = req.get("host");
  const selfOnly = isProduction && !env.APP_ORIGIN && !railwayOrigins.length;
  cors({
    origin(origin,callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null,true);
      if (selfOnly && host) {
        try { if (new URL(origin).host === host) return callback(null,true); } catch {}
      }
      callback(null,false);
    },
    credentials:true,
  })(req,res,next);
});
app.use(express.json({limit:"2mb"}));
app.use("/api/", rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders:true,
  legacyHeaders:false,
  message:{error:"Too many requests. Please wait a minute and try again."},
}));
app.use("/api/auth/", rateLimit({
  windowMs:15 * 60 * 1000,
  limit:20,
  standardHeaders:true,
  legacyHeaders:false,
  message:{error:"Too many authentication attempts. Try again later."},
}));

// Each guest account carries its own quota, so creating them is limited harder.
app.use("/api/auth/guest", rateLimit({
  windowMs:60 * 60 * 1000,
  limit:10,
  standardHeaders:true,
  legacyHeaders:false,
  message:{error:"Too many guest sessions. Create an account or try again later."},
}));

// Express 5 leaves req.body undefined when a request has no parsable body.
app.use("/api/",(req,_res,next) => { req.body ||= {}; next(); });

const upload = multer({
  storage:multer.memoryStorage(),
  limits:{fileSize:20 * 1024 * 1024, files:1},
});

function userToken(user) {
  const {token_version:version} = db.prepare("SELECT token_version FROM users WHERE id = ?").get(user.id);
  return jwt.sign({sub:user.id, ver:version}, jwtSecret, {expiresIn:"30d"});
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({error:"Authentication required"});
  try {
    const payload = jwt.verify(token, jwtSecret, {algorithms:["HS256"]});
    const row = db.prepare("SELECT id,name,email,role,token_version FROM users WHERE id = ?").get(payload.sub);
    if (!row) return res.status(401).json({error:"Account no longer exists"});
    const {token_version:current,...user} = row;
    if ((payload.ver || 0) !== current) return res.status(401).json({error:"Session expired or invalid"});
    req.user = user;
    next();
  } catch {
    return res.status(401).json({error:"Session expired or invalid"});
  }
}

function ownerRequired(req, res, next) {
  if (req.user.role !== "owner") return res.status(403).json({error:"Owner access required"});
  next();
}

function adminRequired(req, res, next) {
  if (!["owner","admin"].includes(req.user.role)) return res.status(403).json({error:"Administrator access required"});
  next();
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function thisMonth() {
  return new Date().toISOString().slice(0, 7);
}

function settingNumber(key, fallback) {
  const row = db.prepare("SELECT value FROM system_settings WHERE key = ?").get(key);
  const value = Number(row?.value);
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

function getOrCreateUsage(userId) {
  const date = today();
  const month = thisMonth();
  db.prepare("INSERT OR IGNORE INTO usage(user_id,date,count) VALUES(?,?,0)").run(userId,date);
  db.prepare("INSERT OR IGNORE INTO monthly_usage(user_id,month,count) VALUES(?,?,0)").run(userId,month);
  return {
    daily: db.prepare("SELECT count FROM usage WHERE user_id = ? AND date = ?").get(userId,date)?.count || 0,
    monthly: db.prepare("SELECT count FROM monthly_usage WHERE user_id = ? AND month = ?").get(userId,month)?.count || 0,
  };
}

function reserveUsage(user, res) {
  if (user.role === "owner") return {date:null,month:null};
  const date = today();
  const month = thisMonth();
  const prefix = user.role === "guest" ? "guest" : "free";
  const reservation = inTransaction(() => {
    const dailyLimit = settingNumber(`${prefix}DailyLimit`,5);
    const monthlyLimit = settingNumber(`${prefix}MonthlyLimit`,prefix === "guest" ? 50 : 150);
    db.prepare("INSERT OR IGNORE INTO usage(user_id,date,count) VALUES(?,?,0)").run(user.id,date);
    db.prepare("INSERT OR IGNORE INTO monthly_usage(user_id,month,count) VALUES(?,?,0)").run(user.id,month);
    const current = {
      daily:db.prepare("SELECT count FROM usage WHERE user_id = ? AND date = ?").get(user.id,date).count,
      monthly:db.prepare("SELECT count FROM monthly_usage WHERE user_id = ? AND month = ?").get(user.id,month).count,
    };
    if (current.daily >= dailyLimit) {
      return {error:`The daily limit of ${dailyLimit} uses has been reached. Try again tomorrow.`};
    }
    if (current.monthly >= monthlyLimit) {
      return {error:`The monthly limit of ${monthlyLimit} uses has been reached. It resets next month.`};
    }
    db.prepare("UPDATE usage SET count = count + 1 WHERE user_id = ? AND date = ?").run(user.id,date);
    db.prepare("UPDATE monthly_usage SET count = count + 1 WHERE user_id = ? AND month = ?").run(user.id,month);
    return {allowed:true};
  });
  if (reservation.error) {
    res.status(429).json({error:reservation.error});
    return false;
  }
  return {date,month};
}

function releaseUsage(user, reservation) {
  if (user.role === "owner" || !reservation) return;
  inTransaction(() => {
    db.prepare("UPDATE usage SET count = MAX(0,count - 1) WHERE user_id = ? AND date = ?").run(user.id,reservation.date);
    db.prepare("UPDATE monthly_usage SET count = MAX(0,count - 1) WHERE user_id = ? AND month = ?").run(user.id,reservation.month);
  });
}

function inTransaction(operation) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function audit(actorId, action, targetId = null, details = null) {
  db.prepare(
    "INSERT INTO audit_logs(actor_id,action,target_id,details) VALUES(?,?,?,?)"
  ).run(actorId, action, targetId, details ? JSON.stringify(details) : null);
}

function recordError(source, userId = null, category = "upstream_failure") {
  db.prepare("INSERT INTO error_logs(source,category,user_id) VALUES(?,?,?)")
    .run(source.slice(0,80),category.slice(0,80),userId);
}

// Only messages written by this server reach the client.
function sendFailure(res,error,source,userId) {
  const expected = error instanceof ProviderError;
  recordError(source,userId,expected ? "upstream_failure" : error?.name || "request_error");
  if (!expected) console.error(`${source} failed (${error?.name || "Error"})`);
  res.status(expected ? error.status : 502).json({error:expected ? error.message : "The request could not be completed"});
}

app.get("/api/health", (_req, res) => {
  try {
    db.prepare("SELECT 1").get();
    res.json({
    status:"ok",
    database:"ok",
    geminiConfigured:Boolean(env.GEMINI_API_KEY),
    openAiConfigured:Boolean(env.OPENAI_API_KEY),
    videoAvailable:videoAvailable(),
    });
  } catch (error) {
    console.error(`Health check failed (${error.name})`);
    res.status(503).json({status:"unavailable",database:"error"});
  }
});

app.post("/api/auth/register", async (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 80);
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (name.length < 2) return res.status(400).json({error:"Name must contain at least 2 characters"});
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Enter a valid email address"});
  if (password.length < 8) return res.status(400).json({error:"Password must contain at least 8 characters"});
  if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
    return res.status(409).json({error:"An account with this email already exists"});
  }
  const passwordHash = await bcrypt.hash(password, 12);
  // Another request may have taken the email while the password was hashing.
  const result = db.prepare(
    "INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING"
  ).run(name,email,passwordHash,"user");
  if (!result.changes) return res.status(409).json({error:"An account with this email already exists"});
  const user = db.prepare("SELECT id,name,email,role FROM users WHERE id = ?").get(result.lastInsertRowid);
  audit(user.id,"account.registered",user.id,{email});
  res.status(201).json({token:userToken(user),user});
});

app.post("/api/auth/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  if (!user || !(await bcrypt.compare(password,user.password_hash))) {
    return res.status(401).json({error:"Incorrect email or password"});
  }
  const publicUser = db.prepare("SELECT id,name,email,role FROM users WHERE id = ?").get(user.id);
  audit(user.id,"account.login",user.id);
  res.json({token:userToken(publicUser),user:publicUser});
});

app.post("/api/auth/guest", async (req, res) => {
  const guestId = randomBytes(16).toString("hex");
  const email = `guest-${guestId}@guest.kairoforge.local`;
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("base64url"),12);
  const result = db.prepare(
    "INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)"
  ).run("Guest",email,passwordHash,"guest");
  const user = db.prepare("SELECT id,name,email,role FROM users WHERE id = ?").get(result.lastInsertRowid);
  audit(user.id,"account.guest_created",user.id);
  res.status(201).json({token:userToken(user),user});
});

app.get("/api/me", authRequired, (req,res) => res.json(req.user));

app.get("/api/usage", authRequired, (req,res) => {
  const usage = getOrCreateUsage(req.user.id);
  if (req.user.role === "owner") {
    return res.json({unlimited:true,daily:null,monthly:null,remainingToday:null,remainingThisMonth:null,limit:null});
  }
  const prefix = req.user.role === "guest" ? "guest" : "free";
  const dailyLimit = settingNumber(`${prefix}DailyLimit`,5);
  const monthlyLimit = settingNumber(`${prefix}MonthlyLimit`,prefix === "guest" ? 50 : 150);
  res.json({
    limit:dailyLimit,
    monthlyLimit,
    dailyUsed:usage.daily,
    monthlyUsed:usage.monthly,
    remainingToday:Math.max(0,dailyLimit-usage.daily),
    remainingThisMonth:Math.max(0,monthlyLimit-usage.monthly),
  });
});

function conversationForUser(userId, conversationId, title) {
  if (conversationId) {
    const conversation = db.prepare(
      "SELECT id FROM conversations WHERE id = ? AND user_id = ?"
    ).get(conversationId,userId);
    if (conversation) return conversation.id;
  }
  const result = db.prepare(
    "INSERT INTO conversations(user_id,title) VALUES(?,?)"
  ).run(userId,title || "New conversation");
  return result.lastInsertRowid;
}

// The last turns of a conversation the user owns, so follow-up questions have context.
function historyFor(userId,conversationId) {
  if (!conversationId) return [];
  const rows = db.prepare(`SELECT m.role,m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id
    WHERE c.id = ? AND c.user_id = ? ORDER BY m.id DESC LIMIT 20`).all(conversationId,userId);
  const history = [];
  let size = 0;
  for (const row of rows) {
    const content = row.content.startsWith("![Generated image]") ? "[generated image]" : row.content;
    size += content.length;
    if (size > 40000) break;
    history.unshift({role:row.role,content});
  }
  return history;
}

const inFlight = new Set();
const modePrompts = {
  writing:"You are a professional writing assistant. Improve clarity and preserve the user's intent.",
  coding:"You are a senior software engineer. Give correct, secure, practical code guidance.",
  review:"You are a meticulous code reviewer. List bugs, security risks and improvements, most serious first.",
  translate:"You are a professional Arabic-English translator. Preserve meaning and natural style.",
  summarize:"You summarize text faithfully. Give the key points in the language of the text.",
  data:"You are a data analyst. Describe patterns, outliers and limits of the data; never invent numbers.",
  math:"You are a patient mathematics and school tutor. Explain steps clearly.",
};

app.post("/api/chat", authRequired, async (req,res) => {
  const prompt = String(req.body.prompt || "").trim();
  if (!prompt) return res.status(400).json({error:"Prompt is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([req.user.id,req.body.conversationId || 0,req.body.mode || "",prompt])).digest("hex");
  if (inFlight.has(fingerprint)) return res.status(409).json({error:"This request is already being processed"});
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  inFlight.add(fingerprint);
  const tone = req.body.mode === "translate" ? "" :
    `Reply in the language the user writes in. If the user writes in Arabic, answer in Arabic; when the message uses Iraqi dialect, answer in a warm Iraqi dialect. Never translate the user's message into another language unless the request is translation.\n\n`;
  const prefix = `${tone}${Object.hasOwn(modePrompts,req.body.mode) ? `${modePrompts[req.body.mode]}\n\n` : ""}`;
  let providerSucceeded = false;
  try {
    const {text,provider,model} = await generateText(
      [...historyFor(req.user.id,req.body.conversationId),{role:"user",content:prefix + prompt}],
      {provider:req.body.provider},
    );
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,prompt.slice(0,60));
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"user",prompt);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",text);
    audit(req.user.id,"ai.chat",conversationId,{mode:req.body.mode || "chat",model});
    res.json({text,conversationId,provider,model});
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    sendFailure(res,error,"chat",req.user.id);
  } finally {
    inFlight.delete(fingerprint);
  }
});

app.post("/api/analyze", authRequired, upload.single("file"), async (req,res) => {
  const prompt = String(req.body.prompt || "Analyze this file in detail.").trim();
  if (!req.file) return res.status(400).json({error:"A file is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  const isImageOrPdf = ["image/png","image/jpeg","image/webp","image/heic","image/heif","application/pdf"].includes(req.file.mimetype);
  const isText = req.file.mimetype.startsWith("text/") ||
    /\.(txt|md|csv|json|js|ts|html|css|xml|yaml|yml)$/i.test(req.file.originalname);
  if (!isImageOrPdf && !isText) {
    return res.status(415).json({error:"This file type is not supported for direct document analysis"});
  }
  if (isImageOrPdf && !env.GEMINI_API_KEY) {
    return res.status(503).json({error:"Image and PDF analysis requires GEMINI_API_KEY"});
  }
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const request = isImageOrPdf ? prompt
      : `Analyze the following uploaded file named "${req.file.originalname}".\n\n${req.file.buffer.toString("utf8").slice(0,150000)}\n\nUser request: ${prompt}`;
    const parts = isImageOrPdf ? [{inlineData:{mimeType:req.file.mimetype,data:req.file.buffer.toString("base64")}}] : [];
    const {text,provider,model} = await generateText([{role:"user",content:request}],{provider:req.body.provider || undefined,parts});
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,`Analysis: ${req.file.originalname}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"user",`[File: ${req.file.originalname}] ${prompt}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",text);
    audit(req.user.id,"file.analyzed",conversationId,{fileName:req.file.originalname});
    res.json({text,conversationId,provider,model});
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    sendFailure(res,error,"analyze",req.user.id);
  }
});

app.post("/api/image", authRequired, async (req,res) => {
  const prompt = String(req.body.prompt || "").trim();
  if (!prompt) return res.status(400).json({error:"Image description is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  if (!env.OPENAI_API_KEY) {
    return res.status(503).json({error:"Image generation is not configured. Add OPENAI_API_KEY to the server environment."});
  }
  const size = ["1024x1024","1536x1024","1024x1536","1792x1024","1024x1792","auto"].includes(req.body.size)
    ? req.body.size
    : "1024x1024";
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const response = await providerFetch("OpenAI","https://api.openai.com/v1/images/generations",{
      method:"POST",
      headers:{
        Authorization:`Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type":"application/json",
      },
      body:JSON.stringify({
        model:env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare",
        prompt,
        size,
      }),
    },180_000);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw upstreamError("OpenAI",response.status);
    const item = data.data?.[0];
    if (!item) throw new ProviderError("The image provider returned no image");
    const imageUrl = item.url || (item.b64_json ? `data:image/png;base64,${item.b64_json}` : "");
    if (!imageUrl) throw new ProviderError("The image provider returned an unsupported response");
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,"Image generation");
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"user",`Generate image: ${prompt}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",`![Generated image](${imageUrl})`);
    const model = env.OPENAI_IMAGE_MODEL || "gpt-image-2.6-flare";
    const {lastInsertRowid} = db.prepare("INSERT INTO images(user_id,prompt,url,model,size) VALUES(?,?,?,?,?)")
      .run(req.user.id,prompt,imageUrl,model,size);
    const id = Number(lastInsertRowid);
    audit(req.user.id,"image.generated",id);
    res.json({imageUrl,id,conversationId,model,size});
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    sendFailure(res,error,"image",req.user.id);
  }
});

app.get("/api/images", authRequired, (req,res) => {
  res.json(db.prepare(
    "SELECT id,prompt,url,model,size,created_at FROM images WHERE user_id=? ORDER BY id DESC LIMIT 200"
  ).all(req.user.id));
});

// Streams the stored image through the server so the API key and provider link stay private.
app.get("/api/images/:id/download", authRequired, async (req,res) => {
  const image = db.prepare("SELECT id,url FROM images WHERE id=? AND user_id=?").get(req.params.id,req.user.id);
  if (!image) return res.status(404).json({error:"Image not found"});
  try {
    let buffer, contentType;
    if (image.url.startsWith("data:image/")) {
      const match = image.url.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
      if (!match) throw new ProviderError("The stored image data is not readable");
      contentType = match[1];
      buffer = Buffer.from(match[2],"base64");
    } else if (/^https:\/\//i.test(image.url)) {
      const response = await providerFetch("Image provider",image.url,{},30_000);
      if (!response.ok) throw new ProviderError("Could not download the stored image from the provider.");
      const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!type.startsWith("image/")) throw new ProviderError("The stored image link did not return an image.");
      buffer = Buffer.from(await response.arrayBuffer());
      contentType = type;
    } else {
      throw new ProviderError("This image link cannot be downloaded by the server.");
    }
    if (buffer.length > 20 * 1024 * 1024) throw new ProviderError("The stored image is too large to download.");
    const extension = contentType === "image/jpeg" ? ".jpg" : contentType === "image/webp" ? ".webp" : contentType === "image/gif" ? ".gif" : ".png";
    res.attachment(`kairoforge-image-${image.id}${extension}`);
    res.set({"Content-Type":contentType,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
    res.send(buffer);
  } catch (error) {
    sendFailure(res,error,"image_download",req.user.id);
  }
});

app.delete("/api/images/:id", authRequired, (req,res) => {
  const result = db.prepare("DELETE FROM images WHERE id=? AND user_id=?").run(req.params.id,req.user.id);
  if (!result.changes) return res.status(404).json({error:"Image not found"});
  audit(req.user.id,"image.deleted",Number(req.params.id));
  res.status(204).end();
});

app.post("/api/video", authRequired, async (req,res) => {
  const prompt = String(req.body.prompt || "").trim();
  if (!prompt) return res.status(400).json({error:"Video description is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  if (!videoAvailable()) return res.status(503).json({error:videoUnavailableMessage});
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const response = await fetch(`${videoApiBase}/videos`,{
      method:"POST",
      signal:providerTimeout(),
      headers:{
        Authorization:`Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type":"application/json",
      },
      body:JSON.stringify({
        model:env.OPENAI_VIDEO_MODEL || "sora-2",
        prompt,
        size:req.body.size || "1280x720",
        seconds:req.body.seconds || 8,
      }),
    });
    const data = await response.json();
    if (!response.ok) throw upstreamError("The video provider",response.status);
    if (!data.id) throw new ProviderError("Video generation started but no job ID was returned");
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,"Video generation");
    db.prepare("INSERT INTO video_jobs(job_id,user_id,conversation_id) VALUES(?,?,?)").run(data.id,req.user.id,conversationId);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"user",`Generate video: ${prompt}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",`Video generation job ${data.id} started.`);
    audit(req.user.id,"video.started",conversationId,{jobId:data.id});
    res.status(202).json({
      videoUrl:null,
      jobId:data.id,
      status:data.status || "queued",
      message:`Video generation started. Job ID: ${data.id}`,
      conversationId,
    });
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    sendFailure(res,error,"video",req.user.id);
  }
});

app.get("/api/video/:id", authRequired, async (req,res) => {
  if (!videoAvailable()) return res.status(503).json({error:videoUnavailableMessage});
  const job = db.prepare("SELECT job_id FROM video_jobs WHERE job_id = ? AND user_id = ?").get(req.params.id,req.user.id);
  if (!job) return res.status(404).json({error:"Video job not found"});
  try {
    const response = await fetch(`${videoApiBase}/videos/${encodeURIComponent(req.params.id)}`,{
      signal:providerTimeout(),
      headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`},
    });
    const data = await response.json();
    if (!response.ok) throw upstreamError("The video provider",response.status);
    res.json({
      id:data.id,
      status:data.status,
      progress:data.progress,
      expiresAt:data.expires_at,
      contentUrl:data.status === "completed" ? `/api/video/${encodeURIComponent(data.id)}/content` : null,
    });
  } catch (error) {
    sendFailure(res,error,"video_status",req.user.id);
  }
});

app.get("/api/video/:id/content", authRequired, async (req,res) => {
  if (!videoAvailable()) return res.status(503).json({error:videoUnavailableMessage});
  const job = db.prepare("SELECT job_id FROM video_jobs WHERE job_id = ? AND user_id = ?").get(req.params.id,req.user.id);
  if (!job) return res.status(404).json({error:"Video job not found"});
  try {
    const response = await fetch(`${videoApiBase}/videos/${encodeURIComponent(job.job_id)}/content`,{
      headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`},
      signal:AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      throw upstreamError("The video provider",response.status);
    }
    res.set("Content-Type",response.headers.get("content-type") || "video/mp4");
    res.set("Cache-Control","private, no-store");
    res.send(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    sendFailure(res,error,"video_content",req.user.id);
  }
});

// A dropped call may resume a few times without using quota again.
const resumes = new Map();
function recordVoice(userId,provider,options) {
  db.prepare("INSERT INTO voice_sessions(user_id,provider,voice,dialect,speed,pitch) VALUES(?,?,?,?,?,?)")
    .run(userId,provider,options.voice,options.dialect,options.speed,options.pitch);
}

async function geminiVoice(req,res) {
  const handle = typeof req.body?.resume === "string" ? req.body.resume.slice(0,4000) : "";
  const options = normalizeVoiceOptions(req.body);
  const window = resumes.get(req.user.id);
  const free = Boolean(handle && window && window.left > 0 && window.until > Date.now());
  const reservation = free ? null : reserveUsage(req.user,res);
  if (!free && !reservation) return;
  try {
    const session = await geminiLiveSession(handle,options);
    if (free) window.left -= 1;
    else resumes.set(req.user.id,{left:5,until:Date.now() + 15 * 60 * 1000});
    recordVoice(req.user.id,"gemini",options);
    audit(req.user.id,free ? "voice.resume" : "voice.session",null);
    res.json(session);
  } catch (error) {
    releaseUsage(req.user,reservation);
    sendFailure(res,error,"voice",req.user.id);
  }
}

app.get("/api/voice/history", authRequired, (req,res) => {
  res.json(db.prepare(
    "SELECT id,provider,voice,dialect,speed,pitch,created_at FROM voice_sessions WHERE user_id=? ORDER BY id DESC LIMIT 50"
  ).all(req.user.id));
});

app.post("/api/voice/session", authRequired, async (req,res) => {
  if (env.GEMINI_API_KEY) return geminiVoice(req,res);
  if (!env.OPENAI_API_KEY) {
    return res.status(503).json({error:"Real-time voice is not configured. Add OPENAI_API_KEY or GEMINI_API_KEY to the server environment."});
  }
  const options = normalizeVoiceOptions(req.body);
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const response = await fetch("https://api.openai.com/v1/realtime/client_secrets",{
      method:"POST",
      signal:providerTimeout(),
      headers:{
        Authorization:`Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type":"application/json",
      },
      body:JSON.stringify({
        session:{
          type:"realtime",
          model:env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1-mini",
          audio:{output:{voice:VOICE_PROFILES[options.voice].openai}},
          instructions:voiceInstructions(options),
        },
      }),
    });
    const data = await response.json();
    if (!response.ok) throw upstreamError("OpenAI",response.status);
    if (!data.value) throw new ProviderError("Realtime provider returned no ephemeral client secret");
    providerSucceeded = true;
    recordVoice(req.user.id,"openai",options);
    audit(req.user.id,"voice.session",null);
    res.json({
      provider:"openai",
      clientSecret:data.value,
      apiBase:env.OPENAI_REALTIME_API_BASE || "https://api.openai.com",
      voice:options,
    });
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    sendFailure(res,error,"voice",req.user.id);
  }
});

// TITAN Code Lab: proposes a complete updated file and returns a diff for approval.
app.post("/api/code-lab/suggest", authRequired, async (req,res) => {
  const instruction = String(req.body.instruction || "").trim();
  if (!instruction) return res.status(400).json({error:"Describe the change you want"});
  if (instruction.length > CODE_LAB_INSTRUCTION_LIMIT) {
    return res.status(413).json({error:"Instruction is too long (4,000 characters max)"});
  }
  const file = db.prepare("SELECT id,name,mime,content,project_id FROM project_files WHERE id=? AND user_id=?")
    .get(req.body.fileId,req.user.id);
  if (!file) return res.status(404).json({error:"File not found"});
  if (file.mime !== "text/plain") return res.status(415).json({error:"Code Lab can read only text files"});
  const before = Buffer.from(file.content).toString("utf8");
  if (before.length > CODE_LAB_FILE_LIMIT) {
    return res.status(413).json({error:"This file is too large for Code Lab (60,000 characters max)"});
  }
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const result = await generateText(buildCodeLabPrompt(file.name,before,instruction),{provider:req.body.provider});
    const after = extractCode(result.text);
    if (after === null) throw new ProviderError("The model did not return a fenced code block. Try a clearer instruction.");
    if (after.length > 2 * 1024 * 1024) throw new ProviderError("The suggested file is too large.");
    providerSucceeded = true;
    const diff = lineDiff(before,after);
    audit(req.user.id,"codelab.suggested",file.id);
    res.json({
      fileId:file.id,projectId:file.project_id,name:file.name,
      before,after,changed:before !== after,
      provider:result.provider,model:result.model,diff,
    });
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    sendFailure(res,error,"codelab_suggest",req.user.id);
  }
});

// TITAN Code Lab: parses JavaScript/JSON files safely; user code is never executed.
app.post("/api/code-lab/check", authRequired, async (req,res) => {
  const project = db.prepare("SELECT id FROM projects WHERE id=? AND user_id=?").get(req.body.projectId,req.user.id);
  if (!project) return res.status(404).json({error:"Project not found"});
  const files = db.prepare("SELECT id,name,mime,content FROM project_files WHERE project_id=? AND user_id=? ORDER BY name")
    .all(project.id,req.user.id).slice(0,200);
  const results = [];
  for (const file of files) {
    if (file.mime !== "text/plain") continue;
    const result = await syntaxCheck(file.name,Buffer.from(file.content).toString("utf8"));
    if (result.skipped) continue;
    results.push({fileId:file.id,name:file.name,ok:result.ok,error:result.error});
  }
  const failed = results.filter((item) => !item.ok).length;
  res.json({projectId:project.id,checked:results.length,passed:results.length - failed,failed,results});
});

app.get("/api/conversations", authRequired, (req,res) => {
  const rows = db.prepare(
    "SELECT id,title,created_at FROM conversations WHERE user_id = ? ORDER BY created_at DESC"
  ).all(req.user.id);
  res.json(rows);
});

app.get("/api/conversations/:id", authRequired, (req,res) => {
  const conversation = db.prepare(
    "SELECT id FROM conversations WHERE id = ? AND user_id = ?"
  ).get(req.params.id,req.user.id);
  if (!conversation) return res.status(404).json({error:"Conversation not found"});
  const messages = db.prepare(
    "SELECT role,content,created_at FROM messages WHERE conversation_id = ? ORDER BY id ASC"
  ).all(req.params.id);
  res.json(messages);
});

app.delete("/api/conversations/:id", authRequired, (req,res) => {
  const result = db.prepare(
    "DELETE FROM conversations WHERE id = ? AND user_id = ?"
  ).run(req.params.id,req.user.id);
  if (!result.changes) return res.status(404).json({error:"Conversation not found"});
  res.status(204).end();
});

app.get("/api/admin/users", authRequired, adminRequired, (_req,res) => {
  const users = db.prepare(
    "SELECT id,name,email,role,created_at FROM users ORDER BY created_at DESC"
  ).all();
  res.json(users);
});

app.post("/api/admin/users/:id/role", authRequired, ownerRequired, (req,res) => {
  const role = String(req.body.role || "").trim();
  if (!["user","guest","admin","owner"].includes(role)) return res.status(400).json({error:"Role must be user, guest, admin, or owner"});
  if (Number(req.params.id) === req.user.id && role !== "owner") {
    return res.status(400).json({error:"The owner account cannot lose owner role"});
  }
  const result = db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role,req.params.id);
  if (!result.changes) return res.status(404).json({error:"User not found"});
  audit(req.user.id,"user.role_updated",Number(req.params.id),{role});
  res.json({message:"User role updated"});
});

app.delete("/api/admin/users/:id", authRequired, adminRequired, (req,res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({error:"You cannot delete your own account"});
  const target = db.prepare("SELECT role FROM users WHERE id = ?").get(req.params.id);
  if (req.user.role !== "owner" && target && !["user","guest"].includes(target.role)) {
    return res.status(403).json({error:"Owner access required"});
  }
  const result = db.prepare("DELETE FROM users WHERE id = ?").run(req.params.id);
  if (!result.changes) return res.status(404).json({error:"User not found"});
  audit(req.user.id,"user.deleted",Number(req.params.id));
  res.status(204).end();
});

app.get("/api/admin/settings", authRequired, ownerRequired, (_req,res) => {
  const rows = db.prepare("SELECT key,value FROM system_settings ORDER BY key").all();
  res.json(Object.fromEntries(rows.map((row)=>[row.key,row.value])));
});

app.put("/api/admin/settings", authRequired, ownerRequired, (req,res) => {
  const allowed = new Set(["freeDailyLimit","freeMonthlyLimit","guestDailyLimit","guestMonthlyLimit"]);
  const updates = {};
  for (const [key,value] of Object.entries(req.body || {})) {
    if (!allowed.has(key)) continue;
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 0 || number > 100000) {
      return res.status(400).json({error:`${key} must be a whole number from 0 to 100000`});
    }
    updates[key] = String(number);
  }
  if (!Object.keys(updates).length) return res.status(400).json({error:"No valid quota settings provided"});
  inTransaction(() => {
    for (const [key,value] of Object.entries(updates)) {
      db.prepare("INSERT INTO system_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key,value);
      audit(req.user.id,"system.setting_updated",null,{key,value});
    }
  });
  res.json({message:"Quota settings updated",settings:updates});
});

app.get("/api/admin/stats", authRequired, adminRequired, (_req,res) => {
  const date = today();
  const month = thisMonth();
  res.json({
    users:db.prepare("SELECT COUNT(*) AS count FROM users").get().count,
    guests:db.prepare("SELECT COUNT(*) AS count FROM users WHERE role='guest'").get().count,
    conversations:db.prepare("SELECT COUNT(*) AS count FROM conversations").get().count,
    messages:db.prepare("SELECT COUNT(*) AS count FROM messages").get().count,
    dailyUses:db.prepare("SELECT COALESCE(SUM(count),0) AS count FROM usage WHERE date=?").get(date).count,
    monthlyUses:db.prepare("SELECT COALESCE(SUM(count),0) AS count FROM monthly_usage WHERE month=?").get(month).count,
  });
});

app.get("/api/admin/audit", authRequired, adminRequired, (_req,res) => {
  const rows = db.prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500").all();
  res.json(rows);
});

app.get("/api/admin/errors", authRequired, adminRequired, (_req,res) => {
  const rows = db.prepare("SELECT id,source,category,user_id,created_at FROM error_logs ORDER BY id DESC LIMIT 500").all();
  res.json(rows);
});

app.put("/api/admin/announcement", authRequired, ownerRequired, (req,res) => {
  const message = String(req.body.message || "").trim().slice(0,500);
  db.prepare("INSERT INTO system_settings(key,value) VALUES('announcement',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(message);
  audit(req.user.id,"system.announcement_updated");
  res.json({message:message ? "Announcement published" : "Announcement cleared"});
});

app.post("/api/admin/providers/:id/test", authRequired, ownerRequired, async (req,res) => {
  if (!Object.hasOwn(textProviders,req.params.id)) return res.status(404).json({error:"Unknown provider"});
  const result = await testProvider(req.params.id);
  db.prepare(`INSERT INTO integration_tests(provider,ok,message) VALUES(?,?,?)
    ON CONFLICT(provider) DO UPDATE SET ok=excluded.ok,message=excluded.message,tested_at=CURRENT_TIMESTAMP`)
    .run(req.params.id,result.ok ? 1 : 0,result.message);
  audit(req.user.id,"integration.tested",null,{provider:req.params.id,ok:result.ok});
  res.json(result);
});

app.get("/api/admin/backups", authRequired, ownerRequired, (_req,res) => res.json(backups.list()));

app.post("/api/admin/backups", authRequired, ownerRequired, (req,res) => {
  const name = backups.create(db);
  audit(req.user.id,"database.backup_created",null,{name});
  res.status(201).json({name});
});

app.get("/api/admin/backups/:name", authRequired, ownerRequired, (req,res) => {
  const file = backups.file(req.params.name);
  if (!file) return res.status(404).json({error:"Backup not found"});
  audit(req.user.id,"database.backup_downloaded",null,{name:req.params.name});
  res.set("Cache-Control","private, no-store");
  res.download(file,req.params.name,{dotfiles:"allow"});
});

app.use("/api",workspaceRoutes({
  db,audit,authRequired,userToken,version,
  // On Railway, data outlives a redeploy only when it sits on a volume.
  persistent:!env.RAILWAY_ENVIRONMENT_ID || Boolean(env.RAILWAY_VOLUME_MOUNT_PATH
    && databasePath.startsWith(path.resolve(env.RAILWAY_VOLUME_MOUNT_PATH) + path.sep)),
}));

app.use("/api", (_req,res) => res.status(404).json({error:"API route not found"}));

const distDir = path.join(root,"dist");
if (fs.existsSync(distDir)) {
  // index.html names hashed assets, so it must be revalidated or a redeploy leaves a stale page.
  app.use(express.static(distDir,{
    maxAge:"1h",
    setHeaders:(res,file) => { if (file.endsWith(".html")) res.setHeader("Cache-Control","no-cache"); },
  }));
  app.get("/{*splat}", (_req,res) => res.sendFile(path.join(distDir,"index.html")));
}

app.use((error,_req,res,_next) => {
  if (error instanceof multer.MulterError) {
    recordError("upload",null,error.code);
    return res.status(400).json({error:error.code === "LIMIT_FILE_SIZE" ? "File exceeds the size limit (20 MB for analysis, 2 MB for projects)" : error.message});
  }
  if (error?.type === "entity.parse.failed") return res.status(400).json({error:"Request body is not valid JSON"});
  if (error?.type === "entity.too.large") return res.status(413).json({error:"Request body is too large"});
  recordError("http",null,error?.name || "request_error");
  console.error(`Unhandled request error (${error?.name || "Error"})`);
  res.status(500).json({error:"An unexpected server error occurred"});
});

export {app,db};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await seedOwner();
  app.listen(port,"0.0.0.0",(error) => {
    // Express 5 reports bind failures here; without this the process claims to be listening.
    if (error) throw error;
    console.log(`KAIROFORGE API listening on http://0.0.0.0:${port}`);
  });
}
