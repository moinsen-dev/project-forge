# Project Contract

Project Forge supports two contract shapes:

- Greenfield generates a human-readable project contract and a small
  machine-readable state model.
- Brownfield adds one namespaced, hash-bound mission beside the repository's
  existing contracts.

Product-specific details must replace generic defaults before broad
implementation begins.

## Required Files

### `project.yaml`

Canonical project metadata. It contains JSON, which is valid YAML 1.2:

```json
{
  "schema_version": 1,
  "name": "Example",
  "slug": "example",
  "template": "threejs-game",
  "phase": "discovery",
  "concept": "Short concept",
  "quality_target": "premium-commercial",
  "assumptions": [],
  "excluded_scope": [],
  "required_capabilities": [],
  "optional_capabilities": []
}
```

Allowed phases are `discovery`, `contracted`, `production`, `acceptance`, and
`complete`.

### `prompt.md`

Owns:

- intended experience and audience,
- product fantasy or value proposition,
- innovation hypothesis,
- core loop,
- non-negotiable rules,
- first complete vertical slice,
- exclusions and originality boundaries,
- production method,
- final acceptance.

It must describe observable outcomes instead of merely asking for high quality.

### `ARCHITECTURE.md`

Owns:

- runtime and dependency boundaries,
- canonical state and data authority,
- subsystem interfaces and ownership,
- deterministic or reproducible execution order,
- input, rendering, UI, audio, persistence, and lifecycle contracts,
- diagnostics and evidence hooks,
- performance budgets,
- implementation order.

### `AGENTS.md`

Owns:

- instruction precedence,
- roles and approval separation,
- capability fallbacks,
- assignment and path ownership,
- slice lifecycle,
- critic and verifier output,
- integration rules,
- honest completion semantics.

This file must not depend on one agent product's private commands.

### `ASSIGNMENTS.md`

Contains the live allocation table. Two active assignments must never own the
same path. A slice has exactly one status:

`pending`, `active`, `review`, `rework`, `verify`, `accepted`, or `blocked`.

### `QUALITY_GATES.md`

Maps every material claim to:

- a named scenario,
- a command or procedure,
- an artifact,
- an acceptance condition,
- one evidence status.

Evidence statuses are `unverified`, `running`, `passed`, `failed`, and
`blocked`.

### `forge-state.json`

Machine-readable phase, slices, and gate status. This is operational state, not
a replacement for the richer contracts.

## Precedence

When generated documents disagree:

1. latest explicit user instruction,
2. legal and safety constraints,
3. `project.yaml` product phase and metadata,
4. `ARCHITECTURE.md` technical contracts,
5. `prompt.md` product scope,
6. `AGENTS.md` operating process,
7. `ASSIGNMENTS.md` current allocation,
8. implementation.

Update the owning contract before dependent work continues.

## Brownfield Sidecar

Brownfield adoption does not require or overwrite the Greenfield files above.
It uses:

### `.project-forge/goal.json`

Normative, user-accepted mission containing:

- one finite outcome,
- included, excluded, and protected scope,
- observable acceptance criteria,
- preserved invariants,
- executable gates and baseline policies,
- allowed autonomy and ask-before boundaries,
- non-goals and stopping rules.

The accepted content is hash-bound. A semantic edit requires renewed user
agreement before execution continues.

### `.project-forge/baseline.json`

Observed facts at acceptance time:

- Git revision and branch,
- dirty paths and content fingerprints,
- whole-worktree fingerprint,
- detected stack, package manager, scripts, and instructions.

It is not a quality claim and does not require a clean worktree.

### `.project-forge/state.json`

Mutable criterion, invariant, gate, review, attempt, stagnation, and
current-action state. It stores the accepted goal and baseline hashes and cannot
redefine either source.

### `.project-forge/evidence/`

Optional inspectable artifacts referenced by state records. Merely placing a
file here does not make its claim verified.

## Brownfield Precedence

When Brownfield sources disagree:

1. latest explicit user instruction,
2. legal and safety constraints,
3. accepted `.project-forge/goal.json`,
4. existing repository product, architecture, and agent contracts,
5. observed `.project-forge/baseline.json`,
6. operational `.project-forge/state.json`,
7. implementation.

Resolve material conflicts during goal negotiation. Do not use precedence as
permission to silently violate an existing contract during execution.
