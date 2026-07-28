# Quality Gates

Quality is a set of claims supported by reproducible evidence.

## Evidence Record

Every captured artifact should identify:

- project and build identifier,
- source revision when available,
- config hash,
- seed or fixture,
- environment and viewport,
- scenario and simulation frame or timestamp,
- input or request log,
- state hash when deterministic behavior is claimed,
- console or server error count,
- capture tool and version.

## Standard Gates

Adapt these to the chosen template:

| gate | minimum evidence |
|---|---|
| contract | strict validator output |
| build | production build command and exit result |
| core loop | scripted or recorded end-to-end scenario |
| deterministic behavior | repeated matching state hashes |
| interaction | real input/request path, not direct state mutation |
| visual quality | named screenshots at representative viewports |
| motion quality | trace or video evidence where stills are insufficient |
| accessibility | keyboard, focus, reduced motion, contrast, text fit |
| resilience | restart, focus loss, resize, failure, recovery |
| performance | active scenarios with percentile and worst-frame data |
| originality | reference review with explicit distinctness check |
| final acceptance | independent critic and verifier reports |

## Review Outcomes

Use only:

- `PASS`: evidence meets every applicable condition.
- `REWORK`: defects are reproducible and locally actionable.
- `BLOCKED`: an external requirement prevents meaningful progress.
- `UNVERIFIED`: evidence is absent or the required capability is unavailable.

`UNVERIFIED` is not failure, but it is never completion.

## Brownfield Baselines

Run required baseline gates after the user accepts the goal and before product
edits begin. Classify each gate explicitly:

- `must-pass`: current evidence must pass.
- `no-regression`: an existing failure may remain only when baseline and current
  captures share the same non-empty, diagnosis-based failure fingerprint.

Do not require the whole legacy project to become green unless that outcome is
inside the accepted goal. Conversely, do not hide a worsened failure under an
old label. A change in failing tests, failure mode, severity, or user impact
requires a new fingerprint and blocks `no-regression`.

Criterion, invariant, gate, and review evidence is stale when its recorded
worktree fingerprint no longer matches the current product state.

## Visual Comparison

When legal reference captures are available:

1. Normalize viewport and crop without hiding defects.
2. Remove labels and randomize A/B placement.
3. Score both frames before revealing identity.
4. Explain preference through observable composition, readability, material,
   motion, feedback, and polish differences.
5. Convert gaps into owned findings.
6. Check that the project remains legally and visually distinct.

Comparison is diagnostic. The goal is not pixel similarity.

## Acceptance Thresholds

A user-facing state fails while:

- a critical or high defect remains,
- the primary action is unreadable or unresponsive,
- a required state cannot be reproduced,
- evidence is stale or mismatched,
- the result visibly presents as placeholder work,
- accessibility or performance budgets are breached,
- any required gate is `unverified`.

Numerical critic scores may support review, but cannot replace concrete
findings and evidence.
