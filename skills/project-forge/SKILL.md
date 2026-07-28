---
name: project-forge
description: Bootstrap a new project or adopt an existing Brownfield repository by negotiating a finite, evidence-backed goal, freezing its scope and autonomy envelope, and iterating until the accepted completion criteria are verified. Use when starting a project, recovering an existing project, or autonomously bringing a repository to a user-agreed outcome.
license: MIT
compatibility: Requires Git and Node.js 18+ for bundled scripts. Visual verification benefits from browser and screenshot automation.
metadata:
  author: moinsen-dev
  version: "0.2.0"
---

# Project Forge

Turn an incomplete concept or existing repository into a coherent, finite,
testable mission without coupling the workflow to a particular model, agent
product, persistence mechanism, or delegation API.

Do not treat a generated scaffold, a large implementation, elapsed effort, or
subjective confidence as proof that a product works.

## Read First

Load only the references needed for the current phase:

- Brownfield goal negotiation and sidecar:
  [references/brownfield-goal-contract.md](references/brownfield-goal-contract.md)
- Brownfield execution and completion:
  [references/brownfield-state-machine.md](references/brownfield-state-machine.md)
- Product and file contracts: [references/project-contract.md](references/project-contract.md)
- Role scheduling and capability fallbacks:
  [references/orchestration.md](references/orchestration.md)
- Required proof and acceptance states:
  [references/quality-gates.md](references/quality-gates.md)
- Three.js game-specific guidance:
  [references/threejs-game.md](references/threejs-game.md)

## Workflow

### 1. Inspect And Select The Operating Mode

Inspect the current directory, Git state, existing instructions, package files,
tests, tools, and generated artifacts.

- A help, explanation, review, or status request is read-only.
- Never overwrite a non-empty target directory.
- Preserve user changes and existing ownership boundaries.
- Use Greenfield bootstrap only for a new empty target.
- Use Brownfield adoption for an existing non-empty Git repository.
- Prefer the existing stack, commands, governance, and contracts in Brownfield.
- Record conflicts between user intent and repository contracts before coding.

For Brownfield, run the deterministic read-only scan:

```bash
node scripts/brownfield.mjs --project "<project directory>" inspect
```

Resolve `scripts/brownfield.mjs` relative to this skill directory. The scan does
not run tests, builds, migrations, or any command that can change project state.

### 2. Negotiate One Finite Goal

Convert the concept into explicit decisions:

- player or user and their primary job,
- product fantasy or value proposition,
- core loop or primary workflow,
- innovation hypothesis,
- non-negotiable rules and protected invariants,
- deliberately excluded scope,
- first complete vertical slice,
- named success, failure, and edge states,
- legal, privacy, safety, and originality boundaries,
- measurable completion evidence.

For Brownfield, distinguish:

- the observed baseline from the desired outcome,
- pre-existing failures from introduced regressions,
- included paths from excluded and protected paths,
- behavior that must change from behavior that must survive,
- ordinary autonomous actions from actions that still require the user,
- goal-relevant work from unrelated cleanup.

Present one compact proposal using
[references/brownfield-goal-contract.md](references/brownfield-goal-contract.md).
Ask only when a missing decision materially changes behavior, evidence,
authority, or blast radius. Do not ask the user to approve internal phases,
task decomposition, or routine reversible repairs.

The user must accept the complete goal before Brownfield writes begin. If the
user already accepted the exact proposal in the conversation, do not ask again.
Do not treat a vague request to improve the whole repository as a finite goal.

For Greenfield, infer conservative defaults when information is incomplete and
label them as assumptions. Ask when a missing decision makes implementation
unsafe, irreversible, or materially incoherent. Keep an innovative game in
`discovery` until the core verb and feedback loop are coherent.

### 3. Freeze The Correct Contract

For Greenfield, use
[references/project-contract.md](references/project-contract.md) and scaffold
the first supported template with:

```bash
node scripts/init.mjs \
  --template threejs-game \
  --name "<project name>" \
  --concept-file "<brief path>" \
  --output "<target directory>"
```

The command creates a safe initial contract but does not replace
product-specific reasoning. Replace generic defaults with concrete project
rules.

For Brownfield, do not generate root contracts. After the user accepts the
proposal:

1. Create only `.project-forge/goal.json`.
2. Validate it:

       node scripts/brownfield.mjs \
         --project "<project directory>" validate-goal

3. Confirm that the returned baseline fingerprint still matches the read-only
   scan presented during negotiation. If it changed, rescan and present the
   material delta before continuing.
4. Accept it once:

       node scripts/brownfield.mjs \
         --project "<project directory>" accept \
         --goal-hash "<goal hash returned by validate-goal>" \
         --baseline-fingerprint "<baseline fingerprint returned by validate-goal>"

Acceptance records the observed dirty worktree without cleaning, committing,
reverting, or overwriting it. A later goal edit returns `GOAL_CHANGED` and
requires renewed user agreement.

### 4. Plan The First Vertical Slice

Define the smallest integrated path that proves the product's central claim.
It must exercise real runtime behavior, not an isolated mock or disconnected
showcase.

Every slice needs:

- stable identifier,
- one owner,
- exact owned paths,
- accepted dependencies,
- observable acceptance conditions,
- required evidence,
- an independent critic,
- a verifier when the claim is consequential,
- one current status.

Do not fan out coupled state, shared schemas, or files with overlapping
ownership. In Brownfield, select work from the highest-value unmet goal
criterion. Do not create a broad parallel backlog or absorb unrelated debt.

### 5. Match Work To Available Capabilities

Follow [references/orchestration.md](references/orchestration.md).

- If independent worker contexts are available, execute disjoint slices in
  parallel.
- Otherwise, execute implementer roles sequentially.
- Run critique in a context that did not author the reviewed implementation.
- If isolated contexts are unavailable, perform a deliberate fresh review pass
  after clearing implementation assumptions and state that independence is
  limited.
- If required tools are unavailable, keep the affected gate `unverified`.

Capability absence changes scheduling and evidence status. It never lowers the
acceptance threshold.

### 6. Implement Through Evidence Loops

Before the first Brownfield implementation edit, capture every required gate's
baseline result. A failing `no-regression` gate needs a stable,
diagnosis-based failure fingerprint.

For each slice:

1. Contract ownership, acceptance, and evidence.
2. Implement the smallest complete integrated behavior.
3. Run focused deterministic checks.
4. Exercise the real user input or request path.
5. Capture named evidence with build and environment metadata.
6. Obtain independent adversarial criticism.
7. Fix the highest-impact root cause.
8. Repeat until the critic returns `PASS` or a genuine blocker is recorded.
9. Independently verify the evidence.
10. Integrate and rerun affected cross-system gates.

For Brownfield, run `next` after each meaningful evidence update:

```bash
node scripts/brownfield.mjs --project "<project directory>" next
```

Continue immediately while it returns a baseline gate, acceptance criterion,
current gate, or review action. Use the mutation commands and transitions in
[references/brownfield-state-machine.md](references/brownfield-state-machine.md).

Pause for the user only when:

- the goal or accepted scope must change,
- the accepted baseline record no longer matches its stored hash,
- an excluded or protected path must be touched,
- a listed `ask_before` boundary is reached,
- a legal or safety constraint intervenes,
- one independent diagnostic pass after `STALLED` finds no new in-scope path.

Use `project-forge-review` for the independent review phase when it is
installed.

### 7. Validate The Contract

For Greenfield, run:

```bash
node scripts/validate.mjs --project "<target directory>" --strict
node scripts/status.mjs --project "<target directory>"
```

The validator checks structure, machine-readable state, unresolved template
tokens, agent-specific control phrases, and required contract sections. It does
not prove runtime quality.

For Brownfield, use:

```bash
node scripts/brownfield.mjs --project "<project directory>" status
node scripts/brownfield.mjs --project "<project directory>" check-scope
node scripts/brownfield.mjs --project "<project directory>" check-completion
```

These commands are read-only. Stop successfully only when
`check-completion` returns `VERIFIED`.

### 8. Report Honestly

The final report must distinguish:

- implemented,
- statically checked,
- runtime tested,
- visually reviewed,
- performance measured,
- independently verified,
- unverified,
- blocked.

List exact commands, evidence paths, observed results, remaining defects, and
the next gate. Never convert missing evidence into a pass.

## Hard Rules

- Keep core instructions agent- and model-neutral.
- Do not use product-specific slash commands as workflow semantics.
- Do not assume sub-agent, hook, browser, or tool availability.
- Do not let an implementer approve its own user-facing quality.
- Do not accept parallel edits to overlapping files.
- Do not derive acceptance from code inspection alone.
- Do not lower a gate because repeated attempts failed.
- Do not use comparisons as permission to copy names, art, levels, UI, audio,
  characters, code, or trade dress.
- Do not claim premium quality from a single favorable screenshot.
- Do not start broad production before the central interaction is coherent.
- Do not write a Brownfield sidecar before the user accepts its complete goal.
- Do not silently expand a Brownfield goal, scope, authority, or baseline.
- Do not require a clean worktree or a commit after ordinary changes.
- Do not fix unrelated pre-existing debt merely because it was discovered.
- Do not call an unchanged known failure a regression pass without the same
  stable failure fingerprint.
- Do not accept evidence captured against an older worktree fingerprint.
- Do not promise a background daemon or hidden continuation mechanism.
