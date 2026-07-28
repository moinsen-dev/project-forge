# Critic Protocol

## Report Template

```text
VERDICT: PASS | REWORK | BLOCKED | UNVERIFIED
PROJECT: <name>
SLICE: <id>
REVISION: <commit or build id>
INDEPENDENCE: independent | limited
ENVIRONMENT: <runtime, viewport, device, relevant tools>

GATES:
- contract: passed | failed | blocked | unverified
- build: passed | failed | blocked | unverified
- core loop: passed | failed | blocked | unverified
- interaction: passed | failed | blocked | unverified
- visual: passed | failed | blocked | unverified
- accessibility: passed | failed | blocked | unverified
- determinism: passed | failed | blocked | unverified
- performance: passed | failed | blocked | unverified
- originality: passed | failed | blocked | unverified

FINDINGS:
1. [critical|high|medium|low] <observable symptom>
   Reproduce: <exact steps, fixture, input log, or state>
   Evidence: <artifact or metric>
   Owner: <subsystem>
   Cause hypothesis: <hypothesis, not asserted fact>
   Acceptance: <observable closing condition>

BLIND A/B:
- reference set: <identifiers or N/A>
- preferred result: <A, B, tie, or N/A>
- reasons: <observable differences>
- distinctness concern: <none or concrete concern>

TOP NEXT FIX: <single highest-impact correction>
RESIDUAL RISK: <what remains unproven>
```

## Game Review Dimensions

Use applicable dimensions only:

- input response and control readability,
- physical credibility and state readability,
- route, collision, objective, and threat readability,
- composition, depth, scale, silhouette, and hierarchy,
- geometry, material, lighting, fog, shadow, and grounding,
- action, impact, damage, success, and failure feedback,
- animation, camera, motion comfort, and timing,
- audio clarity, synchronization, and dynamic range,
- HUD clarity, text fit, and playfield obstruction,
- stability, placeholders, clipping, aliasing, and repetition.

Scores from 1-10 are optional diagnostics. A high average cannot cancel a
critical defect or missing evidence.

## App Review Dimensions

- primary workflow completion,
- information hierarchy and scanability,
- input validation and recovery,
- loading, empty, unavailable, and error states,
- keyboard, focus, screen-reader, and responsive behavior,
- privacy and safety boundaries,
- latency and active performance,
- state consistency and persistence,
- visual polish without obscuring work.

## Blind Comparison

Blind comparisons are useful only when:

- references are legally obtained and relevant,
- labels and placement do not reveal identity,
- framing does not crop defects,
- the critic scores before identity is revealed,
- similarity itself is checked as a potential originality defect.

The project does not need to resemble the reference. It needs to meet or exceed
the relevant clarity, coherence, responsiveness, and polish bar in its own
identity.
