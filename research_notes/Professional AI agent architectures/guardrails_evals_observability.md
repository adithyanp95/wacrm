# The Reliability Layer Around a Production AI Agent: Guardrails, Human-in-the-Loop, Evaluation, Observability (2025-2026)

Context for the report writer: the end reader is a non-developer owner of a WhatsApp sales agent. Their CRM already enforces, in server code: AI on/off, reply limits, human takeover, and stale-reply checks. What is missing is a stored record of the agent's decisions (no traces). Plain-language framing and small-business implications are given under "Inferences" in each section.

Research note: several fetches failed (connection refused) for langfuse.com docs pages, the OpenTelemetry GenAI repo, OpenAI's evaluation-best-practices page, and OpenAI's "A practical guide to building agents" PDF (it downloaded but could not be text-extracted). Where those topics appear below, they rest on search-result summaries and are marked as such.

## Guardrails: what exists, where they sit, and which rules belong in code vs. the prompt

### Takeaway
Professionals put guardrails at several fixed points around the model: checking the incoming message, checking each tool call before and after it runs, and checking the final reply before it is sent. The rules that matter most (permissions, limits, policy) are enforced in code outside the model, because benchmarks show models break written policy often and unpredictably.

### Cited Findings
- **OpenAI Agents SDK, three guardrail types.** (1) *Input guardrails* run on the user input, and only when the agent is the first agent in the chain. (2) *Output guardrails* run on the final output, and only when the agent is the last agent. (3) *Tool guardrails* attach to individual function tools and run on every call of that tool: input tool guardrails run before execution and can skip the call or replace its output, and output tool guardrails run after execution — [OpenAI Agents SDK: Guardrails](https://openai.github.io/openai-agents-python/guardrails/)
- **"Tripwire" mechanism.** A guardrail returns a verdict. If `tripwire_triggered` is true, the SDK raises an exception and the run stops. A tripped output guardrail rejects the candidate final output, so it is never sent, while completed tool calls are still recorded — [OpenAI Agents SDK: Guardrails](https://openai.github.io/openai-agents-python/guardrails/)
- **Speed vs. safety trade-off.** By default an input guardrail runs in parallel with the agent, which is fast. If it trips, though, "the agent may already have consumed tokens and run tools before cancellation." Blocking mode (`run_in_parallel=False`) makes the guardrail finish before the agent starts, "which avoids token cost and tool side effects" — [OpenAI Agents SDK: Guardrails](https://openai.github.io/openai-agents-python/guardrails/)
- **Guardrail coverage gaps the SDK documents.** Agent-level guardrails don't cover intermediate agents in a handoff chain, so the docs recommend tool guardrails for checks around every tool call. Hosted tools such as web search and file search don't go through the guardrail pipeline. Approval-gated tools are re-checked after approval — [OpenAI Agents SDK: Guardrails](https://openai.github.io/openai-agents-python/guardrails/)
- **NVIDIA NeMo Guardrails, five rail types by position in the flow.** *Input rails* run before the LLM is called and handle content safety, jailbreak detection, topic control and PII masking; they can reject or alter the input. *Retrieval rails* filter the retrieved documents in a RAG pipeline. *Dialog rails* steer the multi-turn flow and can force a predefined response. They are written in the Colang language. *Execution rails* validate tool/action calls, their arguments and their results. *Output rails* filter, edit or block the response before the user sees it, for example with fact checking or sensitive-data removal. The docs say input and output rails are the most common — [NeMo Guardrails: Rail types](https://docs.nvidia.com/nemo/guardrails/latest/about-nemo-guardrails-library/rail-types.html); older stage naming in [Guardrails Process (0.12)](https://docs.nvidia.com/nemo/guardrails/0.12.0/user-guides/guardrails-process.html)
- **Anthropic guidance (Dec 2024, older but still widely cited).** A separate model instance can screen inputs while the main model responds, and "this tends to perform better than one call handling both." Anthropic recommends "extensive testing in sandboxed environments, along with the appropriate guardrails." It suggests "stopping conditions (such as a maximum number of iterations) to maintain control" — [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- **"Poka-yoke" (mistake-proofing) tools.** Anthropic advises changing tool arguments so mistakes are harder to make. In its SWE-bench example, requiring absolute file paths eliminated a whole class of errors. It also says to put as much care into the "agent-computer interface" as into a human UI — [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- **Evidence that models don't reliably follow written policy.** In tau-bench, each domain has a policy document. Function-calling agents "were especially poor at following these rules," and Sierra's stated takeaway is that rule adherence needs focused work — [Sierra: τ-bench (June 2024)](https://sierra.ai/blog/benchmarking-ai-agents)
- **Sierra's own architecture** pairs "declarative agent specifications with supervisory models and iterative deployment and evaluation" — [Sierra: τ-bench (June 2024)](https://sierra.ai/blog/benchmarking-ai-agents)
- Guardrails AI (the open-source validator library) was in scope, but I did not fetch or verify its docs, so it is not characterized here.

### Inferences
- **Code vs. prompt rule of thumb, synthesized from the sources above.**
  - *Put in code (hard rules, enforced outside the model):* anything with money, permissions or irreversible effects. Examples: whether the AI may reply at all, max replies per window, never quoting a price below X, never offering a discount above Y%, who can change a deal stage, opt-outs/"STOP", business hours, and whether a reply is stale because the human already answered.
  - *Put in the prompt (soft guidance):* tone, sales approach, product knowledge, how to phrase things, when to ask a qualifying question.
  - *Test any prompt rule you care about,* because tau-bench shows prompt-only policy is broken often. If a prompt rule keeps failing, move it into code.
- The user's CRM already does the most important thing professionals do: on/off, reply limits, human takeover and stale-reply checks are enforced server-side. In SDK terms, these are "blocking" input/tool guardrails.
- **What's typically next for a sales agent:**
  - An *output check* before sending, which can be code or a cheap second model. It looks for prices or discounts not in the catalog, promises such as delivery dates or guarantees, competitor mentions, and personal data. It blocks or holds the message for human review.
  - *Per-tool limits* on CRM writes, for example the agent can move a lead forward but not mark a deal "won" or delete a contact.
- **Plain language:** a guardrail is a checkpoint the message must pass. Prompt rules are "asking nicely." Code rules are "the door is locked."

### Gaps
- Could not extract OpenAI's "A practical guide to building agents" (2025) PDF text. That guide's guardrail list (relevance/safety classifiers, PII filter, moderation, tool risk ratings, rules-based checks, output validation) and its human-intervention triggers are therefore not cited here.
- Guardrails AI (validators/hub) and Anthropic's Claude docs pages on guardrails (jailbreak mitigation, hallucination reduction) were not fetched.
- No quantified data was found on how much output guardrails reduce errors in sales or support agents.

## Human-in-the-loop: approvals, escalation/handoff, interrupts, confidence thresholds

### Takeaway
Human oversight is built in as explicit pause points. The agent stops and waits for a human before risky actions, or hands the conversation over with full context. The pause and the approval are recorded so they can be reviewed later. Handoff quality, meaning context carried over and no "start over," is treated as a measurable part of the product.

### Cited Findings
- **LangGraph interrupts.** Calling `interrupt(value)` anywhere in a node pauses the agent, saves state through a checkpointer, and shows the value to a human. The graph "waits indefinitely" until it is resumed with `Command(resume=...)` on the same `thread_id`. A durable, database-backed checkpointer is required in production — [LangGraph docs: Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
- **Standard HITL patterns** from the same docs:
  - *Approve/reject:* route on a true/false answer.
  - *Review and edit:* the human edits the draft or state before it continues.
  - *Tool-call review:* an interrupt inside a tool lets the human approve, edit the arguments, or cancel.
  - *Input validation loops.*

  — [LangGraph docs: Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
- **Caveats LangGraph documents.**
  - Code before the interrupt re-runs on resume, so side effects should come after it or be idempotent.
  - For external approvals, the docs say to "re-check the external job's status on resume rather than assuming the world hasn't changed."
  - Static breakpoints are for debugging, not real human-in-the-loop.

  This is the same idea as the user's stale-reply check — [LangGraph docs: Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
- **OpenAI Agents SDK approval-gated tools.** Tools can require human approval, and the run pauses at an "approval interruption." Input guardrails can run before or after that approval, and calls are re-checked after approval. Traces record rejected approvals (error text "Tool execution rejected") — [OpenAI Agents SDK: Guardrails](https://openai.github.io/openai-agents-python/guardrails/); [OpenAI Agents SDK: Tracing](https://openai.github.io/openai-agents-python/tracing/)
- **Anthropic:** "Agents can then pause for human feedback at checkpoints or when encountering blockers." Anthropic also stresses transparency "by explicitly showing the agent's planning steps" — [Anthropic: Building effective agents (Dec 2024)](https://www.anthropic.com/engineering/building-effective-agents)
- **Support-agent handoff practice (vendor material, Intercom).** Intercom says escalations carry full context instead of starting over, because the AI and human agents share one customer record and conversation history. Its guide reports CSAT of 4.1/5 for AI-only handling vs. 4.3/5 for humans, and says hybrid escalation flows narrow that gap. This is vendor-reported and was not independently verified — [Intercom: Fin](https://intercom.com/fin); [Intercom: AI in customer service](https://www.intercom.com/ai-customer-service)
- **Measuring whether "no handoff" was actually good.** "Containment" counts conversations with no handoff to a human, but "can't tell satisfied customers from frustrated ones." Fin's article recommends tracking the *reopen rate*, meaning how many "resolved" conversations the same customer reopens within 24-48 hours — [Fin: Resolution rate vs. deflection rate](https://fin.ai/learn/resolution-rate-vs-deflection-rate)

### Inferences
- **Handoff triggers in a sales agent,** as a small set of explicit rules rather than a model "confidence score" (none of the sources gave a validated confidence-threshold method for LLMs):
  - (a) the customer asks for a human;
  - (b) a negotiation, refund, complaint or legal/health question;
  - (c) a high-value deal or a request above a price/discount limit;
  - (d) the agent failed to answer twice, or the customer repeats themselves;
  - (e) the output check flagged the draft.

  Each trigger should be logged with its reason.
- **Approval mode for risky messages.** The agent drafts, a human taps approve/edit/reject in the inbox, and the decision is stored. This is the WhatsApp equivalent of LangGraph's approve/edit/reject pattern. It is a good way to start a new capability, such as sending quotes, before letting it run unattended.
- When handing off, the human should see a short AI summary: what the lead wants, what was already promised, and why the AI stopped. Vendors identify this context carryover as the main determinant of handoff quality.

### Gaps
- No primary-source data was found on optimal escalation rates, or on confidence-threshold calibration for sales agents specifically.
- LangChain's newer "human-in-the-loop middleware" for agents (approve/edit/reject tool calls) was not covered by the fetched page and is unverified here.
- The Gartner 2025 figure on AI-prepared context speeding escalations was cited by Intercom, but I could not verify it.

## Evaluation: test sets, simulated users, LLM-as-judge, regression testing, A/B tests, business outcomes

### Takeaway
Leading teams keep a small but growing set of realistic test conversations, often taken straight from real failures. They re-run the whole set on every prompt or model change, and run each test several times because the agent is random. Results are graded by code where possible, by an AI judge for subjective qualities, and by humans to keep the judge honest. Business metrics such as true resolution or conversion, plus reading transcripts, sit on top.

### Cited Findings
- **Anthropic, "Demystifying evals for AI agents" (Jan 9, 2026). Vocabulary:**
  - *task*: one test with inputs and success criteria;
  - *trial*: one attempt;
  - *grader*: scoring logic;
  - *transcript*: the full record of tool calls and outputs;
  - *outcome*: the final state of the world. For example, the reservation exists in the database, not just that the agent *says* it booked;
  - *eval harness*: the infrastructure that runs and grades tests.

  — [Anthropic: Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **Three grader types:**
  - *Code-based:* fast, cheap, reproducible, but brittle.
  - *Model-based (LLM-as-judge):* rubrics, pairwise comparison and multi-judge consensus. Flexible, but non-deterministic and needs calibration against humans.
  - *Human:* the gold standard, slow, mainly used to calibrate the AI graders.

  Anthropic's advice is deterministic graders where possible, LLM graders where necessary, humans for validation. It also says to grade "what the agent produced, not the path it took" — [Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **Capability vs. regression evals.** Capability evals start at a low pass rate ("a clear hill to climb"). Regression evals should sit near 100% and catch backsliding. Passing capability tasks "graduate" into the regression suite — [Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **Consistency metric (pass^k).** pass^k is the chance that *all* k trials succeed, which suits customer-facing agents. Anthropic's example: 75% per-trial success becomes about 42% when 3 out of 3 must pass. pass@k (at least one success) suits tools where one good result is enough — [Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **How to start small.** "20-50 simple tasks drawn from real failures is a great start." Turn bug reports and support issues into test cases, prioritized by user impact. Two experts should agree on pass/fail, and each task gets a reference answer. Include cases where a behavior *should* and *should not* happen. Start each trial from a clean state. A 0% score usually means a broken test, not an incapable agent — [Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **Conversational agents need a simulated user (a second LLM).** Success is multidimensional: an end-state check (was the ticket resolved?), a transcript constraint (did it finish within N turns?), and an LLM rubric (was the tone appropriate?) — [Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **"Read the transcripts!"** Anthropic does not trust scores until someone has read transcripts. In its CORE-Bench case, fixing grading bugs moved a model's score from 42% to 95% — [Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **"Swiss cheese" layering.** Automated evals run on every change but can create false confidence. Production monitoring is real but reactive. A/B tests measure real outcomes but are slow and don't explain why. User feedback is sparse and skewed toward severe issues. Manual transcript review builds intuition. No single layer catches everything — [Anthropic](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- **tau-bench (Sierra, June 2024, older but foundational).**
  - An LLM plays the customer from a scenario script, so each rerun is worded differently while the task stays the same.
  - Success is judged by comparing the *database end state* to the expected one, with no judge needed.
  - The best agent (GPT-4o) averaged under 50% success.
  - In retail, pass^8 fell to about 25%, roughly a 60% drop from pass^1: "Single-run accuracy isn't enough."

  — [Sierra: τ-bench](https://sierra.ai/blog/benchmarking-ai-agents)
- **τ²-bench (June 2025; ICML 2026).** It adds a "dual-control" telecom domain where the customer also has to take actions, for example on their phone. Moving to dual-control cut pass@1 by 18% for gpt-4.1 and 25% for o4-mini, attributed to coordination and communication problems. Sierra warns that results from tau2-bench versions before 1.0.1 aren't comparable with later ones — [arXiv 2506.07982](https://arxiv.org/abs/2506.07982); [sierra-research/tau2-bench](https://github.com/sierra-research/tau2-bench)
- **Business-outcome metrics have to be defined carefully (vendor source).**
  - *Deflection* means "the percentage of inbound queries that never reach a human." It includes people who gave up.
  - *Containment* means no handoff happened.
  - *Automated resolution* means relevant, accurate and contained, usually graded by the vendor's own AI.
  - *True resolution* adds independent quality scoring.

  The article's example is "a 90% deflection rate and a 40% true resolution rate." It also reports Fin rising from 23% at launch to 76% average resolution, about 11% per month, figures that are self-reported — [Fin: Resolution rate vs. deflection rate](https://fin.ai/learn/resolution-rate-vs-deflection-rate)
- **Reported resolution figures differ by source:** 51% average (up to 86%) in Anthropic's Intercom case study vs. a 76% average on Intercom's own pages. Definitions differ — [Claude: Intercom case study](https://claude.com/customers/intercom); [Intercom: Fin](https://intercom.com/fin)
- **Production traces become test cases (LangSmith).**
  - Automation rules can send matching production traces to an annotation queue, a dataset, an online evaluator or a webhook.
  - A "thread" rule turns a whole conversation into one test example.
  - The common workflow is to send negatively rated conversations to a human review queue, where a reviewer adds the correct answer and moves the example into the test dataset.
  - Online evaluators score live traffic; offline evaluators run on datasets.

  — [LangSmith docs: Automation rules](https://docs.langchain.com/langsmith/rules); [LangChain blog: Production monitoring & automations (2024)](https://blog.langchain.com/langsmith-production-logging-automations); [LangChain blog: Annotation queues (2024)](https://blog.langchain.com/announcing-data-annotation-queue)

### Inferences
- **A WhatsApp sales agent's first eval set (about 20-50 scripted chats) should come from the owner's real conversations,** especially ones that went badly. Typical cases:
  - price objection;
  - asks for a discount above the limit;
  - asks a question the catalog can't answer;
  - says "talk to a human";
  - writes in another language;
  - sends a voice note or image;
  - is a returning lead;
  - is ready to buy.

  Grade them with simple checks first: no invented price, handed off when it should, asked for the phone or address, under N messages. Add an AI-judge rubric for tone.
- **Because of pass^k, run each scenario 3-5 times before going live with a prompt change.** A rule that holds 75% of the time fails often across hundreds of chats.
- **Regression habit.** Every time the owner corrects the AI or takes over because it went wrong, save that chat as a new test case. This is LangSmith's "negative feedback → review → dataset" loop, done manually.
- **Business outcome to track.** The proper measure is conversion and true resolution, not "chats with no human." Proxies would be "AI-handled leads that later bought," plus a reopen/complaint rate. Given the owner's small sample (a handful of wins), A/B tests will not reach statistical power quickly. Prefer offline evals plus weekly transcript review, and treat A/B results as directional.
- Simulated-user testing, with one AI playing a customer persona, is cheap and directly applicable. It is how tau-bench and Anthropic test conversational agents.

### Gaps
- OpenAI's evaluation best-practices guide (developers.openai.com) failed to load, so OpenAI's eval-driven-development guidance and its LLM-judge bias guidance are not cited here.
- No sources were found that give conversion-rate benchmarks for AI sales agents on WhatsApp. The resolution figures above are for support agents, from vendors.
- No primary data was found on LLM-judge agreement rates with humans for sales conversations.

## Observability/tracing: what a trace contains, tools, and turning failures into tests

### Takeaway
A "trace" is a step-by-step flight recorder for one conversation turn. It records what came in, which instructions and data the agent saw, each model call and tool call with inputs and outputs, guardrail verdicts, handoffs, timing, and token cost, all linked to the prompt version used. The industry is converging on OpenTelemetry's GenAI conventions so any tool can read the same data. Teams review traces in queues and promote failures into tests.

### Cited Findings
- **OpenAI Agents SDK traces.**
  - A *trace* is one end-to-end workflow, with a workflow name, trace ID, an optional group ID (for example, to tie together turns of one conversation) and metadata.
  - A *span* is one timed operation with a start and end time and a parent span.
  - Default span types: agent, generation (the LLM call), function/tool call, guardrail, handoff, plus optional per-turn spans and audio spans.
  - Generation spans store the LLM inputs and outputs; function spans store tool inputs and outputs.

  — [OpenAI Agents SDK: Tracing](https://openai.github.io/openai-agents-python/tracing/)
- **Privacy switch.** `trace_include_sensitive_data` defaults to True. Setting it to False drops model inputs and outputs from spans — [OpenAI Agents SDK: Tracing](https://openai.github.io/openai-agents-python/tracing/)
- **Interoperability.** The SDK can export to about 40 external tools, including Arize Phoenix, Braintrust, LangSmith, Langfuse, Datadog, MLflow, W&B and Logfire. OpenAI does not certify them — [OpenAI Agents SDK: Tracing](https://openai.github.io/openai-agents-python/tracing/)
- **OpenTelemetry GenAI semantic conventions (search-result summaries; primary repo fetch failed).**
  - Spans are classified by `gen_ai.operation.name`: `invoke_agent` (an agent run), `execute_tool` (a tool call) and `chat` (an LLM call).
  - Tool spans carry `gen_ai.tool.name`, with arguments and results in `gen_ai.tool.call.arguments` and `gen_ai.tool.call.result`.
  - The user prompt and agent reply can sit in `gen_ai.input.messages` and `gen_ai.output.messages`, or in log events.
  - The newest conventions are switched on with `OTEL_SEMCONV_STABILITY_OPT_IN=gen_ai_latest_experimental`, which marks them as still experimental.

  The conventions now live in a separate repo — [AWS Bedrock AgentCore docs](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/supported-frameworks-openai-agents.html); [Datadog: OTel instrumentation](https://docs.datadoghq.com/llm_observability/instrument/otel_instrumentation/); [OpenTelemetry GenAI page (moved notice)](https://opentelemetry.io/docs/specs/semconv/gen-ai/); [semantic-conventions-genai repo](https://github.com/open-telemetry/semantic-conventions-genai)
- **Review workflow (LangSmith).** Annotation queues group runs or threads for human review, with rubrics and reviewer progress tracking. Reviewed items can be exported to a default dataset — [LangSmith docs: Automation rules](https://docs.langchain.com/langsmith/rules); [LangSmith: Annotation queues](https://docs.langchain.com/langsmith/annotation-queues)
- **Anthropic on what a transcript is for:** finding out whether a failure was a genuine agent mistake or a grading problem. Anthropic calls the transcript "the full record of a trial (outputs, tool calls, reasoning, intermediate results)." It also calls it a trace or trajectory — [Anthropic: Demystifying evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)

### Inferences
- **This is the user's biggest gap.** Without a stored decision record, nobody can answer "why did the AI say that?", turn bad chats into tests, or measure the effect of a prompt change. A practical minimum "decision log" row per AI turn, mirroring the trace contents above, would hold:
  - conversation/contact ID and timestamp;
  - the incoming message(s) the agent saw;
  - the prompt/config version ID;
  - the knowledge or CRM data retrieved (product, price list, lead stage/memory);
  - the model name;
  - the raw model output, and any structured decision (reply / hand off / update lead / stay silent), with its stated reason;
  - each tool or CRM action attempted, with arguments and result;
  - guardrail checks run and their verdicts. This includes the server-side blocks the CRM already makes: AI off, reply limit hit, stale reply dropped, human took over;
  - the message actually sent, or "not sent" and why;
  - latency, tokens and cost;
  - a later outcome link: did the lead reply, buy, or get taken over by a human?
- Logging the server-side guardrail decisions, including "blocked," is as important as logging replies. Professional SDKs record guardrail spans and rejected approvals for exactly this reason.
- **Build vs. buy for a small business.** A database table in the existing CRM covers most of the value. Hosted tools (Langfuse has open-source/self-host options; LangSmith, Braintrust and Arize Phoenix also exist) add dashboards, review queues and eval runs. Using OpenTelemetry-style field names keeps the option open to plug one in later.
- Personal data (names, phone numbers, addresses) will be in traces. Set a retention period and decide whether to redact before storing. The OpenAI SDK's "include sensitive data" flag shows this is a standard concern.

### Gaps
- Braintrust and Arize Phoenix product specifics, and Langfuse's tracing data model, were not fetched (langfuse.com refused connections). Tool-by-tool feature comparison is therefore not provided.
- The exact OpenTelemetry flag for opting in or out of message-content capture could not be verified from primary sources.
- No sources were found on recommended trace-retention periods or WhatsApp/Meta data-policy implications for stored traces.

## Prompt/config versioning and safe rollout (draft vs. live, rollback)

### Takeaway
Professionals treat the prompt and agent settings like software releases. Every change is a numbered version, the app reads whichever version is labeled "production," and promoting or rolling back means moving that label, with no code change. Changes are tested against the eval set before promotion, and each trace records which version produced it.

### Cited Findings
- **Langfuse labels.** Labels are pointers to specific prompt versions, and code fetches by label. If no label is given, the SDK serves the version tagged `production`. Deploying means moving the label to a new version; rollback means moving it back, "without changing code" — [Langfuse: Prompt version control](https://langfuse.com/docs/prompt-management/features/prompt-version-control) (via search summary; direct fetch failed)
- **Langfuse protected labels (changelog April 2, 2025).** Admins can protect a label such as `production` so only Owners and Admins can move it. The `latest` label cannot be protected. Protection applies in the UI, so API keys with write access (for example, CI pipelines) can still move it. Plan availability is described inconsistently across Langfuse pages (Team+ vs. Enterprise) — [Langfuse changelog: Protected prompt labels](https://langfuse.com/changelog/2025-04-02-protected-prompt-labels); [Langfuse FAQ: Who can edit prompts and labels](https://langfuse.com/faq/all/who-can-edit-prompts-and-labels)
- Langfuse publishes guidance on prompt CI/CD, meaning automated eval runs before promoting a prompt version. Content not fetched — [Langfuse: Prompt CI/CD](https://langfuse.com/resources/engineering/prompt-cicd)
- **Anthropic:** capability evals that saturate graduate into regression suites "run continuously to catch drift," and evals are runnable "on every commit" — [Anthropic: Demystifying evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)

### Inferences
- **A simple version of this for the owner:**
  1. Every change to the agent's instructions, catalog, price rules or model creates a new numbered version. Old versions are kept, never overwritten.
  2. One version is marked "Live" and one may be "Draft."
  3. A Draft can be tried on test numbers (the CRM already has a test-number reset feature) and on the saved test conversations.
  4. "Publish" moves Live to the new version.
  5. "Roll back" moves Live to the previous version in one click.
  6. Every logged AI turn stores the version ID, so changes in results can be tied to a specific edit.
- Restrict who can publish to Live, the "protected label" idea, especially if staff can edit prompts.
- Optionally run a gradual rollout: the new version on a share of new leads only. With low lead volume, read this mainly through transcript review, not statistics.

### Gaps
- No primary sources were fetched on canary or percentage rollouts specific to LLM prompts, or on tooling in LangSmith, Braintrust or the OpenAI dashboard for prompt versioning.
- Couldn't verify Langfuse's built-in A/B-testing-of-prompt-versions feature details, because the page fetch failed.
