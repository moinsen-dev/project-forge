import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const controller = path.join(
  root,
  "skills",
  "project-forge",
  "scripts",
  "brownfield.mjs",
);

function spawn(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    ...options,
  });
}

function git(project, args) {
  const result = spawn("git", args, { cwd: project });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function run(project, command, args = []) {
  return spawn(process.execPath, [
    controller,
    "--project",
    project,
    command,
    ...args,
  ]);
}

async function createProject() {
  const project = await fs.mkdtemp(
    path.join(os.tmpdir(), "project-forge-brownfield-"),
  );
  await fs.mkdir(path.join(project, "src"));
  await fs.writeFile(
    path.join(project, "package.json"),
    `${JSON.stringify(
      {
        name: "legacy-app",
        private: true,
        packageManager: "npm@10.0.0",
        scripts: {
          test: "node --test",
          build: "node -e \"console.log('build ok')\"",
        },
      },
      null,
      2,
    )}\n`,
  );
  await fs.writeFile(
    path.join(project, "AGENTS.md"),
    "# Existing project instructions\n\nPreserve user changes.\n",
  );
  await fs.writeFile(path.join(project, "README.md"), "# Legacy App\n");
  await fs.writeFile(
    path.join(project, "src", "index.js"),
    "export const value = 1;\n",
  );
  git(project, ["init", "-q"]);
  git(project, ["config", "user.email", "forge-tests@example.invalid"]);
  git(project, ["config", "user.name", "Project Forge Tests"]);
  git(project, ["add", "."]);
  git(project, ["commit", "-qm", "initial fixture"]);
  return project;
}

function goal({
  gateCommand = [process.execPath, "-e", "console.log('gate ok')"],
  baselinePolicy = "must-pass",
} = {}) {
  return {
    schema_version: 2,
    mode: "brownfield",
    objective:
      "Deliver one verified Brownfield behavior without damaging existing work.",
    scope: {
      include: ["src/**", "tests/**"],
      exclude: [".env*", "dist/**"],
      protected: ["package-lock.json"],
    },
    acceptance_criteria: [
      {
        id: "AC-001",
        description:
          "The new behavior is observable through the real project path.",
      },
    ],
    invariants: [
      {
        id: "INV-001",
        description: "Existing project instructions and user changes survive.",
      },
    ],
    gates: [
      {
        id: "test",
        kind: "regression",
        description: "The focused regression gate does not get worse.",
        command: gateCommand,
        timeout_seconds: 30,
        required: true,
        baseline_policy: baselinePolicy,
      },
    ],
    autonomy: {
      allowed: ["read", "edit", "test", "build", "reversible-repair"],
      ask_before: [
        "secrets",
        "destructive work",
        "production data",
        "external communication",
        "push",
        "merge",
        "release",
        "deployment",
      ],
    },
    non_goals: ["Broad unrelated cleanup"],
    stopping: {
      stagnation_threshold: 3,
      independent_review_required: true,
    },
  };
}

async function writeGoal(project, value = goal()) {
  const directory = path.join(project, ".project-forge");
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(
    path.join(directory, "goal.json"),
    `${JSON.stringify(value, null, 2)}\n`,
  );
}

function outputJson(result) {
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function acceptMission(project) {
  const validated = outputJson(run(project, "validate-goal"));
  return outputJson(
    run(project, "accept", [
      "--goal-hash",
      validated.goal_hash,
      "--baseline-fingerprint",
      validated.baseline_fingerprint,
    ]),
  );
}

function recordInvariant(project, evidence = "The protected behavior survived.") {
  return outputJson(
    run(project, "record-invariant", [
      "--invariant",
      "INV-001",
      "--status",
      "PASS",
      "--evidence",
      evidence,
    ]),
  );
}

test("inspect is read-only and reports the observed Brownfield baseline", async () => {
  const project = await createProject();
  try {
    await fs.writeFile(
      path.join(project, "src", "index.js"),
      "export const value = 2; // user work\n",
    );
    const beforeStatus = git(project, ["status", "--short"]);
    const inspected = outputJson(run(project, "inspect"));
    const afterStatus = git(project, ["status", "--short"]);

    assert.equal(inspected.profile, "node");
    assert.equal(inspected.package_manager, "npm");
    assert.deepEqual(inspected.scripts, ["build", "test"]);
    assert.deepEqual(inspected.instruction_files, ["AGENTS.md"]);
    assert.deepEqual(inspected.changed_paths, ["src/index.js"]);
    assert.equal(inspected.clean, false);
    assert.match(inspected.worktree_fingerprint, /^[a-f0-9]{64}$/);
    assert.equal(beforeStatus, afterStatus);
    await assert.rejects(
      fs.access(path.join(project, ".project-forge")),
    );
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("inspect reports a malformed existing manifest as an observed issue", async () => {
  const project = await createProject();
  try {
    await fs.writeFile(path.join(project, "package.json"), "{ invalid json\n");
    const inspected = outputJson(run(project, "inspect"));

    assert.equal(inspected.profile, "node");
    assert.equal(inspected.package_manager, "npm");
    assert.deepEqual(inspected.scripts, []);
    assert.equal(inspected.observations[0].id, "package-json-invalid");
    assert.match(inspected.observations[0].detail, /valid JSON/);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("accept captures dirty user work and is idempotent for the same goal", async () => {
  const project = await createProject();
  try {
    await fs.writeFile(
      path.join(project, "src", "index.js"),
      "export const value = 7; // uncommitted user work\n",
    );
    await writeGoal(project);

    const validated = outputJson(run(project, "validate-goal"));
    assert.match(validated.baseline_fingerprint, /^[a-f0-9]{64}$/);
    const unbound = run(project, "accept");
    assert.notEqual(unbound.status, 0);
    assert.match(unbound.stderr, /--goal-hash/);

    const accepted = outputJson(
      run(project, "accept", [
        "--goal-hash",
        validated.goal_hash,
        "--baseline-fingerprint",
        validated.baseline_fingerprint,
      ]),
    );
    const acceptedAgain = outputJson(
      run(project, "accept", [
        "--goal-hash",
        validated.goal_hash,
        "--baseline-fingerprint",
        validated.baseline_fingerprint,
      ]),
    );
    const baseline = JSON.parse(
      await fs.readFile(
        path.join(project, ".project-forge", "baseline.json"),
        "utf8",
      ),
    );
    const state = JSON.parse(
      await fs.readFile(
        path.join(project, ".project-forge", "state.json"),
        "utf8",
      ),
    );

    assert.equal(validated.valid, true);
    assert.equal(accepted.status, "ACCEPTED");
    assert.equal(acceptedAgain.status, "ALREADY_ACCEPTED");
    assert.deepEqual(baseline.git.dirty_paths, ["src/index.js"]);
    assert.equal(state.phase, "BASELINE");
    assert.equal(state.goal_hash, accepted.goal_hash);
    assert.equal(state.baseline_hash, accepted.baseline_hash);
    assert.match(
      await fs.readFile(path.join(project, "src", "index.js"), "utf8"),
      /uncommitted user work/,
    );
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("editing the accepted baseline produces BASELINE_CHANGED", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    const baselinePath = path.join(
      project,
      ".project-forge",
      "baseline.json",
    );
    const baseline = JSON.parse(await fs.readFile(baselinePath, "utf8"));
    baseline.detected.observations.push({
      id: "forged-baseline",
      detail: "This observation was added after acceptance.",
    });
    await fs.writeFile(
      baselinePath,
      `${JSON.stringify(baseline, null, 2)}\n`,
    );

    const completion = outputJson(run(project, "check-completion"));
    assert.equal(completion.status, "BASELINE_CHANGED");
    const scope = outputJson(run(project, "check-scope"));
    assert.equal(scope.status, "BASELINE_CHANGED");
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("accept rejects a goal edited after its hash was presented", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    const presented = outputJson(run(project, "validate-goal"));
    const edited = goal();
    edited.objective =
      "Deliver a different finite outcome that has not yet been accepted.";
    await writeGoal(project, edited);

    const staleAcceptance = run(project, "accept", [
      "--goal-hash",
      presented.goal_hash,
      "--baseline-fingerprint",
      presented.baseline_fingerprint,
    ]);
    assert.notEqual(staleAcceptance.status, 0);
    assert.match(staleAcceptance.stderr, /changed after validation/);
    await assert.rejects(
      fs.access(path.join(project, ".project-forge", "baseline.json")),
    );
    await assert.rejects(
      fs.access(path.join(project, ".project-forge", "state.json")),
    );
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("accept rejects a repository changed after the observed baseline", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    const presented = outputJson(run(project, "validate-goal"));
    await fs.writeFile(
      path.join(project, "src", "index.js"),
      "export const value = 99; // changed after negotiation\n",
    );

    const staleBaseline = run(project, "accept", [
      "--goal-hash",
      presented.goal_hash,
      "--baseline-fingerprint",
      presented.baseline_fingerprint,
    ]);
    assert.notEqual(staleBaseline.status, 0);
    assert.match(staleBaseline.stderr, /baseline changed after validation/);
    await assert.rejects(
      fs.access(path.join(project, ".project-forge", "state.json")),
    );
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("completion requires fresh criteria, gates, scope, and independent review", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "baseline",
      ]),
    );

    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const feature = 'verified';\n",
    );
    outputJson(
      run(project, "record-criterion", [
        "--criterion",
        "AC-001",
        "--status",
        "PASS",
        "--evidence",
        "Observed through the real fixture path.",
      ]),
    );
    recordInvariant(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "current",
      ]),
    );
    outputJson(
      run(project, "record-review", [
        "--status",
        "PASS",
        "--independence",
        "independent",
        "--evidence",
        "Independent fixture review passed.",
      ]),
    );

    const statePath = path.join(project, ".project-forge", "state.json");
    const before = await fs.readFile(statePath);
    const beforeMtime = (await fs.stat(statePath)).mtimeMs;
    const completion = outputJson(run(project, "check-completion"));

    assert.equal(completion.status, "VERIFIED");
    assert.deepEqual(completion.missing_acceptance, []);
    assert.deepEqual(completion.missing_gates, []);
    assert.deepEqual(completion.scope_violations, []);
    assert.deepEqual(await fs.readFile(statePath), before);
    assert.equal((await fs.stat(statePath)).mtimeMs, beforeMtime);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("next exposes one deterministic bottleneck through the full state machine", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    let next = outputJson(run(project, "next"));
    assert.equal(next.kind, "baseline-gate");
    assert.equal(next.id, "test");

    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "baseline",
      ]),
    );
    next = outputJson(run(project, "next"));
    assert.equal(next.kind, "acceptance-criterion");
    assert.equal(next.id, "AC-001");

    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const feature = 'state-machine';\n",
    );
    outputJson(
      run(project, "record-criterion", [
        "--criterion",
        "AC-001",
        "--status",
        "PASS",
        "--evidence",
        "State-machine feature observed.",
      ]),
    );
    next = outputJson(run(project, "next"));
    assert.equal(next.kind, "protected-invariant");
    assert.equal(next.id, "INV-001");

    recordInvariant(project);
    next = outputJson(run(project, "next"));
    assert.equal(next.kind, "current-gate");
    assert.equal(next.id, "test");

    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "current",
      ]),
    );
    next = outputJson(run(project, "next"));
    assert.equal(next.kind, "independent-review");

    outputJson(
      run(project, "record-review", [
        "--status",
        "PASS",
        "--independence",
        "independent",
        "--evidence",
        "State-machine path independently reviewed.",
      ]),
    );
    const statePath = path.join(project, ".project-forge", "state.json");
    const before = await fs.readFile(statePath);
    const status = outputJson(run(project, "status"));
    next = outputJson(run(project, "next"));

    assert.equal(status.completion.status, "VERIFIED");
    assert.equal(next.kind, "complete");
    assert.deepEqual(await fs.readFile(statePath), before);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("a matching pre-existing gate failure is tolerated only by no-regression policy", async () => {
  const project = await createProject();
  try {
    await writeGoal(
      project,
      goal({
        gateCommand: [process.execPath, "-e", "process.exit(7)"],
        baselinePolicy: "no-regression",
      }),
    );
    acceptMission(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "baseline",
        "--failure-fingerprint",
        "known-legacy-failure",
      ]),
    );
    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const feature = 'safe';\n",
    );
    outputJson(
      run(project, "record-criterion", [
        "--criterion",
        "AC-001",
        "--status",
        "PASS",
        "--evidence",
        "Behavior observed.",
      ]),
    );
    recordInvariant(project, "Existing user work remained byte-for-byte intact.");
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "current",
        "--failure-fingerprint",
        "known-legacy-failure",
      ]),
    );
    outputJson(
      run(project, "record-review", [
        "--status",
        "PASS",
        "--independence",
        "independent",
        "--evidence",
        "No regression observed.",
      ]),
    );

    const completion = outputJson(run(project, "check-completion"));
    assert.equal(completion.status, "VERIFIED");
    assert.deepEqual(completion.tolerated_preexisting_failures, ["test"]);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("a changed failure fingerprint is an introduced regression", async () => {
  const project = await createProject();
  try {
    await writeGoal(
      project,
      goal({
        gateCommand: [process.execPath, "-e", "process.exit(7)"],
        baselinePolicy: "no-regression",
      }),
    );
    acceptMission(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "baseline",
        "--failure-fingerprint",
        "one-known-test",
      ]),
    );
    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const feature = 'regressed';\n",
    );
    outputJson(
      run(project, "record-criterion", [
        "--criterion",
        "AC-001",
        "--status",
        "PASS",
        "--evidence",
        "The goal behavior itself was observed.",
      ]),
    );
    recordInvariant(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "current",
        "--failure-fingerprint",
        "two-tests-now-fail",
      ]),
    );
    outputJson(
      run(project, "record-review", [
        "--status",
        "PASS",
        "--independence",
        "independent",
        "--evidence",
        "The behavior was reviewed, with a neighboring regression noted.",
      ]),
    );

    const completion = outputJson(run(project, "check-completion"));
    assert.equal(completion.status, "NEEDS_EVIDENCE");
    assert.deepEqual(completion.missing_gates, ["test"]);
    assert.deepEqual(completion.tolerated_preexisting_failures, []);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("implementation evidence cannot skip the accepted baseline phase", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);

    const criterion = run(project, "record-criterion", [
      "--criterion",
      "AC-001",
      "--status",
      "PASS",
      "--evidence",
      "Untrustworthy evidence captured before the baseline.",
    ]);
    const gate = run(project, "run-gate", [
      "--gate",
      "test",
      "--stage",
      "current",
    ]);
    const invariant = run(project, "record-invariant", [
      "--invariant",
      "INV-001",
      "--status",
      "PASS",
      "--evidence",
      "Untrustworthy invariant evidence captured before the baseline.",
    ]);

    assert.notEqual(criterion.status, 0);
    assert.match(criterion.stderr, /baseline gate/);
    assert.notEqual(gate.status, 0);
    assert.match(gate.stderr, /baseline gate/);
    assert.notEqual(invariant.status, 0);
    assert.match(invariant.stderr, /baseline gate/);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("out-of-scope edits and changed goals require a new user decision", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    await fs.writeFile(path.join(project, "README.md"), "# Scope drift\n");

    const drifted = outputJson(run(project, "check-completion"));
    assert.equal(drifted.status, "NEEDS_DECISION");
    assert.deepEqual(drifted.scope_violations, ["README.md"]);

    const changedGoal = goal();
    changedGoal.objective =
      "A materially different objective that was never accepted by the user.";
    changedGoal.acceptance_criteria.push({
      id: "AC-002",
      description:
        "A newly added criterion must not enter the accepted mission silently.",
    });
    await writeGoal(project, changedGoal);
    const changed = outputJson(run(project, "check-completion"));
    assert.equal(changed.status, "GOAL_CHANGED");
    const changedScope = outputJson(run(project, "check-scope"));
    assert.equal(changedScope.status, "GOAL_CHANGED");

    const changedValidation = outputJson(run(project, "validate-goal"));
    const reaccepted = run(project, "accept", [
      "--goal-hash",
      changedValidation.goal_hash,
      "--baseline-fingerprint",
      changedValidation.baseline_fingerprint,
    ]);
    assert.notEqual(reaccepted.status, 0);
    assert.match(reaccepted.stderr, /different goal is already accepted/);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("an in-scope symlink cannot escape the project root", async () => {
  const project = await createProject();
  const outside = await fs.mkdtemp(
    path.join(os.tmpdir(), "project-forge-symlink-target-"),
  );
  try {
    await writeGoal(project);
    acceptMission(project);
    await fs.writeFile(path.join(outside, "secret.txt"), "outside\n");
    await fs.symlink(
      path.join(outside, "secret.txt"),
      path.join(project, "src", "escaped.txt"),
    );

    const completion = outputJson(run(project, "check-completion"));
    assert.equal(completion.status, "NEEDS_DECISION");
    assert.deepEqual(completion.scope_violations, ["src/escaped.txt"]);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test("source changes make previously captured evidence stale", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "baseline",
      ]),
    );
    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const feature = 1;\n",
    );
    outputJson(
      run(project, "record-criterion", [
        "--criterion",
        "AC-001",
        "--status",
        "PASS",
        "--evidence",
        "Feature one observed.",
      ]),
    );
    recordInvariant(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "current",
      ]),
    );
    outputJson(
      run(project, "record-review", [
        "--status",
        "PASS",
        "--independence",
        "independent",
        "--evidence",
        "Feature one independently reviewed.",
      ]),
    );
    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const feature = 2;\n",
    );

    const completion = outputJson(run(project, "check-completion"));
    assert.equal(completion.status, "NEEDS_EVIDENCE");
    assert.deepEqual(completion.stale_acceptance, ["AC-001"]);
    assert.deepEqual(completion.stale_invariants, ["INV-001"]);
    assert.deepEqual(completion.stale_gates, ["test"]);
    assert.equal(completion.review, "STALE");
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("an unverified protected invariant blocks completion", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "baseline",
      ]),
    );
    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const feature = 'done';\n",
    );
    outputJson(
      run(project, "record-criterion", [
        "--criterion",
        "AC-001",
        "--status",
        "PASS",
        "--evidence",
        "Goal behavior observed.",
      ]),
    );
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "current",
      ]),
    );
    outputJson(
      run(project, "record-review", [
        "--status",
        "PASS",
        "--independence",
        "independent",
        "--evidence",
        "Independent review passed the changed behavior.",
      ]),
    );

    const completion = outputJson(run(project, "check-completion"));
    assert.equal(completion.status, "NEEDS_EVIDENCE");
    assert.deepEqual(completion.missing_invariants, ["INV-001"]);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("manually forged PASS state without evidence is rejected", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    const statePath = path.join(project, ".project-forge", "state.json");
    const baseline = JSON.parse(
      await fs.readFile(
        path.join(project, ".project-forge", "baseline.json"),
        "utf8",
      ),
    );
    const state = JSON.parse(await fs.readFile(statePath, "utf8"));
    state.acceptance_criteria[0].status = "PASS";
    state.acceptance_criteria[0].worktree_fingerprint =
      baseline.worktree_fingerprint;
    await fs.writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`);

    const completion = run(project, "check-completion");
    assert.notEqual(completion.status, 0);
    assert.match(completion.stderr, /PASS without evidence/);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("three identical failures without progress produce STALLED", async () => {
  const project = await createProject();
  try {
    await writeGoal(project);
    acceptMission(project);
    outputJson(
      run(project, "run-gate", [
        "--gate",
        "test",
        "--stage",
        "baseline",
      ]),
    );

    for (let attempt = 0; attempt < 3; attempt += 1) {
      outputJson(
        run(project, "record-failure", [
          "--fingerprint",
          "same-root-cause",
          "--summary",
          "The same focused repair did not improve any criterion or gate.",
        ]),
      );
    }

    const completion = outputJson(run(project, "check-completion"));
    assert.equal(completion.status, "STALLED");
    assert.equal(completion.stagnation.streak, 3);

    await fs.writeFile(
      path.join(project, "src", "feature.js"),
      "export const recovered = true;\n",
    );
    outputJson(
      run(project, "record-criterion", [
        "--criterion",
        "AC-001",
        "--status",
        "PASS",
        "--evidence",
        "An independent diagnostic path produced new observable progress.",
      ]),
    );
    const recovered = outputJson(run(project, "check-completion"));
    assert.equal(recovered.status, "NEEDS_EVIDENCE");
    assert.equal(recovered.stagnation.stalled, false);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
  }
});

test("goal validation rejects shell commands and unsafe sidecar symlinks", async () => {
  const project = await createProject();
  const outside = await fs.mkdtemp(
    path.join(os.tmpdir(), "project-forge-outside-"),
  );
  try {
    const invalid = goal();
    invalid.gates[0].command = "npm test";
    await writeGoal(project, invalid);
    const shellCommand = run(project, "validate-goal");
    assert.notEqual(shellCommand.status, 0);
    assert.match(shellCommand.stderr, /argv array/);

    const explicitShell = goal();
    explicitShell.gates[0].command = ["sh", "-c", "npm test"];
    await writeGoal(project, explicitShell);
    const shellExecutable = run(project, "validate-goal");
    assert.notEqual(shellExecutable.status, 0);
    assert.match(shellExecutable.stderr, /cannot invoke a command shell/);

    await fs.rm(path.join(project, ".project-forge"), {
      recursive: true,
      force: true,
    });
    await fs.writeFile(
      path.join(outside, "goal.json"),
      `${JSON.stringify(goal(), null, 2)}\n`,
    );
    await fs.symlink(outside, path.join(project, ".project-forge"));
    const linked = run(project, "validate-goal");
    assert.notEqual(linked.status, 0);
    assert.match(linked.stderr, /symlink/);
  } finally {
    await fs.rm(project, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test("the public skill exposes negotiation, adoption, and verified completion", async () => {
  const skill = await fs.readFile(
    path.join(root, "skills", "project-forge", "SKILL.md"),
    "utf8",
  );

  for (const phrase of [
    "Negotiate One Finite Goal",
    ".project-forge/goal.json",
    "brownfield.mjs",
    "GOAL_CHANGED",
    "check-completion",
    "VERIFIED",
    "Do not require a clean worktree",
  ]) {
    assert.match(skill, new RegExp(phrase.replaceAll(".", "\\.")));
  }
});

test("the controller exposes portable command help", () => {
  const help = spawn(process.execPath, [controller, "--help"], { cwd: root });

  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /validate-goal/);
  assert.match(help.stdout, /record-invariant/);
  assert.match(help.stdout, /check-completion/);
});
