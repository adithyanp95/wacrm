import { loadConfig } from './config.js';
import { createCrmClient } from './crm.js';
import { ConversationScheduler } from './scheduler.js';
import { runTurn, openAiThinker } from './turn.js';
import { createAgentServer } from './server.js';
import { Activity } from './activity.js';
import { DashboardAuth } from './dashboard/auth.js';
import { renderDashboard } from './dashboard/page.js';
import { elevenLabsSpeaker } from './voice.js';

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
  let turns = 0;

  const scheduler = new ConversationScheduler({
    debounceMs: config.debounceMs,
    maxWaitMs: config.maxWaitMs,
    runTurn: async (conversationId) => {
      turns++;
      activity.record('turn', conversationId.slice(-6));
      await runTurn(
        {
          crm,
          think: openAiThinker(config.openaiApiKey, config.llmTimeoutMs, config.openaiModel),
          defaultModel: DEFAULT_MODEL,
          log,
          voice,
        },
        conversationId,
      );
    },
    onError: (conversationId, err) => log('turn failed', { conversationId, error: String(err) }),
  });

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
          render: async (nonce) => {
            const overview = await Promise.race([
              crm.overview(),
              new Promise<null>((r) => setTimeout(() => r(null), OVERVIEW_TIMEOUT_MS).unref()),
            ]).catch((err) => {
              log('dashboard: CRM overview failed', { error: String(err) });
              return null;
            });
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
