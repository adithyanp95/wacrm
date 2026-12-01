export interface AgentConfig {
  port: number;
  crmUrl: string;
  crmApiKey: string;
  webhookSecret: string;
  openaiApiKey: string;
  /** Overrides the model set in CRM → Settings → AI. */
  openaiModel: string | null;
  debounceMs: number;
  maxWaitMs: number;
  /** Per OpenAI request. */
  llmTimeoutMs: number;
  /** A lead counts as "Silent" after this long without replying to us. */
  silentAfterHours: number;
  /** How often to run the silent check. */
  silentCheckMinutes: number;
  /** Login for the /dashboard page. Null (either unset) turns it off. */
  dashboard: { user: string; password: string } | null;
  /** Voice replies (ElevenLabs). Null when off or not set up. */
  voice: VoiceConfig | null;
  /** The SEO Researcher. Null when off or not set up. */
  seo: SeoConfig | null;
}

/** `test`: only the CRM's TEST_PHONE_NUMBERS; `on`: every lead. */
export type SeoMode = 'test' | 'on';

export interface SeoConfig {
  mode: SeoMode;
  placesKey: string;
  serperKey: string;
  /** Most Serper credits per day (quick look = 3, deep research ≈ 54). */
  dailyCredits: number;
  /** Grid spacing around the business, in km. */
  gridKm: number;
  /** On the report PDF: "Prepared by <brand> - <contact>". */
  brand: string;
  contact: string | null;
}

/** `test`: only the CRM's TEST_PHONE_NUMBERS; `on`: every lead. */
export type VoiceMode = 'test' | 'on';

export interface VoiceConfig {
  mode: VoiceMode;
  apiKey: string;
  voiceId: string;
  /** Must speak Malayalam: eleven_v3 / eleven_v4 (not multilingual_v2 or flash). */
  model: string;
  /** ElevenLabs output format; must give OGG/Opus for a WhatsApp voice note. */
  outputFormat: string;
  /** Longest spoken script, in characters (~15–30 seconds). */
  maxChars: number;
  /** Per ElevenLabs request. */
  timeoutMs: number;
}

export const DEFAULT_VOICE_MODEL = 'eleven_v3';
export const DEFAULT_VOICE_FORMAT = 'opus_48000_32';

/** Shortest dashboard password accepted; shorter turns the page off. */
export const MIN_DASHBOARD_PASSWORD = 12;

const REQUIRED = ['WACRM_URL', 'WACRM_API_KEY', 'WACRM_WEBHOOK_SECRET', 'OPENAI_API_KEY'] as const;

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Read and validate configuration; throws naming every missing variable. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const missing = REQUIRED.filter((k) => !env[k]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  const crmUrl = env.WACRM_URL!.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(crmUrl)) {
    throw new Error('WACRM_URL must start with https:// (or http:// for local testing)');
  }
  return {
    port: int(env.PORT, 3001),
    crmUrl,
    crmApiKey: env.WACRM_API_KEY!.trim(),
    webhookSecret: env.WACRM_WEBHOOK_SECRET!.trim(),
    openaiApiKey: env.OPENAI_API_KEY!.trim(),
    openaiModel: env.OPENAI_MODEL?.trim() || null,
    debounceMs: int(env.DEBOUNCE_MS, 10_000),
    maxWaitMs: int(env.MAX_WAIT_MS, 30_000),
    llmTimeoutMs: int(env.LLM_TIMEOUT_MS, 45_000),
    silentAfterHours: int(env.SILENT_AFTER_HOURS, 72),
    silentCheckMinutes: int(env.SILENT_CHECK_MINUTES, 60),
    dashboard: dashboardLogin(env),
    voice: voiceConfig(env),
    seo: seoConfig(env),
  };
}

/** The dashboard login, or null when it is not (properly) set up. */
function dashboardLogin(env: NodeJS.ProcessEnv): AgentConfig['dashboard'] {
  const user = env.DASHBOARD_USER?.trim();
  const password = env.DASHBOARD_PASSWORD?.trim();
  if (!user || !password) return null;
  if (password.length < MIN_DASHBOARD_PASSWORD) {
    console.warn(
      `[agent] DASHBOARD_PASSWORD is shorter than ${MIN_DASHBOARD_PASSWORD} characters; the dashboard stays off.`,
    );
    return null;
  }
  return { user, password };
}

/** Voice replies, or null when VOICE_REPLIES is off or not set up. */
function voiceConfig(env: NodeJS.ProcessEnv): VoiceConfig | null {
  const mode = (env.VOICE_REPLIES?.trim().toLowerCase() || 'off') as string;
  if (mode === 'off') return null;
  if (mode !== 'test' && mode !== 'on') {
    console.warn(`[agent] VOICE_REPLIES must be off, test or on (got "${mode}"); voice replies stay off.`);
    return null;
  }
  const apiKey = env.ELEVENLABS_API_KEY?.trim();
  const voiceId = env.ELEVENLABS_VOICE_ID?.trim();
  if (!apiKey || !voiceId) {
    console.warn(
      '[agent] VOICE_REPLIES is on but ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID is missing; voice replies stay off.',
    );
    return null;
  }
  return {
    mode,
    apiKey,
    voiceId,
    model: env.ELEVENLABS_MODEL?.trim() || DEFAULT_VOICE_MODEL,
    outputFormat: env.ELEVENLABS_OUTPUT_FORMAT?.trim() || DEFAULT_VOICE_FORMAT,
    maxChars: Math.min(int(env.VOICE_MAX_CHARS, 400), 1000),
    timeoutMs: int(env.VOICE_TIMEOUT_MS, 30_000),
  };
}

/** The SEO Researcher, or null when SEO_RESEARCH is off or keys are missing. */
function seoConfig(env: NodeJS.ProcessEnv): SeoConfig | null {
  const mode = (env.SEO_RESEARCH?.trim().toLowerCase() || 'off') as string;
  if (mode === 'off') return null;
  if (mode !== 'test' && mode !== 'on') {
    console.warn(`[agent] SEO_RESEARCH must be off, test or on (got "${mode}"); SEO research stays off.`);
    return null;
  }
  const placesKey = env.GOOGLE_PLACES_API_KEY?.trim();
  const serperKey = env.SERPER_API_KEY?.trim();
  if (!placesKey || !serperKey) {
    console.warn('[agent] SEO_RESEARCH is on but GOOGLE_PLACES_API_KEY or SERPER_API_KEY is missing; SEO research stays off.');
    return null;
  }
  const km = Number(env.SEO_GRID_KM);
  return {
    mode,
    placesKey,
    serperKey,
    dailyCredits: int(env.SEO_DAILY_CREDITS, 300),
    gridKm: Number.isFinite(km) && km > 0 && km <= 10 ? km : 1.5,
    brand: env.SEO_REPORT_BRAND?.trim() || 'Cybersenda',
    contact: env.SEO_REPORT_CONTACT?.trim() || null,
  };
}
