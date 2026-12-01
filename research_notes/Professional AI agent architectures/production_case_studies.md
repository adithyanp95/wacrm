# Production Conversational AI Agents for Customer Service and Sales: Case Studies (2024-2026)

Research date: 2026-11-27. Almost every metric below comes from a vendor or from the company that deployed the agent. Treat them as vendor claims unless a source is marked independent (press, tribunal ruling). Older (2024) items are labelled.

## Q1. How do leading companies structure their customer-facing agents (procedures, tools, knowledge, guardrails, handoff)?

### Takeaway
The leading platforms (Intercom Fin, Sierra, Decagon, Salesforce Agentforce) have all settled on one pattern. Each workflow is a natural-language "procedure" or SOP with an entry trigger. The steps inside it are backed by deterministic tools/API calls and controls. A knowledge base handles FAQ answers, and supervisors, guardrails and explicit escalation rules sit on top. The big shift in 2025-2026 is adding determinism (compiled scripts, if/then logic, required action order) on top of free LLM reasoning, not giving the LLM more freedom.

### Cited Findings

**Intercom Fin**
- Fin 3 (announced Oct 2025) introduced "Procedures", which let companies set Fin up for complex, multi-step queries. Intercom says the average resolution rate across its 6,000+ customers reached 66% after Fin 2 launched, and that over 20% of customers get above 80% — [Intercom blog, "What's new with Fin 3"](https://www.intercom.com/blog/whats-new-with-fin-3/) (via search snippet; full page fetch failed)
- Earlier, in the Fin 2 era, Intercom cited a 51% average resolution rate "out of the box", up to 86% for some customers — [Intercom Fin 2 keynote](https://www.intercom.com/blog/videos/meet-fin-2-ai-agent-keynote/); [Anthropic/Claude customer story on Intercom](https://claude.com/customers/intercom)
- Later Intercom pages cite a 76% average resolution rate and say the average rises about 1% per month. The pages are undated and probably from 2026 — [Fin Dreamforce page](https://fin.ai/drlp/dreamforce); [fin.ai, "Introducing Fin 4"](https://www.fin.ai)
- Independent-ish data point: a G2 reviewer (Aug 2025) said resolution typically runs about 50–65% in practice. Intercom's own fintech page cites about 70% over 12 weeks for one customer — [G2 Fin reviews](https://g2.com/products/fin-by-intercom/reviews?page=4); [Intercom fintech solutions](https://www.intercom.com/solutions/fintech)
- Intercom's own support team says it automated 81% of its customer service while improving CX — [Intercom blog, "Transformation in action"](https://www.intercom.com/blog/automate-customer-service-while-improving-customer-experience/)

**Sierra**
- Sierra describes Agent OS as an operating system that defines how the agent should behave, connects it *deterministically* to the systems and data it needs to act, and turns every interaction into a source of learning — [ZenML LLMOps database summary of Sierra talk](https://www.zenml.io/llmops-database/building-production-grade-customer-experience-agents-at-enterprise-scale)
- "Journeys" is a no-code layer built on natural language and standard operating procedures. It compiles deterministically down to Agent SDK code, and most agent development has shifted to this layer — [ZenML summary](https://www.zenml.io/llmops-database/building-production-grade-customer-experience-agents-at-enterprise-scale); Agent OS 2.0 / Agent Studio 2.0 introduced Journeys — [Sacra on Sierra](https://www.sacra.com/c/sierra)
- Sierra's Agent SDK lets developers "declaratively specify agent behavior". Agents are also governed by "supervisory LM models" that keep performance consistent and predictable — [Sierra blog, "Benchmarking AI agents" (τ-bench, 2024)](https://sierra.ai/blog/benchmarking-ai-agents)
- τ-bench (Sierra, 2024) tests agents against simulated users and APIs under domain policies. Its pass^k metric measures whether the agent succeeds *consistently* across k repeated runs, so it captures reliability, not one-off success — [Sierra τ-bench blog](https://sierra.ai/blog/benchmarking-ai-agents); [Sierra, "τ-bench shaping development"](https://sierra.ai/uk/blog/tau-bench-shaping-development-evaluation-agents)
- Sept 2026: Sierra open-sourced Hyper-τ-bench, which tests whether AI *developer* agents can build customer-service agents. The best automated configuration passed 23.9% of held-out tasks, against 82.2% for an engineer paired with a frontier model — [Unite.ai](https://unite.ai/sierra-open-sources-hyper-tau-bench-a-benchmark-for-agent-construction)
- Outcome-based pricing (Dec 2024): Sierra is paid only when the agent completes an agreed outcome, such as a resolved conversation, a saved cancellation, an upsell/cross-sell or a purchase. Unresolved and escalated conversations generally incur no charge. Routing/greeter interactions can be billed per conversation instead — [Sierra blog, "Outcome-based pricing for AI agents"](https://sierra.ai/blog/outcome-based-pricing-for-ai-agents)
- Sierra later admitted that outcome pricing is more complex "operationally, contractually, accounting-wise" than seat or consumption pricing. Sacra reports Sierra usually blends volume pricing for routine work with per-resolution pricing for complex work — [Sierra blog "outcomemaxxing"](https://sierra.ai/kr/blog/outcomemaxxing); [Sacra](https://www.sacra.com/c/sierra)

**Decagon**
- Agent Operating Procedures (AOPs) are "natural language instructions that compile into structured logic". Each AOP has a name and **entry conditions** (when to use it). It also has **tools** (API calls, data lookups), **metadata** (customer context), and **nodes** that combine tools and instructions at decision points — [Decagon AOP product page](https://decagon.ai/product/aop); [Decagon, "From SOPs to AOPs"](https://decagon.ai/blog/from-sops-to-agent-operating-procedures); [Decagon AOP module](https://decagon.ai/modules/aops)
- Decagon's design goals: AOPs should be fast to create and iterate on, "flexible yet durable", and have guardrails for sensitive operations. AOPs are versioned in Git, and the platform logs the reasoning behind each decision — [Decagon AOP page](https://decagon.ai/product/aop); [Decagon, "Why we built AOP"](https://decagon.ai/blog/why-we-built-aop)
- Initial AOP implementation typically takes 3–6 weeks from kickoff to production (vendor claim). AOP templates now offer starting points for common use cases — [Decagon resources](https://decagon.ai/resources/aop-the-future-of-cx)

**Salesforce Agentforce**
- The Atlas Reasoning Engine works like a ReAct-style planner. It first filters topics using agent variables, then the LLM picks the "focus topic" that best matches user intent. Atlas then filters and sequences the actions within that topic — [Salesforce Developers blog, "Hybrid reasoning with Agent Script" (Oct 2025)](https://developer.salesforce.com/blogs/2025/10/introducing-hybrid-reasoning-with-agent-script)
- Actions run through Apex, API calls, Flows, prompt templates or predictive models. Instructions can set guardrails on tone, required order of actions, prerequisites, and when to escalate to humans — [Salesforce Agentforce legacy guide](https://www.salesforce.com/agentforce/legacy-guide/?bc=OTH)
- Agent Script (Oct 2025) is a declarative language that compiles into an "Agent Graph" consumed by Atlas. It allows if/then conditionals, direct references to actions and variables, and hooks that run actions or gather context *before* the LLM reasoning loop — [Salesforce Developers blog](https://developer.salesforce.com/blogs/2025/10/introducing-hybrid-reasoning-with-agent-script)
- Salesforce publishes a "levels of determinism" framework and a "doomprompting" post, which argue against endlessly tweaking prompts in favour of structured, deterministic controls — [Salesforce, "Five levels of determinism"](https://www.salesforce.com/agentforce/levels-of-determinism/); [Salesforce blog, "Doomprompting"](https://salesforce.com/blog/doomprompting/)
- Terminology change: from April 2026 "Topics" are called "Subagents" and the Topic Selector is called the "Agent Router" — [Salesforce Agentforce legacy guide](https://www.salesforce.com/agentforce/legacy-guide/?bc=OTH)

**Klarna (2024 launch, 2025 partial walk-back)**
- Feb 2024 (older item): the OpenAI-powered assistant handled 2.3M conversations, two-thirds of customer-service chats, in its first month. Klarna said that equalled the work of 700 full-time agents, with satisfaction "on par" with humans. It projected (not realised) a $40M profit improvement in 2024 — [Klarna press release](https://www.klarna.com/international/press/klarna-ai-assistant-handles-two-thirds-of-customer-service-chats-in-its-first-month/); [OpenAI Klarna case](https://openai.com/index/klarna)
- Resolution time was reported as under 2 minutes, against 11 minutes before — [Entrepreneur](https://www.entrepreneur.com/business-news/klarna-says-its-ai-assistant-does-the-work-of-700-people/470405)
- May 2025: the CEO said AI chat was cheaper but produced "lower quality" service. Klarna began recruiting human agents again in an "Uber-type" remote model aimed at students, rural people and Klarna users — [Bloomberg, May 8 2025](https://www.bloomberg.com/news/articles/2025-05-08/klarna-turns-from-ai-to-real-person-customer-service); [Entrepreneur](https://www.entrepreneur.com/business-news/klarna-ceo-reverses-course-by-hiring-more-humans-not-ai/491396); [CX Today](https://www.cxtoday.com/contact-center/klarna-grapples-with-ai-led-customer-service-pivots-to-an-uber-type-of-setup/)
- Conflicting framing: CMSWire quotes the CEO saying reports of a pullback are false. In this version AI is getting *more* work, and humans handle higher-end conversations that were previously outsourced — [CMSWire](https://www.cmswire.com/contact-center/klarna-ceo-were-giving-ai-more-customer-service-work-not-less/) (title/snippet only; fetch returned 403)

### Inferences
- The common architecture is: **router/intent → procedure (natural-language SOP + entry conditions) → deterministic tool calls for anything that touches money/policy/data → knowledge-base retrieval for FAQ → supervisor/guardrail checks → explicit escalation rules**. A small WhatsApp agent can copy this with plain code. Possible procedures: "new Meta-ads lead", "pricing question", "book a call", "existing client support". Each would have clear entry conditions and fixed facts, so prices and offers come from data, not from the LLM.
- Vendors reached for determinism because LLM freedom alone was not reliable enough. pass^k (consistency) is a better test for a sales agent than "did it work once".
- Klarna shows that resolution-rate or cost metrics can look great while quality falls. Measure outcomes such as booked calls, closed deals and complaints, not just "chats handled".

### Gaps
- Could not fetch the full Fin 3 page. Fin's per-resolution price (widely reported as $0.99) was not verified in this session.
- No independent (non-vendor) audit of Fin, Sierra or Decagon resolution rates was found.
- Specific Sierra customer results (e.g., named brands' resolution or CSAT numbers) were not retrieved.

## Q2. How do AI sales / SDR / lead-qualification agents qualify, decide next step, book, and follow up, and what WhatsApp rules constrain proactive messaging?

### Takeaway
WhatsApp-native lead agents (respond.io, Meta's own Business AI/Business Agent) follow one pattern. They ask qualifying questions and write the answers (budget, timing, interest) into CRM fields, then hand qualified leads to a human with the history attached. They re-engage silent leads on a timer set in the agent's instructions. WhatsApp's 24-hour customer service window is the hard constraint. After 24h without a user message, only pre-approved template messages can be sent, and they are charged. Leads from Click-to-WhatsApp ads get a free window of up to 7 days.

### Cited Findings

**WhatsApp Business Platform rules (Meta official docs)**
- Every user message or call opens or resets a 24-hour "customer service window". Businesses can send free-form (non-template) messages only while it is open. When it is closed, they can only send template messages — [Meta, Pricing on the WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- Messages may only be sent to users who have opted in to receive messages from the business — [Meta pricing doc](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- Since July 1, 2025 billing is per delivered message (by category and market), replacing conversation-based pricing — [Meta pricing doc](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing); July 2025 was a hybrid billing month — [Gupshup docs](https://docs.gupshup.io/docs/pricing-updates-on-the-whatsapp-business-platform)
- **Free Entry Point (FEP) window, key for a Meta Ads agency:** a user who messages from a Click-to-WhatsApp ad (Android/iOS) opens a window that "may remain open for up to 7 days". Marketing, utility, authentication and service messages are free inside it, but Meta Business Agent messages are still charged — [Meta pricing doc](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- Marketing templates are always charged. Utility templates sent inside an open window were free from July 1, 2025, but are **charged from October 1, 2026**. Service messages were free from Nov 1, 2024 to Sep 30, 2026. From Oct 1, 2026 the first 1,000 per phone number per month are free and the rest are charged — [Meta pricing doc](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
- **India-specific:** the India marketing rate rose on Jan 1, 2026. Eligible India-based customers must migrate messaging accounts to INR billing by Dec 31, 2026, and non-INR accounts stop receiving delivery from Jan 1, 2027. Rates can only change on the first day of a quarter, with at least one month's notice. A "max price" setting exists for marketing messages — [Meta pricing doc](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)

**Meta's own agent on WhatsApp (India)**
- Bloomberg (Jun 2024, older item) reported that WhatsApp would first test a business AI assistant in India and Singapore — [Bloomberg](https://www.bloomberg.com/news/articles/2024-06-06/meta-s-whatsapp-is-adding-a-new-ai-assistant-for-businesses)
- May 14, 2026: Meta launched "Business AI" in the WhatsApp Business *app* for Indian SMBs. It answers FAQs about products, pricing, discounts and shipping, recommends products, captures leads, books appointments and "helps close sales" 24/7. It learns from the business profile and catalog, and can also learn from uploaded documents and tone. The owner can take over any chat, adjust it, or turn it off. Meta says it is available in "all native Indian languages" (no language list; Malayalam/Manglish not confirmed). UPI in-chat payments are "coming soon". No price was stated — [Meta India Newsroom](https://about.fb.com/news/2026/05/introducing-business-ai-on-whatsapp-for-small-businesses-in-india/)
- Meta-cited SMB results (vendor/testimonial): The Purple Sunset (gifting) handles 60–70 daily queries, closes 6–7 orders a day via the AI, and reports +40% sales. Soil Concept reports an "80–90% conversion rate" after adding 24/7 support (undefined metric). A Kantar 2025 study found 91% of online Indian adults chat with a business weekly — [Meta India Newsroom](https://about.fb.com/news/2026/05/introducing-business-ai-on-whatsapp-for-small-businesses-in-india/)
- June 2026: Meta's AI agent for WhatsApp Business became available globally. It answers questions, recommends products, books appointments, qualifies leads and reroutes to a person when needed — [TechCrunch, Jun 3 2026](https://www.techcrunch.com/2026/06/03/metas-ai-agent-for-whatsapp-business-is-now-available-globally/)
- July 2026: the "Meta Business Agent" launched in India at Meta's Mumbai summit, with a waitlist via WhatsApp — [India TV News](https://www.indiatvnews.com/technology/news/whatsapp-launches-meta-business-agent-in-india-ai-assistant-to-help-businesses-automate-customer-support-2026-07-08-1047580); [FoneArena](https://www.fonearena.com/blog/486979/whatsapp-meta-business-agent-india-24-7-customer-interactions.html). Meta's Hindi page describes it as free now, with paid tiers planned — [WhatsApp Business (hi)](https://whatsappbusiness.com/hi/blog/introducing-meta-business-agent-ai/). Oct 2026 coverage positions it as a 24/7 storefront for Indian D2C brands — [YourStory](https://yourstory.com/2026/10/meta-business-agent-whatsapp-d2c-growth)

**respond.io (WhatsApp-first CRM AI agents)**
- respond.io uses a multi-agent setup: micro-agents detect intent and pull in qualification criteria. Answers (budget, timing, product interest) are saved into Contact fields during the chat. Qualified leads are assigned to a human with history attached. Not-ready leads move to a "Warm Lead" stage, and the chat closes with a summary after the final follow-up — [respond.io, AI agents for lead qualification](https://respond.io/ai-agents-for-lead-qualification); [respond.io FAQ](https://respond.io/faqs/what-is-best-whatsapp-automation-tool-for-qualification-assignment-and-follow-ups)
- Follow-up: agents re-engage quiet leads using timing and messages defined in their instructions, and scheduled follow-ups stop when the customer replies. The automotive template has a FOLLOW-UP section, e.g. send a follow-up if there is no reply after 3 hours — [respond.io automotive AI agent guide](https://respond.io/help/ai-agent-guides/how-to-use-ai-agents-for-automotive-sales); [respond.io blog](https://respond.io/blog/whatsapp-ai-chatbot-for-lead-management)

**Web-chat AI SDR: Qualified Piper**
- Salesforce's own internal Piper deployment (live April 2026) reports a 6% conversion rate, 60+ meetings booked per week, and 30 days to configure and launch (vendor/partner) — [Salesforce on Salesforce, Piper](https://www.salesforce.com/salesforce-on-salesforce/agentic-presales-qualified-piper/)
- Customer claims: Greenhouse had 15,000 conversations, 2,000 meetings, $27M *influenced* pipeline and $4M closed-won in year one. Simpro saw 4.2x meetings in a 3-month A/B test against its human BDRs. Cin7 had an 81% meetings-booked rate in month one — [Qualified Greenhouse](https://qualified.com/customers/greenhouse); [Qualified Simpro](https://www.qualified.com/customers/simpro); [Qualified Cin7](https://www.qualified.com/customers/cin7)
- Jan 2025 aggregate claim: $200M generated pipeline, 9,000+ meetings booked — [Qualified newsroom, Piper 2025](https://qualified.com/newsroom/qualified-unveils-piper-2025)

**Outbound AI SDRs (11x): cautionary**
- TechCrunch (Mar 24, 2025) reported that 11x listed logos of companies that weren't customers (ZoomInfo and Airtable said they had only run trials). Former employees put churn at 70–80% of incoming customers, many leaving at 3-month break clauses. 11x disputed this, citing 79% retention — [TechCrunch](https://techcrunch.com/2025/03/24/a16z-and-benchmark-backed-11x-has-been-claiming-customers-it-doesnt-have)

### Inferences
- For a Meta Ads agency, the **7-day Free Entry Point window from Click-to-WhatsApp ads** is the single most important rule. Free follow-ups are possible for a week after an ad-sourced lead first messages. After that, and for non-ad leads after 24h of silence, every nudge must be an approved (charged) template. Utility templates inside the window will also be charged from Oct 2026.
- Follow-up design that matches the vendors' approach: (1) timed nudges defined in the agent's instructions; (2) stop on reply; (3) a cap on the number of follow-ups; (4) move the lead to a "warm/nurture" stage with a summary; (5) switch to a template once the window closes.
- Meta's own free Business AI is now a direct alternative or competitor for Indian SMB clients. A custom agent needs to beat it on qualification depth, CRM integration and Malayalam/Manglish handling, which Meta has not explicitly confirmed.
- Inbound (warm) lead agents like Piper report much more credible results than cold-outbound AI SDRs. A Meta-ads lead agent is inbound by nature.

### Gaps
- No vendor documentation found showing an explicit BANT scoring rubric. Vendors describe "qualification criteria" in instructions without giving the scoring logic.
- Exact India per-message rates (INR) were not retrieved; check Meta's current rate card.
- Wati, Gupshup, Yellow.ai and Artisan agent internals and results were not researched within the tool budget.
- No source confirmed Malayalam or code-mixed (Manglish) support quality in any vendor agent.

## Q3. What metrics are reported, and what failures and lessons have been published?

### Takeaway
The headline metrics are resolution rate (Fin: 51% rising to 66–76% average), share of chats handled (Klarna: two-thirds), handle time (Klarna: 11 to under 2 minutes) and meetings or pipeline (Piper). All are vendor-reported, and definitions vary. The well-documented failures are hallucinated policies (Air Canada 2024, Cursor 2025), quality loss from over-automation (Klarna 2025) and inflated vendor claims (11x 2025). The legal lesson is that a business is liable for what its bot says.

### Cited Findings
- **Air Canada (Feb 14, 2024, older item):** in *Moffatt v. Air Canada* (2024 BCCRT 149), the BC Civil Resolution Tribunal ordered Air Canada to pay about C$812. Its chatbot had wrongly said bereavement fares could be claimed retroactively. The tribunal rejected the argument that the chatbot was a separate entity, found negligent misrepresentation, and said Air Canada "did not take reasonable care" to ensure the bot was accurate — [CBC](https://www.cbc.ca/amp/1.7116416); [American Bar Association](https://www.americanbar.org/groups/business_law/resources/business-law-today/2024-february/bc-tribunal-confirms-companies-remain-liable-information-provided-ai-chatbot/)
- **Cursor / Anysphere (Apr 2025):** its AI support bot "Sam" invented a one-device-per-subscription policy to explain unexpected logouts, which were actually a bug from a security update. Users publicly cancelled subscriptions. The co-founder called it an "incorrect response from a front-line AI support bot", and Cursor now labels AI-generated support replies — [The Register](https://www.theregister.com/2025/04/18/cursor_ai_support_bot_lies/); [Fortune](https://fortune.com/article/customer-support-ai-cursor-went-rogue/); [AI Incident Database #1039](https://incidentdatabase.ai/cite/1039/)
- **Klarna (May 2025):** over-automation lowered quality and led to rehiring humans (see Q1) — [Bloomberg](https://www.bloomberg.com/news/articles/2025-05-08/klarna-turns-from-ai-to-real-person-customer-service)
- **11x (Mar 2025):** inflated customer and ARR claims and high churn for AI SDRs (see Q2) — [TechCrunch](https://techcrunch.com/2025/03/24/a16z-and-benchmark-backed-11x-has-been-claiming-customers-it-doesnt-have)
- Metric definitions vary. Piper figures mix "influenced" and "sourced" pipeline, and Meta's Soil Concept "80–90% conversion" is undefined — [Qualified Greenhouse](https://qualified.com/customers/greenhouse); [Meta India Newsroom](https://about.fb.com/news/2026/05/introducing-business-ai-on-whatsapp-for-small-businesses-in-india/)
- Sierra's τ-bench focuses on pass^k because agents that succeed once can fail on repeats of the same task — [Sierra τ-bench blog](https://sierra.ai/blog/benchmarking-ai-agents)

### Inferences
- The two hallucination cases share one root cause. The bot answered a policy question from its own generation instead of a verified source, and had no "I don't know → hand to human" path. For a sales agent the dangerous outputs are prices, discounts, guarantees ("guaranteed leads/ROAS"), timelines and refund terms. These should come only from fixed data or tools, never be improvised.
- An Indian SMB is unlikely to face a tribunal like Air Canada did. Still, the general principle (the business owns what its bot promises) applies, and Indian consumer protection rules exist. No India-specific AI-chatbot ruling was found.
- Labelling AI replies (Cursor's fix) and fast human takeover (Meta's Business AI design) are cheap trust measures.

### Gaps
- No India-specific published failure case for a WhatsApp AI agent was found.
- No independent benchmark comparing resolution or conversion across vendors was found.

## Q4. What do vendors say makes an agent "think" rather than act as a scripted bot?

### Takeaway
Vendors define "agentic" as goal-directed reasoning over procedures: pick the right procedure from intent, decide the next action, call tools to act, and use customer context. They pair this with deterministic controls and supervisors so the reasoning stays within policy. None of them sell pure free-form LLM autonomy. The 2025-2026 message is "hybrid reasoning": LLM flexibility in conversation, deterministic execution for actions.

### Cited Findings
- Salesforce calls its approach "hybrid reasoning". Atlas lets the LLM pick the focus topic and plan actions (ReAct-style), while Agent Script adds deterministic if/then control and pre-reasoning hooks — [Salesforce Developers blog (Oct 2025)](https://developer.salesforce.com/blogs/2025/10/introducing-hybrid-reasoning-with-agent-script); its "levels of determinism" framework lets builders choose how much the LLM decides — [Salesforce](https://www.salesforce.com/agentforce/levels-of-determinism/)
- Sierra's Agent OS defines behaviour, connects deterministically to systems so the agent can *act*, and turns each interaction into learning. Supervisory models add consistency — [ZenML summary](https://www.zenml.io/llmops-database/building-production-grade-customer-experience-agents-at-enterprise-scale); [Sierra τ-bench blog](https://sierra.ai/blog/benchmarking-ai-agents)
- Decagon's AOPs: natural-language SOPs ("flexible yet durable") compiled into structured logic. They include customer metadata (memory/context) and tools at decision nodes, plus logged reasoning per decision — [Decagon AOP](https://decagon.ai/product/aop)
- Intercom positions Procedures as what lets Fin handle complex, multi-step queries, not just FAQ answers — [Intercom Fin 3 blog](https://www.intercom.com/blog/whats-new-with-fin-3/)
- Sierra ties pricing to outcomes (resolution, saved cancellation, upsell), so the agent is explicitly optimised toward a business goal rather than message volume — [Sierra outcome pricing](https://sierra.ai/blog/outcome-based-pricing-for-ai-agents)
- respond.io's micro-agents detect intent, load the relevant qualification criteria, write to CRM fields and decide whether to hand off or nurture. Memory is the contact record plus conversation history — [respond.io](https://respond.io/ai-agents-for-lead-qualification)

### Inferences
- In vendor usage, an agent that "thinks" has five things: (1) a goal per conversation, e.g. a booked call; (2) a choice of next step from a defined set (ask a qualifying question, answer, book, hand off, nurture, follow up later); (3) tools that do real things (CRM update, calendar booking); (4) memory of the customer across sessions (CRM fields, summaries); (5) hard guardrails on facts and policy.
- A scripted bot follows a fixed tree. A production agent follows a *procedure* but chooses its path based on what the lead says. The procedures are still written by the business owner in plain language, which suits a non-developer owner.

### Gaps
- No vendor published a controlled comparison of "agentic" against scripted-flow conversion rates.
- How vendors implement long-term customer memory (beyond CRM fields and conversation history) is not documented in the sources retrieved.
