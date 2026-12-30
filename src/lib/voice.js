// Two-way live audio with Gemini/OpenAI realtime: mic in, spoken replies out,
// interruption, reconnection, real RMS levels, voice options and spoken commands.
import { api, tr } from "./core.js";

export const DEFAULT_VOICE_OPTIONS = {voice:"female",dialect:"iraqi",speed:1,pitch:0};

// Keeps the same limits the server enforces on the session token.
export function normalizeOptions(options = {}) {
  const voice = ["female","female_soft","male","male_deep"].includes(options.voice) ? options.voice : "female";
  const dialect = ["iraqi","gulf","levantine","egyptian","msa"].includes(options.dialect) ? options.dialect : "iraqi";
  const speedValue = Number(options.speed);
  const speed = Number.isFinite(speedValue) ? Math.min(1.4,Math.max(0.7,Math.round(speedValue * 100) / 100)) : 1;
  const pitchValue = Number(options.pitch);
  const pitch = Number.isFinite(pitchValue) ? Math.min(8,Math.max(-8,Math.round(pitchValue))) : 0;
  return {voice,dialect,speed,pitch};
}

// Spoken Arabic commands that change the speaking style while a call is running.
export function parseVoiceCommand(text) {
  const clean = String(text || "")
    .replace(/[\u064B-\u0652\u0640]/g,"")
    .replace(/[إأآ]/g,"ا")
    .toLowerCase();
  const rules = [
    [/(اتكلمي|تكلمي|كلميني|احچي|احجي).*(اسرع)|اسرعي|اسرع شوي|speed up/, () => ({speed:0.2})],
    [/(اتكلمي|تكلمي|كلميني|احچي|احجي).*(ابطا|على مهلك)|ابطئي|ابطي|slow down|على مهلك/, () => ({speed:-0.2})],
    [/(صوت|خليه|خليها).*(بنت|انثى|بنوتة)|صوت بنت|female voice/, () => ({voice:"female"})],
    [/(صوت|خليه|خليها).*(رجل|ذكر)|صوت رجل|male voice/, () => ({voice:"male"})],
    [/خليها ناعم|صوت ناعم/, () => ({voice:"female_soft"})],
    [/(صوت|رجل).*(عميق|غليظ)/, () => ({voice:"male_deep"})],
    [/بالعراقي|لهجة عراقية|عراقي/, () => ({dialect:"iraqi"})],
    [/خليجي|بالخليجي/, () => ({dialect:"gulf"})],
    [/شامي|بالشامي/, () => ({dialect:"levantine"})],
    [/مصري|بالمصري/, () => ({dialect:"egyptian"})],
    [/فصحى|بالفصحى/, () => ({dialect:"msa"})],
    [/(نبرة|صوت).*(اعلى|عالي)|نبرتك اعلى/, () => ({pitch:3})],
    [/(نبرة|صوت).*(اوطى|اخفض|هادي|منخفض)|نبرتك اوطى/, () => ({pitch:-3})],
  ];
  for (const [pattern,build] of rules) {
    if (pattern.test(clean)) return build();
  }
  return null;
}

export function rmsLevel(pcm) {
  if (!pcm.length) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) { const v = pcm[i]; sum += v * v; }
  return Math.min(1,Math.sqrt(sum / pcm.length) / 6000);
}

export function createVoice({onState,onText,onError,onLevel,onCommand,options}) {
  let socket = null, stream = null, input = null, output = null, gain = null, node = null;
  let handle = "", retries = 0, ended = false, paused = false, muted = false, playAt = 0;
  let current = normalizeOptions({...DEFAULT_VOICE_OPTIONS,...options});
  let userTurn = "", appliedCommand = "";
  const sources = new Set();

  const flush = () => { sources.forEach((source) => source.stop()); sources.clear(); playAt = 0; };

  function play(base64) {
    const bytes = Uint8Array.from(atob(base64),(c) => c.charCodeAt(0));
    const pcm = new Int16Array(bytes.buffer,0,bytes.length >> 1);
    if (!pcm.length) return;
    onLevel?.(rmsLevel(pcm),"output");
    const buffer = output.createBuffer(1,pcm.length,24000);
    buffer.getChannelData(0).set(Float32Array.from(pcm,(v) => v / 32768));
    const source = output.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = current.speed;
    source.connect(gain);
    playAt = Math.max(playAt,output.currentTime + 0.02);
    source.start(playAt);
    playAt += buffer.duration / current.speed;
    sources.add(source);
    onState("speaking");
    source.onended = () => {
      sources.delete(source);
      if (!sources.size) {
        onLevel?.(0,"output");
        if (!ended && socket) onState(paused ? "paused" : "listening");
      }
    };
  }

  async function connect() {
    onState(retries ? "reconnecting" : "connecting");
    const session = await api("/api/voice/session",{method:"POST",body:{...current,...(handle ? {resume:handle} : {})}});
    if (ended) return;
    if (session.provider === "gemini") {
      const next = socket = new WebSocket(session.url);
      next.onopen = () => next.send(JSON.stringify({setup:session.setup}));
      next.onmessage = async ({data}) => {
        const message = JSON.parse(typeof data === "string" ? data : await data.text());
        if (next !== socket) return;
        if (message.setupComplete) { retries = 0; onState(paused ? "paused" : "listening"); }
        if (message.sessionResumptionUpdate?.newHandle) handle = message.sessionResumptionUpdate.newHandle;
        if (message.goAway) next.close();
        const content = message.serverContent;
        if (!content) return;
        if (content.interrupted) { flush(); onState(paused ? "paused" : "listening"); }
        if (content.inputTranscription?.text) {
          onText("user",content.inputTranscription.text);
          userTurn += content.inputTranscription.text;
          const patch = parseVoiceCommand(userTurn);
          const key = patch ? JSON.stringify(patch) : "";
          if (patch && key !== appliedCommand) {
            appliedCommand = key;
            applyOptions(patch);
            onCommand?.(describeCommand(patch));
          }
        }
        if (content.outputTranscription?.text) onText("assistant",content.outputTranscription.text);
        const parts = content.modelTurn?.parts || [];
        for (const part of parts) if (part.inlineData) play(part.inlineData.data);
        if (content.turnComplete) {
          userTurn = ""; appliedCommand = "";
          onText(null);
          if (!sources.size && !paused) onState("thinking");
        }
      };
      next.onclose = () => { if (next === socket && !ended) reconnect(); };
      return;
    }
    // OpenAI realtime over WebRTC is only offered when a browser supports it.
    throw new Error(tr("This browser supports Gemini Live voice only.","هذا المتصفح يدعم الصوت الحي عبر Gemini فقط."));
  }

  function reconnect() {
    socket = null;
    if (retries >= 3) return fail(new Error(tr("The voice connection was lost.","انقطع الاتصال الصوتي.")));
    onState("reconnecting");
    setTimeout(() => { if (!ended) connect().catch(fail); },800 * 2 ** retries++);
  }

  function fail(error) { stop(); onError(error); }

  // Changing voice, dialect, speed or pitch opens a new token with the new
  // instructions while keeping the conversation handle for context.
  function applyOptions(patch = {}) {
    const next = normalizeOptions({...current,...patch});
    const changed = Object.keys(next).some((key) => next[key] !== current[key]);
    current = next;
    if (!changed || ended) return current;
    if (socket || retries) {
      flush();
      const old = socket;
      socket = null;
      old?.close();
      onState("reconnecting");
      connect().catch(fail);
    }
    return current;
  }

  const describeCommand = (patch) => {
    if ("voice" in patch) return patch.voice.startsWith("male") ? tr("Voice changed to male","تم تغيير الصوت إلى رجل") : tr("Voice changed to female","تم تغيير الصوت إلى بنت");
    if ("dialect" in patch) return `${tr("Dialect changed","تم تغيير اللهجة")}: ${patch.dialect}`;
    if ("speed" in patch) return `${tr("Speed changed","تم تغيير السرعة")}: ${normalizeOptions({...current,...patch}).speed}×`;
    if ("pitch" in patch) return `${tr("Pitch changed","تم تغيير النبرة")}: ${normalizeOptions({...current,...patch}).pitch > 0 ? "+" : ""}${normalizeOptions({...current,...patch}).pitch}`;
    return tr("Settings updated","تم تحديث الإعدادات");
  };

  async function start() {
    try {
      ended = false;
      if (!navigator.mediaDevices?.getUserMedia) throw new Error(tr("This browser cannot use the microphone here.","لا يمكن لهذا المتصفح استخدام الميكروفون هنا."));
      // Created inside the tap, so mobile browsers allow playback.
      input = new AudioContext();
      output = new AudioContext();
      gain = output.createGain();
      gain.gain.value = muted ? 0 : 1;
      gain.connect(output.destination);
      // The microphone comes first, so a refusal does not use up quota.
      stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      await input.audioWorklet.addModule("/pcm/worklet.js");
      await Promise.all([input.resume(),output.resume()]);
      if (ended) return stop();
      node = new AudioWorkletNode(input,"pcm");
      node.port.onmessage = ({data}) => {
        const pcm = new Int16Array(data);
        if (!paused && !muted) onLevel?.(rmsLevel(pcm),"input");
        if (paused || socket?.readyState !== WebSocket.OPEN) return;
        let text = "";
        for (const byte of new Uint8Array(data)) text += String.fromCharCode(byte);
        socket.send(JSON.stringify({realtimeInput:{audio:{data:btoa(text),mimeType:"audio/pcm;rate=16000"}}}));
      };
      input.createMediaStreamSource(stream).connect(node);
      await connect();
    } catch (error) {
      if (!ended) fail(error);
    }
  }

  function stop() {
    ended = true;
    flush();
    onLevel?.(0,"input");
    onLevel?.(0,"output");
    stream?.getTracks().forEach((track) => track.stop());
    socket?.close();
    input?.close().catch(() => {});
    output?.close().catch(() => {});
    input = output = node = stream = socket = null;
    onState("idle");
  }

  return {
    start,stop,applyOptions,
    get options() { return {...current}; },
    reconnecting() { return Boolean(socket || retries); },
    reconnect() {
      if (ended) return;
      flush();
      const old = socket;
      socket = null;
      old?.close();
      onState("reconnecting");
      connect().catch(fail);
    },
    interrupt() { flush(); onState(paused ? "paused" : "listening"); },
    togglePause() {
      paused = !paused;
      if (paused) flush();
      onState(paused ? "paused" : "listening");
      return paused;
    },
    toggleMute() {
      muted = !muted;
      if (gain) gain.gain.value = muted ? 0 : 1;
      if (muted) onLevel?.(0,"input");
      return muted;
    },
  };
}
