# Three.js Game Template

Use this reference only for browser games whose primary rendered experience is
3D or 2.5D.

## First Principle

Build the actual playable experience as the first screen. The first vertical
slice must include:

- player control through the real input path,
- one complete objective,
- success and failure,
- immediate restart,
- representative rendering, UI, audio, and feedback,
- deterministic or reproducible evidence hooks,
- at least one active performance scenario.

## Architecture Boundary

Keep canonical game rules independent from Three.js scene objects:

- simulation state is serializable,
- fixed-step rules do not derive from render transforms,
- rendering interpolates authoritative state,
- collisions use canonical shapes or a proven physics engine,
- input is sampled into a reproducible command log,
- random behavior uses an explicit seeded generator,
- frame work and object counts are bounded,
- owned GPU, DOM, audio, timer, and listener resources are disposed.

If the game needs established physics, navigation, parsing, or multiplayer
semantics, use a proven library instead of inventing an engine without cause.

## Required Review States

Replace generic names with product-specific states:

1. boot and first input,
2. primary verb under normal pressure,
3. central interaction or innovation hypothesis,
4. success transition,
5. representative failure and retry,
6. results or progression,
7. narrow viewport and focus recovery,
8. worst credible active performance scenario.

## Required Harness

Provide real project commands for:

- production build,
- scripted playtest,
- named screenshot set,
- baseline comparison,
- deterministic replay or reproducibility check,
- active-scenario profile.

Static screenshots cannot prove control feel. Median FPS from an idle camera
cannot prove performance.

## Visual Standard

The scene should expose the actual gameplay state clearly:

- stable framing and readable silhouettes,
- coherent depth and scale,
- grounded geometry and materials,
- lighting that supports play rather than hiding it,
- bounded effects synchronized to action,
- UI that does not obscure play,
- text that fits desktop and narrow viewports,
- reduced-motion and pause behavior,
- no remote runtime assets unless the contract explicitly permits them.
