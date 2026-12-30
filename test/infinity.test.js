import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import os from "node:os";
import path from "node:path";
import {mkdtempSync,rmSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {normalizeVoiceOptions,voiceInstructions,VOICE_PROFILES} from "../server/voice.js";
import {buildCodeLabPrompt,extractCode,lineDiff,syntaxCheck,CODE_LAB_FILE_LIMIT} from "../server/codelab.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");

test("voice options default to an Iraqi female voice and lock the no-translation rule", async () => {
  const defaults = normalizeVoiceOptions({});
  assert.deepEqual({voice:defaults.voice,dialect:defaults.dialect,speed:defaults.speed,pitch:defaults.pitch},{voice:"female",dialect:"iraqi",speed:1,pitch:0});
  assert.equal(defaults.gender,"female");
  assert.equal(VOICE_PROFILES.female.gemini,"Aoede");
  assert.equal(VOICE_PROFILES.male.gemini,"Puck");
  const female = voiceInstructions({});
  assert.match(female,/young Iraqi female voice/);
  assert.match(female,/Iraqi Arabic/);
  assert.match(female,/Always answer in Arabic/);
  assert.match(female,/Never translate/);
  const male = voiceInstructions({voice:"male",speed:1.3,pitch:4});
  assert.match(male,/natural Iraqi male voice/);
  assert.match(male,/faster/);
  assert.match(male,/Brighter|brighter|higher/i);
  // Invalid values fall back or clamp, and a male profile is selectable when available.
  const clamped = normalizeVoiceOptions({voice:"male",dialect:"gulf",speed:9,pitch:-99});
  assert.equal(clamped.voice,"male");
  assert.equal(clamped.gender,"male");
  assert.equal(clamped.dialect,"gulf");
  assert.equal(clamped.speed,1.4);
  assert.equal(clamped.pitch,-8);
  const hostile = normalizeVoiceOptions({voice:"../../evil",dialect:"english",speed:"fast",pitch:null});
  assert.equal(hostile.voice,"female");
  assert.equal(hostile.dialect,"iraqi");
  assert.equal(hostile.speed,1);
});

test("spoken commands and client option clamping", async () => {
  globalThis.window = {};
  globalThis.navigator = {language:"ar-IQ"};
  globalThis.localStorage = {getItem:() => null,setItem() {},removeItem() {}};
  const client = await import("../src/lib/voice.js");
  assert.deepEqual(client.parseVoiceCommand("تكلمي أسرع شوي"),{speed:0.2});
  assert.deepEqual(client.parseVoiceCommand("احچي أبطأ"),{speed:-0.2});
  assert.deepEqual(client.parseVoiceCommand("خلي صوتج بنت"),{voice:"female"});
  assert.deepEqual(client.parseVoiceCommand("صوت رجل"),{voice:"male"});
  assert.deepEqual(client.parseVoiceCommand("خليها ناعم"),{voice:"female_soft"});
  assert.deepEqual(client.parseVoiceCommand("صوت رجل عميق"),{voice:"male_deep"});
  assert.deepEqual(client.parseVoiceCommand("احچي بالعراقي"),{dialect:"iraqi"});
  assert.deepEqual(client.parseVoiceCommand("بالمصري"),{dialect:"egyptian"});
  assert.deepEqual(client.parseVoiceCommand("نبرتك اعلى"),{pitch:3});
  assert.deepEqual(client.parseVoiceCommand("نبرتك اوطى"),{pitch:-3});
  assert.equal(client.parseVoiceCommand("شنو الجو اليوم"),null);
  const normalized = client.normalizeOptions({voice:"male",dialect:"levantine",speed:"1.9",pitch:-20});
  assert.deepEqual(normalized,{voice:"male",dialect:"levantine",speed:1.4,pitch:-8});
  assert.equal(client.rmsLevel(new Int16Array([])),0);
  assert.equal(client.rmsLevel(new Int16Array([3000,3000])),0.5);
  assert.equal(client.rmsLevel(new Int16Array([6000,6000])),1);
});

test("code lab prompt, fenced extraction, diff and syntax validation", async () => {
  const prompt = buildCodeLabPrompt("main.js","export const value = 1;","Make value two").map((m) => m.content).join("");
  assert.match(prompt,/TITAN_CODE_LAB/);
  assert.match(prompt,/File: main\.js/);
  assert.match(prompt,/Instruction: Make value two/);
  assert.match(prompt,/export const value = 1;/);
  assert.equal(CODE_LAB_FILE_LIMIT,60000);
  assert.equal(extractCode("```js\nexport const value = 2;\n```"),"export const value = 2;");
  assert.equal(extractCode("no code here"),null);
  const diff = lineDiff("a\nb\nc\n","a\nb2\nc\nd\n");
  assert.deepEqual(diff.lines.filter((line) => line.type !== "same"),[
    {type:"del",line:"b"},
    {type:"add",line:"b2"},
    {type:"add",line:"d"},
  ]);
  assert.equal(diff.added,2);
  assert.equal(diff.removed,1);
  assert.equal(lineDiff("same","same").added,0);
  // Valid JS/JSON passes; broken ones fail without executing the code.
  assert.deepEqual(await syntaxCheck("ok.js","export const value = 2;"),{ok:true,error:null});
  const badJs = await syntaxCheck("bad.js","export const = ;");
  assert.equal(badJs.ok,false);
  assert.ok(badJs.error.length > 0);
  assert.deepEqual(await syntaxCheck("ok.json","{\"a\":1}"),{ok:true,error:null});
  const badJson = await syntaxCheck("bad.json","{ broken");
  assert.equal(badJson.ok,false);
  assert.equal((await syntaxCheck("notes.txt","whatever")).skipped,true);
});

async function startServer(t,port) {
  const directory = mkdtempSync(path.join(os.tmpdir(),"kf-infinity-"));
  const databasePath = path.join(directory,"data.sqlite");
  const server = spawn(process.execPath,[path.join(root,"server/index.js")],{
    cwd:root,
    env:{
      ...process.env,
      NODE_OPTIONS:`--import=${path.join(root,"test-support/mock-providers.js")}`,
      PORT:String(port),DATABASE_PATH:databasePath,
      JWT_SECRET:"test-secret-at-least-32-characters-long",
      OWNER_EMAIL:"owner@example.com",OWNER_PASSWORD:"OwnerPassword123!",
      GEMINI_API_KEY:"test-gemini-key",OPENAI_API_KEY:"test-openai-key",
      RAILWAY_ENVIRONMENT_ID:"",
    },
    stdio:"ignore",
  });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const exited = new Promise((resolve) => server.once("exit",resolve));
      server.kill("SIGTERM");
      await exited;
    }
    rmSync(directory,{recursive:true,force:true});
  });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(`${base}/api/health`)).ok) return base; } catch {}
    await new Promise((resolve) => setTimeout(resolve,50));
  }
  throw new Error("Server did not start");
}

test("image gallery, live voice sessions/history and code lab are real, private and isolated", async (t) => {
  const base = await startServer(t,18847);
  const call = async (url,{method = "GET",token,body,form} = {}) => {
    const response = await fetch(base + url,{
      method,
      headers:{...(token ? {Authorization:`Bearer ${token}`} : {}),...(body ? {"Content-Type":"application/json"} : {})},
      body:form || (body && JSON.stringify(body)),
    });
    const type = response.headers.get("content-type") || "";
    const data = response.status === 204 ? null
      : type.includes("application/json") ? await response.json()
        : Buffer.from(await response.arrayBuffer());
    return {status:response.status,headers:response.headers,data};
  };
  const register = async (name,email) => {
    const result = await call("/api/auth/register",{method:"POST",body:{name,email,password:"Password123!"}});
    assert.equal(result.status,201);
    return result.data.token;
  };
  const alice = await register("Alice","alice-infinity@example.com");
  const bob = await register("Bob","bob-infinity@example.com");

  // AI Studio: generate with the real provider route, list in the gallery, stream bytes, delete.
  const generated = await call("/api/image",{method:"POST",token:alice,body:{prompt:"Neon purple city",size:"1024x1024"}});
  assert.equal(generated.status,200);
  assert.match(generated.data.imageUrl,/generated\.png$/);
  assert.equal(generated.data.size,"1024x1024");
  const imageId = generated.data.id;
  const gallery = await call("/api/images",{token:alice});
  assert.equal(gallery.status,200);
  assert.equal(gallery.data.length,1);
  assert.equal(gallery.data[0].id,imageId);
  const download = await call(`/api/images/${imageId}/download`,{token:alice});
  assert.equal(download.status,200);
  assert.match(download.headers.get("content-type"),/^image\/png/);
  assert.deepEqual([...download.data.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal((await call("/api/images",{token:bob})).data.length,0,"gallery is per user");
  assert.equal((await call(`/api/images/${imageId}/download`,{token:bob})).status,404,"another user cannot download");
  assert.equal((await call(`/api/images/${imageId}`,{method:"DELETE",token:bob})).status,404,"another user cannot delete");
  assert.equal((await call(`/api/images/${imageId}`,{method:"DELETE",token:alice})).status,204);
  assert.equal((await call("/api/images",{token:alice})).data.length,0);
  assert.equal((await call(`/api/images/${imageId}/download`,{token:alice})).status,404,"deleted images are gone");
  assert.equal((await call("/api/image",{method:"POST",token:bob,body:{prompt:""}})).status,400);

  // Live Voice: male Iraqi profile reaches the Gemini session, history is stored per user.
  const aliceVoice = await call("/api/voice/session",{method:"POST",token:alice,body:{voice:"male",dialect:"iraqi",speed:1.2,pitch:3}});
  assert.equal(aliceVoice.status,200);
  assert.equal(aliceVoice.data.provider,"gemini");
  const setup = JSON.stringify(aliceVoice.data.setup);
  assert.match(setup,/Puck/);
  assert.match(setup,/Iraqi male voice/);
  assert.match(setup,/Never translate/);
  assert.equal(JSON.stringify(aliceVoice.data).includes("test-gemini-key"),false,"provider key stays on the server");
  const bobVoice = await call("/api/voice/session",{method:"POST",token:bob,body:{}});
  assert.equal(bobVoice.status,200);
  const bobSetup = JSON.stringify(bobVoice.data.setup);
  assert.match(bobSetup,/Aoede/,"default is the Iraqi female voice");
  assert.match(bobSetup,/young Iraqi female voice/);
  const aliceHistory = await call("/api/voice/history",{token:alice});
  assert.equal(aliceHistory.status,200);
  assert.equal(aliceHistory.data.length,1);
  assert.equal(aliceHistory.data[0].voice,"male");
  assert.equal(aliceHistory.data[0].dialect,"iraqi");
  assert.equal(aliceHistory.data[0].speed,1.2);
  assert.equal(aliceHistory.data[0].pitch,3);
  const bobHistory = await call("/api/voice/history",{token:bob});
  assert.equal(bobHistory.data.length,1);
  assert.equal(bobHistory.data[0].voice,"female");

  // TITAN Code Lab on real project files: suggest diff, approval-gated apply, syntax check.
  const created = await call("/api/projects",{method:"POST",token:alice,body:{name:"Lab Alpha",description:"Code Lab project"}});
  assert.equal(created.status,201);
  const projectId = created.data.id;
  const uploadFile = (name,content) => {
    const form = new FormData();
    form.append("file",new Blob([content]),name);
    return form;
  };
  const uploaded = await call(`/api/projects/${projectId}/files`,{method:"POST",token:alice,form:uploadFile("main.js","export const value = 1;")});
  assert.equal(uploaded.status,201);
  const fileId = uploaded.data.id;
  await call(`/api/projects/${projectId}/files`,{method:"POST",token:alice,form:uploadFile("broken.json","{ broken")});
  await call(`/api/projects/${projectId}/files`,{method:"POST",token:alice,form:uploadFile("broken.js","export const = ;")});
  await call(`/api/projects/${projectId}/files`,{method:"POST",token:alice,form:uploadFile("readme.txt","not code")});

  const suggested = await call("/api/code-lab/suggest",{method:"POST",token:alice,body:{fileId,instruction:"Make value two"}});
  assert.equal(suggested.status,200);
  assert.equal(suggested.data.changed,true);
  assert.equal(suggested.data.after,"export const value = 2;");
  assert.equal(suggested.data.provider,"gemini");
  assert.ok(suggested.data.diff.lines.some((line) => line.type === "add" && line.line === "export const value = 2;"));
  assert.equal((await call("/api/code-lab/suggest",{method:"POST",token:bob,body:{fileId,instruction:"Steal"}})).status,404,"another user cannot read or edit the file");

  // Nothing changed on the server until the user approves the edit.
  assert.equal((await call(`/api/files/${fileId}`,{token:alice})).data.content,"export const value = 1;");
  const applied = await call(`/api/files/${fileId}`,{method:"PUT",token:alice,body:{name:suggested.data.name,content:suggested.data.after}});
  assert.equal(applied.status,200);
  assert.equal((await call(`/api/files/${fileId}`,{token:alice})).data.content,"export const value = 2;");
  assert.equal((await call(`/api/files/${fileId}`,{method:"PUT",token:bob,body:{content:"hacked"}})).status,404);

  const check = await call("/api/code-lab/check",{method:"POST",token:alice,body:{projectId}});
  assert.equal(check.status,200);
  assert.equal(check.data.checked,3,"txt files are skipped");
  assert.equal(check.data.passed,1);
  assert.equal(check.data.failed,2);
  const failures = check.data.results.filter((item) => !item.ok);
  assert.deepEqual(failures.map((item) => item.name).sort(),["broken.js","broken.json"]);
  assert.ok(failures.every((item) => typeof item.error === "string" && item.error.length > 0));
  assert.equal((await call("/api/code-lab/check",{method:"POST",token:bob,body:{projectId}})).status,404,"another user cannot check the project");

  // Project/file search finds matching names only in the caller's workspace.
  const foundProjects = await call("/api/projects?q=Lab",{token:alice});
  assert.equal(foundProjects.data.length,1);
  assert.equal(foundProjects.data[0].name,"Lab Alpha");
  assert.equal((await call("/api/projects?q=Lab",{token:bob})).data.length,0);
  const foundFiles = await call("/api/files?q=main",{token:alice});
  assert.ok(foundFiles.data.some((file) => file.name === "main.js"));
  assert.equal((await call("/api/files?q=main",{token:bob})).data.length,0);
});
