import "./styles.css";

const savedLanguage = localStorage.getItem("kf-language") || "en";
let language = savedLanguage;
let token = localStorage.getItem("kf-token") || "";
let account = null;
let currentConversation = null;
let attachment = null;
let voicePeer = null;
let voiceStream = null;
let mode = "chat";
let busy = false;
let videoAvailable = true;
const apiBase = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const copy = {
  en: {
    newChat:"New chat", assistant:"Assistant", chat:"AI Chat", voice:"Real-time Voice",
    image:"Image Studio", video:"Video Studio", analyze:"Analyze", writing:"Writing",
    coding:"Coding", translate:"Translate", math:"Math & School", login:"Sign in",
    account:"Account", welcome:"What can I help you build?", subtitle:"Chat, create, analyze, translate, and learn.",
    placeholder:"Ask anything...",
    signOut:"Sign out", guest:"Continue as guest", ownerDashboard:"Developer dashboard",
    refresh:"Refresh", free:"Free", owner:"Developer",
    support:"Support on Telegram", free:"Free",
    general:"General intelligence", liveMic:"Live microphone", generateImages:"Generate images",
    generateVideos:"Generate videos", analyzeFiles:"Image / PDF / files",
    draftImprove:"Draft & improve", codeDebug:"Code & debug", languagePair:"Arabic & English",
    signInRequired:"Sign in to start", accountLoadFailed:"Could not load account data.",
    logoutConfirm:"Sign out of this account?",
    videoPending:"Video generation is processing",
    videoReady:"Your video is ready.",
    apiUnavailable:"Could not reach the server. Check your API URL and connection.",
    thinking:"Working…", requestFailed:"Request failed", error:"Error",
    voiceStarted:"Voice session active. Speak naturally; use the microphone button to end.",
    voiceEnded:"Voice session ended.", voiceError:"Voice error", micUnsupported:"This browser cannot use the microphone here.",
    deleteChat:"Delete conversation", deleteConfirm:"Delete this conversation?",
    signInOrRegister:"Sign in / create account",
    videoUnavailable:"Video generation is currently unavailable: the video provider (OpenAI) retired this service.",
    unavailable:"Currently unavailable", attach:"Attach file", closeMenu:"Close menu",
    imagePrompt:"Describe the image you want to generate.",
    videoPrompt:"Describe the video you want to generate.",
    analyzePrompt:"Attach an image, PDF or text file, then describe what you want analyzed.",
    writingPrompt:"Paste or describe what you want to write.",
    codingPrompt:"Describe the code task or paste code to review.",
    translatePrompt:"Enter the text to translate.",
    mathPrompt:"Share a math problem or school question to work through step by step.",
    setRole:"Set role", delete:"Delete", unlimited:"Unlimited", today:"today", month:"month",
  },
  ar: {
    newChat:"محادثة جديدة", assistant:"المساعد", chat:"محادثة الذكاء", voice:"المحادثة الصوتية",
    image:"استوديو الصور", video:"استوديو الفيديو", analyze:"تحليل", writing:"كتابة",
    coding:"برمجة", translate:"ترجمة", math:"رياضيات ومدرسة", login:"تسجيل الدخول",
    account:"الحساب", welcome:"ماذا يمكنني مساعدتك في بناءه؟", subtitle:"تحدث وأنشئ وحلل وترجم وتعلم.",
    placeholder:"اسألني أي شيء...",
    signOut:"تسجيل الخروج", guest:"المتابعة كضيف", ownerDashboard:"لوحة المطور",
    refresh:"تحديث", free:"مجانية", owner:"المطور",
    support:"الدعم عبر تيليجرام", free:"مجانية",
    general:"مساعد ذكي", liveMic:"ميكروفون مباشر", generateImages:"إنشاء صور",
    generateVideos:"إنشاء فيديو", analyzeFiles:"صور / PDF / ملفات",
    draftImprove:"صياغة وتحسين", codeDebug:"برمجة وتصحيح", languagePair:"العربية والإنجليزية",
    signInRequired:"سجّل الدخول للبدء", accountLoadFailed:"تعذر تحميل بيانات الحساب.",
    logoutConfirm:"هل تريد تسجيل الخروج؟",
    videoPending:"جارٍ تجهيز الفيديو",
    videoReady:"الفيديو جاهز.",
    apiUnavailable:"تعذر الاتصال بالخادم. تحقق من رابط API والاتصال.",
    thinking:"جارٍ العمل…", requestFailed:"فشل الطلب", error:"خطأ",
    voiceStarted:"المحادثة الصوتية تعمل. تحدث بشكل طبيعي، واضغط زر الميكروفون للإنهاء.",
    voiceEnded:"انتهت المحادثة الصوتية.", voiceError:"خطأ صوتي", micUnsupported:"لا يمكن لهذا المتصفح استخدام الميكروفون هنا.",
    deleteChat:"حذف المحادثة", deleteConfirm:"هل تريد حذف هذه المحادثة؟",
    signInOrRegister:"تسجيل الدخول / إنشاء حساب",
    videoUnavailable:"إنشاء الفيديو غير متاح حالياً: مزوّد الفيديو (OpenAI) أوقف هذه الخدمة.",
    unavailable:"غير متاح حالياً", attach:"إرفاق ملف", closeMenu:"إغلاق القائمة",
    imagePrompt:"صف الصورة التي تريد إنشاءها.",
    videoPrompt:"صف الفيديو الذي تريد إنشاءه.",
    analyzePrompt:"أرفق صورة أو ملف PDF أو ملفاً نصياً، ثم صف ما تريد تحليله.",
    writingPrompt:"الصق أو صف ما تريد كتابته.",
    codingPrompt:"صف المهمة البرمجية أو الصق الكود لمراجعته.",
    translatePrompt:"أدخل النص المراد ترجمته.",
    mathPrompt:"اكتب المسألة أو السؤال الدراسي لنحله خطوة بخطوة.",
    setRole:"تغيير الدور", delete:"حذف", unlimited:"غير محدود", today:"اليوم", month:"الشهر",
  }
};

async function api(path, options = {}) {
  const sentToken = token;
  let response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : {"Content-Type":"application/json"}),
        ...(token ? {Authorization:`Bearer ${token}`} : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error(copy[language].apiUnavailable);
  }
  // An expired or deleted session signs the user out instead of failing every request.
  if (response.status === 401 && sentToken && sentToken === token && !path.startsWith("/api/auth/")) {
    clearSession();
    render();
  }
  return response;
}

function clearSession() {
  token = "";
  account = null;
  currentConversation = null;
  localStorage.removeItem("kf-token");
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    throw new Error(copy[language].apiUnavailable);
  }
}

function render() {
  const t = copy[language];
  // Re-rendering (language, sign-in) must not wipe the chat or the draft.
  const previousMessages = [...(document.querySelector("#messages")?.children || [])];
  const draft = document.querySelector("#prompt")?.value || "";
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  document.querySelector("#app").innerHTML = `
    <div class="shell">
      <aside class="sidebar" id="sidebar">
        <div class="brand"><div class="logo">A</div><div>KAIROFORGE <span>ULTRA</span></div></div>
        <button class="new-chat" id="new-chat">＋ ${t.newChat}</button>
        <div class="conversations" id="conversations"></div>
        <div class="side-actions">
          <button id="account-button">◉ ${t.account}</button>
          <a class="support-link" href="https://t.me/V6v5V" target="_blank" rel="noopener noreferrer">↗ ${t.support}</a>
        </div>
        <div class="usage" id="usage"></div>
      </aside>
      <button class="sidebar-backdrop" id="sidebar-backdrop" aria-label="${t.closeMenu}"></button>
      <main class="main">
        <header class="topbar">
          <button class="icon-button" id="menu-button">☰</button>
          <div id="mode-title">${mode === "chat" ? t.assistant : t[mode]}</div>
          <div class="topbar-actions">
            <button class="lang-button" id="lang-button">${language === "en" ? "العربية" : "English"}</button>
            <button class="icon-button" id="login-button">${token ? t.account : t.login}</button>
          </div>
        </header>
        <div class="content">
          <section class="chat">
            <div class="messages" id="messages"></div>
            <div class="welcome" id="welcome">
              <h1>${t.welcome.replace(" ", " ")}</h1>
              <p>${t.subtitle}</p>
              <div class="feature-grid">
                ${feature("chat","💬",t.chat,t.general)}
                ${feature("voice","◉",t.voice,t.liveMic)}
                ${feature("image","▧",t.image,t.generateImages)}
                ${feature("video","▶",t.video,videoAvailable ? t.generateVideos : t.unavailable)}
                ${feature("analyze","⌕",t.analyze,t.analyzeFiles)}
                ${feature("writing","✎",t.writing,t.draftImprove)}
                ${feature("coding","‹›",t.coding,t.codeDebug)}
                ${feature("translate","文",t.translate,t.languagePair)}
                ${feature("math","∑",t.math,language === "ar" ? "شرح المسائل خطوة بخطوة" : "Step-by-step tutoring")}
              </div>
            </div>
            <div class="composer-wrap">
              <div class="attachment-name" id="attachment-name"></div>
              <div class="composer">
                <button class="tool-button" id="attach-button" title="${t.attach}">＋</button>
                <textarea id="prompt" rows="1" placeholder="${t.placeholder}"></textarea>
                <button class="tool-button" id="voice-button" title="${t.voice}">◉</button>
                <button class="send-button" id="send-button">➤</button>
              </div>
              <input type="file" id="file-input" class="hidden" accept="image/*,.pdf,.txt,.md,.csv,.json,.js,.ts,.html,.css,.xml,.yaml,.yml" />
            </div>
          </section>
        </div>
      </main>
    </div>
    <div class="modal-backdrop hidden" id="auth-modal">
      <div class="modal">
        <h2 id="auth-title">${t.login}</h2>
        <div id="auth-fields">
          <input id="auth-name" placeholder="${language === "ar" ? "الاسم" : "Name"}" />
          <input id="auth-email" type="email" placeholder="Email" />
          <input id="auth-password" type="password" placeholder="${language === "ar" ? "كلمة المرور" : "Password"}" />
          <div class="status" id="auth-status"></div>
          <div class="modal-actions">
            <button id="auth-login">${t.login}</button>
            <button class="primary" id="auth-register">${language === "ar" ? "إنشاء حساب" : "Create account"}</button>
            <button id="auth-guest">${t.guest}</button>
            <button id="auth-close">×</button>
          </div>
        </div>
        <section id="account-panel" class="hidden">
          <p id="account-summary"></p>
          <section id="owner-panel" class="hidden">
            <h3>${t.ownerDashboard}</h3>
            <button id="owner-refresh">${t.refresh}</button>
            <div id="owner-stats"></div>
            <form id="quota-form" class="account-form">
              <strong>${language === "ar" ? "حصص الاستخدام" : "Usage quotas"}</strong>
              <label>Free daily<input id="free-daily" type="number" min="0" max="100000" required /></label>
              <label>Free monthly<input id="free-monthly" type="number" min="0" max="100000" required /></label>
              <label>Guest daily<input id="guest-daily" type="number" min="0" max="100000" required /></label>
              <label>Guest monthly<input id="guest-monthly" type="number" min="0" max="100000" required /></label>
              <button class="primary">${language === "ar" ? "حفظ الحصص" : "Save quotas"}</button>
            </form>
            <h4>${language === "ar" ? "المستخدمون" : "Users"}</h4>
            <div class="admin-list" id="owner-users"></div>
            <h4>${language === "ar" ? "سجل التدقيق" : "Audit log"}</h4>
            <div class="admin-list" id="owner-audit"></div>
            <h4>${language === "ar" ? "سجل الأخطاء" : "Error log"}</h4>
            <div class="admin-list" id="owner-errors"></div>
          </section>
          <div class="status" id="account-status" role="status"></div>
          <div class="modal-actions">
            <button id="upgrade-button" class="primary hidden">${t.signInOrRegister}</button>
            <button id="logout-button">${t.signOut}</button>
            <button id="account-close">×</button>
          </div>
        </div>
      </div>
    </div>
  `;
  if (previousMessages.length) {
    document.querySelector("#messages").append(...previousMessages);
    document.querySelector("#welcome").classList.add("hidden");
  }
  document.querySelector("#prompt").value = draft;
  if (attachment) document.querySelector("#attachment-name").textContent = `📎 ${attachment.name}`;
  if (voicePeer) document.querySelector("#voice-button").classList.add("recording");
  bindEvents();
  refreshConversations();
  refreshUsage();
  refreshAccount();
}

function feature(id, icon, title, subtitle) {
  return `<button class="feature" data-feature="${id}"><div>${icon}</div><strong>${title}</strong><small>${subtitle}</small></button>`;
}

function bindEvents() {
  document.querySelector("#lang-button").onclick = () => {
    language = language === "en" ? "ar" : "en";
    localStorage.setItem("kf-language", language);
    render();
  };
  document.querySelector("#menu-button").onclick = () => document.querySelector("#sidebar").classList.toggle("open");
  document.querySelector("#sidebar-backdrop").onclick = closeSidebar;
  document.querySelector("#new-chat").onclick = resetChat;
  document.querySelectorAll("[data-feature]").forEach((button) => button.onclick = () => selectFeature(button.dataset.feature));
  document.querySelector("#send-button").onclick = sendMessage;
  document.querySelector("#prompt").onkeydown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); }
  };
  document.querySelector("#attach-button").onclick = () => document.querySelector("#file-input").click();
  document.querySelector("#file-input").onchange = (event) => {
    attachment = event.target.files[0] || null;
    document.querySelector("#attachment-name").textContent = attachment ? `📎 ${attachment.name}` : "";
    event.target.value = "";
  };
  document.querySelector("#voice-button").onclick = toggleVoice;
  document.querySelector("#login-button").onclick = openAuth;
  document.querySelector("#account-button").onclick = () => { closeSidebar(); openAuth(); };
  document.querySelector("#upgrade-button").onclick = () => {
    document.querySelector("#account-panel").classList.add("hidden");
    document.querySelector("#auth-fields").classList.remove("hidden");
    document.querySelector("#auth-title").textContent = copy[language].login;
  };
  document.querySelector("#auth-password").onkeydown = (event) => {
    if (event.key === "Enter") authenticate("login");
  };
  document.querySelector("#auth-close").onclick = () => document.querySelector("#auth-modal").classList.add("hidden");
  document.querySelector("#auth-login").onclick = () => authenticate("login");
  document.querySelector("#auth-register").onclick = () => authenticate("register");
  document.querySelector("#auth-guest").onclick = continueAsGuest;
  document.querySelector("#account-close").onclick = () => document.querySelector("#auth-modal").classList.add("hidden");
  document.querySelector("#logout-button").onclick = logout;
  document.querySelector("#owner-refresh").onclick = refreshOwnerDashboard;
  document.querySelector("#quota-form").onsubmit = saveQuotas;
}

function closeSidebar() {
  document.querySelector("#sidebar")?.classList.remove("open");
}

function setMode(next) {
  mode = next;
  const title = document.querySelector("#mode-title");
  if (title) title.textContent = mode === "chat" ? copy[language].assistant : copy[language][mode];
}

function resetChat() {
  currentConversation = null;
  attachment = null;
  stopVoice();
  setMode("chat");
  closeSidebar();
  document.querySelector("#messages").innerHTML = "";
  document.querySelector("#attachment-name").textContent = "";
  document.querySelector("#prompt").value = "";
  document.querySelector("#welcome").classList.remove("hidden");
}

function selectFeature(feature) {
  if (feature === "voice") return toggleVoice();
  setMode(feature);
  document.querySelector("#welcome").classList.add("hidden");
  if (feature === "video" && !videoAvailable) {
    addMessage("assistant", copy[language].videoUnavailable);
  } else if (feature !== "chat") {
    addMessage("assistant", copy[language][`${feature}Prompt`]);
  }
  document.querySelector("#prompt").focus();
}

function addMessage(role, content, html = false) {
  document.querySelector("#welcome").classList.add("hidden");
  const messages = document.querySelector("#messages");
  const element = document.createElement("div");
  element.className = `message ${role}`;
  element.innerHTML = `<div class="bubble">${html ? content : escapeHtml(content)}</div>`;
  messages.appendChild(element);
  messages.scrollTop = messages.scrollHeight;
  return element.querySelector(".bubble");
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

async function sendMessage() {
  const prompt = document.querySelector("#prompt").value.trim();
  if (busy || (!prompt && !attachment)) return;
  setBusy(true);
  try {
    if (!token && !(await continueAsGuest(false))) {
      addMessage("assistant", copy[language].apiUnavailable);
      return;
    }
    const file = attachment;
    const conversationId = currentConversation;
    addMessage("user", prompt || `${copy[language].analyze}: ${file.name}`);
    document.querySelector("#prompt").value = "";
    const pending = addMessage("assistant", copy[language].thinking);
    try {
      let response;
      if (file) {
        const form = new FormData();
        form.append("file", file);
        form.append("prompt", prompt || "Analyze this file in detail.");
        form.append("conversationId", conversationId || "");
        response = await api("/api/analyze", {method:"POST", body:form});
      } else {
        const path = mode === "image" ? "/api/image" : mode === "video" ? "/api/video" : "/api/chat";
        response = await api(path, {method:"POST", body:JSON.stringify({prompt, mode, conversationId})});
      }
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.error || copy[language].requestFailed);
      if (file && attachment === file) {
        attachment = null;
        document.querySelector("#attachment-name").textContent = "";
      }
      // The user may have opened another chat while waiting.
      if (!pending.isConnected) return;
      currentConversation = data.conversationId || currentConversation;
      pending.parentElement.remove();
      if (data.imageUrl) addImage(data.imageUrl);
      else addMessage("assistant", data.text || data.message);
      if (data.jobId) monitorVideo(data.jobId);
    } catch (error) {
      pending.textContent = `${copy[language].error}: ${error.message}`;
      const input = document.querySelector("#prompt");
      if (!input.value) input.value = prompt;
    }
    refreshConversations();
    refreshUsage();
  } finally {
    setBusy(false);
  }
}

function setBusy(value) {
  busy = value;
  const button = document.querySelector("#send-button");
  if (button) button.disabled = value;
}

function addImage(url) {
  const bubble = addMessage("assistant", "");
  const image = document.createElement("img");
  image.alt = "Generated image";
  image.src = url;
  bubble.appendChild(image);
}

async function monitorVideo(jobId) {
  const statusMessage = addMessage("assistant",copy[language].videoPending);
  for (let attempt=0; attempt<60; attempt++) {
    await new Promise((resolve) => setTimeout(resolve,10_000));
    try {
      const response = await api(`/api/video/${encodeURIComponent(jobId)}`);
      const data = await readJson(response);
      if (!response.ok) throw new Error(data.error || "Could not check video status");
      if (data.status === "failed" || data.status === "cancelled") {
        statusMessage.textContent = `Video ${data.status}.`;
        return;
      }
      if (data.status === "completed" && data.contentUrl) {
        const contentResponse = await api(data.contentUrl);
        if (!contentResponse.ok) {
          const error = await readJson(contentResponse);
          throw new Error(error.error || "Could not download generated video");
        }
        const video = document.createElement("video");
        video.controls = true;
        video.src = URL.createObjectURL(await contentResponse.blob());
        statusMessage.replaceChildren(video);
        video.scrollIntoView({block:"nearest"});
        return;
      }
      statusMessage.textContent = `${copy[language].videoPending}${data.progress ? ` · ${data.progress}%` : ""}`;
    } catch (error) {
      statusMessage.textContent = `Video status error: ${error.message}`;
      return;
    }
  }
  statusMessage.textContent = "Video generation is taking longer than expected. Check the conversation again later.";
}

async function openAuth() {
  document.querySelector("#auth-modal").classList.remove("hidden");
  document.querySelector("#auth-fields").classList.toggle("hidden",Boolean(token));
  document.querySelector("#account-panel").classList.toggle("hidden",!token);
  document.querySelector("#upgrade-button").classList.toggle("hidden",account?.role !== "guest");
  document.querySelector("#auth-title").textContent = token ? copy[language].account : copy[language].login;
  if (token && !account) await refreshAccount();
}

async function authenticate(action) {
  const name = document.querySelector("#auth-name").value.trim();
  const email = document.querySelector("#auth-email").value.trim();
  const password = document.querySelector("#auth-password").value;
  const status = document.querySelector("#auth-status");
  status.textContent = "";
  try {
    const response = await api(`/api/auth/${action}`, {method:"POST", body:JSON.stringify({name,email,password})});
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || "Authentication failed");
    token = data.token;
    account = data.user;
    currentConversation = null;
    document.querySelector("#messages").innerHTML = "";
    localStorage.setItem("kf-token", token);
    document.querySelector("#auth-modal").classList.add("hidden");
    render();
  } catch (error) { status.textContent = error.message; }
}

async function continueAsGuest(closeModal = true) {
  const status = document.querySelector("#auth-status");
  if (status) status.textContent = "";
  try {
    const response = await api("/api/auth/guest",{method:"POST",body:"{}"});
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || "Could not create guest session");
    token = data.token;
    account = data.user;
    localStorage.setItem("kf-token",token);
    if (closeModal) document.querySelector("#auth-modal").classList.add("hidden");
    render();
    return true;
  } catch (error) {
    if (status) status.textContent = error.message || copy[language].apiUnavailable;
    return false;
  }
}

function logout() {
  if (!window.confirm(copy[language].logoutConfirm)) return;
  resetChat();
  clearSession();
  document.querySelector("#auth-modal").classList.add("hidden");
  render();
}

async function refreshAccount() {
  if (!token) return;
  try {
    const response = await api("/api/me");
    if (response.status === 401) return;
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || copy[language].accountLoadFailed);
    account = data;
    const summary = document.querySelector("#account-summary");
    if (summary) summary.textContent = `${account.name} · ${account.role === "guest" ? copy[language].guest : account.email}`;
    document.querySelector("#upgrade-button")?.classList.toggle("hidden",account.role !== "guest");
    document.querySelector("#auth-fields")?.classList.add("hidden");
    document.querySelector("#account-panel")?.classList.remove("hidden");
    document.querySelector("#auth-title").textContent = copy[language].account;
    document.querySelector("#owner-panel")?.classList.toggle("hidden",account.role !== "owner");
    if (account.role === "owner") refreshOwnerDashboard();
  } catch (error) {
    setAccountStatus(error.message || copy[language].apiUnavailable);
  }
}

async function saveQuotas(event) {
  event.preventDefault();
  const status = document.querySelector("#account-status");
  status.textContent = "";
  try {
    const response = await api("/api/admin/settings",{
      method:"PUT",
      body:JSON.stringify({
        freeDailyLimit:Number(document.querySelector("#free-daily").value),
        freeMonthlyLimit:Number(document.querySelector("#free-monthly").value),
        guestDailyLimit:Number(document.querySelector("#guest-daily").value),
        guestMonthlyLimit:Number(document.querySelector("#guest-monthly").value),
      }),
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || "Could not save quota settings");
    status.textContent = data.message;
    refreshOwnerDashboard();
  } catch (error) {
    status.textContent = error.message || copy[language].apiUnavailable;
  }
}

function appendAdminText(container, text) {
  const row = document.createElement("p");
  row.textContent = text;
  container.appendChild(row);
  return row;
}

function addAdminButton(parent, text, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.onclick = action;
  parent.appendChild(button);
}

async function refreshOwnerDashboard() {
  if (account?.role !== "owner") return;
  const status = document.querySelector("#account-status");
  try {
    const [usersResponse,settingsResponse,statsResponse,auditResponse,errorsResponse] = await Promise.all([
      api("/api/admin/users"),api("/api/admin/settings"),api("/api/admin/stats"),
      api("/api/admin/audit"),api("/api/admin/errors"),
    ]);
    const [users,settings,stats,logs,errors] = await Promise.all([
      readJson(usersResponse),readJson(settingsResponse),readJson(statsResponse),
      readJson(auditResponse),readJson(errorsResponse),
    ]);
    for (const [response,data] of [
      [usersResponse,users],[settingsResponse,settings],[statsResponse,stats],
      [auditResponse,logs],[errorsResponse,errors],
    ]) {
      if (!response.ok) throw new Error(data.error || "Could not load owner dashboard");
    }
    document.querySelector("#free-daily").value = settings.freeDailyLimit;
    document.querySelector("#free-monthly").value = settings.freeMonthlyLimit;
    document.querySelector("#guest-daily").value = settings.guestDailyLimit;
    document.querySelector("#guest-monthly").value = settings.guestMonthlyLimit;
    document.querySelector("#owner-stats").textContent =
      `Users ${stats.users} · Guests ${stats.guests} · Conversations ${stats.conversations} · Today ${stats.dailyUses} · Month ${stats.monthlyUses}`;
    const usersBox = document.querySelector("#owner-users");
    usersBox.replaceChildren();
    users.forEach((user) => {
      const row = appendAdminText(usersBox,`${user.name} · ${user.email} · ${user.role}`);
      addAdminButton(row,copy[language].setRole,async () => {
        const role = window.prompt(`${copy[language].setRole} (user, guest, owner)`,user.role);
        if (role === null) return;
        await ownerRequest(`/api/admin/users/${user.id}/role`,{role});
      });
      if (user.role !== "owner") {
        addAdminButton(row,copy[language].delete,async () => {
          if (!window.confirm(`${copy[language].delete} ${user.email}?`)) return;
          await ownerRequest(`/api/admin/users/${user.id}`,{}, "DELETE");
        });
      }
    });
    const auditBox = document.querySelector("#owner-audit");
    auditBox.replaceChildren();
    logs.slice(0,100).forEach((log) => appendAdminText(auditBox,`#${log.id} · ${log.action} · ${log.created_at}`));
    const errorsBox = document.querySelector("#owner-errors");
    errorsBox.replaceChildren();
    errors.slice(0,100).forEach((error) =>
      appendAdminText(errorsBox,`#${error.id} · ${error.source} · ${error.category} · ${error.created_at}`));
  } catch (error) {
    if (status) status.textContent = error.message || copy[language].apiUnavailable;
  }
}

async function ownerRequest(path,body,method="POST") {
  const status = document.querySelector("#account-status");
  try {
    const response = await api(path,{method,body:Object.keys(body).length ? JSON.stringify(body) : undefined});
    const data = response.status === 204 ? {} : await readJson(response);
    if (!response.ok) throw new Error(data.error || "Owner action failed");
    status.textContent = data.message || "Updated";
    await refreshOwnerDashboard();
    await refreshUsage();
  } catch (error) {
    status.textContent = error.message || copy[language].apiUnavailable;
  }
}

function setAccountStatus(message) {
  const status = document.querySelector("#account-status");
  if (status) status.textContent = message;
}

async function refreshUsage() {
  const usage = document.querySelector("#usage");
  if (!usage) return;
  if (!token) { usage.textContent = copy[language].guest; return; }
  try {
    const response = await api("/api/usage");
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || copy[language].accountLoadFailed);
    usage.textContent = data.unlimited
      ? `${copy[language].owner} · ${copy[language].unlimited}`
      : `${copy[language].free} · ${data.remainingToday} / ${data.limit} ${copy[language].today} · ${data.remainingThisMonth} / ${data.monthlyLimit} ${copy[language].month}`;
  } catch {
    usage.textContent = copy[language].apiUnavailable;
  }
}

async function refreshConversations() {
  const container = document.querySelector("#conversations");
  if (!container) return;
  if (!token) { container.innerHTML = ""; return; }
  try {
    const response = await api("/api/conversations");
    const conversations = await readJson(response);
    if (!response.ok) throw new Error(conversations.error || "Could not load conversations");
    container.innerHTML = "";
    conversations.forEach((conversation) => {
      const button = document.createElement("button");
      button.className = "conversation";
      button.textContent = conversation.title;
      button.onclick = () => loadConversation(conversation.id);
      const remove = document.createElement("button");
      remove.className = "conversation-delete";
      remove.textContent = "×";
      remove.title = copy[language].deleteChat;
      remove.setAttribute("aria-label", `${copy[language].deleteChat}: ${conversation.title}`);
      remove.onclick = () => deleteConversation(conversation.id);
      const row = document.createElement("div");
      row.className = "conversation-row";
      row.append(button, remove);
      container.appendChild(row);
    });
  } catch (error) {
    container.textContent = error.message || copy[language].apiUnavailable;
  }
}

async function deleteConversation(id) {
  if (!window.confirm(copy[language].deleteConfirm)) return;
  try {
    const response = await api(`/api/conversations/${id}`, {method:"DELETE"});
    if (!response.ok) throw new Error((await readJson(response)).error || copy[language].requestFailed);
    if (String(currentConversation) === String(id)) resetChat();
    refreshConversations();
  } catch (error) {
    addMessage("assistant",`${copy[language].error}: ${error.message}`);
  }
}

async function loadConversation(id) {
  currentConversation = id;
  setMode("chat");
  closeSidebar();
  document.querySelector("#welcome").classList.add("hidden");
  document.querySelector("#messages").innerHTML = "";
  try {
    const response = await api(`/api/conversations/${id}`);
    const messages = await readJson(response);
    if (!response.ok) throw new Error(messages.error || "Could not load conversation");
    if (currentConversation !== id) return;
    document.querySelector("#messages").innerHTML = "";
    messages.forEach((message) => {
      const image = message.role === "assistant" && message.content.match(/^!\[Generated image\]\((https:\/\/\S+|data:image\/[^\s)]+)\)$/);
      if (image) return addImage(image[1]);
      addMessage(message.role, message.content);
      const job = videoAvailable && message.role === "assistant" && message.content.match(/^Video generation job (\S+) started\.$/);
      if (job) monitorVideo(job[1]);
    });
  } catch (error) {
    addMessage("assistant",error.message || copy[language].apiUnavailable);
  }
}

function stopVoice() {
  voiceStream?.getTracks().forEach((track) => track.stop());
  voicePeer?.close();
  voicePeer = null;
  voiceStream = null;
  document.querySelector("#realtime-audio")?.remove();
  document.querySelector("#voice-button")?.classList.remove("recording");
}

let voiceStarting = false;

async function toggleVoice() {
  if (voicePeer) {
    stopVoice();
    addMessage("assistant", copy[language].voiceEnded);
    return;
  }
  if (voiceStarting) return;
  voiceStarting = true;
  try {
    if (!token && !(await continueAsGuest(false))) throw new Error(copy[language].apiUnavailable);
    // Looked up after sign-in, which re-renders the page.
    document.querySelector("#voice-button").classList.add("recording");
    document.querySelector("#welcome").classList.add("hidden");
    // Ask for the microphone first, so a refusal does not use up quota.
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(copy[language].micUnsupported);
    voiceStream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    const sessionResponse = await api("/api/voice/session", {method:"POST", body:"{}"});
    const session = await readJson(sessionResponse);
    if (!sessionResponse.ok) throw new Error(session.error || "Could not create voice session");

    voicePeer = new RTCPeerConnection();
    voiceStream.getTracks().forEach((track) => voicePeer.addTrack(track, voiceStream));
    voicePeer.ontrack = (event) => {
      let audio = document.querySelector("#realtime-audio");
      if (!audio) {
        audio = document.createElement("audio");
        audio.id = "realtime-audio";
        audio.autoplay = true;
        document.body.appendChild(audio);
      }
      audio.srcObject = event.streams[0];
    };
    const offer = await voicePeer.createOffer();
    await voicePeer.setLocalDescription(offer);
    const sdpResponse = await fetch(`${session.apiBase}/v1/realtime/calls`, {
      method:"POST",
      headers:{
        Authorization:`Bearer ${session.clientSecret}`,
        "Content-Type":"application/sdp",
      },
      body:offer.sdp,
    });
    if (!sdpResponse.ok) throw new Error(`Realtime connection failed: ${sdpResponse.status}`);
    await voicePeer.setRemoteDescription({type:"answer", sdp:await sdpResponse.text()});
    addMessage("assistant", copy[language].voiceStarted);
    refreshUsage();
  } catch (error) {
    stopVoice();
    addMessage("assistant", `${copy[language].voiceError}: ${error.message}`);
  } finally {
    voiceStarting = false;
  }
}

async function checkFeatures() {
  try {
    const health = await readJson(await api("/api/health"));
    videoAvailable = health.videoAvailable !== false;
    if (!videoAvailable) {
      const subtitle = document.querySelector('[data-feature="video"] small');
      if (subtitle) subtitle.textContent = copy[language].unavailable;
    }
  } catch {}
}

render();
checkFeatures();
