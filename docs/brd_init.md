# Business Requirements Document (BRD)

## Python Software Factory: a multi-provider orchestrator for coding agents

| Parameter | Value |
|---|---|
| **Version** | 1.0 (Draft) |
| **Status** | Retired |
| **Date** | 2026-12-13 |

---

> Retired on 2026-12-19. This BRD is not the contract for builders. The contract is `_bmad-output/initiative-rivet-control-plane/brief-rivet-control-plane/brief-rivet-control-plane.md`.

## 1. Executive Summary

The project goal is to build a **software factory** in Python that acts as a single orchestrator for heterogeneous coding agents. The system must abstract differences between providers (Claude Code / Anthropic, Cursor, OpenAI Codex, and others), support both local and cloud agent execution, and fit the existing engineering loop through integrations with GitHub, Jira, [Linear](https://linear.app/), CI/CD, and Slack.

The core problem: coding agents today are isolated tools tied to a specific vendor and a specific environment (developer laptop, IDE, vendor cloud worker). They "die when the laptop lid closes, leave no records, and the only gate is a human pressing merge." The factory turns scattered agent sessions into a **reproducible, auditable, and governed production process**.

---

## 2. Business Objectives & Success Criteria

### 2.1. Business objectives

| ID | Objective | Rationale |
|---|---|---|
| BO-1 | Remove vendor lock-in when choosing coding agents | Different tasks need different models/agents; hard binding to one provider limits quality and cost |
| BO-2 | Make agentic development reproducible and auditable | Every run must leave a trail: ticket → spec → changes → checks → merge |
| BO-3 | Embed agents in the team's existing workflow instead of forcing the team to work "inside the agent" | Jira, Linear, GitHub, Slack, and CI/CD are already sources of truth; the factory must follow them |
| BO-4 | Provide factory-level cost and policy control | Agents have different economics; a single gateway with limits and routing is required |

### 2.2. Success criteria (measurable)

- **Reduce time from ticket to ready PR** for typical tasks (bugfix, small feature) by at least 40% versus manual work without agents.
- **Share of runs that finish with a valid artifact** (a PR that passes CI and policy checks) of at least 70% for tasks that went through the factory.
- **Full traceability**: for any repository change, recover the chain `ticket_id → run_id → agent → provider → spec → diff → gates`, stored in immutable storage.
- **Zero use of static long-lived credentials by agents**: all secrets are issued with limited scope and TTL.

---

## 3. Scope

### 3.1. In scope

1. **Python orchestrator** — the central component that manages run lifecycle.
2. **Provider adapters** for Claude Code (Agent SDK), Cursor (Python SDK), OpenAI Codex (Python SDK), and an extension point for new providers.
3. **Local and cloud execution** of agents through one interface.
4. **Integration layer** for GitHub (App / webhooks), Jira (Cloud REST API / webhooks), [Linear](https://linear.app/) (GraphQL API / webhooks), CI/CD (via GitHub Actions or external pipelines), and Slack (bot, events, notifications).
5. **Policy and gate layer** — checks that run before and after agent work.
6. **Observability** — tracing, logging, token and cost accounting by provider and run.

### 3.2. Out of scope

- Building proprietary base LLMs or agent runtimes.
- Replacing the IDE or terminal UI for developers.
- Automatic merge without a human in the first stage (human gates remain; see section 7).
- Model training and fine-tuning.

---

## 4. Stakeholders

| Role | Interest | Influence |
|---|---|---|
| **Engineering manager** | Predictable timelines, cost control, throughput metrics | High |
| **Developer** | Less routine, visibility into agent actions, ability to intervene | High |
| **Platform / DevOps** | Stability, secret safety, CI/CD integration | High |
| **Security / Compliance** | No leaks, audit, access policy | Medium–high |
| **Product owner** | Feature delivery speed | Medium |

---

## 5. Functional requirements

### 5.1. Orchestration and run lifecycle (FR-ORCH)

| ID | Requirement | Priority |
|---|---|---|
| FR-ORCH-01 | The orchestrator must accept a "work request" from Jira or Linear (webhook or polling) or from Slack and create a **run** with a unique `run_id` bound to the ticket. | Must |
| FR-ORCH-02 | Every run must pass explicit stages: `intake → spec → routing → execution → verification → review_gate → merge/prepare_pr`. Stages must be observable and idempotent. | Must |
| FR-ORCH-03 | The orchestrator must support **durable execution** that survives worker restart without losing progress. The recommended approach is a durable workflow (for example Temporal) over Python logic. | Must |
| FR-ORCH-04 | Stage transitions must be typed (for example with Pydantic models) and validated before the next agent is called. | Should |
| FR-ORCH-05 | The orchestrator must support parallel agent runs (both the same task on different providers and independent tasks). | Should |
| FR-ORCH-06 | Manual intervention must be possible at any stage: pause, cancel, replace agent/provider, retry with a different spec. | Must |

### 5.2. Provider abstraction (FR-PROV)

| ID | Requirement | Priority |
|---|---|---|
| FR-PROV-01 | The system must provide a **single Python interface** to start a task on any supported provider, hiding differences in APIs, message formats, and sandbox models. | Must |
| FR-PROV-02 | Support **Claude Code** through the official Agent SDK (a Python package for programmatic control of the agent loop and context). | Must |
| FR-PROV-03 | Support **Cursor** through `cursor-sdk`: both local (`LocalAgentOptions`) and cloud (`CloudAgentOptions`) runtimes through one `Agent.create()` interface. | Must |
| FR-PROV-04 | Support **OpenAI Codex** through `openai-codex` (Python SDK that drives a local app-server over JSON-RPC; supports sync and async). | Must |
| FR-PROV-05 | Adapter architecture must allow adding a new provider without changing the orchestrator core (plugin/registry pattern). | Must |
| FR-PROV-06 | For each provider, record actual token usage and, where available, estimated cost (for example Cursor SDK returns billed usage and cost per run for cloud agents). | Should |
| FR-PROV-07 | The system must support **policy-based routing** across providers (task type, context size, budget, availability). | Should |

### 5.3. Local and cloud execution (FR-EXEC)

| ID | Requirement | Priority |
|---|---|---|
| FR-EXEC-01 | The agent must run in an **ephemeral isolated environment** (sandbox/workspace), not directly on the host filesystem or with unrestricted network access. | Must |
| FR-EXEC-02 | For local execution, the orchestrator must bring up a repository working copy in an isolated environment (container, VM, or dedicated sandbox), pass the agent a path and constraints, and after completion collect artifacts (diff, logs, tests). | Must |
| FR-EXEC-03 | For cloud execution, the orchestrator must use providers' native cloud runtimes (for example Cursor Cloud Agents in an isolated VM that clones the repository) or its own cloud sandbox layer. | Must |
| FR-EXEC-04 | The orchestrator must provide the **same result contract** regardless of runtime: status, diff/patch, execution logs, check results, usage/cost. | Must |
| FR-EXEC-05 | A run must be able to specify a preferred runtime (`local` / `cloud`) and automatic fallback if it is unavailable. | Should |

### 5.4. Integrations (FR-INT)

| ID | Requirement | Priority |
|---|---|---|
| FR-INT-01 | **Jira**: create/update a ticket as the task source; read description, acceptance criteria, and attachments; write back a comment and a link to the PR/run. | Must |
| FR-INT-02 | **Linear** ([linear.app](https://linear.app/)): issue as the task source; read description, acceptance criteria, and attachments via GraphQL API; write back a comment and a link to the PR/run (including attachment); receive Issue/Comment events via webhooks. Jira and Linear are interchangeable trackers: a given run binds to one source. | Must |
| FR-INT-03 | **GitHub**: create a branch, commits, and pull request as a bot/App; react to PR events (review comments, CI status) as triggers for follow-up agents. | Must |
| FR-INT-04 | **CI/CD**: the orchestrator must be able to run a check pipeline for the resulting diff and treat the result as a gate; integrate with GitHub Actions and/or external CI. | Must |
| FR-INT-05 | **Slack**: notify on key events (start, finish, intervention required); start a run from Slack; keep a thread bound to `run_id`. | Must |
| FR-INT-06 | Integrations must be implemented through **webhooks and/or MCP-compatible interfaces** so the same tool layer can be used by different agents. | Should |
| FR-INT-07 | External calls must be idempotent where possible (redelivered webhooks must not create duplicate PRs/comments). | Should |

### 5.5. Policies, security, and secrets (FR-SEC)

| ID | Requirement | Priority |
|---|---|---|
| FR-SEC-01 | Agents **must not receive static long-lived credentials**. The orchestrator issues secrets for the run with the minimum required scope and TTL. | Must |
| FR-SEC-02 | There must be a **single gateway to LLM providers** (for example LiteLLM Proxy) with virtual keys, spend accounting, and fallback between providers. | Must |
| FR-SEC-03 | Each agent must have a **scoped API key** with limits and policy; direct agent access to a master key is not allowed. | Must |
| FR-SEC-04 | **Gates** must be implemented: diff matches declared artifacts, tests pass, no secrets in the change, license/compliance rules hold. | Must |
| FR-SEC-05 | All agent and orchestrator actions must be logged to **immutable audit storage** bound to `run_id`, `ticket_id`, and `actor` (human/agent). | Must |
| FR-SEC-06 | It must be possible to restrict which repositories, branches, and operation types are allowed for a given provider/agent/user. | Should |

### 5.6. Observability and reporting (FR-OBS)

| ID | Requirement | Priority |
|---|---|---|
| FR-OBS-01 | Every run must have an end-to-end **trace** (for example via OpenTelemetry/Langfuse) covering orchestrator, LLM, and external tool calls. | Must |
| FR-OBS-02 | A single **`run_id`** must appear in every artifact: Jira or Linear ticket, PR, Slack thread, logs, and traces. | Must |
| FR-OBS-03 | Metrics must be collected: success rate by provider, average stage time, run cost, share of runs that needed human intervention. | Must |
| FR-OBS-04 | It must be possible to reproduce a run from stored inputs (spec, context, prompt/rubric version). | Should |

---

## 6. Non-functional requirements (NFR)

| ID | Requirement |
|---|---|
| NFR-01 | **Language and stack**: core and adapters are Python 3.11+. Allowed supporting technologies: Temporal (durable workflows), Pydantic (typing), LiteLLM (gateway), OpenTelemetry/Langfuse (observability), E2B or a similar sandbox layer. |
| NFR-02 | **Resilience**: worker restart must not lose or duplicate a run stage; unfinished stages must resume. |
| NFR-03 | **Extensibility**: adding a new provider or integration must not require core changes; only an adapter implementation and registry entry. |
| NFR-04 | **Performance**: orchestrator overhead per stage must not exceed 2–3 seconds (excluding agent runtime). |
| NFR-05 | **Security**: network traffic only over TLS; secrets must not appear in logs or artifacts; the sandbox has no access to the internal network except allowed endpoints. |
| NFR-06 | **Compatibility**: Python 3.11+ on Linux; deployable to Kubernetes or dedicated VMs. |

---

## 7. Key architecture decisions and constraints

### 7.1. Recommended layered architecture

```
┌─────────────────────────────────────────────────────────┐
│  Intake Layer (Jira / Linear webhook, Slack, GitHub)     │
├─────────────────────────────────────────────────────────┤
│  Policy & Routing Engine (provider choice, runtime,     │
│  limits, human-gate rules)                               │
├─────────────────────────────────────────────────────────┤
│  Orchestrator Core (durable workflow, state machine,     │
│  typed handoffs, retry/compensation)                     │
├─────────────────────────────────────────────────────────┤
│  Provider Adapters (Claude Code / Cursor / Codex / …)    │
├─────────────────────────────────────────────────────────┤
│  Execution Runtime (local sandbox / cloud agent runtime) │
├─────────────────────────────────────────────────────────┤
│  Verification & Gates (CI, diff checks, policy checks)   │
├─────────────────────────────────────────────────────────┤
│  Integrations (GitHub App, Jira, Linear, Slack, CI/CD)   │
├─────────────────────────────────────────────────────────┤
│  Observability (traces, logs, cost accounting, audit)    │
└─────────────────────────────────────────────────────────┘
```

### 7.2. Key constraint: human gates remain

In the first stage **automatic merge without a human is not allowed**. Studies show review can erase the productivity gain: in one experiment experienced developers with AI tools were 19% slower, and Meta's auto-fix system initially increased review time. The factory must therefore optimize **merge preparation**, not replace the human decision. The merge gate stays with a human, but before it the human receives a scored spec, a checked diff, and check results.

### 7.3. Provider adapter versus runtime

A provider adapter answers **"how to start this vendor's agent"** (which SDK, which models, which limits). Runtime answers **"where the code runs"** (local sandbox, vendor cloud VM, own cluster). The same provider may support both runtimes: for example Cursor Python SDK explicitly offers `local` and `cloud` modes through one `Agent.create()`. The orchestrator must combine these dimensions independently.

---

## 8. Assumptions & Constraints

### 8.1. Assumptions

- Providers keep or expand programmatic Python SDKs in the foreseeable future. At analysis time, Claude Code Agent SDK, Cursor Python SDK, and OpenAI Codex Python SDK were available (Codex Python SDK in beta).
- The team is willing to use a durable workflow (Temporal or equivalent) for orchestration; without it, meeting FR-ORCH-03 becomes substantially harder.
- External systems (Jira, Linear, GitHub, Slack) provide APIs and webhooks sufficient for the integrations.

### 8.2. Constraints

- Delegation economics: wrapper overhead around an agent is a fixed 5–7K tokens, which makes delegating **trivial tasks** uneconomic. Routing must account for a task-complexity threshold.
- Sandbox models differ: Codex CLI uses a full OS-level sandbox, while some other agents enforce only agent-level file-operation limits. Security policy must account for these differences.
- MCP (Model Context Protocol) is a promising standard for tool integrations, but support from every provider is not guaranteed. The architecture must allow both MCP-compatible and direct API integrations.

---

## 9. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Provider SDK change breaks an adapter | Medium | High | Isolated adapters; contract tests per provider in CI |
| Cost growth from uncontrolled parallelism | Medium | High | Single gateway with budgets; parallel-run limit per provider; cost-aware routing |
| Agent introduces malicious changes (prompt injection via the repository) | Low–medium | Critical | Sandbox without secret access; post-hoc diff check; mandatory human gate before merge |
| Review fatigue: people stop carefully checking agent PRs | Medium | High | Cap the share of agent PRs; gates with a scored spec and checked deploy; review-time metric |
| Long runs block resources | Medium | Medium | Durable workflow with timeouts; ephemeral sandboxes; automatic cancel by TTL |

---

## 10. High-Level Delivery Phases

| Phase | Contents | Outcome |
|---|---|---|
| **Phase 1 — Foundation** | Orchestrator core, one provider (Codex or Claude Code), local runtime, basic GitHub + Jira integrations, human gate | End-to-end run: ticket → PR for a simple bugfix |
| **Phase 2 — Multi-provider** | Cursor adapter and a second provider, cloud runtime, routing engine, single gateway, cost tracking, Linear integration | Policy-based provider choice; parallel runs; ticket from Jira or Linear |
| **Phase 3 — Hardening** | Durable workflow, full gates, Slack integration, observability, secret policies | Production-ready factory with audit and metrics |
| **Phase 4 — Optimization** | Cost-aware routing, self-repair policies, expanded provider catalog | Lower run cost and higher success rate |

---

## 11. Open Questions

1. Which provider is the Phase 1 "first citizen" — Codex (most mature headless contract and OS sandbox) or Claude Code (most mature agent loop and context control)?
2. Should the factory support **AGENTS.md** as the way to pass operational context to agents? Evidence of its effectiveness is mixed: some studies show lower runtime and tokens, others show no gain and higher cost. Start with a short operational AGENTS.md (commands, invariants, constraints) and measure the effect.
3. Is an own sandbox layer needed (for example on E2B), or are providers' native cloud runtimes enough in the first stage?
4. Which human-gate model is preferred: approval in the GitHub PR, approval in Slack, or a separate factory web UI?
5. Which tracker is the Phase 1 source of truth — Jira or Linear? The second tracker connects in Phase 2 through the same intake contract.

---

*This document was prepared from the then-current SDK state and software-factory architecture practices as of December 2026. SDK technical details are included to justify requirement feasibility and must be rechecked at implementation start.*
