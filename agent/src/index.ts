import { loadConfig } from './config.js';
import { createCrmClient } from './crm.js';
import { ConversationScheduler } from './scheduler.js';
import { runTurn, openAiThinker } from './turn.js';
import { createAgentServer } from './server.js';
import { Activity } from './activity.js';
import { DashboardAuth } from './dashboard/auth.js';
import { renderDashboard } from './dashboard/page.js';
import { FormTokens } from './dashboard/csrf.js';
import type { SeoReportRow } from './crm.js';
import { elevenLabsSpeaker } from './voice.js';
import { callOpenAi } from './brain.js';
import { CrmResearchStore, SeoResearcher } from './seo/service.js';

/** What the dashboard shows as "since the agent started". */
const activity = new Activity();

/** Structured one-line logs. Ids and outcomes only — no message text.
 *  Each line also feeds the dashboard's activity list. */
function log(line: string, extra: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ at: new Date().toISOString(), msg: line, ...extra }));
  activity.observe(line, extra);
}

/** How long the dashboard waits for the CRM before showing without it. */
const OVERVIEW_TIMEOUT_MS = 8000;

const DEFAULT_MODEL = 'gpt-5.4-mini';

function main(): void {
  const config = loadConfig();
  const crm = createCrmClient(config.crmUrl, config.crmApiKey);
  const startedAt = new Date().toISOString();
  const voice = config.voice
    ? { mode: config.voice.mode, maxChars: config.voice.maxChars, speak: elevenLabsSpeaker(config.voice) }
    : null;
  // Chats whose deep research just finished → when, for the follow-up turn.
  const followUps = new Map<string, number>();
  let scheduler: ConversationScheduler;
  const seo = config.seo
    ? new SeoResearcher({
        ...config.seo,
        // Same model as the sales agent (OPENAI_MODEL wins, else CRM Settings → AI).
        llm: (model) => (system, user) =>
          callOpenAi({
            apiKey: config.openaiApiKey,
            model: config.openaiModel ?? model,
            system,
            turns: [{ role: 'user', content: user }],
            timeoutMs: config.llmTimeoutMs,
          }),
        pageSpeedKey: config.seo.placesKey,
        store: new CrmResearchStore(crm),
        reports: crm,
        speak: config.voice ? elevenLabsSpeaker(config.voice) : null,
        onDeepDone: (conversationId) => {
          followUps.set(conversationId, Date.now());
          scheduler.notify(conversationId);
        },
        log,
      })
    : null;
  let turns = 0;

  scheduler = new ConversationScheduler({
    debounceMs: config.debounceMs,
    maxWaitMs: config.maxWaitMs,
    runTurn: async (conversationId) => {
      turns++;
      activity.record('turn', conversationId.slice(-6));
      const followUpAfter = followUps.get(conversationId);
      followUps.delete(conversationId);
      await runTurn(
        {
          crm,
          think: openAiThinker(config.openaiApiKey, config.llmTimeoutMs, config.openaiModel),
          defaultModel: DEFAULT_MODEL,
          log,
          voice,
          seo,
        },
        conversationId,
        followUpAfter !== undefined ? { followUpAfter } : {},
      );
    },
    onError: (conversationId, err) => log('turn failed', { conversationId, error: String(err) }),
  });

  // Dashboard buttons: signed form tokens, and the last Approve/Discard result.
  const forms = new FormTokens();
  let lastDecision: string | null = null;
  let crmModel: string | null = null;
  const withTimeout = <T,>(p: Promise<T>): Promise<T | null> =>
    Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), OVERVIEW_TIMEOUT_MS).unref())]);

  const server = createAgentServer({
    webhookSecret: config.webhookSecret,
    onMessageReceived: (conversationId) => {
      activity.record('received', conversationId.slice(-6));
      scheduler.notify(conversationId);
    },
    health: () => ({ startedAt, turns, pending: scheduler.pending }),
    log,
    dashboard: config.dashboard
      ? {
          auth: new DashboardAuth(config.dashboard),
          forms,
          seo: seo
            ? {
                research: (link, depth) => {
                  // Same model as the sales chats: OPENAI_MODEL, else the CRM's
                  // (seen when the dashboard last loaded), else the default.
                  const res = seo.startManual(link, depth, config.openaiModel ?? crmModel ?? DEFAULT_MODEL);
                  return res.ok ? 'research_started' : res.error;
                },
                decide: async (reportId, approve) => {
                  try {
                    const res = await crm.decideSeoReportById(reportId, approve);
                    log('seo review decision', { result: res.result, from: 'dashboard' });
                    if (res.result === 'not_found') return 'not_found';
                    lastDecision = res.message;
                    return 'decided';
                  } catch (err) {
                    log('seo review decision failed', { error: String(err), from: 'dashboard' });
                    return 'decide_failed';
                  }
                },
                pdf: (id) => seo.manualPdf(id),
              }
            : undefined,
          render: async (nonce, notice) => {
            const [overview, reports] = await Promise.all([
              withTimeout(crm.overview())
                .then((o) => {
                  if (o?.settings.model) crmModel = o.settings.model;
                  return o;
                })
                .catch((err) => {
                  log('dashboard: CRM overview failed', { error: String(err) });
                  return null;
                }),
              seo
                ? withTimeout(crm.seoReports({ limit: 15 })).catch((err): SeoReportRow[] | null => {
                    log('dashboard: CRM reports failed', { error: String(err) });
                    return null;
                  })
                : Promise.resolve(null),
            ]);
            return renderDashboard(
              {
                config: {
                  debounceMs: config.debounceMs,
                  maxWaitMs: config.maxWaitMs,
                  silentAfterHours: config.silentAfterHours,
                  silentCheckMinutes: config.silentCheckMinutes,
                  modelOverride: config.openaiModel,
                  defaultModel: DEFAULT_MODEL,
                  voice: config.voice
                    ? { mode: config.voice.mode, voiceId: config.voice.voiceId, model: config.voice.model }
                    : null,
                },
                overview,
                activity,
                pending: scheduler.pending,
                seo:
                  seo && config.seo
                    ? {
                        mode: config.seo.mode,
                        dailyCredits: config.seo.dailyCredits,
                        creditsToday: seo.creditsToday(),
                        deepRunning: seo.deepRunning,
                        gridKm: config.seo.gridKm,
                        reports,
                        manual: seo.manualList(),
                        token: forms.issue(),
                        notice,
                        lastDecision,
                      }
                    : null,
              },
              nonce,
            );
          },
        }
      : undefined,
  });

  server.listen(config.port, () =>
    log('agent listening', {
      port: config.port,
      dashboard: config.dashboard ? 'on' : 'off',
      voice: config.voice?.mode ?? 'off',
      seo: config.seo?.mode ?? 'off',
    }),
  );

  // Outcome timer: tag AI leads that stopped replying as "Silent". Rule-
  // based on the CRM side (no AI call); first run a minute after start.
  const silentCheck = async () => {
    try {
      const res = await crm.silentSweep(config.silentAfterHours);
      if (res.marked > 0) log('silent check', res);
      activity.silentCheckDone(res);
    } catch (err) {
      log('silent check failed', { error: String(err) });
    }
  };
  const firstCheck = setTimeout(silentCheck, 60_000);
  const checkTimer = setInterval(silentCheck, config.silentCheckMinutes * 60_000);

  const shutdown = () => {
    log('shutting down');
    clearTimeout(firstCheck);
    clearInterval(checkTimer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

try {
  main();
} catch (err) {
  console.error(`[agent] failed to start: ${(err as Error).message}`);
  process.exit(1);
}
