// TITAN Code Lab helpers: build edit instructions, parse the model's fenced file,
// produce a readable line diff, and validate syntax without executing user code.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const run = promisify(execFile);

export const CODE_LAB_FILE_LIMIT = 60_000;
export const CODE_LAB_INSTRUCTION_LIMIT = 4_000;

// One user message works with both Gemini and OpenAI text providers.
export function buildCodeLabPrompt(name, content, instruction) {
  return [{
    role:"user",
    content:[
      "You are TITAN Code Lab inside KAIROFORGE AI ULTRA.",
      "Apply the requested change to the file below and return the COMPLETE updated file inside one fenced code block.",
      "Do not explain outside the block, do not truncate the file, keep all unrelated code unchanged, and keep the same language and conventions.",
      "TITAN_CODE_LAB",
      `File: ${name}`,
      `Instruction: ${instruction}`,
      "Current file content:",
      "```",
      content,
      "```",
      `Return the complete updated ${name}.`,
    ].join("\n"),
  }];
}

// Only an explicit fenced block is applied; prose answers never overwrite a file.
export function extractCode(text) {
  if (typeof text !== "string") return null;
  const fenced = text.match(/```[a-zA-Z0-9_+.-]*[ \t]*\r?\n([\s\S]*?)```/);
  if (!fenced) return null;
  return fenced[1].replace(/\r?\n$/,"");
}

// Line-based LCS diff. Output is bounded so a huge file cannot flood the UI.
export function lineDiff(before, after, maxLines = 2000) {
  const a = String(before).split(/\r?\n/);
  const b = String(after).split(/\r?\n/);
  const rows = new Array(a.length + 1);
  const cols = new Array(b.length + 1);
  let adds = 0, dels = 0, lines = [], truncated = false;

  if (a.length * b.length > 4_000_000) {
    lines = [
      ...a.map((line) => ({type:"del",line})),
      ...b.map((line) => ({type:"add",line})),
    ];
    truncated = lines.length > maxLines;
    return {lines:lines.slice(0,maxLines),added:b.length,removed:a.length,truncated};
  }

  const table = Array.from({length:a.length + 1},() => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j],table[i][j + 1]);
    }
  }
  let i = 0, j = 0;
  const push = (item) => { if (lines.length < maxLines) lines.push(item); else truncated = true; };
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { push({type:"same",line:a[i]}); i++; j++; }
    else if (table[i + 1][j] >= table[i][j + 1]) { push({type:"del",line:a[i]}); dels++; i++; }
    else { push({type:"add",line:b[j]}); adds++; j++; }
  }
  while (i < a.length) { push({type:"del",line:a[i++]}); dels++; }
  while (j < b.length) { push({type:"add",line:b[j++]}); adds++; }
  return {lines,added:adds,removed:dels,truncated};
}

// Parses only: `node --check` reads the file and reports syntax errors, it never runs it.
async function checkJavaScript(name, content) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),"kairo-codelab-"));
  try {
    const extension = path.extname(name).toLowerCase() === ".cjs" ? ".cjs" : ".mjs";
    const file = path.join(dir,`check${extension}`);
    await fs.writeFile(file, content, "utf8");
    await run(process.execPath,["--check",file],{timeout:10_000,maxBuffer:64 * 1024,env:{PATH:process.env.PATH || ""}});
    return {ok:true,error:null};
  } catch (error) {
    const detail = String(error.stderr || error.message || "Syntax error").trim().split("\n").find((line) => /error|unexpected|invalid/i.test(line)) || "Syntax error";
    return {ok:false,error:detail.slice(0,300)};
  } finally {
    await fs.rm(dir,{recursive:true,force:true}).catch(() => {});
  }
}

export async function syntaxCheck(name, content) {
  const extension = path.extname(String(name || "")).toLowerCase();
  if (extension === ".json") {
    try { JSON.parse(content); return {ok:true,error:null}; }
    catch (error) { return {ok:false,error:String(error.message).slice(0,300)}; }
  }
  if (extension === ".js" || extension === ".mjs" || extension === ".cjs") {
    return checkJavaScript(name, content);
  }
  return {ok:true,skipped:true,error:null};
}
