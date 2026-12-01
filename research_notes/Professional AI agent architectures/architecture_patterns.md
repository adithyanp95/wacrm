# Core architecture patterns for "thinking" LLM agents (2025-2026)

Scope note: these notes cover how Anthropic, OpenAI, Google, LangChain/LangGraph and Cognition define and structure agents. Most primary sources were fetched directly. Where a source could not be fetched (the Cognition blog refused connections; parts of Google ADK docs failed), this is flagged and secondary summaries are labelled as such. Dates are given because some foundational pieces are from late 2024 and early 2025 and have since been extended.

---

## 1. How the leading labs and frameworks define an agent and its building blocks

### Takeaway
Every major source agrees on one core definition: an agent is an LLM that **runs in a loop, chooses its own next step, and uses tools** to act and check results, rather than producing one fixed answer. The building blocks are consistently **model + tools + instructions**, with orchestration (the loop), memory/state, and guardrails around them. All the labs also stress that most production systems are a **blend of fixed workflows and agentic parts**, not pure autonomy.

### Cited Findings

**Anthropic**
- Anthropic separates "agentic systems" into **workflows** ("LLMs and tools are orchestrated through predefined code paths") and **agents** (LLMs "dynamically direct their own processes and tool use, maintaining control over how they accomplish tasks"). The post is dated Dec 19, 2024. The page notes that much of the tooling it describes has since changed, but the patterns are still the reference taxonomy. — [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- Agents "gain 'ground truth' from the environment at each step" (tool results, code execution) to judge progress, and they often have stopping conditions such as a maximum number of iterations. — [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- Three core principles: (1) keep the agent design **simple**, (2) prioritize **transparency** by showing the agent's planning steps, (3) carefully craft the agent-computer interface (ACI) through tool **documentation and testing**. — [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- Claude Agent SDK (Sep 29, 2025; renamed from "Claude Code SDK" because the same harness powers non-coding agents). It defines the loop as **gather context, take action, verify work, repeat**. Its design principle is "giving Claude a computer" so agents can "work like humans do." Example agent types include finance agents, personal assistants, **customer support agents that escalate to humans when needed**, and deep research agents. — [Claude blog, Building agents with the Claude Agent SDK](https://claude.com/blog/building-agents-with-the-claude-agent-sdk)

**OpenAI**
- OpenAI's guide (2025) says agents "are systems that independently accomplish tasks on your behalf." Apps that use LLMs but "don't use them to control workflow execution--think simple chatbots, single-turn LLMs, or sentiment classifiers--are not agents." — [OpenAI, A practical guide to building agents (PDF)](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- Two core traits: (1) it uses an LLM to manage workflow execution and make decisions, "recognizes when a workflow is complete," can correct itself, and "can halt execution and transfer control back to the user" on failure; (2) it has tools for both gathering context and taking action, which it selects dynamically "within clearly defined guardrails." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- Three foundations: **Model** (reasoning and decisions), **Tools** (external functions/APIs), **Instructions** ("explicit guidelines and guardrails defining how the agent behaves"). — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- **Business analogy (useful for a non-developer):** a traditional rules engine "works like a checklist," while an LLM agent "functions more like a seasoned investigator, evaluating context, considering subtle patterns." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- When to build an agent at all: (1) complex decision-making such as refund approval, (2) rule systems that have become hard to maintain, (3) heavy reliance on unstructured data or "interacting with users conversationally." Otherwise "a deterministic solution may suffice." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- OpenAI Agents SDK primitives: **Agents** ("LLMs equipped with instructions and tools"), **Agents as tools / Handoffs** (delegation to other agents), **Guardrails** (validation of inputs and outputs), **Sessions** ("a persistent memory layer for maintaining working context within an agent loop"), plus **Tracing** and built-in human-in-the-loop. It has "a built-in loop that continues until the task is complete." Its design goal is "Enough features to be worth using, but few enough primitives to make it quick to learn." It is described as "a production-ready upgrade" of the experimental Swarm. — [OpenAI Agents SDK docs](https://openai.github.io/openai-agents-python/)

**Google**
- Google Cloud's 2026 developer guide describes an agent as "an autonomous entity that reasons, takes action, and improves over time," following a loop of "Think, then Act, then Observe." Components: the **Model** ("cognitive engine," the brain), the **Orchestration layer** (the "nervous system"), **Memory** (short-term Session State and long-term Memory Service), **Retrieval** (RAG), **Tools**, and **Security**. — [Google Cloud blog, A developer's guide to production-ready AI agents (Feb 26, 2026)](https://cloud.google.com/blog/products/ai-machine-learning/a-devs-guide-to-production-ready-ai-agents)
- The guide is part of a five-part whitepaper series from Kaggle's "5 days of AI Agents Intensive": Introduction to Agents; Tools and Interoperability with MCP; Context Engineering (sessions and memory); Agent Quality; Prototype to Production. The page carries an update note (Sept 2026) saying the whitepapers were updated for the Gemini Enterprise Agent Platform. — [Google Cloud blog](https://cloud.google.com/blog/products/ai-machine-learning/a-devs-guide-to-production-ready-ai-agents)
- The original Google "Agents" whitepaper (Wiesinger, Marlow, Vuskovic; dated Sept 2024, widely circulated Jan 2025, **older**) framed an agent as model + tools + orchestration layer forming a "cognitive architecture." The orchestration layer is a cyclical process of taking in information, reasoning, and choosing the next action, using ReAct, Chain-of-Thought or Tree-of-Thoughts. Tool types were Extensions, Functions (proposed by the agent but executed client-side) and Data Stores. *(Secondary summaries only; PDF not fetched.)* — [Medium summary of Google's Agents whitepaper](https://medium.com/@penkow/summary-of-googles-ai-white-paper-agents-d5670ae495c9)
- **Google ADK (Agent Development Kit)** splits agents into LLM agents (model-driven) and **workflow agents**, which "control the execution flow of one or more sub-agents" using "predefined logic" and do not do the work themselves. The workflow agents are **SequentialAgent** (a deterministic step-by-step pipeline passing data through shared session state), **ParallelAgent** (runs sub-agents at the same time), and **LoopAgent** (repeats sub-agents until a termination condition is met, e.g. a maker-checker refinement loop). *(The ADK agents overview page failed to load. These details come from ADK doc and codelab snippets in search results.)* — [ADK workflow agents](https://adk.dev/agents/workflow-agents/index.html); [ADK multi-agents](https://google.github.io/adk-docs/agents/multi-agents); [Google codelab: orchestrating agent workflows](https://codelabs.developers.google.com/devsite/codelabs/build-agents-with-adk-orchestrating-agent-workflows)
- **A2A (Agent2Agent)** lets agents "discover each other's capabilities, negotiate interaction, and collaborate" through "a secure and structured exchange of messages," regardless of framework. **MCP** (from Anthropic) is the standard connection to external data and tools. — [Google Cloud blog](https://cloud.google.com/blog/products/ai-machine-learning/a-devs-guide-to-production-ready-ai-agents)

**LangChain / LangGraph**
- LangGraph docs: "Workflows have predetermined code paths and are designed to operate in a certain order"; "Agents are dynamic and define their own processes and tool usage." — [LangGraph docs, Workflows and agents](https://docs.langchain.com/oss/python/langgraph/workflows-agents)
- Harrison Chase (Apr 20, 2025): "The hard part of building reliable agentic systems is making sure the LLM has the appropriate context at each step." Most production systems **combine workflows and agentic parts**, so it is better to ask *how agentic* a system is than whether it is an agent. — [LangChain blog, How to think about agent frameworks](https://www.langchain.com/blog/how-to-think-about-agent-frameworks)
- Chase criticizes OpenAI's definition as vague and argues that agent abstractions can hide the context sent to the LLM. — [LangChain blog](https://www.langchain.com/blog/how-to-think-about-agent-frameworks)

### Inferences
- A useful plain-language framing for the business owner: a **workflow** is like a trained employee following a written script step by step. An **agent** is like a senior salesperson who is given goals, tools (CRM, price list, calendar) and rules, then decides what to do next in each conversation and checks the results. Most professional systems are a script with a few "use your judgement" steps.
- A WhatsApp sales agent clearly meets OpenAI's criteria (conversational, unstructured input, judgement calls about leads). But its well-understood steps (greeting, qualification questions, booking) can still be fixed workflow steps.

### Gaps
- The full text of Google's 2025 "Introduction to Agents" whitepaper (including any "levels of agents" taxonomy) was not retrieved. Only the series outline was confirmed.
- The ADK agents overview page failed to load, so the LlmAgent description relies on search snippets.

---

## 2. The agent loop (ReAct) versus a single LLM call that returns JSON

### Takeaway
The agent loop is: **think, call a tool, look at the result, decide again, and stop when done** (no more tool calls, a final-output tool, or a limit is hit). A single LLM call returning JSON is one decision with no feedback. It cannot check its own work, fetch missing facts, or recover from errors mid-task. Every vendor SDK now ships this loop as its core runtime.

### Cited Findings
- ReAct (Yao et al., 2022) is the origin of the "Reason + Act" pattern: interleaving reasoning traces with actions (tool calls) and observations. — [ReAct paper, arXiv 2210.03629](https://arxiv.org/abs/2210.03629) *(original 2022 paper; not re-fetched in this session)*
- Google's whitepaper illustrates ReAct as a loop of question, thought, action, action input, observation, and final answer. — [Medium summary of Google Agents whitepaper](https://medium.com/@penkow/summary-of-googles-ai-white-paper-agents-d5670ae495c9) *(secondary)*
- The Claude Agent SDK loop: (1) receive prompt plus system prompt, tools and history; (2) Claude "evaluates the current state and determines how to proceed" and may answer with text and/or tool calls; (3) the SDK executes tools and feeds results back; (4) repeat "until it produces a response with no tool calls"; (5) return the result with cost and session ID. A turn is "one pass through the loop." — [Claude Agent SDK docs, How the agent loop works](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)
- Worked example: "Fix the failing tests" took 4 turns (run tests, read files, edit and re-run tests, final answer). "Claude adjusts after each result." — [Claude Agent SDK docs](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)
- Safety controls on the loop: `max_turns` and `max_budget_usd` caps ("Setting a budget is a good default for production agents"), effort level, permission modes, and hooks such as `PreToolUse` that can block a tool call. "Without limits, the loop runs until Claude finishes on its own." — [Claude Agent SDK docs](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)
- OpenAI: "Every orchestration approach needs the concept of a 'run', typically implemented as a loop." `Runner.run()` loops until "a final-output tool is invoked" or "the model returns a response without any tool calls." "This concept of a while loop is central to the functioning of an agent." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- LangGraph: "The LLM decides whether to call a tool. If it does, a tool node executes the call and returns the result to the LLM. The loop ends when the LLM replies without a tool call." — [LangGraph docs, Workflows and agents](https://docs.langchain.com/oss/python/langgraph/workflows-agents)
- Anthropic: a basic agent is a model called in a loop, running tools and feeding results back (as summarized by LangChain). Agents use "ground truth from the environment at each step." — [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents); [LangChain blog](https://www.langchain.com/blog/how-to-think-about-agent-frameworks)
- The "verify work" step is explicit in Anthropic's SDK guidance. Options are rules-based checks (with feedback explaining what failed), visual feedback, and an LLM as judge (described as "less robust" and costly in latency but sometimes worthwhile). — [Claude blog, Building agents with the Claude Agent SDK](https://claude.com/blog/building-agents-with-the-claude-agent-sdk)
- OpenAI explicitly classes "single-turn LLMs" as **not agents**. — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)

### Inferences
- **Analogy:** a one-shot JSON call is like asking a staff member to answer an enquiry from memory in one go. The agent loop is like letting them look up the customer's history in the CRM, check stock, draft a reply, check it against policy, and then send it.
- A middle ground many teams use: keep the loop, but make the **final output structured** (OpenAI's "final-output tool defined by a specific output type"). The agent can still investigate with tools before it commits to a structured decision such as "reply text + lead stage update + next follow-up time."
- The turn and budget caps matter for cost control on a per-message WhatsApp agent. Each inbound message should have a hard cap on tool calls and spend.

### Gaps
- No lab publishes a quantitative comparison of "single JSON call" versus "agent loop" for customer conversations specifically.

---

## 3. Standard workflow patterns and when to use each

### Takeaway
The canonical five patterns come from Anthropic's Dec 2024 post and are reproduced almost verbatim in LangGraph docs: **prompt chaining, routing, parallelization, orchestrator-workers, evaluator-optimizer**, with fully autonomous agents beyond them. Google ADK implements the same ideas as Sequential, Parallel and Loop agents. The universal advice is to start with the simplest pattern that works.

### Cited Findings
- **Prompt chaining:** each LLM call processes the previous output, with optional programmatic "gates" between steps. Use it when a task cleanly splits into fixed subtasks, trading latency for accuracy. Example: write an outline, check it against criteria, then write the document. — [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- **Routing:** classify the input and send it to a specialized follow-up. Use it when distinct categories are better handled separately. Examples: routing customer service queries to different processes; sending easy questions to smaller models and hard ones to capable models. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- **Parallelization:** "sectioning" (independent subtasks run at once) or "voting" (the same task run several times). Use it for speed or confidence. Example: a separate model screens user queries for inappropriate content while another answers. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- **Orchestrator-workers:** a central LLM breaks the task down, delegates to workers, and synthesizes the results. Use it when subtasks **can't be predicted in advance** (multi-file coding, multi-source search). — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents). LangGraph supports this with its `Send` API. — [LangGraph docs](https://docs.langchain.com/oss/python/langgraph/workflows-agents)
- **Evaluator-optimizer:** one LLM generates, another evaluates, in a loop. Use it when evaluation criteria are clear and iteration measurably helps. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents). LangGraph notes that "a human can also serve as the evaluator." — [LangGraph docs](https://docs.langchain.com/oss/python/langgraph/workflows-agents)
- **Autonomous agents:** for open-ended problems where the number of steps can't be predicted or hardcoded. Autonomy means "higher costs, and the potential for compounding errors," so test in sandboxes with guardrails. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- Google ADK equivalents: SequentialAgent ≈ chaining, ParallelAgent ≈ parallelization, LoopAgent ≈ evaluator-optimizer / refinement loop. — [ADK workflow agents](https://adk.dev/agents/workflow-agents/index.html); [Google codelab](https://codelabs.developers.google.com/devsite/codelabs/build-agents-with-adk-orchestrating-agent-workflows)
- OpenAI's guardrail diagram is in effect a parallelization pattern. It layers an LLM relevance check, a fine-tuned safe/unsafe classifier, the Moderation API, and rules-based checks (character limit, blacklist, regex) around the main agent. Guardrails run "concurrently" with the agent ("optimistic execution"). — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- OpenAI's alternative to many prompts is **prompt templates**: "a single flexible base prompt that accepts policy variables" (e.g. customer name, tenure, complaint categories) rather than separate agents. — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- Anthropic on frameworks: find "the simplest solution possible." Frameworks can "obscure the underlying prompts and responses," so start with LLM APIs directly and understand any framework's underlying code. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)

### Inferences
Mapping these to a WhatsApp sales agent (my inference, not from a source):
- **Routing:** classify each inbound message (new lead / price question / complaint / spam / ready to buy) and send it to the right instructions or model.
- **Prompt chaining with gates:** draft reply, then a code check (no prices outside the price list, message length limit, no forbidden promises), then send.
- **Parallelization (guardrail style):** a cheap safety/relevance check runs alongside the main reply.
- **Evaluator-optimizer:** a second pass checks the draft against a sales-playbook rubric before sending, used only for high-value messages because it adds latency.
- **Orchestrator-workers** is probably overkill for a per-message chat reply. It fits back-office tasks better, such as researching a lead's business before a call.

### Gaps
- No lab gives numeric thresholds for when chaining or evaluator loops pay for their extra latency in live chat.

---

## 4. Planning: how agents plan multi-step goals and pick the "next best action"

### Takeaway
There are three main approaches. (a) **ReAct-style step-by-step**: decide one action at a time from current state. This is the default in every SDK. (b) **Plan-and-execute**: make a full plan up front, execute it, and replan if needed. (c) **Written task lists / notes**: the agent keeps an explicit to-do list or progress file it updates as it goes. Labs increasingly rely on (a) plus (c), with plans saved outside the context window so they survive long tasks.

### Cited Findings
- Claude Agent SDK has built-in todo tracking. Claude keeps a written list and updates each item's status as it works, typically for tasks with **three or more distinct actions** or when the user supplies a list. Newer SDK versions use structured Task tools (TaskCreate/TaskUpdate/TaskGet/TaskList) instead of TodoWrite. Docs note that newer models can track multi-step work without a written list. *(Localized doc pages disagree on defaults; per search snippets.)* — [Claude Agent SDK, Todo tracking](https://code.claude.com/docs/en/agent-sdk/todo-tracking); [Agent loop docs](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)
- Claude Agent SDK has a "plan" permission mode in which "Claude explores and plans" before edits are allowed. — [Claude Agent SDK docs](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)
- In Anthropic's research system, the lead agent "saves its plan to memory so it survives context truncation." Extended thinking is used "as a controllable scratchpad for planning and for evaluating results between tool calls." — [Anthropic, How we built our multi-agent research system (Jun 13, 2025)](https://www.anthropic.com/engineering/multi-agent-research-system)
- Anthropic embeds explicit **effort-scaling rules** in prompts (e.g. simple fact-finding: one agent with 3-10 tool calls) to stop agents over-investing. — [Anthropic multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system)
- **Structured note-taking / agentic memory:** the agent writes notes to external memory and reads them back later. Example: an agent playing Pokémon tracked training progress and maps across thousands of steps. Recommended for "iterative development with clear milestones." — [Anthropic, Effective context engineering for AI agents (Sep 29, 2025)](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- OpenAI on instructions as plans: build "routines" from existing operating procedures, support scripts or policy docs; "prompt agents to break down tasks"; make sure "every step in your routine corresponds to a specific action or output"; and "capture edge cases" with conditional branches (e.g. what to do if required information is missing). — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- **Plan-and-execute** (LangChain): a planner makes a multi-step plan up front, and executors carry it out. Variants are ReWOO and LLMCompiler; LangChain describes LLMCompiler as designed "to further increase the speed of task execution." — [LangChain blog, Planning agents](https://www.langchain.com/blog/planning-agents) *(page could not be fetched; per search snippet; post dates from 2024, older)*
- The LLMCompiler paper reports "latency speedup of up to 3.7×, cost savings of up to 6.7×, and accuracy improvement of up to ~9%" versus ReAct on its benchmarks. These are "up to" figures for specific benchmarks (e.g. HotpotQA). — [LLMCompiler, arXiv 2312.04511](https://arxiv.org/abs/2312.04511) *(via search snippet)*
- Trade-off: plans go stale when results differ from expectations. Replanning too often turns plan-and-execute back into ReAct with extra overhead. *(Secondary/blog sources.)* — [Atlan, ReAct vs Plan-and-Execute](https://atlan.com/know/ai-agent/react-vs-plan-and-execute-agent-architecture/)
- Google's 2026 guide says evaluation should look at **trajectories**, "the full sequence of decisions and actions an agent takes to reach a result, not just the final answer." That includes whether the agent asked clarifying questions when it should have. — [Google Cloud blog](https://cloud.google.com/blog/products/ai-machine-learning/a-devs-guide-to-production-ready-ai-agents)

### Inferences
- For a sales conversation that unfolds over days, "planning" is better modelled as **goal and state tracking** than as a one-time plan. Keep a persistent lead record: current stage, known facts, open questions, next action and when. On each new message, the agent reads it, decides the next best action, and writes it back. This is Anthropic's "structured note-taking" pattern applied to a CRM.
- **Analogy:** a salesperson's notebook or CRM card. They don't memorize every chat; they check the card ("budget known, decision-maker not known, promised a quote Friday") and act on it.

### Gaps
- No primary 2025-2026 lab source gives a definitive recommendation on plan-and-execute versus ReAct for conversational agents. The quantitative evidence comes from 2023-2024 research on multi-hop question answering, not sales.
- The LangChain planning-agents post itself could not be fetched.

---

## 5. Tool design: what makes good tools for agents

### Takeaway
Tools are a **user interface for the model** and deserve as much design effort as a human UI. Labs converge on: a few well-scoped, non-overlapping tools that match real workflows (not raw API endpoints); clear names and descriptions written like instructions for a new hire; token-efficient outputs with meaningful context; mistake-proof parameters; and testing tools with evals. Tool count matters less than **overlap and ambiguity**.

### Cited Findings
- Invest as much effort in the agent-computer interface (ACI) as in human interfaces. Put yourself in the model's shoes. Include example usage, edge cases, input formats, and boundaries from other tools. Apply **poka-yoke** (mistake-proofing). Example: switching to absolute file paths fixed a recurring error, after which the model "used them flawlessly." — [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- "Tools are a new kind of software which reflects a contract between deterministic systems and non-deterministic agents." — [Anthropic, Writing effective tools for AI agents (Sep 11, 2025)](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Principles from that post:
  - **Choose the right tools**: a few targeted tools for high-impact workflows; more tools aren't always better.
  - **Consolidate**: e.g. one `schedule_event` instead of list-users + list-events + create-event; `search_contacts` instead of `list_contacts`; `get_customer_context` instead of `get_customer_by_id` + `list_transactions` + `list_notes`.
  - **Namespace** tools by service (e.g. `asana_search`).
  - **Return meaningful context**: natural-language names over UUIDs, optionally with a `response_format` (concise/detailed) parameter.
  - **Token efficiency**: pagination, filtering and truncation with sensible defaults (Claude Code caps tool responses at 25,000 tokens by default), plus actionable error messages.
  - **Prompt-engineer descriptions**: write them like you would for a new hire, with unambiguous parameter names (`user_id` not `user`).
  — [Anthropic, Writing effective tools](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Evaluate tools with realistic multi-step tasks and verifiable outcomes. Track accuracy, runtime, tool calls, tokens and tool errors, then review transcripts because "what agents omit in their feedback and responses can often be more important than what they include." — [Anthropic, Writing effective tools](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Rewriting flawed tool descriptions (with Claude's help) cut task completion time by 40% in Anthropic's research system. — [Anthropic multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system)
- "Bloated tool sets" with ambiguous choices are a common failure mode: "If a human engineer can't definitively say which tool should be used in a given situation, an AI agent can't be expected to do better" (paraphrased in fetched summary). Keep a "minimal viable set." — [Anthropic, Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- OpenAI tool types: **Data** (query a CRM, read documents, search), **Action** (send texts, update a CRM record, hand a ticket to a human), **Orchestration** (other agents as tools). — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- OpenAI on tool count: "The issue isn't solely the number of tools, but their similarity or overlap. Some implementations successfully manage more than 15 well-defined, distinct tools while others struggle with fewer than 10 overlapping tools." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- OpenAI tool safeguards: rate each tool **low/medium/high risk** by read-only vs write access, reversibility, permissions and financial impact. Use the rating to trigger pauses or human escalation before high-risk calls. — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- **MCP**: provides standardized connections to services such as Slack, GitHub and Asana, handling authentication and API calls. — [Claude blog, Agent SDK](https://claude.com/blog/building-agents-with-the-claude-agent-sdk). MCP tool annotations can mark destructive or open-world actions. — [Anthropic, Writing effective tools](https://www.anthropic.com/engineering/writing-tools-for-agents). The Claude SDK defers MCP tool schemas by default ("tool search") because many servers with many tools "can consume significant context before the agent does any work." Read-only tools can run in parallel, while state-changing tools run one at a time. — [Claude Agent SDK docs](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)

### Inferences
- For a WhatsApp CRM agent, the tool lesson points to a small set of business-level tools rather than one tool per database table. For example: `get_lead_context` (history + stage + notes in one call), `update_lead` (stage/fields), `schedule_followup`, `check_price_or_availability`, `handoff_to_human`. Risk-rate them: sending a message, offering a discount or cancelling an order are "high" and should be gated.

### Gaps
- No lab gives a hard maximum tool count. OpenAI's "more than 15 vs fewer than 10" is anecdotal.

---

## 6. Single agent vs multi-agent: when is multi-agent worth it, and what does it cost?

### Takeaway
All three camps converge more than their headlines suggest. **Default to one agent with good tools**. Multi-agent pays off mainly for **read-heavy, parallelizable, high-value** work such as broad research. It burns roughly **15x the tokens of a chat**, and it breaks down when agents must share context or make interdependent decisions (writing code, writing anything coherent). Cognition's 2026 follow-up keeps the core warning and allows only narrow setups: helpers that read or review, while a single agent does all the writing.

### Cited Findings

**OpenAI**
- "Our general recommendation is to maximize a single agent's capabilities first... often a single agent with tools is sufficient." Split when (a) **complex logic**: prompts have many if-then-else branches and templates get hard to scale; or (b) **tool overload**: tools overlap and better descriptions don't fix it. — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- "While it's tempting to immediately build a fully autonomous agent with complex architecture, customers typically achieve greater success with an incremental approach." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)
- Two multi-agent patterns:
  - **Manager (agents as tools)**: a central agent calls specialists as tools and keeps control of the user conversation. It is "ideal for workflows where you only want one agent to control workflow execution and have access to the user."
  - **Decentralized handoffs**: a one-way transfer of control plus conversation state to another agent. The example is a triage agent routing to Technical Support / Sales / Order Management agents, "especially effective for scenarios like conversation triage."
  — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)

**Anthropic**
- Orchestrator-worker research system (Opus 4 lead + Sonnet 4 subagents) beat single-agent Opus 4 by **90.2%** on an internal research eval. — [Anthropic multi-agent research (Jun 13, 2025)](https://www.anthropic.com/engineering/multi-agent-research-system)
- Cost: agents use about **4x** the tokens of chat; multi-agent systems about **15x**. On BrowseComp, three factors explained 95% of performance variance, with **token usage alone explaining 80%**. Multi-agent mostly works by spending more tokens in parallel. — [Anthropic multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system)
- Poor fit: tasks needing shared context or many dependencies between agents; "most coding tasks"; real-time coordination between agents; low-value tasks where the token cost isn't justified. — [Anthropic multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system)
- Delegation lesson: subagents need a clear objective, output format, tool guidance and task boundaries, or they duplicate work. — [Anthropic multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system)
- Subagents are a context-management tool. They work in clean context windows and return condensed summaries of often 1,000-2,000 tokens. — [Anthropic, Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents). "A subagent returns only its final response, so your main agent's context grows by a summary, not by the subtask's transcript." — [Claude Agent SDK docs](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)

**Cognition (Devin)**
- "Don't Build Multi-Agents" by Walden Yan, June 12, 2025. Its core argument is that context engineering matters more than agent count. *(The cognition.ai and cognition.com pages refused connection; the points below come from search snippets and secondary write-ups.)* — [Cognition, Don't Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents)
- Two principles: (1) **share context**, meaning full agent traces, not just the task message; (2) **actions carry implicit decisions**, so parallel agents making conflicting assumptions produce bad results. Example: one subagent builds a Flappy Bird background and another builds the bird, and the two pieces look like they come from different games. Recommendation: a **single-threaded linear agent**. For very long tasks, use a context-compression model; Cognition trained a dedicated one. Yan: "With any agentic system, lots of actions can basically carry these implicit decisions being made." — [jxnl.co summary of Cognition's reasoning (Sep 11, 2025)](https://jxnl.co/writing/2025/09/11/why-cognition-does-not-use-multi-agent-systems/) *(secondary)*
- Tools such as Claude Code constrain subagents to read-only investigation that reports back to the main agent, rather than making decisions. — [jxnl.co](https://jxnl.co/writing/2025/09/11/why-cognition-does-not-use-multi-agent-systems/) *(secondary)*
- Follow-up "Multi-Agents: What's Actually Working" (Apr 22, 2026). It endorses narrower setups where extra agents contribute intelligence but **writes stay single-threaded**. The lead example is a coding agent paired with a separate review agent that doesn't share its context. Parallel-writer swarms reportedly still lack meaningful adoption. Commentators read it as sharpening the 2025 stance, not reversing it. *(Full text not retrieved; from search snippets and secondary summaries.)* — [Cognition, Multi-Agents: What's Actually Working](https://cognition.com/blog/multi-agents-working)

**LangChain's reconciliation**
- Harrison Chase (Jun 16, 2025): the Cognition and Anthropic posts agree on two lessons. **Context engineering is critical**, and **read-heavy multi-agent systems are easier than write-heavy ones** (Anthropic's subagents research in parallel, but one agent writes the report). Multi-agent helps when tasks are parallelizable, breadth-first, exceed one context window, and are valuable enough to justify the tokens. Quotes: "Agents are stateful and errors compound"; "there is not a 'one-size-fits-all' solution." — [LangChain, How and when to build multi-agent systems](https://www.langchain.com/blog/how-and-when-to-build-multi-agent-systems)

### Inferences
- For a WhatsApp sales agent, the evidence points to **one agent owning the customer conversation**. Every message to the customer is a "write" carrying implicit decisions about tone, price and promises, and splitting that across agents risks the Flappy Bird problem: inconsistent voice or contradictory offers.
- Acceptable helpers fit the "read-only / reviewer" pattern: a classifier/router, a safety or guardrail checker, a reviewer that checks a draft against the playbook, or a background researcher. None of them talks to the customer directly. OpenAI's **manager pattern** (one agent keeps the user) fits better than decentralized handoffs, unless the handoff is to a human.
- **Cost analogy:** multi-agent is like assigning a team of five to a job one person could do. It is faster and more thorough for big research jobs, but you pay five salaries and they have to coordinate.

### Gaps
- Could not read Cognition's posts directly; quotes are via secondary sources.
- No lab publishes multi-agent vs single-agent results specifically for sales or customer-service chat.

---

## 7. State machines and graphs (LangGraph): why production teams use explicit state and checkpoints

### Takeaway
Long-running agents are **stateful, and errors compound**. Production teams therefore make state explicit (what stage are we in, what has been decided) and persist it in checkpoints. This lets them resume after crashes, pause for human approval, rewind and debug, and remember across sessions. LangGraph is the main framework built around this. OpenAI's and Anthropic's SDKs add the same capabilities via sessions, resume and hooks, and OpenAI argues for code-first over fully declarative graphs.

### Cited Findings
- LangGraph persistence: checkpointers "persist a thread's graph state as checkpoints" (short-term, per-conversation memory keyed by `thread_id`). Stores persist data across threads (long-term memory). Uses include conversation continuity, **human-in-the-loop**, **time travel**, and **fault tolerance**: continue a conversation, resume after interruption, recover from failure, remember across interactions. Practical notes: in-memory checkpointers lose state on restart, and checkpoints can accumulate and need pruning. — [LangGraph docs, Persistence/durable execution](https://docs.langchain.com/oss/python/langgraph/durable-execution)
- LangGraph's stated advantages (Chase, Apr 2025): durable execution with retries, short- and long-term memory, human-in-the-loop (approve or edit tool calls), "human-on-the-loop" inspection with rewind and re-run, streaming, and LangSmith observability. Workflows "make it easier to control what context reaches the model." — [LangChain blog, How to think about agent frameworks](https://www.langchain.com/blog/how-to-think-about-agent-frameworks)
- LangGraph as low-level orchestration gives control over what gets passed into the LLM, which steps run and in what order, and durable execution so agents "resume after errors rather than restart." — [LangChain, How and when to build multi-agent systems](https://www.langchain.com/blog/how-and-when-to-build-multi-agent-systems)
- Anthropic's production lessons: errors compound in long-running stateful agents, so the system **resumes from checkpoints** with retry logic instead of restarting. Full production tracing is used for debugging non-deterministic behaviour. **Rainbow deployments** shift traffic gradually so running agents aren't disrupted mid-task. — [Anthropic multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system)
- OpenAI's counterpoint: declarative graph frameworks require defining "every branch, loop, and conditional... upfront," which is visually clear but "can quickly become cumbersome" as workflows get dynamic. The Agents SDK takes "a more flexible, code-first approach." OpenAI also says "multi-agent systems can be modeled as graphs, with agents represented as nodes." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf). LangChain rebuts that LangGraph is only partly declarative, since nodes and edges are ordinary code, and that the real issue is workflows vs agents. — [LangChain blog](https://www.langchain.com/blog/how-to-think-about-agent-frameworks)
- Claude Agent SDK equivalents: sessions can be resumed (restoring full context) or forked, and a `session_store` adapter persists transcripts to your own backend for stateless/serverless hosts. Automatic compaction summarizes old history, and because "specific instructions from early in the conversation may not be preserved," persistent rules belong in a file that is re-injected every request. — [Claude Agent SDK docs](https://code.claude.com/docs/en/agent-sdk/agent-loop.md)
- Google: production agents need session management, persistent long-term memory, real-time logging "to trace agent decisions and actions," and staged rollouts (sandbox → canary → production). Without context engineering, "agents forget, repeat themselves, or miss the point entirely." — [Google Cloud blog](https://cloud.google.com/blog/products/ai-machine-learning/a-devs-guide-to-production-ready-ai-agents)
- Human intervention triggers (OpenAI): **exceeding failure thresholds** (e.g. can't understand intent after multiple attempts) and **high-risk actions** (cancelling orders, large refunds, payments) "until confidence in the agent's reliability grows." — [OpenAI guide](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf)

### Inferences
- **Analogy:** explicit state plus checkpoints is like a save-game in a video game, or a CRM deal card that any salesperson can pick up. If the system crashes or a human takes over mid-conversation, nothing is lost and nobody has to re-read the whole chat.
- A sales funnel is naturally a **state machine** (new → qualified → quoted → negotiating → won/lost, plus follow-up timers). Encoding the stages explicitly, and letting the LLM choose actions *within* a stage, is the "mostly workflow, partly agentic" blend LangChain and Anthropic recommend. It also makes outcomes measurable per stage.
- You don't need LangGraph to get these benefits. A database row per conversation holding stage, facts and next action, plus logged tool calls, provides the same checkpoint/resume/audit properties.

### Gaps
- LangGraph's "durability modes" documentation was not found on the fetched page.
- No source quantifies reliability gains from checkpointing in customer-chat settings.

---

### Cross-cutting "what labs warn against" (summary of cited warnings above)
- Starting with complex autonomous or multi-agent architectures before a simple one is proven (Anthropic; OpenAI "incremental approach").
- Frameworks that hide prompts and context (Anthropic; LangChain).
- Overlapping, bloated or poorly described tool sets (Anthropic; OpenAI).
- Multi-agent for tasks with shared context or interdependent writes (Anthropic; Cognition; LangChain).
- No limits on the loop: set turn and budget caps (Claude Agent SDK) and stopping conditions (Anthropic).
- No human escalation for high-risk or irreversible actions (OpenAI).
- Overly long context: "context rot" reduces recall as the context grows. Aim for "the smallest possible set of high-signal tokens" and "do the simplest thing that works." — [Anthropic, Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Evaluating only final answers. Evaluate trajectories (Google), judge outcomes with an LLM rubric, and start with about 20 real queries (Anthropic). — [Google Cloud blog](https://cloud.google.com/blog/products/ai-machine-learning/a-devs-guide-to-production-ready-ai-agents); [Anthropic multi-agent research](https://www.anthropic.com/engineering/multi-agent-research-system)
