// ============================================================
// POST /api/v1/agent/conversations/{id}/voice-reply — send the agent's
// reply as ONE WhatsApp voice note (scope: ai:agent).
//
// Body: { "audio_base64": "<OGG/Opus>", "mime_type": "audio/ogg",
//         "transcript": "what the note says", "in_reply_to": "wamid.…" }
// 201 → { whatsapp_message_ids }. 409 `conflict` on the same refusals as
// /reply (AI off / paused / assigned / reply limit / stale). 502 when
// WhatsApp won't take the note — the agent then sends text instead.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import { isUuid } from '@/lib/api/v1/pagination';
import { parseVoiceReplyBody, sendAgentVoiceReply } from '@/lib/ai/agent-bridge';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireApiKey(request, 'ai:agent');
    const { id } = await params;
    if (!isUuid(id)) return fail('not_found', 'Conversation not found', 404);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return fail('bad_request', 'Request body must be a JSON object', 400);
    }
    const voice = parseVoiceReplyBody(body);

    const result = await sendAgentVoiceReply(ctx.supabase, {
      accountId: ctx.accountId,
      userId: ctx.createdBy,
      conversationId: id,
      voice,
    });
    return ok(result, 201);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
