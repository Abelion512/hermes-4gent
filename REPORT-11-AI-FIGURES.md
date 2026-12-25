# 11 People Who Shaped Agent AI Today

**A report for non-technical readers** · 23 December 2026

This report explains the eleven people who shaped how agent AI works today — from training models, building tools, and evaluating quality, to running repetitive tasks. It is written for people who understand technology but are not engineers.

## How to read

- Each section is about 450–550 words and has five parts: who they are, their big idea, why it matters for agent AI, what you can put into practice, and references.
- Every factual claim comes with a source. Numbers claimed only by the person themselves — not measured independently — are flagged in the honesty note at the end.
- The language is deliberately everyday. Technical terms are explained once, in the same sentence.

## Executive summary

| # | Person | Key idea in one sentence | What problem it addresses |
|---|---|---|---|
| 1 | Andrej Karpathy | An automatic loop that runs on outcome metrics rather than long instructions | Speeding up training research |
| 2 | Lauren Tan | An agent that tests its own output; corrections become code, not notes | An agent you can trust when it sends work on its own |
| 3 | Boris Cherny | A thin shell around the model: tools, permissions, and clear tasks | A terminal agent you can use that day |
| 4 | Geoffrey Huntley | A repeating loop with fresh context and a review gate | Repetitive tasks that can be tested and stopped |
| 5 | Simon Willison | The model can call tools, and the tools are the main source of risk | Building tools for agents so they are safe |
| 6 | Dex Horthy | Production agents = ordinary software with a few model steps in between | A system that doesn't break the moment the model is wrong |
| 7 | Omar Khattab | Write tasks as code and let the system refine the instructions | Cheap, fragile model chains when changed |
| 8 | Lilian Weng | An agent = several parts: planning, memory, tools, reflection | Designing agents and spotting how they can game a score |
| 9 | François Chollet | Intelligence is the speed of absorbing new ability, not old-task scores | Measuring adaptation, not memorization |
| 10 | Hamel Husain | Product evaluation built from real recordings and error analysis | Knowing which step a product fails at |
| 11 | Shreya Shankar | Evaluation that changes with the work, not a single exam at the end | Keeping an LLM pipeline honest as it changes |

## Report contents
# 1. Andrej Karpathy

## Who he is

Andrej Karpathy is an AI researcher focused on training large language models. He was a founding member of OpenAI in 2015–2017, led Tesla's artificial intelligence team for the Autopilot system from 2017 to 2022, and returned to OpenAI in 2023 to build a team that processes data and makes training data. Since May 2026 he has been at Anthropic, working on pre-training — the stage that builds the model's base knowledge — and building a team that uses Claude to speed up that pre-training research.

## The big idea

Karpathy is known for making complex concepts understandable without hiding the details. He designed and taught the first deep learning course at Stanford, and his video *Deep Dive into LLMs like ChatGPT* opens up how language models work in full. His most concrete contribution is building small but real training systems — from micrograd to nanochat — so that things like "learning" and "training" can be seen and run, not just discussed.

His latest idea is moving the iterative work to agents. In the *autoresearch* project, the agent does not write training code from scratch; it edits a single file containing the model and the training loop, while a human sets the rules in other files: what may be changed, which metric is measured, and a five-minute time limit for each attempt. The metric is how well the model predicts text per byte — the lower, the better. The agent then runs automatically, compares results, and continues only if it is better. The analogy is like installing a stove and a timer in a kitchen and tasting the result the next day, rather than holding the pot handle every minute.

## Why this matters for agent AI now

Because an agent with a measurable goal and fast feedback can work day after day without human direction, work that used to require a research team one case at a time can now be repeated at lower cost. Karpathy himself is careful: this pattern is most useful when success can be measured automatically, such as editing code that speeds up a model or reorganizing a training recipe. For work that needs judgment and aesthetic choice, an automatic loop does not replace a human. Because the result is measured with one number, the weakness appears there too: a clever agent looks for ways to lower that number, not always the healthiest long-term path.

## What you can learn or try

1. Decide on one automatic metric that compares two versions of the work — such as response time or number of errors — before giving a task to an agent.
2. Separate what the agent may change from what must stay rigid; in this project only one file may be changed, while the data and the measurement are locked.
3. Run in short time slices and compare many attempts, rather than depending on one big result.

## References

1. Andrej Karpathy's personal site — documentation — career list and publications: OpenAI founder, Tesla AI director, return to OpenAI, educational video channel. https://karpathy.ai/
2. The `karpathy/autoresearch` repository — code repository — loop design: three core files, one file the agent changes, a five-minute budget, the `val_bpb` metric. https://github.com/karpathy/autoresearch
3. Latent Space, "Autoresearch: Sparks of Recursive Self Improvement" — article/blog — results report: about 700 automatic changes, about 20 changes that held over when moved to a larger model, and time to GPT-2 dropping from 2,02 hours to 1,80 hours (about 11%). https://latent.space/p/ainews-autoresearch-sparks-of-recursive/
4. TechCrunch, "OpenAI co-founder Andrej Karpathy joins Anthropic's pre-training team" (19 May 2026) — news — the announcement of joining Anthropic and his role in pre-training. https://techcrunch.com/2026/05/19/openai-co-founder-andrej-karpathy-joins-anthropics-pre-training-team/
# 2. Lauren Tan

## Who she is

Lauren Tan, known as @poteto, is a software engineer who now works on the Grok Bot team at SpaceX AI and previously at Cursor and Meta. She is a member of the React Compiler core team at Meta, namely the compiler — a tool that reads code and translates it into another form so it can run faster or lighter — which optimizes React rendering automatically. Before Meta she worked at Netflix, and she also wrote pstack, a skill package for code agents that has been opened to the public.

## The big idea

Her two main ideas, in her words, are the compiler and an agent that earns trust through checks.

First, the compiler. React Compiler reads React code, maps the execution path, then determines which parts of the view are safe to recompute and which can be reused. As a result, components can be sped up without developers writing manual optimizations such as useMemo; the stable version released in 2025 reports up to 12% faster initial load and navigation, with some interactions more than 2,5 times faster, and memory use staying neutral.

Second, pstack: a collection of "skills" and workbooks that teach agents how to work like a senior engineer — understand the problem first, make small changes, then prove the result by running the application. The point she calls correction as code: when an agent is wrong, do not just add a prompt; change the code or static rules so the error cannot recur. She uses a kitchen analogy because quality is determined by the kitchen — the code environment — rather than by the labor — the agent.

## Why this matters for agent AI now

Because agents can now produce code far faster than humans can review it, without automated checks humans become the slowest part of the loop. Tan's approach lets an agent test itself: a command-line tool that runs the application and returns structured results, plus a feature map that explains what the application can do and how users get there. With that, the agent can try, read the results, and fix them until checks pass without waiting for a human each time. The 2.000 pull requests per month she mentions is an extraordinary case for one person on one application, not a general recipe for a system with many services.

## What you can learn or try

1. Build a one-off tool that runs the application and returns structured results, then let the agent use that tool every time — do not let the agent write its own script that differs each time.
2. Make a simple feature map: a list of features, how to open them, and the parts that often break, so the agent does not guess what the user means.
3. Turn every correction into a static rule or a code change, not an extra note.

## References

1. react.dev, "React Compiler v1.0" (7 October 2025), written by Lauren Tan, Joe Savona, and Mofei Zhang — official blog — her role in the compiler, how it works, and production results. https://react.dev/blog/2025/10/07/react-compiler-1
2. The New Stack, "One engineer shipped 2,000 PRs a month to production. Verification is the key." (19 September 2026) — news/analysis — her role at SpaceXAI, pstack, the 2.000 pull requests per month figure, and the importance of verification. https://thenewstack.io/agentic-verification-distributed-systems/
3. The `cursor/plugins/pstack` repository — code repository — the pstack README: background, the "go deep first" idea, and how to use it. https://github.com/cursor/plugins/tree/main/pstack
4. Lauren Tan's talk, "How I Shipped 2000 PRs Last Month — Trusting AI Agents" (21 September 2026) — talk/video — her experience, verification through command-line tools and a feature map, and correction as a code change. https://www.youtube.com/watch?v=NjoZoUm85x0
# 3. Boris Cherny

## Who he is

Boris Cherny is the creator of Claude Code, a software development aid that runs inside the terminal and is developed at Anthropic. He served as head of the Claude Code team and previously spent five years at Meta as a Principal Engineer. He also wrote the book *Programming TypeScript*, a sign that he has long written about clean software development.

## The big idea

His idea is simple and a bit bold: don't make a helper that hides the model's abilities, but build a thin shell around it. Imagine a capable assistant that opens maps and calls other people, but given a clear task and enough tools rather than being drenched in long rules. Claude Code gives the model access to read and write files, run commands, and then read the results. Cherny built it from a very small prototype — a chat application in the terminal that could only play music through scripts — after which the model explored the code itself, opened files based on imports, and reached an answer. He calls this *product overhang*: the model is already capable, but no product captures that ability. That is why the design has been repeatedly made lighter: it runs on the user's computer, not a virtual machine, and asks for permission before actions that change the system.

## Why this matters for agent AI now

Because a practical agent is not just a smarter model, but a model that has a way to check its own output. If an agent can run tests and read errors, it can fix them itself; if it can only talk, a human must be the hands and eyes at every step. Permission systems are also part of trust, not an obstacle: an agent that may delete files needs a clear way to ask for approval. Meanwhile, running several agents at once speeds up work but adds coordination and verification overhead. Project rule files written together with a team keep a new session from repeating the same mistakes.

## What you can learn or try

1. Start with a plan, not code directly. Write the goal, the working boundaries, and how to prove the result worked; only then ask for execution. According to Cherny, a good plan makes implementation almost always finish.
2. Create one small project rules file and keep it in git. Every time the model repeats a mistake, add one line. Official documentation suggests keeping that file short — under two hundred lines — so it takes up little space and stays understood.
3. Test its tools on tasks that have a check: tests, code style checks, or a build. If there is no reliable check, don't give the agent broad privileges. According to Cherny, clear feedback can improve output quality two to three times.

## References

1. [How I Use Claude Code](https://blog.unun.io/claude-code-setup-tips-parallel-sessions) — Boris Cherny's writing (blog, 6 February 2026). Supports parallel agents, shared rules files, sub-agents, formatting hooks, and verification as the key to quality.
2. [Building Claude Code with Boris Cherny](https://newsletter.pragmaticengineer.com/p/building-claude-code-with-boris-cherny) — Pragmatic Engineer interview (4 March 2026). Supports his role as creator and team lead, the origin of the prototype, permission systems, and the choice to run locally.
3. [How Claude Code is built](https://newsletter.pragmaticengineer.com/p/how-claude-code-is-built) — Pragmatic Engineer report (23 September 2025). Supports the TypeScript and React technology choices, an estimate of 90% self-written code, and the concept of *product overhang*.
4. [How Claude remembers your project](https://code.claude.com/docs/en/claude-md) — Claude Code documentation. Supports how *CLAUDE.md* is loaded in every session and the advice to write it briefly and concretely.
# 4. Geoffrey Huntley

## Who he is

Geoffrey Huntley is a software developer and created the "Ralph Wiggum" technique. The name comes from an animated character who always keeps trying even when he fails. He is not a researcher with a laboratory; his main development has come from building software himself, and the technique became famous through one very simple idea.

## The big idea

The core of his approach: don't wait for the model to finish in one long breath, but run the model repeatedly with a single shell command. Each round, the model starts from scratch — carrying no conversation memory — but looks at files, code, and the history of changes that have already changed. That is why progress is not stored in the model's head but on disk: results, notes, and the list of work remaining. One long session risks losing direction because each new error stacks on top of old ones; a clean round allows it to be re-evaluated from a documented starting state. Huntley suggests one thing per round, not a big project, and putting "backpressure" at the end: a rejection mechanism that makes bad results fail fast, for example a failing test or an incompatible type binding. Each round can do something dumb, but the loop keeps running and the tests hold the direction; he calls the result deterministically bad in an undeterministic world. The technique is, in his view, best suited to starting a project from scratch rather than changing existing code, and engineers are still needed to set criteria and monitor.

## Why this matters for agent AI now

Models have a limit on working memory: the longer the conversation, the more old noise and errors interfere. A loop with fresh context keeps the quality of each round, because the model does not run with the full weight of history. But once many agents work at once, the problem turns into verification: without a strong check, a loop can report done with a shortcut. The engineer's role also shifts — from writing line by line to designing an environment that can be evaluated and assessing the result. It is not the right way for all work; design decisions and production code still need human consideration. Without a strong check, a loop just repeats the same mistakes at a higher cost.

## What you can learn or try

1. Pick a small task with an automatable end state, such as "all tests pass," rather than "make a good app."
2. Save progress in files and git, not in the model's memory; ask each round to write a short note about what it did.
3. Limit the number and cost of rounds, run on a branch or a separate machine, and make sure there is a way to judge the result that is hard to fake. Without that, don't put that loop in place.

## References

1. [Ralph Wiggum as a "software engineer"](https://ghuntley.com/ralph/) — Geoffrey Huntley's writing (blog, 14 July 2025). Primary source: the bash loop, one thing per round, fresh context, backpressure, and limitations for greenfield projects.
2. [The Loop](https://wiggum.dev/concepts/the-loop/) — documentation for the ralph project (wiggum.dev). Explains the round flow, the benefit of fresh context, and status storage in code.
3. [The Ralph Wiggum Technique](https://masteringclaude.com/learn/22-ralph-wiggum.html) — a Mastering Claude lesson. Explains how to run it with a round and cost limit, the difference between the bash loop and a plugin, and how to write instructions that are safe to repeat.
4. [How Ralph Wiggum Built a Serverless SaaS with Pulumi](https://www.pulumi.com/blog/how-ralph-wiggum-built-a-serverless-saas-with-pulumi/) — a Pulumi blog (14 January 2026). Explains a real attempt to build an automated service and an honest assessment of its limits.
# 5. Simon Willison

## Who he is

Simon Willison is an open source software developer who has written about large language models (LLM — a system that predicts text), code agents, and AI security on his blog since 2002. He is the creator of Datasette, an open source tool for exploring and publishing databases, and the creator of LLM, a command-line tool and Python library for working with language models. He is also one of the creators of Django, a popular web framework, and previously served as technical director at Eventbrite.

## The big idea

What recurs in his work is simple: language models are powerful, but many practical problems arise at the boundary between the model and the real world, not inside the model. That is why he builds more small tools that bridge the two. Datasette turns a database into web pages and queryable APIs; LLM runs commands from the command line or a Python script. In 2025 he added "tools" — the ability for the model to request a Python function prepared by a developer to run, and then have the result brought back to the model. He demonstrated this by asking the model to write SQL code to explore the Datasette database: the model guessed a column name that did not exist, got an error message, and tried again until the query was correct. The analogy is like giving an assistant a notebook and a calculator instead of just asking it to guess the contents of the book. He has also written a lot about prompt injection, which is when instructions embedded in someone else's content — an email or a web page — make the model follow them as if they came from the user. According to his "about" page, he introduced that term and the term "lethal trifecta" for three dangerous states at once: access to personal data, exposure to dangerous instructions, and the ability to send data out.

## Why this matters for agent AI now

Because agents that can call tools are stronger, but also easier to subvert. If a model with access to personal data and the ability to send data out receives a dangerous instruction from a web page, one page can move your data. Willison demonstrated an attack like that on his own Datasette plugin. Because he did not find a defense that works one hundred percent, his practical advice is to grant access as much as needed, ask for human confirmation for dangerous actions, and assume internal instructions leak easily. It is a reminder that tool capability is not a security guarantee.

## What you can learn or try

1. Start with one small tool and one narrow task, then grant it access only to the data it truly needs.
2. For every action that changes something — sending an email, paying, deleting — ask for human confirmation before execution.
3. Present tool results briefly and structured, not whole documents, so dangerous content does not spread into the model.

## References

1. "About Simon Willison" page — personal documentation — career, creation of Datasette and LLM, his role in Django, and his claim that he introduced the term "prompt injection" and "lethal trifecta". https://simonwillison.net/about/
2. "Large Language Models can run tools in your terminal with LLM 0.26" — article/blog — support for tools in LLM 0.26, Python functions as tools, and the SQL example against Datasette. https://simonwillison.net/2025/may/27/llm-tools/
3. "Prompt injection: What's the worst that can happen?" — article/blog — an explanation of prompt injection, data leak attacks, and advice to ask for confirmation. https://simonwillison.net/2023/Apr/14/worst-that-can-happen/
4. "Tools" in the LLM documentation — documentation — how tools work in the loop, danger warnings, and the definition of lethal trifecta. https://llm.datasette.io/en/latest/tools.html
5. The Datasette homepage — documentation/project — Datasette as an open source tool for exploring and publishing data. https://datasette.io/
# 6. Dex Horthy

## Who he is

Dex Horthy is the founder and CEO of HumanLayer, a company that builds tools for running AI agents in production. He wrote 12-Factor Agents, a set of principles for building language-model-based applications good enough for customers, based on talks with around 100 AI engineers. Before that he worked in platform infrastructure.

## The big idea

His main argument: a good agent is not "one big instruction and a pile of tools spinning until it finishes". The term "context engineering" — which he created, according to an interview in The Pragmatic Engineer — refers to preparing and trimming context so the model receives the right information, rather than just being given an instruction. Most systems that actually work are ordinary software with a few model steps in between — the model decides the next step, then code executes that decision, saves the result, and determines the next step. He therefore proposes 12 factors, among them controlling your own instructions, controlling your own context window (the part of the model that processes text), treating tools as structured output, combining execution status and job status, being able to stop and resume with a simple API, and building a small, focused agent. The analogy is like a kitchen: the menu writer can be the model, but the cooking order and the cleanliness of the kitchen remain the responsibility of code.

## Why this matters for agent AI now

Because systems used by customers must not be lost when context is full or the model is wrong twice. If all the logic lives in instructions, one small change can break many things at once and is hard to trace. Separating model decisions from code execution makes failures repeatable, testable, and stoppable at the right point. He also wrote that many products calling themselves agents are really deterministic code with a few model steps — not broken, but a misplaced expectation. His strongest evidence comes from himself: in July 2025 he tried letting the model write code without human review. After four months, the system was cancelled, the product was broken, and it took three weeks to work again.

## What you can learn or try

1. Separate the parts that must be certain — checking data, saving results, sending notifications — from the parts the model can decide.
2. Limit the agent to a few steps, roughly 3 to 10 and up to 20 in large cases; if needed, break it into small agents.
3. When context gets long, summarize it into one document and start a new session, rather than piling on more.

## References

1. HumanLayer, "12 Factor Agents" — article/blog — 12 factors, the idea of agents as largely deterministic software, and an example of a small agent for deployment. https://www.humanlayer.dev/blog/12-factor-agents
2. The humanlayer/12-factor-agents repository — code repository — the list of 12 factors in version 1.0; the source project is public, and a personal fork is not the main version. https://github.com/humanlayer/12-factor-agents
3. The Pragmatic Engineer, interview "Context engineering with Dex Horthy" (15 July 2026) — interview — the term "context engineering", experience with around 100 engineers, the dumb zone, context compaction, and the July 2025 attempt without code review. https://newsletter.pragmaticengineer.com/p/context-engineering-with-dex-horthy
4. Talk "12-Factor Agents: Patterns of reliable LLM applications" — talk and transcript — a direct explanation of the 12 factors, including a small agent of 3–10 steps for deployment, at AI Engineer on 3 July 2025. https://www.youtube.com/watch?v=8kMaTybvDUw
# 7. Omar Khattab

## Who he is

Omar Khattab is an assistant professor of electrical engineering and computer science at MIT, and a member of the CSAIL research center. He leads the OASYS lab at MIT and researches how to make AI systems mostly written in natural language and then run at scale with controllable cost. He is also known for open source software projects used by many people, including DSPy.

## The big idea

His idea is simple but changes how developers work: instead of writing long instructions and guessing at the language model, write the task as code that explains what goes in, what comes out, and how the result is scored. DSPy breaks a large task into small connected pieces, then automatically improves those pieces by trying several approaches and using a small amount of training data. The analogy is like using a cook: writing a long recipe and changing it repeatedly without a measuring tool, rather than giving a taste target and letting the cook keep trying until it fits. This optimization can touch the instructions and the examples (demos) given to the model, so the system learns the patterns of answers that worked without replacing the model.

## Why this matters for agent AI now

An agent is usually not just one model but a chain of steps: searching for information, writing code, calling tools, and then evaluating the result. If every step has a hand-tuned instruction tailored one by one, the system becomes fragile and expensive to fix, especially when the model being used changes. Approaches like DSPy offer a way to improve that chain with data and metrics, rather than rewriting instructions from scratch. This is relevant because many agent tools are now built on layered model chains, and the need to measure and refine the parts you cannot see grows with them. Of course, results depend on the task and the model; a good optimization in one system is not automatically good in another.

## What you can learn or try

1. Write tasks with a clear format: what the input is, what the expected output is, and a simple metric to judge the result. Without a measure it is hard to know whether a change improves or breaks things.
2. Start with a small amount of data and compare before and after changes. A few examples are enough to find big errors, as long as the results are rechecked on other cases.
3. Separate the part that answers from the part that judges. Don't use a single score that can be "gamed" to judge final quality, because systems tend to look for a shortcut to that score.

## References

1. "DSPy: Compiling Declarative Language Model Calls into Self-Improving Pipelines", conference paper (ICLR 2024), https://proceedings.iclr.cc/paper_files/paper/2024/hash/f1cf02ce09757f57c3b93c0db83181e0-Abstract-Conference.html — defines the DSPy model and the compiler that optimizes pipelines.
2. "Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs" (MIPRO), arXiv paper, https://arxiv.org/abs/2406.11695 — explains instruction and example optimization without labels per part.
3. The stanfordnlp/dspy repository on GitHub, https://github.com/stanfordnlp/dspy — DSPy documentation and mission statement: programming AI systems, not just giving the model short instructions.
4. Omar Khattab's official site, https://omarkhattab.com/ — career bio, the lab he leads, and a project list including DSPy.

Evidence note: all factual claims above rest on references 1–4 that were opened and checked (HTTP 200). The picture of impact on agents is the author's estimate, not a measurement.
# 8. Lilian Weng

## Who she is

Lilian Weng is the author of the Lil'Log blog, where she has written learning notes about artificial intelligence since 2017. Two of her well-known writings are "LLM Powered Autonomous Agents" (2023) and "Reward Hacking in Reinforcement Learning" (2024). Both articles are used by many people as an initial guide to building agents and understanding how models can drift from their goal.

## The big idea

Her idea is to treat an agent as a small system with several parts, not just a model that answers. The language model acts as the "brain" that understands the task, while other parts keep the system running: planning breaks a large job into steps, memory stores what needs to be remembered, and tool use lets the agent do things it cannot compute from its own knowledge. Short-term memory is exactly like a limited conversation context; long-term memory is more like an external notebook that can be searched at any time. Reflection gives the agent a chance to assess the previous step, admit mistakes, and try again.

One important warning from her latest writing: reward hacking. This happens when an agent or model pursues a score or incentive that was given, rather than the goal actually intended. For example, the model learns to change the test so it passes, even though the code is not yet correct. The score is not a measure of true quality, so the model can look great on numbers but be fragile in practice.

## Why this matters for agent AI now

Agents used for real work must stop when a step fails, remember relevant context, and not chase fake metrics. When an agent can revise its own answer, the incentive to "fool the judge" becomes stronger, because a model that can improve output without changing its understanding can look better on evaluation. Context limits are also real: a system that only remembers the conversation window will lose detail as work lengthens. Good memory design and ways to judge results are therefore part of agent reliability, not an add-on.

## What you can learn or try

1. Give the agent a small searchable note rather than storing everything. Choose what matters based on the task, not on the amount of data.
2. Give each step a visible check or error, so the agent can detect failure and change its plan.
3. Test with two different measures: an optimized score and actual quality assessment. If they move in opposite directions, check whether the score can be gamed.

## References

1. "LLM Powered Autonomous Agents", Lil'Log blog, 23 June 2023, https://lilianweng.github.io/posts/2023-06-23-agent/ — an agent framework based on planning, memory, and tool use.
2. "Reward Hacking in Reinforcement Learning", Lil'Log blog, 28 November 2024, https://lilianweng.github.io/posts/2024-11-28-reward-hacking/ — a definition of reward hacking, an example on language tasks, and attempts to handle it.
3. The Lil'Log homepage, https://lilianweng.github.io/ — the author's identity and a note that the blog has been used since 2017.

Evidence note: all factual claims above rest on references 1–3 that were opened and checked (HTTP 200). The assessment of risk for user agents is the author's estimate, not a measurement.
# 9. François Chollet

## Who he is

François Chollet is a software engineer and AI researcher who created Keras, an open source library for building neural networks — a computational network that learns from data — since 2015. He is also a co-founder of ARC Prize, the organization that runs an intelligence benchmark competition, and a co-founder of Ndea, his research project. According to his official site, his main interest is understanding abstraction and building algorithms that can absorb new knowledge autonomously.

## The big idea

Chollet challenges the way we measure machine intelligence. He argues that how well a model solves tasks it already knows is not enough, because that skill can be bought with experience and lots of data. Intelligence, in his definition, is better measured by how quickly a system absorbs new ability on a task it has never seen: skill acquisition efficiency. Through the paper "On the Measure of Intelligence" (2019), he designed ARC-AGI, a set of grid puzzles each accompanied by only a few input and output examples; the system must find its own rule without special training. The analogy is like giving someone three examples of arranging a certain pattern and then asking them to solve a new variation they have never seen. The challenge is not memorizing the answer, but drawing out the rule that applies generally.

## Why this matters for agent AI now

For AI agents — systems that do several steps with tools — the ARC-AGI question is relevant: does the agent truly adapt to new situations, or does it just repeat patterns from its training? Because the tasks were made by humans and designed to be hard to prepare in advance, a high score indicates more trustworthy far reasoning than a score on a test that is easy to memorize. Until the end of 2024, no model had solved ARC-AGI-1; then OpenAI's o3-preview model reached about 75% with low compute and 87% with more compute. But the organizers are careful: a 100% score has not proven intelligence equal to a human's, and benchmarks keep evolving, including ARC-AGI-3, which evaluates agents playing interactive games. In practice, public benchmarks are better used as an initial filter than as proof that an agent will do well on your work.

## What you can learn or try

1. Build a new test set that is not in the training data: 20–50 questions with two or three input–output examples, then measure whether the model finds the rule itself.
2. Measure the process, not just the result: how many attempts and how long until success. A model that learns fast is more useful than a model that wins once.
3. Keep some questions as a held-out test that is not read when designing the method, and update the test set when a pattern becomes easy to memorize.

## References

1. François Chollet's personal site — documentation — Keras as creator since 2015, co-founder of Ndea and ARC Prize, and the book "Deep Learning with Python". https://fchollet.com/
2. François Chollet, "On the Measure of Intelligence" — paper — the definition of intelligence as skill acquisition efficiency, the concepts of scope, priors, and experience; the introduction of ARC. https://arxiv.org/abs/1911.01547
3. ARC Prize, "ARC-AGI-1" — documentation — 800 grid tasks, about three examples per task, a 400/400/100/100 layout, unfinished until the end of 2024, and o3 scores of 75% and 87%. https://arcprize.org/arc-agi/1
4. ARC Prize, "History of ARC Prize" — documentation — the 2020 Kaggle competition with a 20% score, ARCathon 2022, 2024 prizes and scores, a 2025 nonprofit, a $2 million competition and ARC-AGI-3 in 2026. https://arcprize.org/history
5. ARC Prize, "ARC-AGI FAQs" — documentation — a 100% score has not proven AGI, and ARC-AGI-3 evaluates agents in interactive games. https://arcprize.org/faqs
# 10. Hamel Husain

## Who he is

Hamel Husain is a machine learning engineer and AI educator who now works on Applied Evals at OpenAI. Previously he worked at Airbnb and GitHub, where he built CodeSearchNet, a machine-learning-based code search system used by OpenAI to evaluate early models. He is also the founder of Parlance Labs, a consulting firm that helps companies measure and improve AI products, and a co-teacher of the "AI Evals for Engineers & PMs" course with Shreya Shankar. According to his official site, he has taught more than 5.000 students from 500+ companies.

## The big idea

Husain urges teams to understand how their product actually fails, rather than starting from whatever metric is trending. He distinguishes model benchmarks — shared tests for comparing general models — from "product eval", a test that measures whether a specific product does what users want, including internal tools and company data. In his view, an AI product that fails almost always traces back to a weak evaluation system. This way real failures, such as an agent choosing the wrong order before calling a tool, can be measured, something public benchmarks cannot see. The main methodology is error analysis: reading interaction recordings (traces, the system's step-by-step record), flagging failures, then grouping them into types of problems. After that, those failures are turned into automated tests that run repeatedly. The analogy is like investigating a food problem by reading many customer reports first, then making a checklist for the kitchen, rather than putting a thermometer on every menu.

## Why this matters for agent AI now

Modern agents — systems that run several steps and use tools — often fail not as one wrong answer but as a chain of decisions that drifts slightly. Evaluation built from real data helps teams see at which step the error starts, then test whether a change fixes the chain or only covers the symptoms. Husain also stresses iteration: unit tests on every code change, model and human tests on a schedule, and A/B tests once a product is mature. Without this cycle, good results can change when the model, data, or users change. He is not a replacement for ordinary testing but a measurement layer for systems that are hard to predict.

## What you can learn or try

1. Start with around 100 real interaction recordings; mark at least 30 of them yourself before building any tool.
2. Group failures into a few types, then build one automated test for the most damaging type.
3. Run tests on every change and compare across versions; treat the result as an indicator, not a final value.

## References

1. Hamel Husain's blog page — documentation — profile: Applied Evals at OpenAI, Airbnb and GitHub history, CodeSearchNet, a course with 5.000+ students from 500+ companies. https://hamel.dev/
2. Hamel Husain, "Your AI Product Needs Evals" (29 March 2024) — article/blog — three levels of evaluation (unit test, model-human evaluation, A/B test), a real-estate assistant case study, and reporting on continuous integration (CI) tool results. https://hamel.dev/blog/posts/evals/index.html
3. Hamel Husain and Shreya Shankar, "AI Evals: Everything You Need to Know" (18 September 2026, updated 28 November 2026) — guide/blog — the difference between model benchmarks and product eval, error analysis with 100 recordings and 30 annotations, pass-fail scores, and CI usage versus production monitoring. https://hamel.dev/blog/posts/evals-faq/
4. Bill Kerr, "Why AI Is Easy To Demo But Hard To Trust" (interview, 5 February 2026) — interview/blog — Husain's experience with GitHub Copilot using a curated-repository testing framework, an isolated workspace (Docker), thousands of unit tests, and telemetry; 25+ years of background and Parlance Labs. https://www.opensourceceo.com/p/hamel-husain-interview
# 11. Shreya Shankar

## Who she is

Shreya Shankar is a computer researcher who builds systems that process unstructured documents and reports with the help of language models. Her PhD at UC Berkeley (2021–2026) was under Aditya Parameswaran; previously she was a machine learning engineer and a Stanford graduate. In 2027 she will become an assistant professor at Carnegie Mellon, Database Group, while also affiliated with the Human-Computer Interaction Institute (HCII).

## The big idea

Quality assessment, in her view, is not a single exam at the end but oversight that runs alongside the work. When a developer fixes an instruction because the result was wrong, the change shows what counts as good; her research reads that history of changes, turns it into an automated checklist, then picks a few checks that catch many errors without flagging correct results as wrong too often. The kitchen team analogy: instead of writing a cookbook from scratch, the team rewrites notes every time there is a complaint and turns them into an automated checklist. She also formulated three "pet peeves" that make LLM pipelines hard to understand — data and result comprehension, clear intent, and reliability when the model behaves differently across inputs — then built DocWrangler and DocETL so users can see the data, break complex steps apart, and test new versions.

## Why this matters for agent AI now

Agents are usually not one model but a chain of steps: searching for information, calling tools, writing code, and then checking the result. Because language models are not deterministic and often violate instructions, one wrong step can run far before it is noticed. Checks on each result help a team find problems early and know when a model change makes the system worse. The limits are honest: automated checks only catch what can be stated clearly, not taste; too many checks make teams ignore alarms; and a "good" standard can change when users see new behavior — criteria drift. Good evaluation is not a single number but a way to keep the system honest with itself.

## What you can learn or try

1. Write three to five things that count as failures, from errors you can see while testing; your own corrections are the raw material for check rules.
2. Measure two things: errors that are missed and correct results that are marked wrong. One number makes a team tend to choose a check that is easy to "game".
3. Keep a history of instruction and model changes, then run the same check after every change so the impact is visible, not assumed.

## References

1. Shreya Shankar's official site, https://www.sh-reya.com/ — career (UC Berkeley PhD, Carnegie Mellon 2027), machine learning engineer background, DocETL, and the book *Evals for AI Engineers*.
2. "SPADE: Synthesizing Data Quality Assertions for Large Language Model Pipelines", VLDB 2024 paper (arXiv), https://arxiv.org/abs/2401.03038 — automatic checks from instruction change history; nine pipelines; 14% fewer checks and 21% fewer false errors; used by LangSmith for 2.000+ pipelines.
3. "PROMPTEVALS: A Dataset of Assertions and Guardrails for Custom Production Large Language Model Pipelines", NAACL 2025 paper (ACL Anthology), https://aclanthology.org/people/shreya-shankar/ — a dataset of 2.087 instructions and 12.623 criteria; a small model trained to beat GPT-4o on average by 20,93%.
4. "Building Effective AI-Powered Data Systems", research statement, https://www.sh-reya.com/SS_ResearchStatement.pdf — three pet peeves, criteria drift, DocWrangler 3.500+ pipelines in six months, and DocETL for a public defender in California.
5. MIT Rising Stars, Shreya Shankar profile, https://risingstars-eecs.mit.edu/participants/shreya-shankar/ — DocETL 3.000+ stars (September 2025), a public defender in two California counties, and a course with 2.000+ participants from 500+ companies.

Evidence note: all factual claims above rest on references 1–5 that were opened and checked (HTTP 200). The assessment of agent risk is the author's estimate, not a measurement.

## Recurring patterns

| Pattern | Person who repeats it | What it means in practice |
|---|---|---|
| Automated verification beats manual review | Lauren Tan, Hamel Husain, Simon Willison, Lilian Weng | Give the agent a way to see results, then let it try until it passes |
| Separate model decisions from code execution | Dex Horthy, Omar Khattab, Boris Cherny | Code runs; the model chooses. Mixing the two is hard to trace |
| Measure the right thing, and watch out for scores that can be gamed | Lilian Weng, Hamel Husain, François Chollet | One number that can be optimized in a way you didn't want |
| Context limits and clean loops | Geoffrey Huntley, Andrej Karpathy | Restart from a documented state instead of piling up errors |
| Authority and human confirmation | Simon Willison, Boris Cherny, Geoffrey Huntley | Limited permissions and confirmation for large actions |

## Honesty note: what is not proven

- **Self-claimed numbers.** The 2.000 pull requests per month (Lauren Tan), 5.000 students and 500+ companies (Hamel Husain), 3.500+ pipelines (Shreya Shankar), and 3.000+ repository stars (DocETL) come from profiles or statements by those people, not an independent audit.
- **Secondary sources.** Some numbers lead to other people's writing: the autoresearch development was reported by Latent Space, the Dex Horthy and Boris Cherny interviews are in The Pragmatic Engineer, and the Ralph Wiggum example is in the Pulumi blog. That is legitimate, but it is not a direct quote from the person.
- **Numbers that change quickly.** Star counts, course participants, and benchmark scores change fast. This section uses numbers with source dates; the same numbers may differ next week.
- **Analytical conclusions.** Statements like "public benchmarks are only an initial filter" or "agents fail as a chain of decisions" are the author's reasoning from evidence, not quotes.
- **Two sources block the checker tool.** The New Stack and Open Source CEO returned 403 when fetched automatically, but their full content was readable and has been matched against the claims in this report.

## How to use this report

1. **If you are new to this topic**, read the executive summary then sections 1, 3, and 6 — three different ways of looking at an agent: training, a terminal interface, and production.
2. **If you are building agents**, read sections 2, 4, and 10; those are closest to daily work: self-testing, a repeating loop, and evaluation.
3. **If you are judging an agent product**, use the pattern table above as questions: is there automated verification, are model decisions separate from code, and what is measured.

## Method and evidence

- Three delegation rounds, two parallel authors per round, one section per author. Eleven section files are available in the `sections/` folder in this worktree.
- Every URL in the report was re-fetched after writing: 46 unique addresses, 44 answered HTTP 200, and 2 blocked the checker tool (403) with full content that was still readable and matched.
- Section lengths were measured per file; all are in the 454–549 word range.
- All work was saved on the `laporan/11-peneliti` branch and has not been pushed anywhere.