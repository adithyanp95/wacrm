// ============================================================
// /api/v1/agent/seo-reports — the SEO Researcher's results (scope: ai:agent).
//
// GET  ?contact_id=…&status=…&limit=20 → { reports } newest first. With
//      contact_id, each report includes its full `data` and `report_text`.
// POST { contact_id, conversation_id, depth: quick|deep, link, brief, data,
//        report_text?, business_name?, match_sure, credits, cost_usd }
//      → 201 { id }
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, fail, toApiErrorResponse } from '@/lib/api/v1/respond';
import { createSeoReport, listSeoReports, parseSeoReportInput } from '@/lib/ai/agent-seo';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'ai:agent');
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get('limit') ?? 20);
    const reports = await listSeoReports(ctx.supabase, ctx.accountId, {
      contactId: url.searchParams.get('contact_id'),
      status: url.searchParams.get('status'),
      limit: Number.isFinite(limit) ? limit : 20,
    });
    return ok({ reports });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'ai:agent');
    const body = await request.json().catch(() => null);
    if (!body) return fail('bad_request', 'Request body must be a JSON object', 400);
    const result = await createSeoReport(ctx.supabase, ctx.accountId, parseSeoReportInput(body));
    return ok(result, 201);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
