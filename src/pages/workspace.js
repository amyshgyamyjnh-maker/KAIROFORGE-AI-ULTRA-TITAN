// The AI workspace: chat modes, file analysis, images, video and real-time voice.
// Its element is kept between visits so the open conversation survives navigation.
import { state, tr, api, request, esc, toast, saveBlob, unreachable } from "../lib/core.js";
import { icon } from "../lib/icons.js";

export const modes = () => [
  ["chat","chat",tr("AI Chat","محادثة الذكاء"),tr("Ask anything","اسأل أي شيء")],
  ["writing","pen",tr("Writing","كتابة"),tr("Draft and improve text","صياغة وتحسين النصوص")],
  ["coding","code",tr("Code Assistant","مساعد البرمجة"),tr("Write and debug code","كتابة الكود وتصحيحه")],
  ["review","review",tr("Code Analysis","تحليل الكود"),tr("Find bugs and risks","كشف الأخطاء والمخاطر")],
  ["translate","translate",tr("Translation","ترجمة"),tr("Arabic and English","العربية والإنجليزية")],
  ["summarize","list",tr("Summarize","تلخيص"),tr("Key points of a text","النقاط الأساسية للنص")],
  ["data","chart",tr("Data Analysis","تحليل البيانات"),tr("Patterns in tables and CSV","أنماط الجداول و CSV")],
  ["math","math",tr("Math & School","رياضيات ومدرسة"),tr("Step-by-step tutoring","شرح خطوة بخطوة")],
  ["analyze","search",tr("File Analysis","تحليل الملفات"),tr("Images, PDF and documents","صور و PDF ومستندات")],
  ["image","image",tr("Image Studio","استوديو الصور"),tr("Generate images","إنشاء صور")],
  ["video","video",tr("Video Studio","استوديو الفيديو"),tr("Generate videos","إنشاء فيديو")],
];

const hints = () => ({
  chat:tr("Ask anything…","اسألني أي شيء…"),
  writing:tr("Paste or describe what you want to write.","الصق أو صف ما تريد كتابته."),
  coding:tr("Describe the code task.","صف المهمة البرمجية."),
  review:tr("Paste the code to review.","الصق الكود المراد مراجعته."),
  translate:tr("Enter the text to translate.","أدخل النص المراد ترجمته."),
  summarize:tr("Paste the text to summarize, or attach a file.","الصق النص المراد تلخيصه أو أرفق ملفاً."),
  data:tr("Paste data or attach a CSV file.","الصق البيانات أو أرفق ملف CSV."),
  math:tr("Share a math or school question.","اكتب المسألة أو السؤال الدراسي."),
  analyze:tr("Attach an image, PDF or text file, then say what to analyze.","أرفق صورة أو PDF أو ملفاً نصياً ثم صف المطلوب."),
  image:tr("Describe the image you want.","صف الصورة التي تريد إنشاءها."),
  video:tr("Describe the video you want.","صف الفيديو الذي تريد إنشاءه."),
});

let root = null;
let language = "";
let mode = "chat";
let provider = "";
let conversation = null;
let attachment = null;
let busy = false;
let voicePeer = null;
let voiceStream = null;
let voiceStarting = false;

const $ = (selector) => root.querySelector(selector);

export function resetWorkspace(next = "chat") {
  stopVoice();
  conversation = null;
  attachment = null;
  mode = next;
  root = null;
}

export function setMode(next) {
  if (modes().some(([id]) => id === next)) mode = next;
  if (root) applyMode();
}

export function mountWorkspace(view) {
  if (!root || language !== state.language) build();
  view.append(root);
  applyMode();
  loadProviders();
}

function build() {
  const previous = root ? [...$("#messages").children] : [];
  const draft = root ? $("#prompt").value : "";
  language = state.language;
  root = document.createElement("section");
  root.className = "chat";
  root.innerHTML = `
    <div class="chat-bar">
      <label class="select"><span>${tr("Tool","الأداة")}</span><select id="mode">${modes().map(([id,,name]) => `<option value="${id}">${name}</option>`).join("")}</select></label>
      <label class="select"><span>${tr("Model","النموذج")}</span><select id="provider"><option value="">${tr("Automatic","تلقائي")}</option></select></label>
      <button class="ghost" id="new-chat">${icon("plus")}${tr("New chat","محادثة جديدة")}</button>
    </div>
    <div class="messages" id="messages" aria-live="polite"></div>
    <div class="welcome" id="welcome">
      <img src="/brand/logo.svg" alt="" />
      <h2>${tr("What can I help you build?","ماذا يمكنني أن أساعدك في بنائه؟")}</h2>
      <p id="hint"></p>
    </div>
    <div class="composer-wrap">
      <div class="attachment" id="attachment"></div>
      <div class="composer">
        <button class="icon-button" id="attach" title="${tr("Attach file","إرفاق ملف")}" aria-label="${tr("Attach file","إرفاق ملف")}">${icon("clip")}</button>
        <textarea id="prompt" rows="1" maxlength="20000"></textarea>
        <button class="icon-button" id="voice" title="${tr("Real-time voice","محادثة صوتية")}" aria-label="${tr("Real-time voice","محادثة صوتية")}">${icon("mic")}</button>
        <button class="icon-button primary" id="send" title="${tr("Send","إرسال")}" aria-label="${tr("Send","إرسال")}">${icon("send")}</button>
      </div>
      <input type="file" id="file" class="hidden" accept="image/png,image/jpeg,image/webp,image/heic,.pdf,.txt,.md,.csv,.json,.js,.ts,.html,.css,.xml,.yaml,.yml" />
    </div>`;
  if (previous.length) {
    $("#messages").append(...previous);
    $("#welcome").classList.add("hidden");
  }
  $("#prompt").value = draft;
  showAttachment();
  $("#mode").onchange = (event) => setMode(event.target.value);
  $("#provider").onchange = (event) => { provider = event.target.value; };
  $("#new-chat").onclick = () => { stopVoice(); conversation = null; attachment = null; $("#messages").innerHTML = ""; $("#welcome").classList.remove("hidden"); $("#prompt").value = ""; showAttachment(); };
  $("#send").onclick = send;
  $("#prompt").onkeydown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(); }
  };
  $("#attach").onclick = () => $("#file").click();
  $("#file").onchange = (event) => { attachment = event.target.files[0] || null; event.target.value = ""; showAttachment(); };
  $("#voice").onclick = toggleVoice;
}

function applyMode() {
  $("#mode").value = mode;
  $("#prompt").placeholder = hints()[mode];
  $("#hint").textContent = mode === "video" && state.health?.videoAvailable === false
    ? tr("Video generation is unavailable: OpenAI retired its video service and no compatible provider is set.","إنشاء الفيديو غير متاح: أوقفت OpenAI خدمة الفيديو ولا يوجد مزوّد متوافق معدّ.")
    : hints()[mode];
}

async function loadProviders() {
  try {
    const providers = await api("/api/providers");
    $("#provider").innerHTML = `<option value="">${tr("Automatic","تلقائي")}</option>` + providers.map((item) =>
      `<option value="${item.id}" ${item.configured ? "" : "disabled"}>${esc(item.label)} · ${item.configured ? esc(item.model) : tr("no key","بلا مفتاح")}</option>`).join("");
    $("#provider").value = provider;
  } catch { /* the send action reports connection problems */ }
}

function showAttachment() {
  const box = $("#attachment");
  box.innerHTML = attachment ? `<span>${icon("file")}${esc(attachment.name)}</span><button aria-label="${tr("Remove file","إزالة الملف")}">×</button>` : "";
  if (attachment) box.querySelector("button").onclick = () => { attachment = null; showAttachment(); };
}

function addMessage(role,content) {
  $("#welcome").classList.add("hidden");
  const element = document.createElement("div");
  element.className = `message ${role}`;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.dir = "auto";
  bubble.textContent = content;
  element.append(bubble);
  $("#messages").append(element);
  $("#messages").scrollTop = $("#messages").scrollHeight;
  return bubble;
}

function addImage(url) {
  const image = document.createElement("img");
  image.alt = tr("Generated image","صورة مولّدة");
  image.src = url;
  addMessage("assistant","").append(image);
}

async function send() {
  const prompt = $("#prompt").value.trim();
  if (busy || (!prompt && !attachment)) return;
  busy = true;
  $("#send").disabled = true;
  const file = attachment;
  const current = conversation;
  addMessage("user",prompt || file.name);
  $("#prompt").value = "";
  const pending = addMessage("assistant",tr("Working…","جارٍ العمل…"));
  pending.classList.add("pending");
  try {
    let data;
    if (file) {
      const form = new FormData();
      form.append("file",file);
      form.append("prompt",prompt || tr("Analyze this file in detail.","حلل هذا الملف بالتفصيل."));
      form.append("conversationId",current || "");
      if (provider === "gemini") form.append("provider",provider);
      data = await api("/api/analyze",{method:"POST",body:form});
      if (attachment === file) { attachment = null; showAttachment(); }
    } else {
      const path = mode === "image" ? "/api/image" : mode === "video" ? "/api/video" : "/api/chat";
      data = await api(path,{method:"POST",body:{prompt,mode,provider,conversationId:current}});
    }
    // The user may have opened another chat while waiting.
    if (!pending.isConnected) return;
    conversation = data.conversationId || conversation;
    pending.parentElement.remove();
    if (data.imageUrl) addImage(data.imageUrl);
    else {
      const bubble = addMessage("assistant",data.text || data.message);
      if (data.model) {
        const model = document.createElement("small");
        model.textContent = data.model;
        bubble.append(model);
      }
    }
    if (data.jobId) monitorVideo(data.jobId);
  } catch (error) {
    pending.classList.remove("pending");
    pending.classList.add("failed");
    pending.textContent = error.message;
    if (!$("#prompt").value) $("#prompt").value = prompt;
  } finally {
    busy = false;
    if (root) $("#send").disabled = false;
  }
}

async function monitorVideo(jobId) {
  const status = addMessage("assistant",tr("Video generation is processing","جارٍ تجهيز الفيديو"));
  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise((resolve) => setTimeout(resolve,10_000));
    try {
      const data = await api(`/api/video/${encodeURIComponent(jobId)}`);
      if (data.status === "failed" || data.status === "cancelled") {
        status.textContent = tr("Video generation failed.","فشل إنشاء الفيديو.");
        return;
      }
      if (data.status === "completed" && data.contentUrl) {
        const response = await request(data.contentUrl);
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || unreachable());
        const video = document.createElement("video");
        video.controls = true;
        video.src = URL.createObjectURL(await response.blob());
        status.replaceChildren(video);
        return;
      }
      status.textContent = `${tr("Video generation is processing","جارٍ تجهيز الفيديو")}${data.progress ? ` · ${data.progress}%` : ""}`;
    } catch (error) {
      status.textContent = error.message;
      return;
    }
  }
  status.textContent = tr("This is taking longer than expected. Check the conversation again later.","الأمر يستغرق وقتاً أطول من المتوقع. راجع المحادثة لاحقاً.");
}

export async function openConversation(id) {
  const messages = await api(`/api/conversations/${id}`);
  resetWorkspace();
  build();
  conversation = Number(id);
  for (const message of messages) {
    const image = message.role === "assistant" && message.content.match(/^!\[Generated image\]\((https:\/\/\S+|data:image\/[^\s)]+)\)$/);
    if (image) { addImage(image[1]); continue; }
    addMessage(message.role,message.content);
    const job = state.health?.videoAvailable && message.role === "assistant" && message.content.match(/^Video generation job (\S+) started\.$/);
    if (job) monitorVideo(job[1]);
  }
}

export function exportConversation(title,messages) {
  const text = [`# ${title}`,...messages.map((message) => `**${message.role}**\n\n${message.content}`)].join("\n\n");
  saveBlob(new Blob([text],{type:"text/markdown"}),`${title.replace(/[^\p{L}\p{N} _-]/gu,"").trim().slice(0,50) || "conversation"}.md`);
}

export function stopVoice() {
  voiceStream?.getTracks().forEach((track) => track.stop());
  voicePeer?.close();
  voicePeer = null;
  voiceStream = null;
  document.querySelector("#realtime-audio")?.remove();
  root?.querySelector("#voice")?.classList.remove("recording");
}

async function toggleVoice() {
  if (voicePeer) {
    stopVoice();
    addMessage("assistant",tr("Voice session ended.","انتهت المحادثة الصوتية."));
    return;
  }
  if (voiceStarting) return;
  voiceStarting = true;
  try {
    $("#voice").classList.add("recording");
    // Ask for the microphone first, so a refusal does not use up quota.
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(tr("This browser cannot use the microphone here.","لا يمكن لهذا المتصفح استخدام الميكروفون هنا."));
    voiceStream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    const session = await api("/api/voice/session",{method:"POST",body:{}});
    voicePeer = new RTCPeerConnection();
    voiceStream.getTracks().forEach((track) => voicePeer.addTrack(track,voiceStream));
    voicePeer.ontrack = (event) => {
      let audio = document.querySelector("#realtime-audio");
      if (!audio) {
        audio = Object.assign(document.createElement("audio"),{id:"realtime-audio",autoplay:true});
        document.body.append(audio);
      }
      audio.srcObject = event.streams[0];
    };
    const offer = await voicePeer.createOffer();
    await voicePeer.setLocalDescription(offer);
    const answer = await fetch(`${session.apiBase}/v1/realtime/calls`,{
      method:"POST",
      headers:{Authorization:`Bearer ${session.clientSecret}`,"Content-Type":"application/sdp"},
      body:offer.sdp,
    });
    if (!answer.ok) throw new Error(`${tr("Realtime connection failed","فشل الاتصال الصوتي")}: ${answer.status}`);
    await voicePeer.setRemoteDescription({type:"answer",sdp:await answer.text()});
    addMessage("assistant",tr("Voice session active. Use the microphone button to end.","المحادثة الصوتية تعمل. اضغط زر الميكروفون للإنهاء."));
  } catch (error) {
    stopVoice();
    toast(error.message,"error");
  } finally {
    voiceStarting = false;
  }
}
