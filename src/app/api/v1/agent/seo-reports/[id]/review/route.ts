// ============================================================
// POST /api/v1/agent/seo-reports/{id}/review — send a deep report to the
// team's reviewer (SEO_REVIEW_PHONE, which must be a TEST_PHONE_NUMBERS
// entry) with a 4-digit code (scope: ai:agent).
//
// Body: { "pdf_base64": "<PDF>", "audio_base64": "<OGG/Opus>"?, "voice_transcript": "…"? }
// 200 → { status: "in_review", review_code, sent_to_reviewer, error? }.
// sent_to_reviewer is false when WhatsApp couldn't reach the reviewer;
// the report still waits and can be approved from the dashboard.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import { isUuid } from '@/lib/api/v1/pagination';
import { parseReviewBody, reviewSeoReport } from '@/lib/ai/agent-seo';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireApiKey(request, 'ai:agent');
    const { id } = await params;
    if (!isUuid(id)) return fail('not_found', 'Report not found', 404);
    const body = await request.json().catch(() => null);
    const result = await reviewSeoReport(ctx.supabase, {
      accountId: ctx.accountId,
      userId: ctx.createdBy,
      reportId: id,
      files: parseReviewBody(body),
    });
    return ok(result);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
