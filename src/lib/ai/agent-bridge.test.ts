import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { AiConfig } from './types'

const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  engineSendText: vi.fn(),
  engineSendMedia: vi.fn(),
  handOff: vi.fn(),
  state: {
    conv: null as Record<string, unknown> | null,
    /** Newest first, as the DB returns them. */
    messages: [] as Record<string, unknown>[],
    claim: true as boolean,
    contact: { id: 'contact-1', name: 'Ada', company: null, phone: '919000000001' } as Record<string, unknown>,
    rpcCalls: [] as { name: string; args: unknown }[],
  },
}))

vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }))
vi.mock('./knowledge', () => ({ retrieveKnowledge: vi.fn() }))
vi.mock('./auto-reply', async () => ({
  handOff: h.handOff,
  isExternalAgentMode: () => process.env.AI_AGENT_MODE === 'external',
}))
vi.mock('@/lib/flows/meta-send', () => ({
  engineSendText: h.engineSendText,
  engineSendMedia: h.engineSendMedia,
  loadAccountMetaCredentials: vi.fn(),
}))
vi.mock('@/lib/whatsapp/meta-api', () => ({ sendTypingIndicator: vi.fn() }))

import {
  blockedReason,
  getAgentContext,
  parseReplyParts,
  messageText,
  messageType,
  sendAgentReply,
  agentHandoff,
  typingPauseMs,
  parseVoiceReplyBody,
  sendAgentVoiceReply,
  MAX_VOICE_BYTES,
  type VoiceStorage,
} from './agent-bridge'
import { ApiError } from '@/lib/api/v1/respond'

function fakeDb() {
  const chain = (result: () => unknown) => {
    const c: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order']) c[m] = () => c
    c.maybeSingle = () => Promise.resolve({ data: result(), error: null })
    c.limit = () => Promise.resolve({ data: result(), error: null })
    return c
  }
  return {
    from: (table: string) => {
      if (table === 'conversations') return chain(() => h.state.conv)
      if (table === 'messages') return chain(() => h.state.messages)
      if (table === 'contacts') return chain(() => h.state.contact)
      if (table === 'whatsapp_config') return chain(() => ({ user_id: 'owner-1' }))
      throw new Error(`unexpected table ${table}`)
    },
    rpc: (name: string, args: unknown) => {
      h.state.rpcCalls.push({ name, args })
      return Promise.resolve({ data: h.state.claim, error: null })
    },
  } as never
}

function aiConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    provider: 'openai',
    model: 'gpt-test',
    baseUrl: null,
    apiKey: 'sk-test',
    systemPrompt: 'You sell Meta Ads.',
    isActive: true,
    autoReplyEnabled: true,
    autoReplyMaxPerConversation: 20,
    handoffAgentId: 'agent-7',
    embeddingsApiKey: null,
    ...overrides,
  }
}

const BASE = {
  accountId: 'acct-1',
  userId: 'key-owner',
  conversationId: 'conv-1',
  parts: ['Hey!', 'What business do you run?'],
  sleep: async () => {},
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.AI_AGENT_MODE = 'external'
  h.state.conv = {
    id: 'conv-1',
    contact_id: 'contact-1',
    status: 'open',
    assigned_agent_id: null,
    ai_autoreply_disabled: false,
    ai_reply_count: 0,
  }
  h.state.messages = [
    { sender_type: 'customer', content_type: 'audio', content_text: 'ethra aanu?', message_id: 'wamid.2', created_at: '2026-11-25T10:01:00Z' },
    { sender_type: 'customer', content_type: 'image', content_text: null, message_id: 'wamid.1', created_at: '2026-11-25T10:00:00Z', media_type: 'image/jpeg' },
  ]
  h.state.claim = true
  h.state.contact = { id: 'contact-1', name: 'Ada', company: null, phone: '919000000001' }
  h.state.rpcCalls = []
  h.engineSendMedia.mockResolvedValue({ whatsapp_message_id: 'wamid.voice' })
  h.loadAiConfig.mockResolvedValue(aiConfig())
  h.engineSendText.mockImplementation(async ({ text }: { text: string }) => ({
    whatsapp_message_id: `wamid.out.${text.length}`,
  }))
})

afterEach(() => {
  delete process.env.AI_AGENT_MODE
  delete process.env.TEST_PHONE_NUMBERS
})

describe('blockedReason', () => {
  const conv = { assigned_agent_id: null, ai_autoreply_disabled: false, ai_reply_count: 0 }

  it('allows a reply when every switch is on', () => {
    expect(blockedReason(aiConfig(), conv)).toBeNull()
  })

  it('refuses when the CRM is not in external mode (no double replies)', () => {
    delete process.env.AI_AGENT_MODE
    expect(blockedReason(aiConfig(), conv)).toBe('external_mode_off')
  })

  it('reports each rule in priority order', () => {
    expect(blockedReason(null, conv)).toBe('ai_off')
    expect(blockedReason(aiConfig({ autoReplyEnabled: false }), conv)).toBe('auto_reply_off')
    expect(blockedReason(aiConfig(), { ...conv, assigned_agent_id: 'u1' })).toBe('assigned')
    expect(blockedReason(aiConfig(), { ...conv, ai_autoreply_disabled: true })).toBe('paused')
    expect(blockedReason(aiConfig(), { ...conv, ai_reply_count: 20 })).toBe('reply_limit')
  })
})

describe('parseReplyParts', () => {
  it('accepts 1–3 parts and trims them', () => {
    expect(parseReplyParts([' Hi ', 'Two'])).toEqual(['Hi', 'Two'])
    expect(parseReplyParts('Just one')).toEqual(['Just one'])
  })

  it('rejects empty, non-string, too many, or too long parts', () => {
    expect(() => parseReplyParts([])).toThrow(ApiError)
    expect(() => parseReplyParts(['ok', ' '])).toThrow(ApiError)
    expect(() => parseReplyParts(['ok', 3])).toThrow(ApiError)
    expect(() => parseReplyParts(['a', 'b', 'c', 'd'])).toThrow(ApiError)
    expect(() => parseReplyParts(['x'.repeat(1001)])).toThrow(ApiError)
    expect(() => parseReplyParts(null)).toThrow(ApiError)
  })
})

describe('typingPauseMs', () => {
  it('scales with length within 0.8–2.5 s', () => {
    expect(typingPauseMs('Hi')).toBe(800)
    expect(typingPauseMs('x'.repeat(40))).toBe(1400)
    expect(typingPauseMs('x'.repeat(500))).toBe(2500)
  })
})

describe('getAgentContext', () => {
  it('returns state, prompt, latest customer message and text messages oldest-first', async () => {
    const ctx = await getAgentContext(fakeDb(), 'acct-1', 'conv-1')
    expect(ctx.conversation.blocked_reason).toBeNull()
    expect(ctx.conversation.ai_reply_limit).toBe(20)
    expect(ctx.business_prompt).toBe('You sell Meta Ads.')
    expect(ctx.latest_customer_message_id).toBe('wamid.2')
    // A photo with no caption still shows up (as a marker), so the agent
    // knows the lead wrote and answers instead of going quiet.
    expect(ctx.messages).toEqual([
      expect.objectContaining({ role: 'user', content_type: 'image', content: '[photo]' }),
      expect.objectContaining({ role: 'user', content_type: 'audio', content: 'ethra aanu?' }),
    ])
  })

  it('tells stickers (WebP) apart from photos', () => {
    const sticker = { content_type: 'image', content_text: null, media_type: 'image/webp' }
    expect(messageType(sticker)).toBe('sticker')
    expect(messageText(sticker)).toBe('[sticker]')
    expect(messageType({ content_type: 'image', media_type: 'image/jpeg' })).toBe('image')
    expect(messageType({ content_type: 'video', media_type: 'video/mp4' })).toBe('video')
  })

  it('shows media as markers with their caption and keeps failed voice notes', () => {
    expect(messageText({ content_type: 'image', content_text: ' my profile ' })).toBe('[photo] my profile')
    expect(messageText({ content_type: 'document', content_text: 'menu.pdf' })).toBe('[file] menu.pdf')
    expect(messageText({ content_type: 'video', content_text: null })).toBe('[video]')
    expect(messageText({ content_type: 'audio', content_text: null })).toBe('(could not be transcribed)')
    expect(messageText({ content_type: 'text', content_text: '  ' })).toBeNull()
    expect(messageText({ content_type: 'template', content_text: 'Hi' })).toBeNull()
  })

  it("flags the owner's test numbers so new features can be trialled on them", async () => {
    expect((await getAgentContext(fakeDb(), 'acct-1', 'conv-1')).contact?.is_test).toBe(false)
    process.env.TEST_PHONE_NUMBERS = '+91 90000 00001, 918000000000'
    expect((await getAgentContext(fakeDb(), 'acct-1', 'conv-1')).contact?.is_test).toBe(true)
  })

  it('404s for a conversation outside the account', async () => {
    h.state.conv = null
    await expect(getAgentContext(fakeDb(), 'acct-1', 'conv-x')).rejects.toMatchObject({
      status: 404,
    })
  })
})

describe('sendAgentReply', () => {
  it('claims ONE slot and sends every part as an AI message', async () => {
    const res = await sendAgentReply(fakeDb(), { ...BASE, inReplyTo: 'wamid.2' })
    expect(h.state.rpcCalls).toEqual([
      { name: 'claim_ai_reply_slot', args: { conversation_id: 'conv-1', max_replies: 20 } },
    ])
    expect(h.engineSendText).toHaveBeenCalledTimes(2)
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Hey!', aiGenerated: true, contactId: 'contact-1', userId: 'key-owner' }),
    )
    expect(res.whatsapp_message_ids).toHaveLength(2)
  })

  it('refuses a stale reply when the customer wrote again', async () => {
    await expect(
      sendAgentReply(fakeDb(), { ...BASE, inReplyTo: 'wamid.1' }),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('stale') })
    expect(h.state.rpcCalls).toHaveLength(0)
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('refuses when a team member took over', async () => {
    h.state.conv = { ...h.state.conv, assigned_agent_id: 'u1' }
    await expect(sendAgentReply(fakeDb(), BASE)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('assigned'),
    })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('refuses when the atomic claim loses the last slot', async () => {
    h.state.claim = false
    await expect(sendAgentReply(fakeDb(), BASE)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('reply_limit'),
    })
    expect(h.engineSendText).not.toHaveBeenCalled()
  })

  it('falls back to the WhatsApp config owner when the key creator is gone', async () => {
    await sendAgentReply(fakeDb(), { ...BASE, userId: null, parts: ['Hi'] })
    expect(h.engineSendText).toHaveBeenCalledWith(expect.objectContaining({ userId: 'owner-1' }))
  })
})

describe('agentHandoff', () => {
  it("uses the agent's summary and the configured handoff agent", async () => {
    await agentHandoff(fakeDb(), {
      accountId: 'acct-1',
      conversationId: 'conv-1',
      summary: 'Boutique owner in Kochi, ready to start.',
    })
    expect(h.handOff).toHaveBeenCalledWith(
      expect.anything(),
      'agent-7',
      'conv-1',
      '🤖 Boutique owner in Kochi, ready to start.',
    )
  })

  it('writes a default summary when none is given', async () => {
    await agentHandoff(fakeDb(), { accountId: 'acct-1', conversationId: 'conv-1' })
    expect(h.handOff.mock.calls[0][3]).toContain('ethra aanu?')
  })
})

const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(60, 1)])

describe('parseVoiceReplyBody', () => {
  const body = (over: Record<string, unknown> = {}) => ({
    audio_base64: OGG.toString('base64'),
    mime_type: 'audio/ogg',
    transcript: '  നമസ്കാരം, ഞങ്ങൾ സഹായിക്കാം  ',
    in_reply_to: 'wamid.2',
    ...over,
  })

  it('decodes the note and trims the transcript', () => {
    const v = parseVoiceReplyBody(body())
    expect(v.audio.equals(OGG)).toBe(true)
    expect(v.transcript).toBe('നമസ്കാരം, ഞങ്ങൾ സഹായിക്കാം')
    expect(v.inReplyTo).toBe('wamid.2')
  })

  it('refuses non-OGG audio, a missing script, other MIME types and huge files', () => {
    const mp3 = Buffer.from('ID3 not ogg').toString('base64')
    expect(() => parseVoiceReplyBody(body({ audio_base64: mp3 }))).toThrow(/OGG/)
    expect(() => parseVoiceReplyBody(body({ transcript: ' ' }))).toThrow(/transcript/)
    expect(() => parseVoiceReplyBody(body({ transcript: 'x'.repeat(601) }))).toThrow(/transcript/)
    expect(() => parseVoiceReplyBody(body({ mime_type: 'audio/mpeg' }))).toThrow(/mime_type/)
    expect(() => parseVoiceReplyBody(body({ audio_base64: '' }))).toThrow(/audio_base64/)
    const big = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(MAX_VOICE_BYTES)]).toString('base64')
    expect(() => parseVoiceReplyBody(body({ audio_base64: big }))).toThrow(/at most/)
  })
})

describe('sendAgentVoiceReply', () => {
  function fakeStorage(uploadError: string | null = null) {
    const calls = { uploads: [] as { bucket: string; path: string; type: string }[], removed: [] as string[] }
    const storage: VoiceStorage = {
      from: (bucket) => ({
        upload: async (path, _body, opts) => {
          calls.uploads.push({ bucket, path, type: opts.contentType })
          return { error: uploadError ? { message: uploadError } : null }
        },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.test/${path}` } }),
        remove: async (paths) => {
          calls.removed.push(...paths)
          return { error: null }
        },
      }),
    }
    return { storage, calls }
  }
  const voice = { audio: OGG, transcript: 'Namaskaram', inReplyTo: 'wamid.2' }
  const args = (storage: VoiceStorage, over: Record<string, unknown> = {}) => ({
    accountId: 'acct-1',
    userId: 'key-owner',
    conversationId: 'conv-1',
    voice,
    storage,
    now: 1000,
    ...over,
  })

  it('stores the note, claims ONE slot and sends it as an AI voice message', async () => {
    const { storage, calls } = fakeStorage()
    const res = await sendAgentVoiceReply(fakeDb(), args(storage))
    expect(calls.uploads).toEqual([
      { bucket: 'chat-media', path: 'account-acct-1/ai-voice/1000-voice-reply.ogg', type: 'audio/ogg' },
    ])
    expect(h.state.rpcCalls).toHaveLength(1)
    expect(h.engineSendMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'audio',
        voice: true,
        link: 'https://cdn.test/account-acct-1/ai-voice/1000-voice-reply.ogg',
        contentText: 'Namaskaram',
        aiGenerated: true,
        contactId: 'contact-1',
        userId: 'key-owner',
      }),
    )
    expect(res).toEqual({ whatsapp_message_ids: ['wamid.voice'] })
    expect(calls.removed).toEqual([])
  })

  it('refuses a stale note before storing anything', async () => {
    const { storage, calls } = fakeStorage()
    await expect(
      sendAgentVoiceReply(fakeDb(), args(storage, { voice: { ...voice, inReplyTo: 'wamid.1' } })),
    ).rejects.toMatchObject({ status: 409, message: expect.stringContaining('stale') })
    expect(calls.uploads).toHaveLength(0)
    expect(h.state.rpcCalls).toHaveLength(0)
  })

  it('removes the stored note when the reply limit is hit', async () => {
    h.state.claim = false
    const { storage, calls } = fakeStorage()
    await expect(sendAgentVoiceReply(fakeDb(), args(storage))).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('reply_limit'),
    })
    expect(calls.removed).toHaveLength(1)
    expect(h.engineSendMedia).not.toHaveBeenCalled()
  })

  it('does not use a slot when storage fails', async () => {
    const { storage } = fakeStorage('bucket down')
    await expect(sendAgentVoiceReply(fakeDb(), args(storage))).rejects.toMatchObject({ status: 500 })
    expect(h.state.rpcCalls).toHaveLength(0)
  })

  it('reports a WhatsApp refusal as 502 and cleans up', async () => {
    h.engineSendMedia.mockRejectedValue(new Error('Meta 400'))
    const { storage, calls } = fakeStorage()
    await expect(sendAgentVoiceReply(fakeDb(), args(storage))).rejects.toMatchObject({ status: 502 })
    expect(calls.removed).toHaveLength(1)
  })
})
