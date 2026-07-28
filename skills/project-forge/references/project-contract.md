# Project Contract

Project Forge generates a human-readable contract and a small machine-readable
state model. Product-specific details must replace generic defaults before broad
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
