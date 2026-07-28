# Brownfield Goal Contract

Brownfield adoption turns one finite user outcome into a hash-bound mission
without replacing the repository's existing governance, stack, or planning
system.

The v0.2 controller operates at the Git repository root. Adopt a nested
monorepo package only through its owning repository root and scope the mission
to that package's paths.

The pre-acceptance scan is read-only. Creating the sidecar and changing product
files require the user to accept the proposed goal and autonomy envelope.

## Sidecar

Use one namespaced directory:

```text
.project-forge/
  goal.json
  baseline.json
  state.json
  evidence/
```

These files have distinct responsibilities:

- `goal.json` is the normative agreement with the user.
- `baseline.json` is the observed repository state at acceptance time.
- `state.json` is mutable execution state.
- `evidence/` contains inspectable artifacts referenced by state records.

Do not copy or replace existing `AGENTS.md`, architecture documents, roadmaps,
or quality systems merely to make the project resemble a generated Forge
project. Reference and honor them.

## Goal Shape

`goal.json` contains JSON:

```json
{
  "schema_version": 2,
  "mode": "brownfield",
  "objective": "Deliver one observable and finite product outcome.",
  "scope": {
    "include": ["src/feature/**", "tests/feature/**"],
    "exclude": [".env*", "dist/**"],
    "protected": ["package-lock.json", "src/public-api.ts"]
  },
  "acceptance_criteria": [
    {
      "id": "AC-001",
      "description": "A user completes the changed workflow through the real input path."
    }
  ],
  "invariants": [
    {
      "id": "INV-001",
      "description": "Existing saved data and public interfaces remain compatible."
    }
  ],
  "gates": [
    {
      "id": "focused-test",
      "kind": "regression",
      "description": "The focused feature and neighboring behavior are checked.",
      "command": ["npm", "test", "--", "feature"],
      "timeout_seconds": 300,
      "required": true,
      "baseline_policy": "no-regression"
    }
  ],
  "autonomy": {
    "allowed": ["read", "edit", "test", "build", "reversible-repair"],
    "ask_before": [
      "secrets",
      "destructive work",
      "production data",
      "external communication",
      "push",
      "merge",
      "release",
      "deployment"
    ]
  },
  "non_goals": ["Broad unrelated cleanup"],
  "stopping": {
    "stagnation_threshold": 3,
    "independent_review_required": true
  }
}
```

## Negotiation

After inspecting the project, present one compact proposal containing:

1. observed starting point and explicit unknowns,
2. singular outcome,
3. observable completion criteria,
4. included, excluded, and protected paths or behaviors,
5. invariants that must not regress,
6. executable gates and their baseline policy,
7. allowed autonomous actions,
8. actions that still require the user,
9. known debt excluded from the mission.

Retain the scan's worktree fingerprint with the proposal. The baseline
fingerprint returned by `validate-goal` must still match it before acceptance.
If it does not, rescan and disclose the material delta first.

Ask only about omissions that materially change product behavior, evidence,
authority, or blast radius. Do not ask the user to approve internal phases,
task decomposition, or routine reversible repairs.

The user must accept the complete proposal before `accept` creates the baseline
and state. Pass the exact goal hash and baseline fingerprint returned by
`validate-goal` to `accept`. This rejects either a draft or a repository state
that changed between presentation and acceptance. If the goal changes later,
stop with `GOAL_CHANGED`; do not silently update its stored hash.

The v0.2 controller owns one active finite mission and never overwrites an
accepted different goal. After `GOAL_CHANGED`, either restore the accepted goal
or preserve and archive the current sidecar through a separate explicitly
authorized operation before starting a new mission.

The accepted state also stores a hash of `baseline.json`. A later baseline edit
returns `BASELINE_CHANGED`; never repair it by updating the stored hash.

## Acceptance Criteria And Gates

Acceptance criteria describe observable product behavior. Gates are commands
or review procedures that provide supporting evidence. A passing command
cannot substitute for an unexercised product criterion.

Gate commands are explicit argument arrays. Shell command strings are invalid.
Use the repository's existing package manager and focused commands.

`baseline_policy` has two values:

- `must-pass`: the current gate must pass before completion.
- `no-regression`: a current failure is tolerated only when the baseline also
  failed and both results have the same non-empty, diagnosis-based failure
  fingerprint.

Do not reuse a fingerprint when the affected tests, failure mode, severity, or
user impact changed.

Scope patterns use forward-slash relative paths and support literal segments,
`*`, `**`, and `?`. List brace or character-class alternatives as separate
patterns.

## Brownfield Baseline

The baseline records:

- Git revision and branch,
- dirty paths and their content fingerprints,
- worktree fingerprint,
- detected project profile and package manager,
- available scripts,
- existing instruction files.

A dirty worktree is valid. Unchanged pre-existing user work is excluded from
mission scope calculations. Modifying or deleting that work after acceptance
is a new mission change and must fit the accepted scope.

Do not require commits after ordinary edits. A commit may be required at an
explicit integration, approval, or release gate, but it is not the unit of
progress.

## Commands

Resolve `<skill-dir>` as the directory containing `SKILL.md`:

```bash
node <skill-dir>/scripts/brownfield.mjs --project <project> inspect
node <skill-dir>/scripts/brownfield.mjs --project <project> validate-goal
node <skill-dir>/scripts/brownfield.mjs --project <project> accept \
  --goal-hash "<goal hash returned by validate-goal>" \
  --baseline-fingerprint "<baseline fingerprint returned by validate-goal>"
node <skill-dir>/scripts/brownfield.mjs --project <project> next
node <skill-dir>/scripts/brownfield.mjs --project <project> status
node <skill-dir>/scripts/brownfield.mjs --project <project> check-completion
```

`inspect`, `validate-goal`, `next`, `status`, `check-scope`, and
`check-completion` are read-only. `accept`, evidence recording, and gate
execution update only the namespaced sidecar unless the configured gate itself
has documented project effects.
