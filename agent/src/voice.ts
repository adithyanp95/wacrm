// Voice replies: when a lead talks to us in a voice note, answer in one.
//
// The Salesperson writes a separate spoken script (Malayalam script for
// Malayalam/Manglish leads, since TTS reads romanised Manglish badly),
// ElevenLabs turns it into an OGG/Opus file, and the CRM sends it as a
// WhatsApp voice message. Anything that fails falls back to text.

import type { AgentContext } from './crm.js';
import type { VoiceConfig, VoiceMode } from './config.js';
import { humanizePunctuation } from './brain.js';

const ELEVENLABS_URL = 'https://api.elevenlabs.io/v1/text-to-speech';

/** Should this turn's reply be a voice note? Mirror the lead: only when
 *  their latest message is a voice note (with a transcript), and only
 *  for test numbers while `mode` is `test`. */
export function wantsVoice(ctx: AgentContext, mode: VoiceMode | null): boolean {
  if (!mode) return false;
  const last = ctx.messages[ctx.messages.length - 1];
  if (!last || last.role !== 'user' || last.content_type !== 'audio') return false;
  return mode === 'on' || ctx.contact?.is_test === true;
}

const MALAYALAM = /[ഀ-ൿ]/;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}‍️]/gu;

/**
 * Make the model's spoken script safe to read aloud: no links, emojis,
 * markdown or long dashes, one paragraph, at most `maxChars` (cut at
 * the last sentence end that fits). Null when nothing speakable is left.
 */
export function cleanVoiceScript(value: unknown, maxChars: number): string | null {
  if (typeof value !== 'string') return null;
  let text = humanizePunctuation(
    value
      .replace(URL_RE, '')
      .replace(EMOJI_RE, '')
      .replace(/[*_#`~>|[\]{}]/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  if (!/[\p{L}\p{N}]/u.test(text)) return null;
  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '), cut.lastIndexOf('। '));
    text = end > maxChars / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}.`;
  }
  return text;
}

/** ElevenLabs language hint: Malayalam when the script uses it. */
export function languageOf(script: string): 'ml' | null {
  return MALAYALAM.test(script) ? 'ml' : null;
}

/** True for an OGG file (what WhatsApp needs for a voice message). */
export function isOgg(audio: Uint8Array): boolean {
  return (
    audio.length > 4 && audio[0] === 0x4f && audio[1] === 0x67 && audio[2] === 0x67 && audio[3] === 0x53
  );
}

/** One ElevenLabs text-to-speech call; returns the OGG/Opus bytes. */
export async function synthesize(args: {
  config: Pick<VoiceConfig, 'apiKey' | 'voiceId' | 'model' | 'outputFormat' | 'timeoutMs'>;
  text: string;
  fetchImpl?: typeof fetch;
}): Promise<Buffer> {
  const { config, text } = args;
  const doFetch = args.fetchImpl ?? fetch;
  const language = languageOf(text);
  const url = `${ELEVENLABS_URL}/${encodeURIComponent(config.voiceId)}?output_format=${encodeURIComponent(config.outputFormat)}`;
  const res = await doFetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': config.apiKey,
      'Content-Type': 'application/json',
      Accept: 'audio/ogg',
    },
    body: JSON.stringify({
      text,
      model_id: config.model,
      ...(language ? { language_code: language } : {}),
    }),
    signal: AbortSignal.timeout(config.timeoutMs),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300);
    throw new Error(`ElevenLabs HTTP ${res.status}: ${detail}`);
  }
  const audio = Buffer.from(await res.arrayBuffer());
  if (!isOgg(audio)) {
    throw new Error(`ElevenLabs returned non-OGG audio for ${config.outputFormat}`);
  }
  return audio;
}

/** Production `speak` for the turn: ElevenLabs with the configured voice. */
export function elevenLabsSpeaker(config: VoiceConfig) {
  return (text: string) => synthesize({ config, text });
}
