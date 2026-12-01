# Memory, Context Engineering, and Reflection in Professional AI Agents (2025-2026)

Reader note: the end reader runs a WhatsApp sales agent for a Meta Ads agency. Plain-language glosses and practical implications for a chat sales agent are given under "Inferences". Research date: 2026-11-27. Several primary pages (Manus blog, arXiv HTML for Mem0 and Zep) could not be fetched directly; where figures come from search-result summaries rather than the full text, that is marked.

## 1. What memory types are standard, and how do the major frameworks implement them?

### Takeaway
The field has settled on a split between short-term memory (the current conversation, held in the context window) and long-term memory (stored outside the model and brought back when needed). Long-term memory is usually divided into semantic (facts), episodic (past interactions and examples) and procedural (rules and how-to). Every major framework (LangMem, Letta, Mem0, Zep, OpenAI Agents SDK, Anthropic's memory tool) implements some version of "store outside the model, pull back in each turn". They differ mainly in storage format: plain files, editable profile blocks, extracted fact lists, or a time-stamped knowledge graph.

### Cited Findings

**Memory type definitions (LangMem / LangChain)**
- LangMem's definitions: "Semantic memory stores the essential facts and other information that ground an agent's responses". "Episodic memory preserves successful interactions as learning examples that guide future behavior", capturing the situation, the reasoning, and why the approach worked. "Procedural memory encodes how an agent should behave and respond"; it starts as the system prompt and is refined through feedback. — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- LangMem stores semantic memory in two shapes. **Collections** are many separate memory items that must be reconciled with existing ones by deleting, invalidating, updating or consolidating. Recall ranks them by similarity combined with importance and "strength" (recency and frequency of use). **Profiles** are a single document holding current state (e.g. preferred name, response style), updated in place rather than added to. — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- Memories are organised into namespaces (e.g. organisation, then user, then application), with a user ID filled in at runtime. — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)

**Letta (formerly MemGPT)**
- The context window holds system instructions, **memory blocks**, and messages. Memory blocks are persistent, always-visible information such as persona, user info and working state. — [Letta docs: agent memory & architecture](https://docs.letta.com/guides/agents/architectures/memgpt)
- Each memory block is stored individually in the database under its own block_id, and one block can be attached to several agents. — [Letta blog: memory blocks](https://letta.com/blog/memory-blocks)
- **Archival memory** is processed, indexed knowledge in an external database, searched with tools such as `archival_memory_insert` and `archival_memory_search`. **Recall memory** is the raw conversation history. — [Letta docs](https://docs.letta.com/guides/agents/architectures/memgpt)
- **Sleep-time agents** manage memory in the background. They share the primary agent's memory, run asynchronously, and write what they learn into memory blocks. — [Letta blog: agent memory](https://www.letta.com/blog/agent-memory)
- Tool names differ between versions. The legacy MemGPT docs list `core_memory_append` and `core_memory_replace`; the current docs list `memory_insert`, `memory_replace` and `memory_rethink`. — [Letta legacy MemGPT docs](https://docs.letta.com/guides/legacy/memgpt-agents-legacy)

**Mem0**
- Mem0 paper: arXiv 2504.19413, submitted 28 April 2025 by Chhikara et al. It is evaluated on LOCOMO, a long-term conversational memory benchmark, across single-hop, temporal, multi-hop and open-domain questions. — [arXiv 2504.19413](https://arxiv.org/abs/2504.19413)
- Headline claims from the abstract: a 26% *relative* improvement over OpenAI's memory on an LLM-as-a-Judge metric; 91% lower p95 latency and over 90% lower token cost compared with stuffing the full conversation into context. — [arXiv 2504.19413](https://arxiv.org/abs/2504.19413)
- A secondary summary reports absolute scores of 66.9% vs 52.9% and p95 latency of 1.44 s vs 17.12 s. **I could not confirm these against the paper text.** — [VentureBeat](https://venturebeat.com/ai/mem0s-scalable-memory-promises-more-reliable-ai-agents-that-remembers-context-across-lengthy-conversations) (unverified)
- These are vendor-authored benchmark results (Mem0 wrote the paper).

**Zep / Graphiti**
- Zep paper: arXiv 2501.13956, January 2025. It stores memory as a **temporal knowledge graph** with a bi-temporal model: one timeline for when events happened, another for when Zep ingested the data. — [arXiv 2501.13956](https://arxiv.org/abs/2501.13956)
- Zep's self-reported results: up to 18.5% accuracy improvement and 90% lower response latency on LongMemEval, compared with baselines; 94.8% vs 93.4% over MemGPT on the DMR benchmark. — [arXiv 2501.13956](https://arxiv.org/html/2501.13956v1); [Zep blog](https://blog.getzep.com/state-of-the-art-agent-memory/)
- **Contradicting evidence:** an independent 2026 survey re-ran Zep's open-source implementation. It measured average retrieval latency of 536.8 ms (versus sub-200 ms in Zep's documentation) and could not finish building the LongMemEval index within two days. The authors note the production API has been optimised since. — [arXiv 2604.01707](https://arxiv.org/pdf/2604.01707)

**OpenAI Agents SDK sessions**
- Sessions store conversation history per session so the agent keeps context between runs. `SQLiteSession` is the default, lightweight option. It uses an in-memory database by default (lost when the process ends), and a file path makes it persistent. Separate sessions can be keyed by user ID. — [OpenAI Agents SDK: Sessions](https://openai.github.io/openai-agents-python/sessions/); [memory reference](https://openai.github.io/openai-agents-python/ref/memory/)
- OpenAI's cookbook shows two ways to keep sessions short: a custom `TrimmingSession` that keeps only the last N turns, and summarisation that compresses older messages into short structured summaries. — [OpenAI cookbook: session memory](https://developers.openai.com/cookbook/examples/agents_sdk/session_memory)
- The docs also describe an `OpenAIResponsesCompactionSession` wrapper for automatic compaction, and an `EncryptedSession` with TTL expiry. These come from search summaries of localised docs; check exact API names before relying on them. — [OpenAI Agents SDK sessions (ja)](https://openai.github.io/openai-agents-python/ja/sessions/)
- OpenAI also has a cookbook on long-term "memory notes" for personalisation. — [OpenAI cookbook: context personalization](https://developers.openai.com/cookbook/examples/agents_sdk/context_personalization)

**Anthropic memory tool**
- The memory tool is a client-side, file-based tool. Claude asks for file operations (`view`, `create`, `str_replace`, `insert`, `delete`, `rename`) on a `/memories` directory, and the developer's code carries them out against storage it controls (e.g. a per-user directory or database keys). The docs list it as stable (`memory_20250818`). — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- When the tool is enabled, the API adds a system-prompt instruction that starts: "ALWAYS VIEW YOUR MEMORY DIRECTORY BEFORE DOING ANYTHING ELSE". It continues "ASSUME INTERRUPTION: Your context window might be reset at any moment". — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- Anthropic describes the memory tool as supporting "just-in-time context retrieval": the agent writes down what it learns and reads it back when needed, instead of loading everything up front. — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- Recommended safeguards: strip sensitive data before writing; cap file sizes; delete memory files not accessed for a long time; strictly block path-traversal tricks (e.g. `/memories/../../secrets.env`). — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- It pairs with context editing, which clears old tool results on the client, and with server-side compaction, which summarises the conversation near the window limit. In Anthropic's words, "compaction keeps the active context small... and memory preserves the information that must survive summarization." — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- Anthropic first released the file-based memory tool in public beta alongside the September 2025 context engineering post. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

### Inferences
- In plain terms, short-term memory is what the bot can "see" in this chat right now; long-term memory is the bot's notebook about each lead, which it reopens when the lead messages again. For a sales agent:
  - Semantic memory = facts about the lead (business type, budget, city).
  - Episodic memory = what happened before ("we sent pricing on 3 Nov, they went quiet").
  - Procedural memory = the sales playbook and rules (how to qualify, what never to promise).
- The frameworks converge on one shape: a small always-visible "profile" plus searchable history. For one business with a modest number of leads, a structured profile row per lead in the existing database (Letta-style memory block or LangMem "profile") is probably enough. Graph memory (Zep) or vector fact stores (Mem0) are heavier than needed until lead volume or history depth is large.
- Vendor benchmark numbers (Mem0, Zep) are self-reported, and at least one independent re-run of Zep did not reproduce its latency claims. Do not choose a memory vendor on these numbers alone.

### Gaps
- Could not fetch the Mem0 paper's full text to confirm absolute LOCOMO scores or the exact ADD/UPDATE/DELETE/NOOP update procedure. The procedure is widely described but not verified here.
- Did not verify whether OpenAI's compaction session wrapper is stable or experimental.
- No independent, neutral head-to-head benchmark of all these memory systems was found.

## 2. How should an agent keep a structured profile vs free-text notes vs summaries, and keep memory fresh and consistent?

### Takeaway
Production systems combine three layers:
- A **structured profile** of current state, updated in place.
- A **collection of facts or episodes**, reconciled on each write by adding, updating, or invalidating.
- **Rolling summaries or compaction** of the raw transcript.

Staleness and contradictions are handled in three ways: overwriting profile fields, explicitly invalidating old facts (Zep tracks when each fact was valid), and pruning or expiring memories. Updates can happen during the reply ("hot path") or in the background after the chat, which avoids slowing the reply.

### Cited Findings
- Profiles suit "quick access to the latest state"; collections suit tracking knowledge across many interactions. With a profile, new information updates the document instead of creating a new memory. — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- Each memory update takes in the conversation plus the current memory state, prompts an LLM to decide how to expand or consolidate it, and returns the new state. For collections, the system must decide whether to create new memories or consolidate existing ones, by deleting/invalidating or updating them. — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- **Hot path vs background:** hot-path memory formation updates immediately during the conversation but adds latency. Background formation runs after the conversation ends or goes quiet, avoids slowing responses, and supports higher recall. — [LangMem conceptual guide](https://langchain-ai.github.io/langmem/concepts/conceptual_guide/)
- Letta's sleep-time agents put background memory management into production: a second agent rewrites the memory blocks asynchronously. — [Letta blog: agent memory](https://www.letta.com/blog/agent-memory)
- Zep's bi-temporal model records both when a fact was true and when the system learned it, so time-dependent facts (e.g. "budget was X, now Y") can be ordered rather than conflicting. — [arXiv 2501.13956](https://arxiv.org/abs/2501.13956)
- Anthropic recommends keeping memory "up-to-date, coherent and organized", renaming or deleting files that are no longer relevant, and not creating new files unless necessary. Developers can restrict what gets written ("Only write down information relevant to <topic>"). — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- Anthropic recommends periodic expiry of memory files that haven't been accessed in a long time, plus size caps. — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- For multi-session work, Anthropic recommends a deliberate structure over ad hoc notes: a progress log and a checklist created up front, read at the start of every session, and updated at the end. — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)
- Structured note-taking: "the agent writes notes persisted outside the context window" and reloads them later. Anthropic gives a NOTES.md file and Claude's Pokémon-playing agent, which tracked progress over thousands of steps, as examples. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Compaction in Claude Code keeps decisions and unresolved issues and drops redundant tool output. Anthropic's tuning advice: "maximize recall first, then improve precision". — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

### Inferences
- For a lead, a sensible split:
  - **Structured profile fields**, updated in place: need/goal, business type, budget range, decision-maker, timeline, objections raised, stage, last offer sent, next step. This matches the LangMem "profile" pattern and makes CRM reporting easy.
  - **A short free-text "notes" field** for nuance that doesn't fit a field (tone, personal details they volunteered).
  - **A rolling summary** of older chat turns, so the full WhatsApp history doesn't have to be re-sent every turn.
- Updating the profile in the background after each exchange (or after a pause) avoids adding seconds to the WhatsApp reply. LangMem and Letta both describe this as the lower-latency option. The trade-off: a fact mentioned in message 1 might not be in the profile by message 2, so the recent raw messages still need to be in context.
- To avoid stale or contradictory facts, overwrite profile fields rather than appending ("budget: ₹30k, updated 12 Nov" replaces the older value), and keep a timestamp per field (a lightweight version of Zep's time tracking). Free-text notes are where contradictions build up, so periodically have the model rewrite them into a clean version.

### Gaps
- No source provided a published, evaluated schema specifically for sales-lead memory. The field list above is an inference, not a cited standard.
- No quantitative evidence found on how often memory contradictions cause wrong answers in production chat agents.

## 3. What is context engineering, what goes in each turn, and what is left out?

### Takeaway
Context engineering is the 2025 successor term to prompt engineering. It means choosing, every single turn, the smallest set of high-signal information the model sees: instructions, tools, examples, memory, retrieved data, and recent messages. More context is not better: model accuracy degrades as input grows ("context rot"). The main techniques:
- A clean, minimal system prompt.
- A few well-chosen examples.
- Loading data just-in-time through tools.
- Compaction or summarisation of old turns.
- Clearing old tool output.
- External notes.
- A stable prompt prefix, so caching cuts cost and latency.

### Cited Findings

**Definition and principles (Anthropic, 29 Sept 2025)**
- Context engineering is "the set of strategies for curating and maintaining the optimal set of tokens (information) during LLM inference". It is iterative: curation happens on every model call. The goal is "the smallest possible set of high-signal tokens that maximize the likelihood of some desired outcome." — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- **Context rot / attention budget:** recall accuracy falls as token count grows. Context is "a finite resource with diminishing marginal returns"; models have an "attention budget" that each token draws down. The decline is gradual, not a cliff. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- **System prompt at the "right altitude":** between brittle hard-coded if-else rules and vague guidance. Use sections with XML tags or headers. Aim for the minimal information that fully specifies the behaviour (minimal is not necessarily short). Start minimal and add instructions based on observed failures. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- **Tools:** keep tools token-efficient and clearly scoped. "Bloated tool sets" with overlapping functions are a common failure. If a human couldn't say which tool to use, the agent can't either. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- **Examples:** few-shot examples are strongly recommended, but curated diverse canonical examples beat a "laundry list" of edge-case rules. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- **Long conversations:**
  - Compaction: summarise a near-full context and restart with the summary.
  - Tool-result clearing: one of the "safest lightest touch forms" of compaction.
  - Structured note-taking.
  - Sub-agents: these explore with tens of thousands of tokens and return a 1,000–2,000-token summary.
  - Anthropic matches them to situations: compaction for long back-and-forth, notes for milestone-based work, multi-agent for parallel research.
  - — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

**Context rot evidence (Chroma, July 2025)**
- Chroma tested 18 LLMs, including GPT-4.1, Claude 4, Gemini 2.5 and Qwen3. It held task difficulty constant and varied only input length. Performance "grows increasingly unreliable as input length grows", even on trivially simple tasks such as repeating words. — [Chroma Research: Context Rot](https://research.trychroma.com/context-rot)
- Secondary summaries add two points: models do better when the relevant information is at the start or end of the input, and the type of irrelevant ("distractor") content matters. Chroma gives limited explanation of the cause. — [Hamel Husain notes](https://hamel.dev/notes/llm/rag/p6-context_rot.html); [PromptHub](https://www.prompthub.us/blog/why-long-context-windows-still-dont-work)
- Similar drops with long context were reported on the NoLiMa benchmark (LMU Munich / Adobe Research), including for reasoning models. — [The Decoder](https://the-decoder.com/yet-another-study-finds-that-overloading-llms-with-information-leads-to-worse-results/)

**LangChain framing (2 July 2025)**
- LangChain groups context strategies into four buckets:
  - **Write:** save information outside the context window.
  - **Select:** pull relevant context in.
  - **Compress:** keep only the tokens the task needs.
  - **Isolate:** split context across sub-agents or sub-tasks.
  - These descriptions are from the companion repo and secondary slides, as the post text itself was not retrieved. — [LangChain blog: Context engineering for agents](https://langchain.com/blog/context-engineering-for-agents); [langchain-ai/context_engineering repo](https://github.com/langchain-ai/context_engineering)

**Manus lessons (Yichao "Peak" Ji, 18 July 2025)**
- The primary post could not be fetched; the points below come from search snippets and secondary write-ups of it. — [Manus blog](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
  - **KV-cache hit rate** is described as the single most important production metric, because it drives both latency and cost. With Claude Sonnet, cached input tokens cost $0.30/MTok vs $3.00/MTok uncached (10x). — [Manus blog via search summary](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus); [thakicloud write-up](https://thakicloud.github.io/en/agentops/llmops/context-engineering-ai-agents-manus-lessons/)
  - **Keep the prefix stable and context append-only.** Tool definitions sit near the front, so changing them mid-task breaks the cache for everything after. Manus therefore **masks** unavailable tools rather than removing them. — [DEV summary](https://dev.to/contextspace_/context-engineering-for-ai-agents-key-lessons-from-manus-3f83); [agentic-ai docs](https://agentic-ai.readthedocs.io/en/latest/ContextEngineering/manus/)
  - **File system as memory, "restorable compression":** large content can be dropped from context as long as a URL or file path is kept so it can be reloaded. — [thakicloud write-up](https://thakicloud.github.io/en/agentops/llmops/context-engineering-ai-agents-manus-lessons/)
  - **Recitation:** the agent keeps rewriting a `todo.md`, which moves its goals to the end of the context, where attention is strongest. This reduces drift over a typical task of about 50 tool calls. — [search summary of Manus post](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
  - **Keep failed actions in context** so the model learns not to repeat them. **Add controlled variation** so the model doesn't mechanically copy patterns from its own history ("don't get few-shotted"). — [DEV summary](https://dev.to/contextspace_/context-engineering-for-ai-agents-key-lessons-from-manus-3f83)

### Inferences
- In plain terms, context engineering means deciding what goes on the bot's desk before it writes each WhatsApp reply. Too little and it forgets; too much and it gets confused and slower.
- For each turn, a WhatsApp sales agent probably needs:
  1. A stable system prompt (persona, sales playbook, hard rules such as pricing limits and escalation triggers).
  2. A few example exchanges showing the desired tone.
  3. The lead's structured profile.
  4. A short summary of older history.
  5. The last N raw messages.
  6. Only the knowledge snippets relevant to this question (services, pricing, case studies).
- What to leave out: the full months-long transcript, the whole service catalogue, unrelated leads' data, and stale tool outputs.
- Manus's caching lesson applies directly. Keep the system prompt and tool list identical across turns and put per-lead data after them, so the provider's prompt cache can cut cost and latency. Avoid inserting timestamps or changing text at the very top of the prompt.
- Recitation is a cheap trick worth using: restating the lead's current stage and the next goal near the end of the prompt helps keep a long chat on track.

### Gaps
- Could not read the Manus post directly to confirm the exact 100:1 input-to-output token ratio often attributed to it. That figure is omitted for lack of verification.
- No source quantified how many recent messages to keep verbatim for a chat sales agent; this must be tuned empirically.

## 4. Retrieval inside agents: agentic RAG vs fixed retrieval before the call

### Takeaway
The 2025 trend is from fixed "retrieve-then-answer" toward hybrid setups. Some key data is loaded up front for speed, and the agent can call search tools itself ("just-in-time"), deciding what to look up and searching again if needed. Agentic search is more flexible but slower and needs good tool design. Anthropic's advice is to "do the simplest thing that works".

### Cited Findings
- Many applications use embedding-based retrieval *before* inference, and teams are increasingly adding "just in time" strategies. In those, the agent keeps lightweight references (file paths, stored queries, links) and loads data at runtime through tools. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Trade-off: runtime exploration is slower and needs good guidance, otherwise the agent wastes context on dead ends. — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- **Hybrid strategy:** some data is retrieved up front for speed and the agent explores more at its discretion. Claude Code drops CLAUDE.md into context up front and uses grep/glob just in time. Hybrid may suit less dynamic domains; the guidance is "do the simplest thing that works". — [Anthropic: Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Anthropic's basic agent building block is the "augmented LLM", "an LLM enhanced with augmentations such as retrieval, tools, and memory". Current models can generate their own search queries and decide what to retain. — [Anthropic: Building effective agents (Dec 2024, older)](https://www.anthropic.com/engineering/building-effective-agents)
- The evaluator-optimizer pattern applies to search too: Anthropic gives "complex search tasks" where an evaluator decides whether more searching is warranted. — [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- The memory tool is itself a form of just-in-time retrieval for memory: the agent reads files when needed instead of loading everything up front. — [Claude docs: Memory tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool)

### Inferences
- For a WhatsApp sales agent, a hybrid is the practical choice:
  - **Always load** the small, high-value items: lead profile, core offer and pricing summary, rules.
  - **Give the agent a search tool** for the long tail: detailed case studies, FAQs, policy details, past campaign results.
  - Each extra tool call adds a model round trip (often a second or more), so keep the always-loaded set good enough that most replies need zero or one lookup.
- Fixed retrieval before the call (embedding search on the user's latest message) is fastest and simplest, but misses when the question is vague ("how much for what we discussed?"). Agentic search handles that case because the model can formulate its own query using the lead profile.

### Gaps
- No independent 2025-2026 benchmark comparing agentic RAG with fixed RAG on quality and latency for customer-chat use cases was found in this pass.
- No concrete per-tool-call latency figures were found for current models.

## 5. Reflection / self-critique: does it work, and is it worth the latency for a chat reply?

### Takeaway
Self-critique reliably helps when there is an **external signal to check against**: test results, a policy or rule list, tool output, or clear criteria. It is unreliable when the model just "re-thinks" with nothing new to go on. A 2023 study (older) found that intrinsic self-correction often fails to improve reasoning and sometimes makes it worse. Anthropic's "think" tool showed sizeable gains in policy-heavy customer-service simulations (2025). By December 2025, Anthropic recommended built-in extended thinking over a separate think tool in most cases. Every extra critique pass adds a full model call, so for a reply that should arrive in seconds, the best value is cheap checks: a rule-based or small-model check on specific risks (prices, promises, policy) rather than a full draft-critique-rewrite loop.

### Cited Findings

**Reflexion (2023, older)**
- Reflexion (Shinn et al., arXiv 2303.11366, NeurIPS 2023) improves agents without retraining. It turns environment feedback into a written self-reflection that is added to context for the next attempt. — [arXiv 2303.11366](https://arxiv.org/abs/2303.11366)
- Reported 91% pass@1 on HumanEval coding vs 80% for GPT-4, the previous state of the art. Feedback can be external or internally simulated. Coding feedback comes from executing tests, which is an external signal. — [arXiv 2303.11366](https://arxiv.org/abs/2303.11366); [NeurIPS 2023](https://proceedings.neurips.cc/paper_files/paper/2023/hash/1b44b878bb782e6954cd888628510e90-Abstract.html)

**Limits of self-correction (2023, ICLR 2024, older)**
- "Large Language Models Cannot Self-Correct Reasoning Yet" (Huang et al., Google DeepMind / UIUC, arXiv 2310.01798) found that LLMs "struggle to self-correct their responses without external feedback, and at times, their performance even degrades after self-correction". It notes that some earlier positive results relied on oracle labels of answer correctness. — [arXiv 2310.01798](https://arxiv.org/abs/2310.01798)
- Commentary: the core issue is that LLMs have trouble reliably judging whether their own answers are correct. — [Hugging Face papers page](https://huggingface.co/papers/2310.01798)

**Evaluator-optimizer (Anthropic, Dec 2024, older)**
- One LLM call generates and another evaluates and gives feedback in a loop. Best "when we have clear evaluation criteria, and when iterative refinement provides measurable value." Also: "Agentic systems often trade latency and cost for better task performance", so add complexity only when simpler solutions fall short. — [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)

**Think tool (Anthropic, 20 March 2025; updated 15 Dec 2025)**
- The "think" tool gives Claude space to stop mid-task, after tool results arrive, and check whether it has what it needs. Extended thinking, by contrast, happens before the response starts. — [Anthropic: The "think" tool](https://www.anthropic.com/engineering/claude-think-tool)
- τ-bench is a simulated customer-service benchmark with policies.
  - Airline (pass^1): think tool plus an optimised prompt scored 0.570 vs a 0.370 baseline (a 54% relative gain). The post's own table shows 0.584 and 0.332 for these configurations, an internal inconsistency.
  - Retail: think tool alone scored 0.812 vs 0.783 baseline and 0.770 for extended thinking.
  - SWE-bench: about 1.6% average improvement (p < .001).
  - — [Anthropic: The "think" tool](https://www.anthropic.com/engineering/claude-think-tool)
- Use it for analysing tool outputs, following detailed policies, and step-by-step decisions where mistakes are costly. Skip it for single or parallel tool calls and simple instruction-following. It adds prompt length and output tokens. — [Anthropic: The "think" tool](https://www.anthropic.com/engineering/claude-think-tool)
- **15 Dec 2025 update:** extended thinking has improved, and Anthropic now recommends "that feature instead of a dedicated think tool in most cases". — [Anthropic: The "think" tool](https://www.anthropic.com/engineering/claude-think-tool)

### Inferences
- In plain terms, "reflection" means the bot rereads its draft before sending. It helps when it checks against something concrete (the price list, the rules, what the lead actually said). It helps far less when it simply asks itself "is this good?"
- For a WhatsApp sales agent, the highest-value checks are narrow and concrete:
  - Did the reply quote a price or discount outside the allowed range?
  - Did it promise results or guarantees (risky for ad performance)?
  - Did it ask the next qualifying question?
  - Is it short enough for WhatsApp?
  - These can run as code rules or a quick small-model check, adding a fraction of a second, rather than a second full-size model pass.
- A full draft, critique and rewrite cycle roughly doubles or triples model time per reply. That is likely fine for high-stakes moments (sending a proposal or pricing, handling an angry lead, closing) and wasteful for routine "hi, tell me more" replies. Using it only at those moments balances quality against speed.
- Anthropic's τ-bench gains came from a policy-heavy customer-service setting, the closest benchmark analogue to a sales chat agent. Brief reasoning on hard turns probably helps, but low or moderate extended-thinking budgets are likely enough for chat. This is an inference; no chat-latency study was found.
- Given the user's small sample of sales outcomes, the evidence suggests measuring whether reflection changes reply quality or conversions on real chats before adopting it widely, rather than assuming it helps.

### Gaps
- No 2025-2026 study was found that quantifies the latency cost of extended thinking or critique loops in live customer-chat products, or their effect on conversion.
- No direct evidence was found on whether self-critique improves *persuasion or sales* quality, as opposed to reasoning or coding accuracy.
- Did not verify how Reflexion's 91% HumanEval result was measured (e.g. use of self-generated tests).
