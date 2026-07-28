# Project Forge

Project Forge is an AI-agnostic Agent Skills package for either bootstrapping a
new product or adopting an existing Brownfield repository. It negotiates a
finite goal with the user, binds execution to the accepted scope, and iterates
until current evidence proves the outcome.

The package does not depend on a specific model, agent API, or sub-agent
implementation. Agents with parallel delegation can fan out independent work.
Agents without it execute the same implementer, critic, and verifier roles as
isolated sequential passes.

## Skills

- `project-forge`: bootstraps Greenfield projects or adopts Brownfield
  repositories through a negotiated, evidence-backed mission.
- `project-forge-review`: independently reviews an integrated project and
  records evidence-backed findings.

The first production template is `threejs-game`. Additional templates should be
added only after they have their own fixtures, validation rules, and acceptance
evidence.

## Install

After the repository is published:

```bash
npx skills add moinsen-dev/project-forge --skill project-forge -a codex
```

Install both skills for several agents:

```bash
npx skills add moinsen-dev/project-forge \
  --skill project-forge \
  --skill project-forge-review \
  -a codex \
  -a claude-code \
  -a cursor
```

Use the bootstrap skill once without installing it:

```bash
npx skills use moinsen-dev/project-forge@project-forge --agent codex
```

For local development:

```bash
npx skills add . --list
npm run check
```

Validate directly against the Agent Skills reference implementation:

```bash
uvx --from skills-ref agentskills validate skills/project-forge
uvx --from skills-ref agentskills validate skills/project-forge-review
```

## Initial Prompt

```text
Use project-forge to bootstrap an original Three.js game from this concept:

A physics-driven cave rescue game with inertia, limited fuel, a tractor beam,
dangerous terrain, and short replayable missions.

Create the product contract, architecture, ownership plan, quality gates,
repository scaffold, and first playable milestone. Make explicit assumptions
where the concept is incomplete. Do not begin broad production work until the
discovery contract and first vertical slice are coherent.
```

## Greenfield Contract

A `threejs-game` bootstrap produces:

```text
project.yaml
prompt.md
ARCHITECTURE.md
AGENTS.md
ASSIGNMENTS.md
QUALITY_GATES.md
forge-state.json
evidence/
```

`project.yaml` contains JSON, which is valid YAML 1.2. This keeps the contract
machine-readable without adding a runtime YAML dependency.

## Brownfield Adoption

Project Forge first scans an existing Git repository without writing files or
running mutating project commands. It then presents one compact goal proposal:

- observed baseline and explicit unknowns,
- one finite outcome,
- observable acceptance criteria,
- included, excluded, and protected scope,
- preserved invariants,
- executable gates,
- allowed autonomous actions and ask-before boundaries,
- known debt outside the mission.

After the user accepts that proposal, Forge creates only:

```text
.project-forge/
  goal.json
  baseline.json
  state.json
  evidence/
```

Existing project instructions, architecture documents, roadmaps, stacks, and
commands remain authoritative inputs. A dirty worktree is recorded and
preserved; Forge does not require a clean commit after ordinary edits.
Acceptance is bound to both the validated goal hash and the observed worktree
fingerprint, so neither can change silently between negotiation and execution.

The portable controller is available at:

```bash
node skills/project-forge/scripts/brownfield.mjs \
  --project "<existing repository>" inspect
```

Its read-only `next`, `status`, `check-scope`, and `check-completion` commands
provide deterministic progress and stopping signals. Completion requires
`VERIFIED`; green tests or an implementation summary alone are insufficient.

Current v0.2 boundaries are explicit: one active finite mission, operation at
the owning Git repository root, no background daemon, and mechanical
fingerprinting of tracked plus non-ignored untracked files. Ignored secrets and
other authority boundaries still require agent compliance and independent
review.

## Development Principles

- Product rules and acceptance evidence are agent-independent.
- Capability differences change scheduling, not quality gates.
- Missing browser, visual, or performance evidence stays `unverified`.
- Accepted Brownfield goals cannot expand silently.
- Pre-existing failures and introduced regressions remain distinct.
- Evidence becomes stale when the product worktree changes.
- Implementers cannot approve their own work.
- Parallel work requires disjoint ownership.
- Coupled systems are integrated and tuned sequentially.
- References expose quality gaps; they are not permission to copy.
- A generated scaffold is the beginning of discovery, not proof of quality.

## License

MIT
