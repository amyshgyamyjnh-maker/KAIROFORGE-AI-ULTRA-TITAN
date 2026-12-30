// Gemini Live sessions: the browser gets a one-use token whose model, voice and
// instructions are locked here. Defaults to a young Iraqi female voice and never
// translates Arabic speech into another language.
import { providerFetch, upstreamError, ProviderError } from "./providers.js";

const env = process.env;
export const liveModel = () => env.GEMINI_LIVE_MODEL || "gemini-3.8-live";

// Prebuilt Live voices (Gemini) and realtime voices (OpenAI) for each profile.
export const VOICE_PROFILES = {
  female:{gemini:"Aoede",openai:"marin"},
  female_soft:{gemini:"Kore",openai:"shimmer"},
  male:{gemini:"Puck",openai:"ash"},
  male_deep:{gemini:"Charon",openai:"onyx"},
};

export const DIALECTS = {
  iraqi:"Iraqi Arabic (Iraqi dialect)",
  gulf:"Gulf Arabic",
  levantine:"Levantine Arabic",
  egyptian:"Egyptian Arabic",
  msa:"Modern Standard Arabic",
};

export const DEFAULT_VOICE = "female";
export const DEFAULT_DIALECT = "iraqi";

// Accepts user input from the request body and clamps every field to a safe value.
export function normalizeVoiceOptions(body = {}) {
  const voice = typeof body.voice === "string" && VOICE_PROFILES[body.voice] ? body.voice : DEFAULT_VOICE;
  const dialect = typeof body.dialect === "string" && DIALECTS[body.dialect] ? body.dialect : DEFAULT_DIALECT;
  const speedValue = Number(body.speed);
  const speed = Number.isFinite(speedValue)
    ? Math.min(1.4,Math.max(0.7,Math.round(speedValue * 100) / 100))
    : 1;
  const pitchValue = Number(body.pitch);
  const pitch = Number.isFinite(pitchValue)
    ? Math.min(8,Math.max(-8,Math.round(pitchValue)))
    : 0;
  return {voice,dialect,speed,pitch,gender:voice.startsWith("male") ? "male" : "female"};
}

export function voiceInstructions(options) {
  const {voice,dialect,speed,pitch,gender} = normalizeVoiceOptions(options);
  const who = gender === "male"
    ? "Use a natural Iraqi male voice."
    : "Use a natural young Iraqi female voice.";
  const tempo = speed >= 1.15 ? "Speak noticeably faster than average."
    : speed <= 0.88 ? "Speak slowly and calmly."
    : "Speak at a natural pace.";
  const tone = pitch <= -3 ? "Use a deeper, lower tone."
    : pitch >= 3 ? "Use a brighter, higher tone."
    : "Use a natural tone.";
  return [
    "You are KAIROFORGE AI ULTRA (TITAN INFINITY), a real-time Arabic voice assistant.",
    who,
    `Speak in ${DIALECTS[dialect]}.`,
    "Always answer in Arabic. Never translate the user's words into another language and never switch to English unless the user explicitly asks you to.",
    tempo,
    tone,
    "Keep replies short, warm and conversational. Stop speaking immediately when interrupted.",
  ].join(" ");
}

export async function geminiLiveSession(resumeHandle, options = {}) {
  const voiceOptions = normalizeVoiceOptions(options);
  const profile = VOICE_PROFILES[voiceOptions.voice];
  const setup = {
    model:`models/${liveModel()}`,
    generationConfig:{
      responseModalities:["AUDIO"],
      speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName:profile.gemini}}},
    },
    systemInstruction:{parts:[{text:voiceInstructions(voiceOptions)}]},
    inputAudioTranscription:{},
    outputAudioTranscription:{},
    sessionResumption:resumeHandle ? {handle:resumeHandle} : {},
  };
  const response = await providerFetch("Google Gemini","https://generativelanguage.googleapis.com/v1alpha/auth_tokens",{
    method:"POST",
    headers:{"x-goog-api-key":env.GEMINI_API_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({uses:1,bidiGenerateContentSetup:setup}),
  },30_000);
  if (!response.ok) throw upstreamError("Google Gemini",response.status);
  const data = await response.json();
  if (!data.name) throw new ProviderError("Google Gemini returned no voice token.");
  return {
    provider:"gemini",
    url:`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(data.name)}`,
    setup,
    voice:voiceOptions,
  };
}
