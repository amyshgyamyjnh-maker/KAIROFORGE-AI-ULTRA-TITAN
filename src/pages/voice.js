// The live voice call screen: Iraqi female by default, male option, dialect,
// speed and pitch controls, real RMS wave, call states and voice history.
import { tr, api, esc, toast, load, empty, date } from "../lib/core.js";
import { icon } from "../lib/icons.js";
import { createVoice, DEFAULT_VOICE_OPTIONS, normalizeOptions } from "../lib/voice.js";

let voice = null;
let raf = 0;

export function stopVoice() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  voice?.stop();
  voice = null;
}

const labels = () => ({
  idle:tr("Tap start and talk freely","اضغط ابدأ واحچي بحرية"),
  connecting:tr("Connecting…","جارٍ الاتصال…"),
  listening:tr("Listening to you…","يستمع إليك…"),
  thinking:tr("Thinking…","يفكر…"),
  speaking:tr("Speaking… interrupt me by talking","يتحدث… قاطعه بالكلام"),
  paused:tr("Paused","متوقف مؤقتاً"),
  reconnecting:tr("Reconnecting…","إعادة الاتصال…"),
  error:tr("Call error","خطأ في المكالمة"),
});

const savedOptions = () => normalizeOptions({
  ...DEFAULT_VOICE_OPTIONS,
  ...(() => { try { return JSON.parse(localStorage.getItem("kf-voice") || "{}"); } catch { return {}; } })(),
});

const VOICES = [
  ["female","بنت عراقية (افتراضي)","Iraqi female (default)"],
  ["female_soft","بنت بصوت ناعم","Soft female"],
  ["male","رجل عراقي","Iraqi male"],
  ["male_deep","رجل بصوت عميق","Deep male"],
];
const DIALECTS = [
  ["iraqi","عراقية","Iraqi"],
  ["gulf","خليجية","Gulf"],
  ["levantine","شامية","Levantine"],
  ["egyptian","مصرية","Egyptian"],
  ["msa","فصحى","Modern Standard"],
];

export function voicePage(view) {
  stopVoice();
  const states = labels();
  let options = savedOptions();
  let state = "idle", muted = false, paused = false, bars = 0;
  let level = 0, shown = 0;

  view.innerHTML = `
    <section class="voice-shell">
      <article class="card glass voice-main">
        <div class="voice-head">
          <span class="state-chip" id="state">IDLE</span>
          <span class="note" id="state-hint">${states.idle}</span>
        </div>
        <div class="voice-eq" id="eq" aria-hidden="true">${Array.from({length:24},() => "<i></i>").join("")}</div>
        <div class="voice-lines" aria-live="polite">
          <p class="you" id="said"></p>
          <p class="ai" id="heard"></p>
        </div>
        <div class="voice-controls">
          <button class="icon-button" id="mute" aria-label="${tr("Mute microphone","كتم الميكروفون")}" title="${tr("Mute microphone","كتم الميكروفون")}">${icon("mute")}</button>
          <button class="button primary voice-talk" id="talk">${icon("mic")}<span>${tr("Start call","ابدأ المكالمة")}</span></button>
          <button class="icon-button" id="reconnect" aria-label="${tr("Reconnect","إعادة الاتصال")}" title="${tr("Reconnect","إعادة الاتصال")}">${icon("refresh")}</button>
          <button class="icon-button danger" id="end" aria-label="${tr("End call","إنهاء المكالمة")}" title="${tr("End call","إنهاء المكالمة")}">${icon("close")}</button>
        </div>
        <small class="note">${tr("Try saying: speak faster · speak slower · female voice · male voice · Iraqi dialect · higher tone. Arabic is never translated.","جرّب تقول: تكلمي أسرع · تكلمي أبطأ · صوت بنت · صوت رجل · بالعراقي · نبرتك أعلى. العربية لا تُترجم أبداً.")}</small>
      </article>

      <form class="card glass voice-options" id="vopts">
        <h3>${icon("settings")}${tr("Voice & style","الصوت والأسلوب")}</h3>
        <div class="option-grid">
          <label class="select"><span>${tr("Voice","الصوت")}</span><select name="voice">
            ${VOICES.map(([id,ar,en]) => `<option value="${id}">${state.language === "ar" ? ar : en}</option>`).join("")}
          </select></label>
          <label class="select"><span>${tr("Dialect","اللهجة")}</span><select name="dialect">
            ${DIALECTS.map(([id,ar,en]) => `<option value="${id}">${state.language === "ar" ? ar : en}</option>`).join("")}
          </select></label>
          <label class="range"><span>${tr("Speed","السرعة")} <b id="speed-out">${options.speed}×</b></span>
            <input type="range" name="speed" min="0.7" max="1.4" step="0.05" value="${options.speed}" /></label>
          <label class="range"><span>${tr("Pitch","النبرة")} <b id="pitch-out">${options.pitch > 0 ? "+" : ""}${options.pitch}</b></span>
            <input type="range" name="pitch" min="-8" max="8" step="1" value="${options.pitch}" /></label>
        </div>
        <small class="note">${tr("Changes apply immediately during a call and are saved for the next one.","تُطبَّق التغييرات فوراً أثناء المكالمة وتُحفظ للمرة القادمة.")}</small>
      </form>

      <article class="card glass">
        <h3>${icon("history")}${tr("Call history","سجل المكالمات")}</h3>
        <div id="vhistory">${empty(tr("No calls yet.","لا توجد مكالمات بعد.",""))}</div>
      </article>
    </section>`;

  const $ = (selector) => view.querySelector(selector);
  const form = $("#vopts");
  form.elements.voice.value = options.voice;
  form.elements.dialect.value = options.dialect;

  const stateNames = ["idle","connecting","listening","thinking","speaking","paused","reconnecting","error"];
  const chip = $("#state"), hint = $("#state-hint"), talk = $("#talk"), eq = $("#eq");
  const barEls = [...eq.children];
  const pushLevel = (value, source) => {
    // Output chunks come in fast; keep the louder reading and let the loop decay it.
    if (source === "output") level = Math.max(level,value);
    else level = value;
  };
  const paint = () => {
    const target = state === "paused" || state === "idle" || state === "error" ? 0 : level;
    shown += (target - shown) * 0.28;
    level *= 0.86;
    const t = performance.now() / 320;
    barEls.forEach((bar,index) => {
      const wave = 0.35 + 0.65 * Math.abs(Math.sin(t + index * 0.55));
      const height = shown > 0.02 ? 0.1 + shown * wave : 0.06;
      bar.style.transform = `scaleY(${height.toFixed(3)})`;
      bar.style.opacity = shown > 0.02 ? String(0.45 + shown * 0.55) : "0.25";
    });
    raf = requestAnimationFrame(paint);
  };
  raf = requestAnimationFrame(paint);

  const setState = (next) => {
    state = next;
    chip.textContent = next.toUpperCase();
    chip.dataset.state = next;
    hint.textContent = states[next] || "";
    talk.querySelector("span").textContent = next === "idle" || next === "error" ? tr("Start call","ابدأ المكالمة") : paused ? tr("Resume","متابعة") : tr("Pause","إيقاف مؤقت");
    talk.classList.toggle("active", next !== "idle" && next !== "error");
    if (next === "idle" || next === "error") { paused = false; level = 0; }
  };

  const saveOptions = () => localStorage.setItem("kf-voice",JSON.stringify(options));
  const syncForm = () => {
    form.elements.voice.value = options.voice;
    form.elements.dialect.value = options.dialect;
    form.elements.speed.value = options.speed;
    form.elements.pitch.value = options.pitch;
    $("#speed-out").textContent = `${options.speed}×`;
    $("#pitch-out").textContent = `${options.pitch > 0 ? "+" : ""}${options.pitch}`;
  };

  const history = () => load($("#vhistory"),() => api("/api/voice/history"),(items) => {
    $("#vhistory").innerHTML = items.length
      ? `<ul class="rows">${items.map((item) => `<li><div><b>${esc(item.voice)} · ${esc(item.dialect)}</b><small>${item.speed}× · ${tr("pitch","نبرة")} ${item.pitch > 0 ? "+" : ""}${item.pitch} · ${date(item.created_at)}</small></div><span class="pill">${esc(item.provider)}</span></li>`).join("")}</ul>`
      : empty(tr("No calls yet.","لا توجد مكالمات بعد."));
  });

  const clean = () => { voice = null; paused = false; $("#said").textContent = ""; $("#heard").textContent = ""; };

  talk.onclick = async () => {
    if (voice && state !== "idle" && state !== "error") {
      paused = voice.togglePause();
      return;
    }
    clean();
    const latest = {user:"", assistant:""};
    voice = createVoice({
      options,
      onState: setState,
      onLevel: pushLevel,
      onText: (role,text) => {
        if (role === null) return;
        if (role === "user") latest.user += text; else latest.assistant += text;
        $("#said").textContent = latest.user;
        $("#heard").textContent = latest.assistant;
      },
      onCommand: (message) => {
        toast(message);
        options = voice.options;
        saveOptions();
        syncForm();
      },
      onError: (error) => {
        setState("error");
        toast(error.message);
        clean();
      },
    });
    await voice.start();
  };

  $("#mute").onclick = () => {
    if (!voice) return;
    muted = voice.toggleMute();
    $("#mute").classList.toggle("on",muted);
    $("#mute").setAttribute("aria-pressed",String(muted));
  };
  $("#reconnect").onclick = () => {
    if (!voice || state === "idle" || state === "error") return toast(tr("Start a call first.","ابدأ مكالمة أولاً."));
    voice.reconnect();
  };
  $("#end").onclick = () => {
    const wasActive = Boolean(voice);
    stopVoice();
    setState("idle");
    clean();
    if (wasActive) history();
  };
  view.querySelector("#vhistory").addEventListener("click",() => {});

  form.oninput = () => {
    options = normalizeOptions(Object.fromEntries(new FormData(form)));
    $("#speed-out").textContent = `${options.speed}×`;
    $("#pitch-out").textContent = `${options.pitch > 0 ? "+" : ""}${options.pitch}`;
    saveOptions();
    if (voice) voice.applyOptions(options);
  };
  form.onsubmit = (event) => event.preventDefault();

  history();
  setState("idle");
  return () => stopVoice();
}
