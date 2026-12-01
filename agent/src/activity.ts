/**
 * What the agent has done since it started, kept in memory for the
 * dashboard: a count per kind of event and the most recent events.
 *
 * Built from the agent's own structured log lines (see `observe`), so
 * it holds exactly what the logs hold: ids and outcomes, never message
 * text. A restart or redeploy clears it.
 */

export type ActivityKind =
  | 'received'
  | 'bad_signature'
  | 'turn'
  | 'skipped'
  | 'replied'
  | 'voice_sent'
  | 'voice_failed'
  | 'stale'
  | 'handed_off'
  | 'brain_failed'
  | 'knowledge_failed'
  | 'lead_saved'
  | 'lead_failed'
  | 'silent_check'
  | 'silent_failed'
  | 'turn_failed'
  | 'seo_quick'
  | 'seo_deep'
  | 'seo_failed'
  | 'seo_review'
  | 'seo_decision';

export interface ActivityEvent {
  at: string;
  kind: ActivityKind;
  /** Last characters of the conversation id, enough to tell chats apart. */
  chat: string | null;
  /** Short plain-words detail, e.g. a skip reason. Never message text. */
  detail: string | null;
}

const RECENT_LIMIT = 200;

const SKIP_REASONS: Record<string, string> = {
  external_mode_off: 'CRM not in external agent mode',
  ai_off: 'AI switched off',
  auto_reply_off: 'Auto-reply switched off',
  assigned: 'A team member took over',
  paused: 'AI paused on this chat',
  reply_limit: 'Reply limit reached',
  'nothing new from the lead': 'Nothing new from the lead',
};

const shortChat = (id: unknown) => (typeof id === 'string' && id ? id.slice(-6) : null);

export class Activity {
  readonly startedAt = new Date().toISOString();
  private readonly counts = new Map<ActivityKind, number>();
  private readonly events: ActivityEvent[] = [];
  /** Skip reasons and their counts, for the Supervisor. */
  private readonly skipReasons = new Map<string, number>();
  lastSilentCheck: { at: string; checked: number; marked: number } | null = null;

  constructor(private readonly now: () => Date = () => new Date()) {}

  record(kind: ActivityKind, chat: string | null = null, detail: string | null = null): void {
    this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
    this.events.push({ at: this.now().toISOString(), kind, chat, detail });
    if (this.events.length > RECENT_LIMIT) this.events.shift();
  }

  count(kind: ActivityKind): number {
    return this.counts.get(kind) ?? 0;
  }

  /** Most recent first, optionally only some kinds. */
  recent(kinds?: ActivityKind[], limit = 8): ActivityEvent[] {
    const out: ActivityEvent[] = [];
    for (let i = this.events.length - 1; i >= 0 && out.length < limit; i--) {
      if (!kinds || kinds.includes(this.events[i].kind)) out.push(this.events[i]);
    }
    return out;
  }

  skipReasonCounts(): [string, number][] {
    return [...this.skipReasons.entries()].sort((a, b) => b[1] - a[1]);
  }

  /** Feed one structured log line (the same call as the console log). */
  observe(line: string, extra: Record<string, unknown> = {}): void {
    const chat = shortChat(extra.conversationId);
    switch (line) {
      case 'rejected webhook: bad signature':
        return this.record('bad_signature');
      case 'skip': {
        const reason = SKIP_REASONS[String(extra.reason)] ?? String(extra.reason ?? 'unknown');
        this.skipReasons.set(reason, (this.skipReasons.get(reason) ?? 0) + 1);
        return this.record('skipped', chat, reason);
      }
      case 'replied':
        if (extra.voice === true) {
          // One event (the reply), plus a count for the Voice.
          this.counts.set('voice_sent', this.count('voice_sent') + 1);
          return this.record('replied', chat, 'Voice note');
        }
        return this.record('replied', chat, typeof extra.parts === 'number' ? `${extra.parts} bubble(s)` : null);
      case 'voice failed — sent text':
        return this.record('voice_failed', chat, 'Voice note failed; sent text instead');
      case 'stale — newer message will be answered':
        return this.record('stale', chat, 'Lead wrote again; reply dropped');
      case 'handed off':
        return this.record('handed_off', chat, 'The Salesperson asked for a person');
      case 'reply limit — handed off':
        return this.record('handed_off', chat, 'Reply limit reached');
      case 'brain failed — handing off':
        this.record('brain_failed', chat, 'AI model error');
        return this.record('handed_off', chat, 'AI model error');
      case 'knowledge search failed':
        return this.record('knowledge_failed', chat, 'Knowledge search failed');
      case 'lead updated':
        return this.record(
          'lead_saved',
          chat,
          Array.isArray(extra.applied) && extra.applied.length > 0 ? extra.applied.join(', ') : null,
        );
      case 'lead update failed':
        return this.record('lead_failed', chat, 'Could not save lead details');
      case 'silent check':
        this.lastSilentCheck = {
          at: this.now().toISOString(),
          checked: Number(extra.checked) || 0,
          marked: Number(extra.marked) || 0,
        };
        return this.record('silent_check', null, `${this.lastSilentCheck.marked} marked Silent`);
      case 'silent check failed':
        return this.record('silent_failed', null, 'Silent check failed');
      case 'turn failed':
        return this.record('turn_failed', chat, 'Turn failed (see logs)');
      case 'seo quick look':
        return this.record('seo_quick', chat, extra.sure === false ? 'Match not sure' : null);
      case 'seo deep research':
        return this.record('seo_deep', chat, typeof extra.credits === 'number' ? `${extra.credits} credits` : null);
      case 'seo quick look failed':
      case 'seo deep research failed':
      case 'seo report review failed':
      case 'seo review decision failed':
      case 'seo save failed':
        return this.record('seo_failed', chat, line.replace(/^seo /, ''));
      case 'seo: daily credit cap reached':
        return this.record('seo_failed', chat, 'Daily credit cap reached');
      case 'seo report sent for review':
        return this.record('seo_review', chat, extra.toReviewer === false ? 'Waiting; reviewer not reachable on WhatsApp' : 'Sent to the reviewer');
      case 'seo review decision':
        return this.record('seo_decision', chat, typeof extra.result === 'string' ? extra.result : null);
    }
  }

  /** A quiet silent check (nothing marked) still counts as a check. */
  silentCheckDone(result: { checked: number; marked: number }): void {
    if (result.marked > 0) return; // logged and observed as 'silent check'
    this.lastSilentCheck = { at: this.now().toISOString(), ...result };
    this.counts.set('silent_check', this.count('silent_check') + 1);
  }
}
