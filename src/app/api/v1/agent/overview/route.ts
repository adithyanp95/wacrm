// ============================================================
// GET /api/v1/agent/overview — the account's AI settings (never the
// keys) and counts of what the agent has done, for the agent's own
// password-protected dashboard (scope: ai:agent). The counts are
// best-effort: if they fail, `stats` is null.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok, toApiErrorResponse } from '@/lib/api/v1/respond';
import { isExternalAgentMode } from '@/lib/ai/auto-reply';
import { loadTeamSettings, loadTeamStats, type TeamOverview } from '@/lib/ai/agent-team-stats';

export async function GET(request: Request) {
  try {
    const ctx = await requireApiKey(request, 'ai:agent');
    const settings = await loadTeamSettings(ctx.supabase, ctx.accountId, isExternalAgentMode());
    const stats = await loadTeamStats(ctx.supabase, ctx.accountId).catch((err) => {
      console.error('[agent/overview] stats failed:', err);
      return null;
    });
    return ok({ settings, stats } satisfies TeamOverview);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
