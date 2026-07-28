# Brownfield State Machine

The controller is a deterministic progress and completion oracle. The agent
chooses and implements repairs; the controller does not generate product code
or grant authority.

## Phases

| phase | meaning | exit |
|---|---|---|
| `BASELINE` | accepted repository state is being measured | every required gate has a baseline result |
| `BUILD` | one unmet acceptance criterion is being implemented | observable evidence is ready |
| `VERIFY` | current behavior and gates are being proven | rework, review, or more implementation |
| `REPAIR` | a reproduced failure has a targeted correction | fresh evidence |
| `REVIEW` | integrated result has review evidence | completion evaluation |
| `STALLED` | the same failure persisted without measurable progress | independent diagnosis or user decision |

Completion is computed read-only and is not inferred from the phase label.

## Portable Cycle

For one current bottleneck:

```text
select criterion
  -> diagnose
  -> implement the smallest coherent vertical change
  -> exercise the real path
  -> run affected gates
  -> capture evidence
  -> criticize
  -> repair or advance
```

Run `next` after every meaningful evidence update. It returns one of:

- a missing baseline gate,
- an unmet or stale acceptance criterion,
- an unproven or stale protected invariant,
- a missing or stale current gate,
- the independent review,
- a required user decision,
- an independent diagnostic step after stagnation,
- verified completion.

## Evidence Freshness

Criterion, invariant, gate, and review evidence records the current worktree
fingerprint. Any later source revision or tracked/untracked content change
makes that evidence stale. Recapture affected evidence instead of relabeling
it.

The sidecar is excluded from the fingerprint, so recording evidence does not
invalidate itself.

## Scope

Scope is evaluated as the content delta from the accepted baseline, not merely
as the current `git status`.

- Unchanged dirty baseline paths remain attributed to the user.
- New or changed paths must match `scope.include`.
- `scope.exclude` and `scope.protected` always win.
- A new or changed symlink whose resolved target leaves the repository is a
  scope violation even when its path matches `scope.include`.
- A commit during the mission does not hide its changed paths.
- A scope violation produces `NEEDS_DECISION`, never automatic expansion.

The deterministic scope fingerprint covers tracked files and non-ignored
untracked files. Ignored caches and generated outputs are outside that
mechanical proof; ignored secrets and other sensitive paths remain authority
boundaries that the agent and independent review must honor explicitly.

## Completion Outcomes

| outcome | meaning |
|---|---|
| `VERIFIED` | every criterion, required gate, scope check, and required independent review is current and accepted |
| `NEEDS_BASELINE` | at least one required baseline gate has not run |
| `NEEDS_EVIDENCE` | implementation or fresh proof remains |
| `NEEDS_DECISION` | worktree changes exceed the accepted scope |
| `GOAL_CHANGED` | normative goal content no longer matches the accepted hash |
| `BASELINE_CHANGED` | the immutable accepted baseline record no longer matches its state hash |
| `STALLED` | repeated repair attempts made no measurable progress |

`VERIFIED` requires all of:

- every acceptance criterion is `PASS` with a current fingerprint,
- every protected invariant is `PASS` with a current fingerprint,
- every required gate passes its baseline policy with current evidence,
- no path exceeds the accepted scope,
- an independent review passes when required,
- the accepted goal hash still matches.
- the accepted baseline record still matches its stored hash.

## Stagnation

Record a stable root-cause fingerprint after a failed repair. A larger set of
fresh passing criteria or gates is measurable progress and resets the streak.
The same fingerprint reaches `STALLED` after the negotiated threshold without
such progress.

On the first `STALLED` result, use one independent diagnostic angle. Ask the
user only when that pass finds no new in-scope technical route or reaches an
authority boundary. A newly fresh passing criterion, invariant, gate, or
independent review clears the stalled flag and returns the mission to normal
convergence; the failed-attempt history remains recorded.

## Mutation Commands

```bash
node <skill-dir>/scripts/brownfield.mjs --project <project> \
  run-gate --gate <id> --stage baseline

node <skill-dir>/scripts/brownfield.mjs --project <project> \
  run-gate --gate <id> --stage current

node <skill-dir>/scripts/brownfield.mjs --project <project> \
  record-criterion --criterion <id> --status PASS \
  --evidence "<inspectable observation or artifact>"

node <skill-dir>/scripts/brownfield.mjs --project <project> \
  record-invariant --invariant <id> --status PASS \
  --evidence "<inspectable preservation evidence>"

node <skill-dir>/scripts/brownfield.mjs --project <project> \
  record-review --status PASS --independence independent \
  --evidence "<review report or artifact>"

node <skill-dir>/scripts/brownfield.mjs --project <project> \
  record-failure --fingerprint <stable-root-cause> \
  --summary "<concise diagnosis>"
```

For a failed `no-regression` gate, pass
`--failure-fingerprint <stable-diagnosis>` during both baseline and current
capture. Automatically generated fingerprints are conservative and may become
different when incidental command output changes.
