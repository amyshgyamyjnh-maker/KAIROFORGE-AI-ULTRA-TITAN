import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const env = process.env;
const port = Number(env.PORT || 8787);
const isProduction = env.NODE_ENV === "production";
if (isProduction && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
  throw new Error("Production requires a JWT_SECRET of at least 32 characters");
}
if (isProduction && !env.APP_ORIGIN) {
  throw new Error("Production requires APP_ORIGIN to restrict cross-origin API access");
}
const jwtSecret = env.JWT_SECRET || randomBytes(32).toString("base64url");
const allowedOrigins = env.APP_ORIGIN
  ? env.APP_ORIGIN.split(",").map((origin) => origin.trim()).filter(Boolean)
  : ["http://localhost:5173","http://127.0.0.1:5173","https://localhost","capacitor://localhost"];
const databasePath = path.resolve(root, env.DATABASE_PATH || "./data/kairoforge.sqlite");
fs.mkdirSync(path.dirname(databasePath), {recursive:true});
const db = new DatabaseSync(databasePath);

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
  CREATE TABLE IF NOT EXISTS error_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    category TEXT NOT NULL,
    user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
  );
`);

const defaultSettings = {
  freeDailyLimit:"5",
  freeMonthlyLimit:"150",
  guestDailyLimit:"5",
  guestMonthlyLimit:"50",
};
for (const [key,value] of Object.entries(defaultSettings)) {
  db.prepare("INSERT OR IGNORE INTO system_settings(key,value) VALUES(?,?)").run(key,value);
}

async function seedOwner() {
  if (!env.OWNER_EMAIL || !env.OWNER_PASSWORD) return;
  const email = env.OWNER_EMAIL.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(env.OWNER_PASSWORD, 12);
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    db.prepare("UPDATE users SET password_hash = ?, role = 'owner' WHERE id = ?").run(passwordHash,existing.id);
    return;
  }
  db.prepare(
    "INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)"
  ).run("Owner", email, passwordHash, "owner");
}

const app = express();
app.disable("x-powered-by");
app.use(helmet({contentSecurityPolicy:false, crossOriginEmbedderPolicy:false}));
app.use(cors({
  origin(origin,callback) {
    callback(null,!origin || allowedOrigins.includes(origin));
  },
  credentials:true,
}));
app.use(express.json({limit:"2mb"}));
app.use("/api/", rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders:true,
  legacyHeaders:false,
}));
app.use("/api/auth/", rateLimit({
  windowMs:15 * 60 * 1000,
  limit:20,
  standardHeaders:true,
  legacyHeaders:false,
  message:{error:"Too many authentication attempts. Try again later."},
}));

const upload = multer({
  storage:multer.memoryStorage(),
  limits:{fileSize:20 * 1024 * 1024, files:1},
});

function userToken(user) {
  return jwt.sign({sub:user.id, role:user.role}, jwtSecret, {expiresIn:"30d"});
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({error:"Authentication required"});
  try {
    const payload = jwt.verify(token, jwtSecret);
    const user = db.prepare("SELECT id,name,email,role FROM users WHERE id = ?").get(payload.sub);
    if (!user) return res.status(401).json({error:"Account no longer exists"});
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

app.get("/api/health", (_req, res) => {
  try {
    db.prepare("SELECT 1").get();
    res.json({
    status:"ok",
    database:"ok",
    geminiConfigured:Boolean(env.GEMINI_API_KEY),
    openAiConfigured:Boolean(env.OPENAI_API_KEY),
    });
  } catch (error) {
    res.status(503).json({status:"unavailable",database:"error",error:error.message});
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
  const result = db.prepare(
    "INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)"
  ).run(name,email,passwordHash,"user");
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

async function callGemini(prompt, parts = []) {
  if (!env.GEMINI_API_KEY) {
    const error = new Error("Gemini API key is not configured. Add GEMINI_API_KEY to the server environment.");
    error.status = 503;
    throw error;
  }
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
    {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        contents:[{role:"user",parts:[{text:prompt},...parts]}],
        generationConfig:{temperature:0.7},
      }),
    }
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `Gemini request failed (${response.status})`);
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("")?.trim();
  if (!text) throw new Error("Gemini returned no text response");
  return text;
}

async function callOpenAiText(prompt) {
  if (!env.OPENAI_API_KEY) {
    const error = new Error("No text provider is configured. Add GEMINI_API_KEY or OPENAI_API_KEY.");
    error.status = 503;
    throw error;
  }
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method:"POST",
    headers:{
      Authorization:`Bearer ${env.OPENAI_API_KEY}`,
      "Content-Type":"application/json",
    },
    body:JSON.stringify({
      model:env.OPENAI_TEXT_MODEL || "gpt-4o-mini",
      messages:[{role:"user",content:prompt}],
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || `OpenAI request failed (${response.status})`);
  return data.choices?.[0]?.message?.content?.trim();
}

async function generateText(prompt) {
  if (env.GEMINI_API_KEY) return callGemini(prompt);
  return callOpenAiText(prompt);
}

app.post("/api/chat", authRequired, async (req,res) => {
  const prompt = String(req.body.prompt || "").trim();
  if (!prompt) return res.status(400).json({error:"Prompt is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  const modePrompts = {
    writing:"You are a professional writing assistant. Improve clarity and preserve the user's intent.",
    coding:"You are a senior software engineer. Give correct, secure, practical code guidance.",
    translate:"You are a professional Arabic-English translator. Preserve meaning and natural style.",
    math:"You are a patient mathematics and school tutor. Explain steps clearly.",
    summarize:"Summarize the supplied content faithfully. Prioritize key facts and preserve important caveats.",
    rewrite:"Rewrite the supplied text for clarity and flow without changing its meaning.",
    proofread:"Proofread the supplied text. Correct grammar, spelling, and punctuation while preserving the original voice.",
    email:"Draft a clear, professional email using the context and tone requested by the user.",
    creative:"Help create original stories, scenes, and creative copy that follow the user's constraints.",
    brainstorm:"Generate practical, varied ideas and briefly explain the strongest options.",
    "code-review":"Review the supplied code for correctness, security, maintainability, and edge cases. Explain actionable findings.",
    debug:"Diagnose the supplied error or code behavior. State likely causes and provide a concrete corrected approach.",
    explain:"Explain the requested topic clearly, adapting depth to the user's stated experience.",
    study:"Act as a patient tutor. Teach the topic with a short explanation, an example, and a check for understanding.",
    plan:"Turn the user's goal into an ordered, practical plan with dependencies and completion checks.",
    data:"Analyze the supplied data or description. State assumptions and distinguish observations from conclusions.",
  };
  const requestedMode = typeof req.body.mode === "string" ? req.body.mode : "";
  const prefix = Object.hasOwn(modePrompts,requestedMode) ? `${modePrompts[requestedMode]}\n\n` : "";
  let providerSucceeded = false;
  try {
    const text = await generateText(prefix + prompt);
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,prompt.slice(0,60));
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"user",prompt);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",text);
    audit(req.user.id,"ai.chat",conversationId,{mode:req.body.mode || "chat"});
    res.json({text,conversationId});
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    recordError("chat",req.user.id);
    res.status(error.status || 502).json({error:error.message});
  }
});

app.post("/api/analyze", authRequired, upload.single("file"), async (req,res) => {
  const prompt = String(req.body.prompt || "Analyze this file in detail.").trim();
  if (!req.file) return res.status(400).json({error:"A file is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  const isImageOrPdf = req.file.mimetype.startsWith("image/") || req.file.mimetype === "application/pdf";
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
    let text;
    if (isImageOrPdf) {
      text = await callGemini(prompt,[{
        inlineData:{mimeType:req.file.mimetype,data:req.file.buffer.toString("base64")},
      }]);
    } else {
      text = await generateText(`Analyze the following uploaded file named "${req.file.originalname}".\n\n${req.file.buffer.toString("utf8").slice(0,150000)}\n\nUser request: ${prompt}`);
    }
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,`Analysis: ${req.file.originalname}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"user",`[File: ${req.file.originalname}] ${prompt}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",text);
    audit(req.user.id,"file.analyzed",conversationId,{fileName:req.file.originalname});
    res.json({text,conversationId});
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    recordError("analyze",req.user.id);
    res.status(error.status || 502).json({error:error.message});
  }
});

app.post("/api/audio/transcribe", authRequired, upload.single("file"), async (req,res) => {
  if (!req.file) return res.status(400).json({error:"An audio file is required"});
  const supportedAudio = new Set(["audio/flac","audio/m4a","audio/mp3","audio/mp4","audio/mpeg","audio/mpga","audio/ogg","audio/wav","audio/webm","video/mp4","video/webm"]);
  const extensionSupported = /\.(flac|m4a|mp3|mp4|mpeg|mpga|oga|ogg|wav|webm)$/i.test(req.file.originalname);
  if (!supportedAudio.has(req.file.mimetype) && !extensionSupported) {
    return res.status(415).json({error:"Supported audio formats: FLAC, M4A, MP3, MP4, MPEG, MPGA, OGG, WAV, and WebM"});
  }
  if (!env.OPENAI_API_KEY) {
    return res.status(503).json({error:"Audio transcription is not configured. Add OPENAI_API_KEY to the server environment."});
  }
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const form = new FormData();
    form.append("file",new Blob([req.file.buffer],{type:req.file.mimetype || "application/octet-stream"}),req.file.originalname);
    form.append("model",env.OPENAI_AUDIO_MODEL || "gpt-4o-mini-transcribe");
    const languageHint = String(req.body.language || "").trim();
    if (/^[a-z]{2,3}$/i.test(languageHint)) form.append("language",languageHint);
    const response = await fetch("https://api.openai.com/v1/audio/transcriptions",{
      method:"POST",
      headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`},
      body:form,
      signal:AbortSignal.timeout(120_000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `Audio transcription failed (${response.status})`);
    const text = String(data.text || "").trim();
    if (!text) throw new Error("The audio provider returned no transcript");
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,`Audio: ${req.file.originalname}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)")
      .run(conversationId,"user",`[Audio: ${req.file.originalname}]`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",text);
    audit(req.user.id,"audio.transcribed",conversationId,{fileName:req.file.originalname});
    res.json({text,conversationId});
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    recordError("audio_transcription",req.user.id);
    res.status(error.status || 502).json({error:error.message});
  }
});

app.post("/api/image", authRequired, async (req,res) => {
  const prompt = String(req.body.prompt || "").trim();
  if (!prompt) return res.status(400).json({error:"Image description is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  if (!env.OPENAI_API_KEY) {
    return res.status(503).json({error:"Image generation is not configured. Add OPENAI_API_KEY to the server environment."});
  }
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const response = await fetch("https://api.openai.com/v1/images/generations",{
      method:"POST",
      headers:{
        Authorization:`Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type":"application/json",
      },
      body:JSON.stringify({
        model:env.OPENAI_IMAGE_MODEL || "gpt-image-1",
        prompt,
        size:req.body.size || "1024x1024",
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `Image generation failed (${response.status})`);
    const item = data.data?.[0];
    if (!item) throw new Error("The image provider returned no image");
    const imageUrl = item.url || (item.b64_json ? `data:image/png;base64,${item.b64_json}` : "");
    if (!imageUrl) throw new Error("The image provider returned an unsupported response");
    providerSucceeded = true;
    const conversationId = conversationForUser(req.user.id,req.body.conversationId,"Image generation");
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"user",`Generate image: ${prompt}`);
    db.prepare("INSERT INTO messages(conversation_id,role,content) VALUES(?,?,?)").run(conversationId,"assistant",`![Generated image](${imageUrl})`);
    audit(req.user.id,"image.generated",conversationId);
    res.json({imageUrl,conversationId});
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    recordError("image",req.user.id);
    res.status(error.status || 502).json({error:error.message});
  }
});

app.post("/api/video", authRequired, async (req,res) => {
  const prompt = String(req.body.prompt || "").trim();
  if (!prompt) return res.status(400).json({error:"Video description is required"});
  if (prompt.length > 20000) return res.status(413).json({error:"Prompt exceeds the 20,000 character limit"});
  if (!env.OPENAI_API_KEY) {
    return res.status(503).json({error:"Video generation is not configured. Add OPENAI_API_KEY to the server environment."});
  }
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const response = await fetch("https://api.openai.com/v1/videos",{
      method:"POST",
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
    if (!response.ok) throw new Error(data.error?.message || `Video generation failed (${response.status})`);
    if (!data.id) throw new Error("Video generation started but no job ID was returned");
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
    recordError("video",req.user.id);
    res.status(error.status || 502).json({error:error.message});
  }
});

app.get("/api/video/:id", authRequired, async (req,res) => {
  if (!env.OPENAI_API_KEY) return res.status(503).json({error:"OPENAI_API_KEY is not configured"});
  const job = db.prepare("SELECT job_id FROM video_jobs WHERE job_id = ? AND user_id = ?").get(req.params.id,req.user.id);
  if (!job) return res.status(404).json({error:"Video job not found"});
  try {
    const response = await fetch(`https://api.openai.com/v1/videos/${encodeURIComponent(req.params.id)}`,{
      headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`},
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `Could not retrieve video job (${response.status})`);
    res.json({
      id:data.id,
      status:data.status,
      progress:data.progress,
      expiresAt:data.expires_at,
      contentUrl:data.status === "completed" ? `/api/video/${encodeURIComponent(data.id)}/content` : null,
    });
  } catch (error) {
    recordError("video_status",req.user.id);
    res.status(502).json({error:error.message});
  }
});

app.get("/api/video/:id/content", authRequired, async (req,res) => {
  if (!env.OPENAI_API_KEY) return res.status(503).json({error:"OPENAI_API_KEY is not configured"});
  const job = db.prepare("SELECT job_id FROM video_jobs WHERE job_id = ? AND user_id = ?").get(req.params.id,req.user.id);
  if (!job) return res.status(404).json({error:"Video job not found"});
  try {
    const response = await fetch(`https://api.openai.com/v1/videos/${encodeURIComponent(job.job_id)}/content`,{
      headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`},
      signal:AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error?.message || `Could not download video (${response.status})`);
    }
    res.set("Content-Type",response.headers.get("content-type") || "video/mp4");
    res.set("Cache-Control","private, no-store");
    res.send(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    recordError("video_content",req.user.id);
    res.status(502).json({error:error.message});
  }
});

app.post("/api/voice/session", authRequired, async (req,res) => {
  if (!env.OPENAI_API_KEY) {
    return res.status(503).json({error:"Real-time voice is not configured. Add OPENAI_API_KEY to the server environment."});
  }
  const reservation = reserveUsage(req.user,res);
  if (!reservation) return;
  let providerSucceeded = false;
  try {
    const response = await fetch("https://api.openai.com/v1/realtime/sessions",{
      method:"POST",
      headers:{
        Authorization:`Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type":"application/json",
      },
      body:JSON.stringify({
        model:env.OPENAI_REALTIME_MODEL || "gpt-4o-mini-realtime-preview",
        voice:"marin",
        modalities:["text","audio"],
        instructions:"Be concise, helpful, and natural. Respond in the user's language. Stop speaking immediately when interrupted.",
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || `Realtime session failed (${response.status})`);
    if (!data.client_secret?.value) throw new Error("Realtime provider returned no ephemeral client secret");
    providerSucceeded = true;
    audit(req.user.id,"voice.session",null);
    res.json({
      clientSecret:data.client_secret.value,
      apiBase:env.OPENAI_REALTIME_API_BASE || "https://api.openai.com",
    });
  } catch (error) {
    if (!providerSucceeded) releaseUsage(req.user,reservation);
    recordError("voice",req.user.id);
    res.status(502).json({error:error.message});
  }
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

app.get("/api/admin/users", authRequired, ownerRequired, (_req,res) => {
  const users = db.prepare(
    "SELECT id,name,email,role,created_at FROM users ORDER BY created_at DESC"
  ).all();
  res.json(users);
});

app.post("/api/admin/users/:id/role", authRequired, ownerRequired, (req,res) => {
  const role = String(req.body.role || "").trim();
  if (!["user","guest","owner"].includes(role)) return res.status(400).json({error:"Role must be user, guest, or owner"});
  if (Number(req.params.id) === req.user.id && role !== "owner") {
    return res.status(400).json({error:"The owner account cannot lose owner role"});
  }
  const result = db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role,req.params.id);
  if (!result.changes) return res.status(404).json({error:"User not found"});
  audit(req.user.id,"user.role_updated",Number(req.params.id),{role});
  res.json({message:"User role updated"});
});

app.delete("/api/admin/users/:id", authRequired, ownerRequired, (req,res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({error:"The owner account cannot delete itself"});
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

app.get("/api/admin/stats", authRequired, ownerRequired, (_req,res) => {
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

app.get("/api/admin/audit", authRequired, ownerRequired, (_req,res) => {
  const rows = db.prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 500").all();
  res.json(rows);
});

app.get("/api/admin/errors", authRequired, ownerRequired, (_req,res) => {
  const rows = db.prepare("SELECT id,source,category,user_id,created_at FROM error_logs ORDER BY id DESC LIMIT 500").all();
  res.json(rows);
});

app.use("/api", (_req,res) => res.status(404).json({error:"API route not found"}));

const distDir = path.join(root,"dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir,{maxAge:"1h"}));
  app.get("/{*splat}", (_req,res) => res.sendFile(path.join(distDir,"index.html")));
}

app.use((error,_req,res,_next) => {
  if (error instanceof multer.MulterError) {
    recordError("upload",null,error.code);
    return res.status(400).json({error:error.code === "LIMIT_FILE_SIZE" ? "File exceeds the 20 MB limit" : error.message});
  }
  recordError("http",null,error?.name || "request_error");
  console.error(`Unhandled request error (${error?.name || "Error"})`);
  res.status(500).json({error:"An unexpected server error occurred"});
});

export {app,db};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await seedOwner();
  app.listen(port,"0.0.0.0",() => {
    console.log(`KAIROFORGE API listening on http://0.0.0.0:${port}`);
  });
}
