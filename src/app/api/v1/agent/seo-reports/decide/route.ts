// ============================================================
// POST /api/v1/agent/seo-reports/decide — the reviewer's "OK 1234" or
// "NO 1234" (scope: ai:agent).
//
// Body: { "conversation_id": "<the chat the command came in>", "code": "1234", "approve": true }
// The chat must be the reviewer's own (SEO_REVIEW_PHONE). OK sends the
// PDF + voice note to the lead under the usual AI reply rules; NO
// discards it. The CRM confirms to the reviewer on WhatsApp itself.
// 200 → { result: sent|discarded|not_found|refused, message }.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import { isUuid } from '@/lib/api/v1/pagination';
import { decideSeoReport } from '@/lib/ai/agent-seo';

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'ai:agent');
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') return fail('bad_request', 'Request body must be a JSON object', 400);
    if (typeof body.conversation_id !== 'string' || !isUuid(body.conversation_id)) {
      return fail('bad_request', "'conversation_id' must be a conversation id", 400);
    }
    if (typeof body.code !== 'string' || typeof body.approve !== 'boolean') {
      return fail('bad_request', "'code' (string) and 'approve' (boolean) are required", 400);
    }
    const result = await decideSeoReport(ctx.supabase, {
      accountId: ctx.accountId,
      userId: ctx.createdBy,
      fromConversationId: body.conversation_id,
      code: body.code,
      approve: body.approve,
    });
    return ok(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
