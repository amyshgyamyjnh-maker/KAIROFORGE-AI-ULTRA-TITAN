import "./styles.css";

const savedLanguage = localStorage.getItem("kf-language");
let language = savedLanguage === "ar" ? "ar" : "en";
let token = localStorage.getItem("kf-token") || "";
let account = null;
let currentConversation = null;
let attachment = null;
let voicePeer = null;
let voiceStream = null;
let voiceChannel = null;
let voiceAudioContext = null;
let voiceAnalyser = null;
let voiceMeterFrame = 0;
let voiceStarting = false;
let voiceMuted = false;
let voiceGeneration = 0;
let messageSending = false;
let mode = "chat";
const apiBase = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

const copy = {
  en: {
    newChat:"New chat", assistant:"Assistant", chat:"AI Chat", voice:"Real-time Voice",
    image:"Image Studio", video:"Video Studio", analyze:"Analyze", writing:"Writing",
    coding:"Coding", translate:"Translate", math:"Math & School", audio:"Audio", login:"Sign in",
    summarize:"Summarize", rewrite:"Rewrite", proofread:"Proofread", email:"Email",
    creative:"Creative", brainstorm:"Ideas", codeReview:"Code review", debug:"Debug",
    explain:"Explain", study:"Study tutor", plan:"Planning", data:"Data analysis",
    account:"Account", welcome:"What can I help you build?", subtitle:"Chat, create, analyze, translate, and learn.",
    placeholder:"Ask anything...",
    signOut:"Sign out", guest:"Continue as guest", ownerDashboard:"Developer dashboard",
    refresh:"Refresh", free:"Free", owner:"Developer", language:"Language",
    support:"Support on Telegram", menu:"Open navigation", closeMenu:"Close navigation",
    email:"Email", name:"Name", password:"Password", createAccount:"Create account",
    quotas:"Usage quotas", freeDaily:"Account daily", freeMonthly:"Account monthly",
    guestDaily:"Guest daily", guestMonthly:"Guest monthly", saveQuotas:"Save quotas",
    users:"Users", audit:"Audit log", errors:"Error log", setRole:"Set role",
    delete:"Delete", rolePrompt:"Role (user, guest, or owner)", roleUpdated:"Role updated",
    deleteConfirm:(email)=>`Delete ${email}?`,
    startChat:"Ask a question to begin your conversation.",
    attach:"Attach a file", send:"Send message",
    attachAudio:"Attach an audio file to transcribe it.",
    roleNames:{user:"User",guest:"Guest",owner:"Developer"},
    dailyUsage:(users,guests,conversations,daily,monthly)=>`Users ${users} · Guests ${guests} · Conversations ${conversations} · Today ${daily} · Month ${monthly}`,
    copyResult:"Copy", copied:"Copied", download:"Download",
    copyFailed:"Could not copy this result.",
    general:"General intelligence", liveMic:"Live microphone", generateImages:"Generate images",
    generateVideos:"Generate videos", analyzeFiles:"Image / PDF / files",
    draftImprove:"Draft & improve", codeDebug:"Code & debug", languagePair:"Arabic & English",
    signInRequired:"Sign in to start", accountLoadFailed:"Could not load account data.",
    logoutConfirm:"Sign out of this account?",
    videoPending:"Video generation is processing",
    videoReady:"Your video is ready.",
    voiceConnecting:"Connecting to live voice…", voiceListening:"Listening", voiceThinking:"Thinking",
    voiceSpeaking:"Speaking", voiceMuted:"Microphone muted", voiceMute:"Mute microphone",
    voiceResume:"Resume microphone", voiceEnd:"End voice session", voiceUnavailable:"Live voice is not configured.",
    apiUnavailable:"Could not reach the server. Check your API URL and connection.",
  },
  ar: {
    newChat:"محادثة جديدة", assistant:"المساعد", chat:"محادثة الذكاء", voice:"المحادثة الصوتية",
    image:"استوديو الصور", video:"استوديو الفيديو", analyze:"تحليل", writing:"كتابة",
    coding:"برمجة", translate:"ترجمة", math:"رياضيات ومدرسة", audio:"الصوت", login:"تسجيل الدخول",
    summarize:"تلخيص", rewrite:"إعادة صياغة", proofread:"تدقيق لغوي", email:"رسائل البريد",
    creative:"كتابة إبداعية", brainstorm:"أفكار", codeReview:"مراجعة الكود", debug:"تصحيح الأخطاء",
    explain:"شرح", study:"مدرّس", plan:"تخطيط", data:"تحليل البيانات",
    account:"الحساب", welcome:"ماذا يمكنني مساعدتك في بناءه؟", subtitle:"تحدث وأنشئ وحلل وترجم وتعلم.",
    placeholder:"اسألني أي شيء...",
    signOut:"تسجيل الخروج", guest:"المتابعة كضيف", ownerDashboard:"لوحة المطور",
    refresh:"تحديث", free:"مجانية", owner:"المطور", language:"اللغة",
    support:"الدعم عبر تيليجرام", menu:"فتح القائمة", closeMenu:"إغلاق القائمة",
    email:"البريد الإلكتروني", name:"الاسم", password:"كلمة المرور", createAccount:"إنشاء حساب",
    quotas:"حصص الاستخدام", freeDaily:"حصة الحساب اليومية", freeMonthly:"حصة الحساب الشهرية",
    guestDaily:"حصة الضيف اليومية", guestMonthly:"حصة الضيف الشهرية", saveQuotas:"حفظ الحصص",
    users:"المستخدمون", audit:"سجل التدقيق", errors:"سجل الأخطاء", setRole:"تغيير الدور",
    delete:"حذف", rolePrompt:"الدور (user أو guest أو owner)", roleUpdated:"تم تحديث الدور",
    deleteConfirm:(email)=>`هل تريد حذف ${email}؟`,
    startChat:"اكتب سؤالك لبدء المحادثة.",
    attach:"إرفاق ملف", send:"إرسال الرسالة",
    attachAudio:"أرفق ملفًا صوتيًا لتحويله إلى نص.",
    roleNames:{user:"مستخدم",guest:"ضيف",owner:"مطوّر"},
    dailyUsage:(users,guests,conversations,daily,monthly)=>`المستخدمون ${users} · الضيوف ${guests} · المحادثات ${conversations} · اليوم ${daily} · الشهر ${monthly}`,
    copyResult:"نسخ", copied:"تم النسخ", download:"تنزيل",
    copyFailed:"تعذر نسخ النتيجة.",
    general:"مساعد ذكي", liveMic:"ميكروفون مباشر", generateImages:"إنشاء صور",
    generateVideos:"إنشاء فيديو", analyzeFiles:"صور / PDF / ملفات",
    draftImprove:"صياغة وتحسين", codeDebug:"برمجة وتصحيح", languagePair:"العربية والإنجليزية",
    signInRequired:"سجّل الدخول للبدء", accountLoadFailed:"تعذر تحميل بيانات الحساب.",
    logoutConfirm:"هل تريد تسجيل الخروج؟",
    videoPending:"جارٍ تجهيز الفيديو",
    videoReady:"الفيديو جاهز.",
    voiceConnecting:"جارٍ الاتصال بالصوت المباشر…", voiceListening:"أستمع إليك", voiceThinking:"جارٍ التفكير",
    voiceSpeaking:"أتحدث الآن", voiceMuted:"الميكروفون مكتوم", voiceMute:"كتم الميكروفون",
    voiceResume:"استئناف الميكروفون", voiceEnd:"إنهاء الجلسة الصوتية", voiceUnavailable:"الصوت المباشر غير مُعدّ.",
    apiUnavailable:"تعذر الاتصال بالخادم. تحقق من رابط API والاتصال.",
  }
};

function api(path, options = {}) {
  return fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : {"Content-Type":"application/json"}),
      ...(token ? {Authorization:`Bearer ${token}`} : {}),
      ...options.headers,
    },
  });
}

function actionLink(label, href, filename) {
  const link = document.createElement("a");
  link.className = "result-action";
  link.textContent = label;
  link.href = href;
  link.download = filename;
  link.rel = "noopener noreferrer";
  return link;
}

function appendDownloadAction(bubble, href, filename) {
  const actions = document.createElement("div");
  actions.className = "result-actions";
  actions.appendChild(actionLink(copy[language].download,href,filename));
  bubble.appendChild(actions);
}

function appendTextActions(bubble, text) {
  const actions = document.createElement("div");
  actions.className = "result-actions";
  actions.appendChild(actionLink(
    copy[language].download,
    URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"})),
    "kairoforge-result.txt",
  ));
  const copyButton = document.createElement("button");
  copyButton.type = "button";
  copyButton.className = "result-action";
  copyButton.textContent = copy[language].copyResult;
  copyButton.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      copyButton.textContent = copy[language].copied;
    } catch (error) {
      copyButton.textContent = copy[language].copyFailed;
    }
  };
  actions.appendChild(copyButton);
  bubble.appendChild(actions);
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
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  document.querySelector("#app").innerHTML = `
    <div class="shell">
      <aside class="sidebar" id="sidebar">
        <div class="brand">
          <img class="logo" src="/favicon.svg" alt="" />
          <div class="brand-name">KAIROFORGE <span>AI ULTRA</span><small>TITAN EDITION</small></div>
        </div>
        <button class="new-chat" id="new-chat"><span aria-hidden="true">＋</span>${t.newChat}</button>
        <div class="conversations" id="conversations"></div>
        <div class="side-actions">
          <button id="account-button">◉ ${t.account}</button>
          <a class="support-link" href="https://t.me/V6v5V" target="_blank" rel="noopener noreferrer">↗ ${t.support}</a>
        </div>
        <div class="usage" id="usage"></div>
      </aside>
      <main class="main">
        <header class="topbar">
          <button class="icon-button menu-button" id="menu-button" aria-label="${t.menu}">☰</button>
          <div class="topbar-title"><span class="status-pulse"></span>${t.assistant}<small>${language === "ar" ? "مساحة الذكاء الاصطناعي" : "YOUR AI WORKSPACE"}</small></div>
          <div class="topbar-actions">
            <button class="lang-button" id="lang-button" aria-label="${t.language}">${language === "en" ? "عربي" : "EN"}</button>
            <button class="icon-button account-button" id="login-button"><span class="account-avatar" aria-hidden="true">◉</span>${token ? t.account : t.login}</button>
          </div>
        </header>
        <div class="content">
          <section class="chat">
            <div class="messages" id="messages"></div>
            <section class="voice-session hidden" id="voice-session" aria-live="polite">
              <div class="voice-orb" id="voice-orb" data-state="connecting" aria-hidden="true">
                <span class="voice-face"><i></i><i></i><b></b></span>
                <span class="voice-rings"></span>
              </div>
              <strong class="voice-status" id="voice-status">${t.voiceConnecting}</strong>
              <div class="voice-wave" id="voice-wave" aria-hidden="true">${Array.from({length:9},()=>"<i></i>").join("")}</div>
              <div class="voice-controls">
                <button class="voice-control" id="voice-mute" type="button">${t.voiceMute}</button>
                <button class="voice-control voice-end" id="voice-end" type="button">${t.voiceEnd}</button>
              </div>
            </section>
            <div class="welcome" id="welcome">
              <h1>${t.welcome}</h1>
              <p>${t.subtitle}</p>
              <div class="feature-grid">
                ${feature("chat","💬",t.chat,t.general)}
                ${feature("voice","◉",t.voice,t.liveMic)}
                ${feature("image","▧",t.image,t.generateImages)}
                ${feature("video","▶",t.video,t.generateVideos)}
                ${feature("analyze","⌕",t.analyze,t.analyzeFiles)}
                ${feature("writing","✎",t.writing,t.draftImprove)}
                ${feature("coding","‹›",t.coding,t.codeDebug)}
                ${feature("translate","文",t.translate,t.languagePair)}
                ${feature("math","∑",t.math,language === "ar" ? "شرح المسائل خطوة بخطوة" : "Step-by-step tutoring")}
                ${feature("audio","♫",t.audio,language === "ar" ? "تحويل الصوت إلى نص" : "Transcribe audio files")}
                ${feature("summarize","≡",t.summarize,language === "ar" ? "أبرز النقاط المهمة" : "Key points and takeaways")}
                ${feature("rewrite","↻",t.rewrite,language === "ar" ? "حافظ على المعنى" : "Keep the original meaning")}
                ${feature("proofread","✓",t.proofread,language === "ar" ? "قواعد وإملاء وعلامات" : "Grammar, spelling, punctuation")}
                ${feature("email","✉",t.email,language === "ar" ? "رسائل احترافية" : "Clear professional emails")}
                ${feature("creative","✧",t.creative,language === "ar" ? "قصص ونصوص أصلية" : "Original stories and copy")}
                ${feature("brainstorm","✳",t.brainstorm,language === "ar" ? "خيارات متنوعة وعملية" : "Practical varied ideas")}
                ${feature("code-review","⌘",t.codeReview,language === "ar" ? "ملاحظات قابلة للتنفيذ" : "Actionable code findings")}
                ${feature("debug","⚙",t.debug,language === "ar" ? "حلّل الخطأ وأصلحه" : "Find and fix issues")}
                ${feature("explain","◌",t.explain,language === "ar" ? "شرح حسب مستواك" : "Adapted to your experience")}
                ${feature("study","▤",t.study,language === "ar" ? "شرح ومثال وتدريب" : "Learn with examples")}
                ${feature("plan","☷",t.plan,language === "ar" ? "خطوات ومعايير إنجاز" : "Steps and completion checks")}
                ${feature("data","▥",t.data,language === "ar" ? "استنتاجات مع توضيح الافتراضات" : "Findings and assumptions")}
              </div>
            </div>
            <div class="composer-wrap">
              <div class="attachment-name" id="attachment-name"></div>
              <div class="composer">
                <button class="tool-button" id="attach-button" title="${t.attach}" aria-label="${t.attach}">＋</button>
                <textarea id="prompt" rows="1" placeholder="${t.placeholder}" aria-label="${t.placeholder}"></textarea>
                <button class="tool-button" id="voice-button" title="${t.voice}" aria-label="${t.voice}">◉</button>
                <button class="send-button" id="send-button" aria-label="${t.send}">➤</button>
              </div>
              <input type="file" id="file-input" class="hidden" accept="image/*,audio/*,video/mp4,video/webm,.pdf,.txt,.md,.csv,.json,.js,.ts,.html,.css,.xml,.yaml,.yml" />
            </div>
          </section>
        </div>
      </main>
    </div>
    <button class="sidebar-scrim hidden" id="sidebar-scrim" aria-label="${t.closeMenu}"></button>
    <div class="modal-backdrop hidden" id="auth-modal">
      <div class="modal">
        <h2 id="auth-title">${t.login}</h2>
        <div id="auth-fields">
          <input id="auth-name" autocomplete="name" placeholder="${t.name}" aria-label="${t.name}" />
          <input id="auth-email" type="email" autocomplete="email" placeholder="${t.email}" aria-label="${t.email}" />
          <input id="auth-password" type="password" autocomplete="current-password" placeholder="${t.password}" aria-label="${t.password}" />
          <div class="status" id="auth-status"></div>
          <div class="modal-actions">
            <button id="auth-login">${t.login}</button>
            <button class="primary" id="auth-register">${t.createAccount}</button>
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
              <strong>${t.quotas}</strong>
              <label>${t.freeDaily}<input id="free-daily" type="number" min="0" max="100000" required /></label>
              <label>${t.freeMonthly}<input id="free-monthly" type="number" min="0" max="100000" required /></label>
              <label>${t.guestDaily}<input id="guest-daily" type="number" min="0" max="100000" required /></label>
              <label>${t.guestMonthly}<input id="guest-monthly" type="number" min="0" max="100000" required /></label>
              <button class="primary">${t.saveQuotas}</button>
            </form>
            <h4>${t.users}</h4>
            <div class="admin-list" id="owner-users"></div>
            <h4>${t.audit}</h4>
            <div class="admin-list" id="owner-audit"></div>
            <h4>${t.errors}</h4>
            <div class="admin-list" id="owner-errors"></div>
          </section>
          <div class="status" id="account-status" role="status"></div>
          <div class="modal-actions">
            <button id="logout-button">${t.signOut}</button>
            <button id="account-close">×</button>
          </div>
        </div>
      </div>
    </div>
  `;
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
    if (voicePeer || voiceStarting) stopVoiceSession();
    language = language === "en" ? "ar" : "en";
    localStorage.setItem("kf-language", language);
    render();
  };
  document.querySelector("#menu-button").onclick = () => {
    document.querySelector("#sidebar").classList.toggle("open");
    document.querySelector("#sidebar-scrim").classList.toggle("hidden");
  };
  document.querySelector("#sidebar-scrim").onclick = () => {
    document.querySelector("#sidebar").classList.remove("open");
    document.querySelector("#sidebar-scrim").classList.add("hidden");
  };
  document.querySelector("#new-chat").onclick = () => {
    document.querySelector("#sidebar").classList.remove("open");
    document.querySelector("#sidebar-scrim").classList.add("hidden");
    currentConversation = null;
    document.querySelector("#messages").innerHTML = "";
    document.querySelector("#welcome").classList.remove("hidden");
  };
  document.querySelectorAll("[data-feature]").forEach((button) => button.onclick = () => {
    document.querySelector("#sidebar").classList.remove("open");
    document.querySelector("#sidebar-scrim").classList.add("hidden");
    selectFeature(button.dataset.feature);
  });
  document.querySelector("#send-button").onclick = sendMessage;
  document.querySelector("#prompt").onkeydown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); }
  };
  document.querySelector("#attach-button").onclick = () => document.querySelector("#file-input").click();
  document.querySelector("#file-input").onchange = (event) => {
    attachment = event.target.files[0] || null;
    document.querySelector("#attachment-name").textContent = attachment ? `📎 ${attachment.name}` : "";
  };
  document.querySelector("#voice-button").onclick = toggleVoice;
  document.querySelector("#voice-mute").onclick = toggleVoiceMute;
  document.querySelector("#voice-end").onclick = stopVoiceSession;
  document.querySelector("#login-button").onclick = openAuth;
  document.querySelector("#account-button").onclick = openAuth;
  document.querySelector("#auth-close").onclick = () => document.querySelector("#auth-modal").classList.add("hidden");
  document.querySelector("#auth-login").onclick = () => authenticate("login");
  document.querySelector("#auth-register").onclick = () => authenticate("register");
  document.querySelector("#auth-guest").onclick = continueAsGuest;
  document.querySelector("#account-close").onclick = () => document.querySelector("#auth-modal").classList.add("hidden");
  document.querySelector("#logout-button").onclick = logout;
  document.querySelector("#owner-refresh").onclick = refreshOwnerDashboard;
  document.querySelector("#quota-form").onsubmit = saveQuotas;
}

function selectFeature(feature) {
  mode = feature;
  document.querySelector("#welcome").classList.add("hidden");
  const prompts = language === "ar" ? {
    image:"اكتب وصف الصورة التي تريد إنشاءها.",
    video:"اكتب وصف الفيديو الذي تريد إنشاءه.",
    analyze:"أرفق صورة أو ملف PDF، ثم اكتب ما تريد تحليله.",
    writing:"اكتب النص أو صف المحتوى الذي تريد صياغته.",
    coding:"صف مهمة البرمجة أو أرفق الكود لمراجعته.",
    translate:"أدخل النص الذي تريد ترجمته.",
    math:"أرسل مسألة أو سؤالًا دراسيًا لحله خطوة بخطوة.",
    audio:"أرفق ملفًا صوتيًا لتحويله إلى نص.",
    summarize:"أرسل النص أو أرفق مستندًا لتلخيصه.",
    rewrite:"أرسل النص وحدد الأسلوب الذي تريده.",
    proofread:"أرسل النص لتدقيقه مع الحفاظ على أسلوبك.",
    email:"اذكر المستلم والغرض والنبرة المطلوبة لصياغة البريد.",
    creative:"صف القصة أو النص الإبداعي الذي تريد كتابته.",
    brainstorm:"صف الموضوع أو الهدف لتوليد أفكار متنوعة.",
    "code-review":"أرفق الكود أو الصقه هنا لطلب مراجعة عملية.",
    debug:"صف المشكلة وأرفق الكود أو رسالة الخطأ.",
    explain:"اذكر الموضوع ومستوى التفصيل الذي يناسبك.",
    study:"اذكر الدرس أو المهارة التي تريد تعلمها.",
    plan:"صف الهدف والقيود والموعد إن وجد.",
    data:"أرفق بيانات نصية أو اشرح البيانات التي تريد تحليلها.",
  } : {
    image:"Describe the image you want to generate.",
    video:"Describe the video you want to generate.",
    analyze:"Attach an image or PDF, then describe what you want analyzed.",
    writing:"Paste or describe what you want to write.",
    coding:"Describe the code task or paste code to review.",
    translate:"Enter the text to translate.",
    math:"Share a math problem or school question to work through step by step.",
    audio:"Attach an audio file to transcribe it to text.",
    summarize:"Paste text or attach a document to summarize.",
    rewrite:"Paste the text and describe the style you want.",
    proofread:"Paste your text for corrections that preserve your voice.",
    email:"Describe the recipient, purpose, and tone for the email.",
    creative:"Describe the story or creative copy you want to make.",
    brainstorm:"Describe a topic or goal to generate varied ideas.",
    "code-review":"Attach or paste code for an actionable review.",
    debug:"Describe the issue and attach code or an error message.",
    explain:"Name a topic and the level of detail you need.",
    study:"Name the lesson or skill you want to learn.",
    plan:"Describe your goal, constraints, and any deadline.",
    data:"Attach text-based data or describe the data you want analyzed.",
    chat:"Ask a question to begin your conversation.",
  };
  if (feature === "voice") toggleVoice();
  else if (prompts[feature]) addMessage("assistant",language === "ar" && feature === "chat" ? copy.ar.startChat : prompts[feature]);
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

function addSavedAssistantMessage(content) {
  if (typeof content !== "string") {
    return addMessage("assistant",String(content ?? ""));
  }

  const imageMatch = content.match(/^!\[Generated image\]\(([\s\S]+)\)$/);
  if (imageMatch) {
    const imageUrl = imageMatch[1].trim();
    const isDataImage = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(imageUrl);
    let isSecureUrl = false;
    try {
      const url = new URL(imageUrl);
      isSecureUrl = url.protocol === "https:" && !url.username && !url.password;
    } catch {
      isSecureUrl = false;
    }

    if (imageUrl.length <= 16 * 1024 * 1024 && (isDataImage || isSecureUrl)) {
      const bubble = addMessage("assistant","");
      const image = document.createElement("img");
      image.src = imageUrl;
      image.alt = language === "ar" ? "صورة تم إنشاؤها" : "Generated image";
      bubble.appendChild(image);
      appendDownloadAction(bubble,imageUrl,"kairoforge-image.png");
      return bubble;
    }
  }

  const videoMatch = content.match(/^Video generation job ([A-Za-z0-9_-]+) started\.$/);
  if (videoMatch) return monitorVideo(videoMatch[1]);

  const bubble = addMessage("assistant",content);
  appendTextActions(bubble,content);
  return bubble;
}

async function sendMessage() {
  if (messageSending) return;
  const input = document.querySelector("#prompt");
  const prompt = input.value.trim();
  if (!prompt && !attachment) return;
  if (mode === "audio" && !attachment) {
    addMessage("assistant",copy[language].attachAudio);
    return;
  }
  messageSending = true;
  const sendButton = document.querySelector("#send-button");
  sendButton.disabled = true;
  sendButton.setAttribute("aria-busy","true");
  if (!token) {
    const guest = await continueAsGuest(false);
    if (!guest) {
      messageSending = false;
      sendButton.disabled = false;
      sendButton.removeAttribute("aria-busy");
      return;
    }
  }
  addMessage("user", prompt || `Analyze ${attachment.name}`);
  input.value = "";
  const submittedAttachment = attachment;

  try {
    let response;
    if (submittedAttachment) {
      const form = new FormData();
      form.append("file", submittedAttachment);
      form.append("prompt", prompt || "Analyze this file in detail.");
      form.append("conversationId", currentConversation || "");
      const isAudio = submittedAttachment.type.startsWith("audio/") ||
        /\.(flac|m4a|mp3|mp4|mpeg|mpga|oga|ogg|wav|webm)$/i.test(submittedAttachment.name);
      response = await api(isAudio ? "/api/audio/transcribe" : "/api/analyze", {method:"POST", body:form});
    } else if (mode === "image") {
      response = await api("/api/image", {method:"POST", body:JSON.stringify({prompt})});
    } else if (mode === "video") {
      response = await api("/api/video", {method:"POST", body:JSON.stringify({prompt})});
    } else {
      response = await api("/api/chat", {method:"POST", body:JSON.stringify({
        prompt, mode, conversationId:currentConversation
      })});
    }
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || "Request failed");
    currentConversation = data.conversationId || currentConversation;
    if (submittedAttachment && attachment === submittedAttachment) {
      attachment = null;
      document.querySelector("#attachment-name").textContent = "";
    }
    if (data.imageUrl) {
      const bubble = addMessage("assistant",`${language === "ar" ? "الصورة التي تم إنشاؤها:" : "Generated image:"}<br><img src="${escapeHtml(data.imageUrl)}" alt="${language === "ar" ? "صورة تم إنشاؤها" : "Generated image"}">`,true);
      appendDownloadAction(bubble,data.imageUrl,"kairoforge-image.png");
    } else if (data.videoUrl) {
      const bubble = addMessage("assistant",`${language === "ar" ? "الفيديو الذي تم إنشاؤه:" : "Generated video:"}<br><video controls src="${escapeHtml(data.videoUrl)}"></video>`,true);
      appendDownloadAction(bubble,data.videoUrl,"kairoforge-video.mp4");
    } else {
      const text = data.text || data.message;
      appendTextActions(addMessage("assistant",text),text);
    }
    if (data.jobId) monitorVideo(data.jobId);
    refreshConversations();
    refreshUsage();
  } catch (error) {
    addMessage("assistant", `Error: ${error.message}`);
  } finally {
    messageSending = false;
    const activeSendButton = document.querySelector("#send-button");
    if (activeSendButton) {
      activeSendButton.disabled = false;
      activeSendButton.removeAttribute("aria-busy");
    }
  }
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
        const videoUrl = URL.createObjectURL(await contentResponse.blob());
        video.src = videoUrl;
        statusMessage.replaceChildren(video);
        const actions = document.createElement("div");
        actions.className = "result-actions";
        actions.appendChild(actionLink(copy[language].download,videoUrl,"kairoforge-video.mp4"));
        statusMessage.appendChild(actions);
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
  stopVoiceSession();
  token = "";
  account = null;
  currentConversation = null;
  localStorage.removeItem("kf-token");
  document.querySelector("#auth-modal").classList.add("hidden");
  render();
}

async function refreshAccount() {
  if (!token) return;
  try {
    const response = await api("/api/me");
    if (response.status === 401) {
      token = "";
      account = null;
      localStorage.removeItem("kf-token");
      render();
      return;
    }
    const data = await readJson(response);
    if (!response.ok) throw new Error(data.error || copy[language].accountLoadFailed);
    account = data;
    const summary = document.querySelector("#account-summary");
    if (summary) summary.textContent = `${account.name} · ${account.role === "guest" ? copy[language].guest : account.email}`;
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
  const t = copy[language];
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
      copy[language].dailyUsage(stats.users,stats.guests,stats.conversations,stats.dailyUses,stats.monthlyUses);
    const usersBox = document.querySelector("#owner-users");
    usersBox.replaceChildren();
    users.forEach((user) => {
      const row = appendAdminText(usersBox,`${user.name} · ${user.email} · ${t.roleNames[user.role] || user.role}`);
      addAdminButton(row,t.setRole,async () => {
        const role = window.prompt(t.rolePrompt,user.role);
        if (role === null) return;
        await ownerRequest(`/api/admin/users/${user.id}/role`,{role});
      });
      if (user.role !== "owner") {
        addAdminButton(row,t.delete,async () => {
          if (!window.confirm(t.deleteConfirm(user.email))) return;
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
      ? `${copy[language].owner} · Unlimited`
      : `${copy[language].free} · ${data.remainingToday} / ${data.limit} today · ${data.remainingThisMonth} / ${data.monthlyLimit} month`;
  } catch {
    usage.textContent = copy[language].apiUnavailable;
  }
}

async function refreshConversations() {
  const container = document.querySelector("#conversations");
  if (!container) return;
  container.innerHTML = "";
  if (!token) return;
  try {
    const response = await api("/api/conversations");
    const conversations = await readJson(response);
    if (!response.ok) throw new Error(conversations.error || "Could not load conversations");
    conversations.forEach((conversation) => {
      const button = document.createElement("button");
      button.className = "conversation";
      button.textContent = conversation.title;
      button.onclick = () => {
        document.querySelector("#sidebar").classList.remove("open");
        document.querySelector("#sidebar-scrim").classList.add("hidden");
        loadConversation(conversation.id);
      };
      container.appendChild(button);
    });
  } catch (error) {
    container.textContent = error.message || copy[language].apiUnavailable;
  }
}

async function loadConversation(id) {
  currentConversation = id;
  document.querySelector("#welcome").classList.add("hidden");
  document.querySelector("#messages").innerHTML = "";
  try {
    const response = await api(`/api/conversations/${id}`);
    const messages = await readJson(response);
    if (!response.ok) throw new Error(messages.error || "Could not load conversation");
    messages.forEach((message) => {
      if (message.role === "assistant") addSavedAssistantMessage(message.content);
      else addMessage(message.role,message.content);
    });
  } catch (error) {
    addMessage("assistant",error.message || copy[language].apiUnavailable);
  }
}

async function toggleVoice() {
  if (voicePeer || voiceStarting) {
    stopVoiceSession();
    return;
  }
  const generation = ++voiceGeneration;
  voiceStarting = true;
  if (!token) {
    const guest = await continueAsGuest(false);
    if (!guest || generation !== voiceGeneration) {
      if (generation === voiceGeneration) voiceStarting = false;
      return;
    }
  }
  const button = document.querySelector("#voice-button");
  setVoiceState("connecting");
  document.querySelector("#voice-session").classList.remove("hidden");
  document.querySelector("#welcome").classList.add("hidden");
  button.classList.add("recording");
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(copy[language].voiceUnavailable);
    const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    if (generation !== voiceGeneration) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    voiceStream = stream;
    const sessionResponse = await api("/api/voice/session", {method:"POST", body:"{}"});
    const session = await readJson(sessionResponse);
    if (!sessionResponse.ok) throw new Error(session.error || "Could not create voice session");
    if (generation !== voiceGeneration) return;

    voicePeer = new RTCPeerConnection();
    voicePeer.onconnectionstatechange = () => {
      if (voicePeer?.connectionState === "failed") {
        setVoiceState("error");
        stopVoiceSession();
        addMessage("assistant",`Voice error: ${copy[language].apiUnavailable}`);
      }
    };
    voiceStream.getTracks().forEach((track) => voicePeer.addTrack(track, voiceStream));
    voiceChannel = voicePeer.createDataChannel("oai-events");
    voiceChannel.onopen = () => setVoiceState("listening");
    voiceChannel.onmessage = (event) => {
      let payload;
      try { payload = JSON.parse(event.data); } catch { return; }
      if (payload.type === "input_audio_buffer.speech_started") setVoiceState("listening");
      else if (payload.type === "input_audio_buffer.speech_stopped" || payload.type === "response.created") setVoiceState("thinking");
      else if (payload.type === "response.audio.delta" || payload.type === "output_audio_buffer.started") setVoiceState("speaking");
      else if (payload.type === "response.audio.done" || payload.type === "output_audio_buffer.stopped" || payload.type === "response.done") {
        setVoiceState(voiceMuted ? "muted" : "listening");
      } else if (payload.type === "error") {
        setVoiceState("error");
        addMessage("assistant",`Voice error: ${payload.error?.message || copy[language].apiUnavailable}`);
        stopVoiceSession();
      }
    };
    voicePeer.ontrack = (event) => {
      let audio = document.querySelector("#realtime-audio");
      if (!audio) {
        audio = document.createElement("audio");
        audio.id = "realtime-audio";
        audio.autoplay = true;
        document.body.appendChild(audio);
      }
      audio.srcObject = event.streams[0];
      audio.play().catch(() => setVoiceState("speaking"));
    };
    startVoiceMeter();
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
    voiceStarting = false;
    setVoiceState("listening");
  } catch (error) {
    if (generation !== voiceGeneration) return;
    stopVoiceSession();
    addMessage("assistant", `Voice error: ${error.message}`);
  }
}

function setVoiceState(state) {
  const panel = document.querySelector("#voice-session");
  const orb = document.querySelector("#voice-orb");
  const status = document.querySelector("#voice-status");
  if (!panel || !orb || !status) return;
  const stateCopy = {
    connecting:copy[language].voiceConnecting,
    listening:copy[language].voiceListening,
    thinking:copy[language].voiceThinking,
    speaking:copy[language].voiceSpeaking,
    muted:copy[language].voiceMuted,
    error:copy[language].apiUnavailable,
  };
  orb.dataset.state = state;
  status.textContent = stateCopy[state] || stateCopy.connecting;
}

function startVoiceMeter() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass || !voiceStream) return;
  try {
    voiceAudioContext = new AudioContextClass();
    voiceAnalyser = voiceAudioContext.createAnalyser();
    voiceAnalyser.fftSize = 128;
    voiceAudioContext.createMediaStreamSource(voiceStream).connect(voiceAnalyser);
    const samples = new Uint8Array(voiceAnalyser.fftSize);
    const update = () => {
      if (!voiceAnalyser) return;
      voiceAnalyser.getByteTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += (sample - 128) ** 2;
      const level = Math.min(1,Math.sqrt(energy / samples.length) / 48);
      const panel = document.querySelector("#voice-session");
      panel?.style.setProperty("--voice-glow",`${Math.round(level * 40)}px`);
      panel?.style.setProperty("--voice-wave",String(1 + level * 4));
      panel?.style.setProperty("--voice-scale",String(1 + level * .07));
      voiceMeterFrame = requestAnimationFrame(update);
    };
    update();
  } catch {
    voiceAnalyser = null;
  }
}

function toggleVoiceMute() {
  if (!voiceStream) return;
  voiceMuted = !voiceMuted;
  voiceStream.getAudioTracks().forEach((track) => { track.enabled = !voiceMuted; });
  const button = document.querySelector("#voice-mute");
  if (button) button.textContent = voiceMuted ? copy[language].voiceResume : copy[language].voiceMute;
  if (voiceMuted) setVoiceState("muted");
  else setVoiceState("listening");
}

function stopVoiceSession() {
  voiceGeneration++;
  voiceStarting = false;
  voiceMuted = false;
  cancelAnimationFrame(voiceMeterFrame);
  voiceMeterFrame = 0;
  voiceAnalyser = null;
  if (voiceAudioContext && voiceAudioContext.state !== "closed") voiceAudioContext.close().catch(()=>{});
  voiceAudioContext = null;
  voiceChannel?.close();
  voiceChannel = null;
  voicePeer?.close();
  voicePeer = null;
  voiceStream?.getTracks().forEach((track) => track.stop());
  voiceStream = null;
  const audio = document.querySelector("#realtime-audio");
  if (audio) {
    audio.pause();
    audio.srcObject = null;
    audio.remove();
  }
  document.querySelector("#voice-button")?.classList.remove("recording");
  document.querySelector("#voice-session")?.classList.add("hidden");
}

render();
