# Agent-Neutral Orchestration

Project Forge describes roles and evidence contracts, not private agent APIs.

## Roles

### Lead

Owns sequencing, shared contracts, dependency changes, integration order,
assignment boundaries, baseline approval, and final reporting.

In Brownfield, the lead also presents the observed baseline and one compact goal
proposal, obtains explicit acceptance, and prevents scope or authority drift.

### Implementer

Owns one bounded slice and its focused checks. It cannot approve its own
user-facing quality.

### Adversarial Critic

Did not author the reviewed implementation. It exercises the integrated result,
ranks concrete defects, identifies likely root causes, and gives observable
closing conditions. It does not silently rewrite the reviewed slice.

### Verifier

Confirms that commands ran against the claimed build, evidence metadata matches,
and the artifact proves the stated claim. It rejects stale, mislabeled, partial,
or inferred evidence.

## Capability Negotiation

At the beginning of a run, record whether the environment provides:

- isolated worker contexts,
- parallel execution,
- filesystem editing,
- command execution,
- browser input automation,
- screenshots or video,
- audio inspection,
- performance profiling,
- network access,
- external reference access.

Use the strongest available schedule:

| capability | execution |
|---|---|
| isolated parallel workers | parallelize independent, disjoint slices |
| isolated sequential workers | run disjoint roles one after another |
| one context only | use explicit role passes and disclose limited independence |
| no browser automation | use manual evidence or leave browser gates unverified |
| no visual capture | leave visual gates unverified |
| no profiler | leave measured performance gates unverified |
| no network | use local references and record reference coverage |

Never emulate missing evidence with confidence or code inspection.

## Safe Fan-Out

Parallel work is allowed only when all are true:

- owned paths are disjoint,
- input contracts are frozen,
- outputs can be integrated without concurrent tuning,
- each worker has a reproducible acceptance condition,
- one lead owns integration.

Keep these sequential:

- shared schemas and canonical state,
- coupled physics and collision,
- input, camera, HUD, and pause behavior,
- render pipeline, lighting, grading, and post-processing,
- cross-system timing,
- dependency and package changes,
- final baseline approval.

## Loop Semantics

The Greenfield slice loop is:

`contract -> implement -> exercise -> capture -> criticize -> rework -> verify`

The Brownfield mission loop is:

`inspect -> negotiate -> accept -> baseline -> select gap -> implement -> exercise -> capture -> criticize -> rework -> verify`

The first four Brownfield transitions happen once per accepted goal. Repeat
from `select gap` while fresh evidence is missing.

Repeat on failed evidence. Stop only when:

- all required gates pass,
- every observable acceptance criterion has fresh evidence,
- Brownfield scope and invariant checks pass,
- the accepted goal hash still matches,
- the user changes scope,
- a legal or safety constraint blocks the work,
- the same external blocker remains and meaningful local work is exhausted.

Do not encode the loop as an agent-specific slash command.

For Brownfield, a deterministic controller records progress and evaluates the
stopping condition. Persistence may come from the host agent environment, but
the controller must not claim a daemon, hook, or continuation mechanism it does
not provide.
