import { describe, it, expect, vi } from 'vitest';
import { cleanVoiceScript, isOgg, languageOf, synthesize, wantsVoice } from './voice.js';
import { buildSystemPrompt, parseDecision, toChatTurns } from './brain.js';
import { runTurn, type TurnDeps } from './turn.js';
import { CrmError, type AgentContext, type Crm } from './crm.js';
import { loadConfig } from './config.js';
import { Activity } from './activity.js';

const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3, 4]);

function context(overrides: Partial<AgentContext> = {}): AgentContext {
  return {
    conversation: {
      id: 'c1',
      status: 'open',
      assigned_agent_id: null,
      ai_paused: false,
      ai_reply_count: 0,
      ai_reply_limit: 20,
      blocked_reason: null,
    },
    contact: { id: 'k1', name: 'Ada', company: null, is_test: true },
    business_prompt: 'We do Local SEO.',
    model: 'gpt-test',
    latest_customer_message_id: 'wamid.9',
    lead: null,
    messages: [
      { role: 'user', sent_by: 'customer', content_type: 'audio', content: 'SEO nu ethra aavum?', at: '' },
    ],
    ...overrides,
  };
}

function fakeCrm(ctx: AgentContext) {
  return {
    getContext: vi.fn().mockResolvedValue(ctx),
    reply: vi.fn().mockResolvedValue(undefined),
    voiceReply: vi.fn().mockResolvedValue(undefined),
    handoff: vi.fn().mockResolvedValue(undefined),
    typing: vi.fn().mockResolvedValue(undefined),
    knowledge: vi.fn().mockResolvedValue([]),
    updateLead: vi.fn().mockResolvedValue([]),
    silentSweep: vi.fn(),
    overview: vi.fn(),
  } satisfies Crm;
}

const REPLY =
  '{"action":"reply","messages":["SEO plan 3000 rupees aanu"],"voice_script":"നമസ്കാരം, SEO പ്ലാൻ മൂവായിരം രൂപയാണ്."}';

function deps(crm: Crm, output: string, speak = vi.fn(async () => OGG), mode: 'test' | 'on' = 'test') {
  const log = vi.fn();
  const think = vi.fn(async () => output);
  const d: TurnDeps = {
    crm,
    think,
    defaultModel: 'gpt-default',
    log,
    voice: { mode, maxChars: 400, speak },
  };
  return { d, log, think, speak };
}

describe('wantsVoice', () => {
  it('mirrors the lead: only when their latest message is a voice note', () => {
    expect(wantsVoice(context(), 'on')).toBe(true);
    const text = context({
      messages: [{ role: 'user', sent_by: 'customer', content_type: 'text', content: 'hi', at: '' }],
    });
    expect(wantsVoice(text, 'on')).toBe(false);
    expect(wantsVoice(context(), null)).toBe(false);
  });

  it('in test mode, speaks only to test numbers', () => {
    expect(wantsVoice(context(), 'test')).toBe(true);
    const real = context({ contact: { id: 'k2', name: null, company: null, is_test: false } });
    expect(wantsVoice(real, 'test')).toBe(false);
    expect(wantsVoice(real, 'on')).toBe(true);
    // An older CRM that doesn't send is_test is treated as a real lead.
    expect(wantsVoice(context({ contact: { id: 'k3', name: null, company: null } }), 'test')).toBe(false);
  });
});

describe('cleanVoiceScript', () => {
  it('drops links, emojis, markdown and long dashes', () => {
    expect(cleanVoiceScript('Hi 👋 **see** https://x.com/a — thanks', 400)).toBe('Hi see, thanks');
  });

  it('cuts long scripts at a sentence end', () => {
    const s = `${'a'.repeat(250)}. ${'b'.repeat(250)}.`;
    expect(cleanVoiceScript(s, 400)).toBe(`${'a'.repeat(250)}.`);
  });

  it('returns null when nothing speakable is left', () => {
    expect(cleanVoiceScript('🙂 https://x.com', 400)).toBeNull();
    expect(cleanVoiceScript(undefined, 400)).toBeNull();
  });
});

describe('voice helpers', () => {
  it('detects Malayalam script and OGG files', () => {
    expect(languageOf('നമസ്കാരം')).toBe('ml');
    expect(languageOf('Hello')).toBeNull();
    expect(isOgg(OGG)).toBe(true);
    expect(isOgg(new Uint8Array([0x49, 0x44, 0x33, 0, 0]))).toBe(false);
  });

  it('calls ElevenLabs with the voice, model, Opus format and Malayalam hint', async () => {
    const fetchImpl = vi.fn(async () => new Response(OGG, { status: 200 }));
    const audio = await synthesize({
      config: { apiKey: 'xi', voiceId: 'v 1', model: 'eleven_v3', outputFormat: 'opus_48000_32', timeoutMs: 1000 },
      text: 'നമസ്കാരം',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(isOgg(audio)).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.elevenlabs.io/v1/text-to-speech/v%201?output_format=opus_48000_32');
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('xi');
    expect(JSON.parse(init.body as string)).toEqual({
      text: 'നമസ്കാരം',
      model_id: 'eleven_v3',
      language_code: 'ml',
    });
  });

  it('refuses audio that is not OGG, and reports HTTP errors', async () => {
    const config = { apiKey: 'xi', voiceId: 'v', model: 'm', outputFormat: 'mp3_44100_128', timeoutMs: 1000 };
    const mp3 = vi.fn(async () => new Response(new Uint8Array([0x49, 0x44, 0x33, 0, 0]), { status: 200 }));
    await expect(synthesize({ config, text: 'hi', fetchImpl: mp3 as unknown as typeof fetch })).rejects.toThrow(
      /non-OGG/,
    );
    const bad = vi.fn(async () => new Response('quota', { status: 401 }));
    await expect(synthesize({ config, text: 'hi', fetchImpl: bad as unknown as typeof fetch })).rejects.toThrow(
      /HTTP 401/,
    );
  });
});

describe('brain with voice', () => {
  it('asks for a Malayalam-script spoken script only on voice turns', () => {
    const on = buildSystemPrompt({ businessPrompt: null, knowledge: [], contactName: null, voice: true, voiceMaxChars: 300 });
    expect(on).toContain('"voice_script"');
    expect(on).toContain('Malayalam SCRIPT');
    expect(on).toContain('at most 300 characters');
    const off = buildSystemPrompt({ businessPrompt: null, knowledge: [], contactName: null });
    expect(off).not.toContain('voice_script');
  });

  it('reads voice_script from the decision', () => {
    const d = parseDecision(REPLY);
    expect(d).toMatchObject({ action: 'reply', voiceScript: 'നമസ്കാരം, SEO പ്ലാൻ മൂവായിരം രൂപയാണ്.' });
    expect(parseDecision('{"action":"reply","messages":["Hi"]}')).not.toHaveProperty('voiceScript');
  });

  it('labels its own earlier voice notes', () => {
    const turns = toChatTurns([
      { role: 'assistant', sent_by: 'bot', content_type: 'audio', content: 'നമസ്കാരം', at: '' },
    ]);
    expect(turns[0].content).toBe('[your voice note] നമസ്കാരം');
  });
});

describe('runTurn with voice', () => {
  it('answers a voice note with a voice note (and no text)', async () => {
    const crm = fakeCrm(context());
    const { d, log, speak, think } = deps(crm, REPLY);
    expect(await runTurn(d, 'c1')).toBe('replied');
    expect(speak).toHaveBeenCalledWith('നമസ്കാരം, SEO പ്ലാൻ മൂവായിരം രൂപയാണ്.');
    expect(crm.voiceReply).toHaveBeenCalledWith('c1', {
      audio: OGG,
      transcript: 'നമസ്കാരം, SEO പ്ലാൻ മൂവായിരം രൂപയാണ്.',
      inReplyTo: 'wamid.9',
    });
    expect(crm.reply).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('replied', { conversationId: 'c1', parts: 1, voice: true });
    expect(think.mock.calls[0][0]).toContain('voice_script');
  });

  it('answers text with text, without asking for a voice script', async () => {
    const crm = fakeCrm(
      context({ messages: [{ role: 'user', sent_by: 'customer', content_type: 'text', content: 'hi', at: '' }] }),
    );
    const { d, speak, think } = deps(crm, REPLY);
    expect(await runTurn(d, 'c1')).toBe('replied');
    expect(speak).not.toHaveBeenCalled();
    expect(crm.reply).toHaveBeenCalledWith('c1', ['SEO plan 3000 rupees aanu'], 'wamid.9');
    expect(think.mock.calls[0][0]).not.toContain('voice_script');
  });

  it('falls back to text when the voice fails (never silence)', async () => {
    const crm = fakeCrm(context());
    const { d, log } = deps(crm, REPLY, vi.fn(async () => Promise.reject(new Error('ElevenLabs HTTP 401'))));
    expect(await runTurn(d, 'c1')).toBe('replied');
    expect(crm.reply).toHaveBeenCalledWith('c1', ['SEO plan 3000 rupees aanu'], 'wamid.9');
    expect(log).toHaveBeenCalledWith('voice failed — sent text', expect.objectContaining({ conversationId: 'c1' }));
  });

  it('falls back to text when the model wrote no voice script', async () => {
    const crm = fakeCrm(context());
    const { d, speak } = deps(crm, '{"action":"reply","messages":["Hi"]}');
    expect(await runTurn(d, 'c1')).toBe('replied');
    expect(speak).not.toHaveBeenCalled();
    expect(crm.reply).toHaveBeenCalledWith('c1', ['Hi'], 'wamid.9');
  });

  it('does not send text when the voice note was refused as stale', async () => {
    const crm = fakeCrm(context());
    crm.voiceReply.mockRejectedValue(new CrmError(409, 'conflict', 'stale: newer message'));
    const { d } = deps(crm, REPLY);
    expect(await runTurn(d, 'c1')).toBe('stale');
    expect(crm.reply).not.toHaveBeenCalled();
  });

  it('hands off when the voice note hits the reply limit', async () => {
    const crm = fakeCrm(context());
    crm.voiceReply.mockRejectedValue(new CrmError(409, 'conflict', 'reply_limit: limit reached'));
    const { d } = deps(crm, REPLY);
    expect(await runTurn(d, 'c1')).toBe('handed_off');
    expect(crm.handoff).toHaveBeenCalled();
    expect(crm.reply).not.toHaveBeenCalled();
  });

  it('keeps handoff holding messages as text', async () => {
    const crm = fakeCrm(context());
    const { d, speak } = deps(crm, '{"action":"handoff","summary":"Wants a call","messages":["Team will call you"]}');
    expect(await runTurn(d, 'c1')).toBe('handed_off');
    expect(speak).not.toHaveBeenCalled();
    expect(crm.reply).toHaveBeenCalledWith('c1', ['Team will call you'], 'wamid.9');
  });
});

describe('voice config', () => {
  const base = {
    WACRM_URL: 'https://crm.test',
    WACRM_API_KEY: 'k',
    WACRM_WEBHOOK_SECRET: 's',
    OPENAI_API_KEY: 'o',
  };

  it('is off by default and when the key or voice is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(loadConfig(base).voice).toBeNull();
    expect(loadConfig({ ...base, VOICE_REPLIES: 'test' }).voice).toBeNull();
    expect(loadConfig({ ...base, VOICE_REPLIES: 'loud', ELEVENLABS_API_KEY: 'x', ELEVENLABS_VOICE_ID: 'v' }).voice).toBeNull();
    warn.mockRestore();
  });

  it('reads the mode, voice and defaults', () => {
    const v = loadConfig({ ...base, VOICE_REPLIES: 'Test', ELEVENLABS_API_KEY: 'x', ELEVENLABS_VOICE_ID: 'v' }).voice;
    expect(v).toMatchObject({ mode: 'test', voiceId: 'v', model: 'eleven_v3', outputFormat: 'opus_48000_32', maxChars: 400 });
  });
});

describe('activity', () => {
  it('counts voice notes and fallbacks', () => {
    const a = new Activity();
    a.observe('replied', { conversationId: 'c-abcdef', parts: 1, voice: true });
    a.observe('voice failed — sent text', { conversationId: 'c-abcdef' });
    expect(a.count('voice_sent')).toBe(1);
    expect(a.count('replied')).toBe(1);
    expect(a.count('voice_failed')).toBe(1);
  });
});
