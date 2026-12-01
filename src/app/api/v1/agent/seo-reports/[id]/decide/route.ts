// ============================================================
// POST /api/v1/agent/seo-reports/{id}/decide — Approve or Discard a report
// waiting for review, from the agent's password-protected dashboard
// (scope: ai:agent). For when the reviewer couldn't get it on WhatsApp.
//
// Body: { "approve": true | false }
// Approve sends the PDF + voice note to the lead under the usual AI reply
// rules (AI on, not paused, no human assigned, reply limit).
// 200 → { result: sent|discarded|not_found|refused, message }.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import { isUuid } from '@/lib/api/v1/pagination';
import { decideSeoReportById } from '@/lib/ai/agent-seo';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireApiKey(request, 'ai:agent');
    const { id } = await params;
    if (!isUuid(id)) return fail('not_found', 'Report not found', 404);
    const body = (await request.json().catch(() => null)) as { approve?: unknown } | null;
    if (!body || typeof body.approve !== 'boolean') {
      return fail('bad_request', "'approve' (boolean) is required", 400);
    }
    const result = await decideSeoReportById(ctx.supabase, {
      accountId: ctx.accountId,
      userId: ctx.createdBy,
      reportId: id,
      approve: body.approve,
    });
    return ok(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
