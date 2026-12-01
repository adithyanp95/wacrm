# WASenda AI salesperson (`agent/`)

A separate always-on Node app that answers WhatsApp leads for the CRM.

```
WhatsApp ─► CRM webhook ─► CRM saves message (+ voice transcript)
                              │  message.received (signed)
                              ▼
                        agent/  ── waits for the lead to stop typing
                              │  reads conversation   GET  /api/v1/agent/conversations/:id
                              │  searches knowledge    GET  /api/v1/agent/knowledge?q=
                              │  thinks (OpenAI)
                              ▼
                        replies / hands off  POST /api/v1/agent/conversations/:id/{reply,handoff,typing}
```

The CRM enforces every rule (AI on/off, **Take over**, pause, reply limit, stale replies). The agent can only ask; the CRM decides.

## What a turn does

1. A `message.received` webhook arrives. The agent waits `DEBOUNCE_MS` (10 s) for more messages, but never longer than `MAX_WAIT_MS` (30 s).
2. It reads the conversation. If the CRM says it may not reply (AI off, assigned, paused, limit reached), it stops.
3. It shows "typing…", searches the Knowledge base, and asks the model for a JSON decision:
   - `reply`: 1–3 short WhatsApp messages, sent with natural typing pauses.
   - `handoff`: an optional holding message, then the thread is paused and assigned to your handoff agent with a note.
4. If the lead wrote again meanwhile, the reply is dropped and the newer message gets its own turn. If the model fails, the thread is handed off rather than left silent.

Logs contain ids and outcomes only, never message text.

## What it records in the CRM

The same model call that writes the reply also reports what it learned about the lead. After the reply is sent, that's saved (best-effort; a failed save never affects the reply):

| Where | What |
|---|---|
| Contact fields | Business type, Location, Ads before?, Main goal, Monthly ad budget, Interested plan, Main doubt, AI summary |
| Tags | One interest tag (**Hot** / **Warm** / **Cold**), swapped as interest changes; tag automations still fire |
| Pipeline | An **AI Sales** pipeline (New lead → Talking → Price shared → Proof shared → Ready to start) with one deal per lead, moved forward only |
| Outcome | **Lost** / **Not a fit** from the chat (deal closed as lost, note with the reason). **Silent** from a timer: no reply for `SILENT_AFTER_HOURS`, with a note on where they stopped. **Won** is set by the team (deal → Won) |
| Notes | Handoff summaries and outcomes |

Fields, tags and the pipeline are created on first use. The agent only touches contacts it talks to, and never removes the team's own tags, fields or notes. What's saved is read back on the next turn, so the agent doesn't ask the same thing twice.

## Set it up (Hostinger)

Do the steps in this order, so there's never a gap where nobody replies.

### 1. CRM settings (Settings → AI)

- **AI** on, **Auto-reply** on (the agent respects these switches).
- **Reply limit**: 20. **Handoff agent**: whoever should get handed-off leads.
- **System prompt**: your business persona and sales flow (see `META_ADS_SALES_PROMPT_PRESET` in `src/lib/ai/defaults.ts`).
- **Knowledge base**: your current prices and offers.

### 2. Two API keys (Settings → API keys)

- **Agent key**: only the `ai:agent` scope. This goes into the agent's `WACRM_API_KEY`.
- **Setup key**: only `webhooks:manage`, used once in step 4. Revoke it afterwards.

### 3. Deploy the agent on Hostinger

Add a new **Node.js app** from the same GitHub repo and the `deployment` branch:

| Setting | Value |
|---|---|
| Framework preset | **Express** (not Next.js) |
| Root directory | `agent` |
| Node version | 22 |
| Package manager | npm |
| Entry file | `server.js` (the default) |
| Domain | Hostinger's own `*.hostingersite.com` address, or e.g. `agent.yourdomain.com` |

The Express preset has no build command, and none is needed: `npm install` compiles the TypeScript through the `postinstall` script, and `server.js` starts the compiled app.

Environment variables (see `.env.example`): `WACRM_URL`, `WACRM_API_KEY`, `OPENAI_API_KEY`, and `WACRM_WEBHOOK_SECRET` (from step 4; redeploy after adding it).

Check `https://agent.yourdomain.com/health` returns `{"ok":true,…}`.

### 4. Point the CRM's webhook at the agent

```powershell
$headers = @{ Authorization = "Bearer <setup key>" }
$body = '{"url":"https://agent.yourdomain.com/webhooks/wacrm","events":["message.received"]}'
Invoke-RestMethod -Method Post -Uri "https://<your CRM>/api/v1/webhooks" -Headers $headers -ContentType "application/json" -Body $body
```

The response contains `secret` **once**. Put it in the agent's `WACRM_WEBHOOK_SECRET` and redeploy the agent.

### 5. Switch the CRM to external mode

On the **CRM** app in Hostinger, add `AI_AGENT_MODE=external` and redeploy. The built-in auto-reply now stands down and the agent answers. To roll back, remove the variable and redeploy.

### 6. Test

Send "META", then a voice note, from a phone that isn't assigned to anyone. You should see "typing…", then 1–3 short replies. Ask for a call: you should get a holding message, and the chat moves to your handoff agent with a note.

## Your dashboard (`/dashboard`)

The agent has a private page that shows it as a team of characters, each with a drawn head: the Listener, Patience, the Supervisor, Memory, the Librarian, the Salesperson (the only one that thinks), the Messenger, Handoff, the Secretary and the Watchman, plus the characters planned next. Click one to see what it does, whether it runs on an AI prompt or fixed code, its settings (✏️ change in the CRM, 🔒 locked) and its live numbers.

1. On the agent's Hostinger app, add `DASHBOARD_USER` and `DASHBOARD_PASSWORD` (12+ characters) and redeploy.
2. Open `https://agent.yourdomain.com/dashboard` and sign in when the browser asks.

Five wrong passwords lock that address out for 15 minutes. Leave either variable empty to switch the page off. Settings and 7/30-day numbers come from the CRM (`GET /api/v1/agent/overview`, so the CRM must be on a version that has it). "Since the agent started" numbers and the activity list are kept in memory and reset on every redeploy.

## Voice replies

When a lead's latest message is a voice note, the agent answers with one voice note instead of text. Text messages still get text, and handoff holding messages stay text.

- The Salesperson writes a spoken script next to its written reply: Malayalam script for Malayalam and Manglish leads (a voice reads Manglish in English letters badly), English for English leads, prices as words.
- ElevenLabs turns it into an OGG/Opus file and the CRM sends it as a WhatsApp voice message (`POST /api/v1/agent/conversations/:id/voice-reply`, same rules as `/reply`, one reply slot). The words are saved as the message text, so the team can read what it said.
- If anything fails (no script, ElevenLabs error, WhatsApp refuses), the written reply goes instead. The lead is never left without an answer.

Set it up:

1. Update the CRM first (it needs the `/voice-reply` route). Put your own phone numbers in the CRM's `TEST_PHONE_NUMBERS`.
2. In ElevenLabs, create an API key with text-to-speech access and pick a voice; copy its voice ID.
3. On the agent's Hostinger app add `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` and `VOICE_REPLIES=test`, then redeploy. The log line `agent listening` shows `"voice":"test"`.
4. Send a voice note from a test number and listen to the reply. When you're happy, set `VOICE_REPLIES=on` and redeploy.

Use `eleven_v3` or `eleven_v4` (`ELEVENLABS_MODEL`): the cheaper `eleven_multilingual_v2` and `eleven_flash_v2_5` don't speak Malayalam. The dashboard's **Voice** character shows the mode, voice and how many notes were sent or fell back to text.

## SEO Researcher

Helps the lead understand how their business looks on Google, inside the sales talk. It's not a free-audit offer. The Salesperson decides when a chat needs it:

- **Quick look** (a few seconds, 3 Serper credits): when the lead shares their Google Maps link or website while talking about Google or getting customers. It reads their Google profile (Places API) and does one real Google Maps search at their shop (Serper). Then the Salesperson replies with 1–2 real facts, such as "you show around 9th; the first 3 have more reviews".
- **Deep research** (1–2 minutes in the background, about 54 credits): for warm leads asking about the plan, why they're behind or who is ahead. It searches from 9 spots around the shop for two keywords and checks the website. When it finishes, the Salesperson follows up on its own, but only if it hasn't spoken since and the lead wrote in the last 23 hours.
- **Report** (English PDF + Malayalam voice note): only when it helps close, for example when the lead wants something to show a partner. It always goes to the team reviewer first. The reviewer replies `OK 1234` to send it to the lead (same rules as any AI reply: AI on, no takeover, reply limit) or `NO 1234` to discard it.

Facts are only used in chat when the business was matched by its exact Google id or map pin; otherwise the Salesperson first asks the lead to confirm it's their shop. Results are saved in the CRM (`seo_reports`), so a redeploy loses nothing.

Set it up:

1. CRM: run migration `060_seo_reports.sql`. Set `SEO_REVIEW_PHONE` to the reviewer's number, which must also be in `TEST_PHONE_NUMBERS`. The reviewer must have messaged the business number in the last 24 hours to receive reports.
2. Agent on Hostinger: `GOOGLE_PLACES_API_KEY`, `SERPER_API_KEY`, `SEO_RESEARCH=test`. Optional: `SEO_DAILY_CREDITS` (default 300), `SEO_GRID_KM`, `SEO_REPORT_BRAND`, `SEO_REPORT_CONTACT`. Voice notes for reports use the ElevenLabs settings above.
3. Chat from a test number about getting customers from Google and share a Maps link. When it works, set `SEO_RESEARCH=on`.

On the dashboard, the **SEO Researcher** character (under "Called by the Salesperson") shows today's Serper credits and the latest reports. Reports waiting for review have **Approve & send to lead** and **Discard** buttons, for when the reviewer couldn't get them on WhatsApp. Its **Research a link** box lets your team check any Maps link or website by hand: a quick look, or deep research with a downloadable PDF. These manual checks are sent to no one and kept only until the agent restarts.

To try the research by itself on your laptop: `npm run build && node scripts/research.mjs "<maps link>" --depth quick|deep`. Keys come from repo-root `.txt` files kept out of git.

## Working with the agent day to day

- **Replying by hand?** Click **Take over** first. Otherwise the agent may answer the lead's next message too.
- **Give a chat back to the AI:** **Resume AI**. This also resets that chat's reply count.
- **Why didn't it reply?** Check the agent's logs in Hostinger for `skip` lines with a `reason`.

## Known limits (next milestones)

- The CRM sends each webhook once. If the agent is down at that moment, that message isn't answered until the lead writes again. A catch-up sweep is planned.
- Pending turns live in memory, so a redeploy drops any turn that was waiting out its 10 s debounce.
- No automatic follow-ups yet (planned once there's real campaign data), or research.
- If WhatsApp refuses a voice note after it used a reply slot, the text fallback uses a second one.

## Develop

```powershell
npm run test:agent
```

Run that from the repository root. The agent borrows the main project's test runner, so the server install (`agent/package.json`) contains no test tools, only `typescript` and `@types/node` for the build.
