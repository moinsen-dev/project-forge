#!/usr/bin/env node

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

const SIDECAR_DIRECTORY = ".project-forge";
const DEFAULT_GOAL = `${SIDECAR_DIRECTORY}/goal.json`;
const DEFAULT_BASELINE = `${SIDECAR_DIRECTORY}/baseline.json`;
const DEFAULT_STATE = `${SIDECAR_DIRECTORY}/state.json`;
const SCHEMA_VERSION = 2;
const MAX_COMMAND_OUTPUT = 8_000;
const MAX_ATTEMPTS = 20;
const MAX_GIT_OUTPUT = 64 * 1024 * 1024;

const CRITERION_STATUSES = new Set(["PENDING", "PASS", "FAIL"]);
const GATE_STATUSES = new Set(["PENDING", "PASS", "FAIL"]);
const REVIEW_STATUSES = new Set(["PENDING", "PASS", "FAIL"]);
const INDEPENDENCE_STATES = new Set(["pending", "independent", "limited"]);
const PHASES = new Set([
  "BASELINE",
  "BUILD",
  "VERIFY",
  "REPAIR",
  "REVIEW",
  "STALLED",
]);
const GATE_KINDS = new Set([
  "acceptance",
  "regression",
  "safety",
  "optional",
]);
const BASELINE_POLICIES = new Set(["must-pass", "no-regression"]);
const USAGE = `
Usage:
  node brownfield.mjs --project <repository> inspect
  node brownfield.mjs --project <repository> validate-goal
  node brownfield.mjs --project <repository> accept --goal-hash <sha256> --baseline-fingerprint <sha256>
  node brownfield.mjs --project <repository> next
  node brownfield.mjs --project <repository> status
  node brownfield.mjs --project <repository> check-scope
  node brownfield.mjs --project <repository> check-completion
  node brownfield.mjs --project <repository> run-gate --gate <id> --stage <baseline|current>
  node brownfield.mjs --project <repository> record-criterion --criterion <id> --status <PASS|FAIL> --evidence <summary>
  node brownfield.mjs --project <repository> record-invariant --invariant <id> --status <PASS|FAIL> --evidence <summary>
  node brownfield.mjs --project <repository> record-review --status <PASS|FAIL> --independence <independent|limited> --evidence <summary>
  node brownfield.mjs --project <repository> record-failure --fingerprint <id> --summary <diagnosis>
`.trim();

class ContractError extends Error {}

function requireCondition(condition, message) {
  if (!condition) {
    throw new ContractError(message);
  }
}

function requireObject(value, label) {
  requireCondition(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label} must be an object`,
  );
  return value;
}

function requireString(value, label, minimumLength = 1) {
  requireCondition(
    typeof value === "string" && value.trim().length >= minimumLength,
    `${label} must be a non-empty string`,
  );
  return value;
}

function requireBoolean(value, label) {
  requireCondition(typeof value === "boolean", `${label} must be a boolean`);
  return value;
}

function requireStringArray(value, label, { nonempty = false } = {}) {
  requireCondition(Array.isArray(value), `${label} must be an array`);
  requireCondition(
    value.every((item) => typeof item === "string" && item.trim().length > 0),
    `${label} must contain only non-empty strings`,
  );
  if (nonempty) {
    requireCondition(value.length > 0, `${label} must not be empty`);
  }
  return value;
}

function requireKnownKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    requireCondition(allowed.has(key), `${label} contains unknown field: ${key}`);
  }
}

function stableValue(value) {
  if (Array.isArray(value)) {
    return value.map(stableValue);
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stableValue(value[key])]),
    );
  }
  return value;
}

function stableStringify(value) {
  return JSON.stringify(stableValue(value));
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function now() {
  return new Date().toISOString();
}

function parseCli(argv) {
  const options = {};
  let command = null;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--help" || token === "-h") {
      options.help = true;
      continue;
    }
    if (!token.startsWith("--")) {
      requireCondition(command === null, `Unexpected argument: ${token}`);
      command = token;
      continue;
    }

    const key = token.slice(2);
    const value = argv[index + 1];
    requireCondition(
      value !== undefined && !value.startsWith("--"),
      `Missing value for --${key}`,
    );
    options[key] = value;
    index += 1;
  }

  if (options.help) {
    return { command, options };
  }
  requireCondition(command, "A command is required");
  return { command, options };
}

async function resolveProjectRoot(input) {
  const original = path.resolve(input ?? ".");
  let stat;
  try {
    stat = await fs.lstat(original);
  } catch {
    throw new ContractError(`Project root does not exist: ${original}`);
  }
  requireCondition(stat.isDirectory(), `Project root is not a directory: ${original}`);
  requireCondition(!stat.isSymbolicLink(), "Project root cannot be a symlink");
  return {
    original,
    real: await fs.realpath(original),
  };
}

function relativeInside(base, target) {
  const relative = path.relative(base, target);
  if (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  ) {
    return relative;
  }
  return null;
}

async function safeProjectPath(root, requested) {
  const requestedValue = requested ?? DEFAULT_GOAL;
  const absolute = path.isAbsolute(requestedValue)
    ? path.resolve(requestedValue)
    : path.resolve(root.original, requestedValue);

  let relative = relativeInside(root.original, absolute);
  if (relative === null) {
    relative = relativeInside(root.real, absolute);
  }
  requireCondition(
    relative !== null,
    "Project Forge paths must stay inside the project root",
  );

  const target = path.resolve(root.real, relative);
  requireCondition(
    relativeInside(root.real, target) !== null,
    "Project Forge paths must stay inside the project root",
  );

  let current = root.real;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      const stat = await fs.lstat(current);
      requireCondition(
        !stat.isSymbolicLink(),
        "Project Forge paths cannot contain a symlink",
      );
    } catch (error) {
      if (error instanceof ContractError) {
        throw error;
      }
      if (error?.code !== "ENOENT") {
        throw error;
      }
    }
  }
  return target;
}

async function readJson(filePath, label) {
  let source;
  try {
    source = await fs.readFile(filePath, "utf8");
  } catch (error) {
    throw new ContractError(`${label} does not exist: ${filePath}`);
  }
  try {
    const value = JSON.parse(source);
    return requireObject(value, label);
  } catch (error) {
    if (error instanceof ContractError) {
      throw error;
    }
    throw new ContractError(`${label} must contain valid JSON: ${error.message}`);
  }
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function atomicWriteJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const directoryStat = await fs.lstat(path.dirname(filePath));
  requireCondition(
    !directoryStat.isSymbolicLink(),
    "Project Forge paths cannot contain a symlink",
  );

  const temporary = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`,
  );
  let handle;
  try {
    handle = await fs.open(temporary, "wx", 0o600);
    await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`, "utf8");
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(temporary, filePath);
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => {});
    }
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

function runProcess(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: options.encoding ?? "utf8",
    shell: false,
    timeout: options.timeout,
    maxBuffer: options.maxBuffer ?? MAX_GIT_OUTPUT,
  });
  return result;
}

function git(root, args, { allowFailure = false, encoding = "utf8" } = {}) {
  const result = runProcess("git", ["-C", root.real, ...args], root.real, {
    encoding,
  });
  if (!allowFailure && result.status !== 0) {
    const detail =
      typeof result.stderr === "string"
        ? result.stderr.trim()
        : result.stderr?.toString("utf8").trim();
    throw new ContractError(
      `Git command failed: git ${args.join(" ")}${detail ? `: ${detail}` : ""}`,
    );
  }
  return result;
}

function splitNull(value) {
  return value
    .split("\0")
    .filter(Boolean);
}

async function requireRepositoryRoot(root) {
  const result = git(root, ["rev-parse", "--show-toplevel"]);
  const repositoryRoot = await fs.realpath(result.stdout.trim());
  requireCondition(
    repositoryRoot === root.real,
    "Brownfield adoption currently requires the project path to be the Git repository root",
  );
}

function gitPaths(root, args) {
  return splitNull(git(root, args).stdout);
}

function currentChangedPaths(root) {
  const tracked = gitPaths(root, [
    "diff",
    "--name-only",
    "-z",
    "HEAD",
    "--",
    ".",
    `:(exclude)${SIDECAR_DIRECTORY}`,
    `:(exclude)${SIDECAR_DIRECTORY}/**`,
  ]);
  const untracked = gitPaths(root, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    ".",
    `:(exclude)${SIDECAR_DIRECTORY}`,
    `:(exclude)${SIDECAR_DIRECTORY}/**`,
  ]);
  return [...new Set([...tracked, ...untracked])].sort();
}

function changedPathsFromRevision(root, revision) {
  const tracked = gitPaths(root, [
    "diff",
    "--name-only",
    "-z",
    revision,
    "--",
    ".",
    `:(exclude)${SIDECAR_DIRECTORY}`,
    `:(exclude)${SIDECAR_DIRECTORY}/**`,
  ]);
  const untracked = gitPaths(root, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    ".",
    `:(exclude)${SIDECAR_DIRECTORY}`,
    `:(exclude)${SIDECAR_DIRECTORY}/**`,
  ]);
  return [...new Set([...tracked, ...untracked])].sort();
}

async function digestPath(root, relativePath) {
  const absolute = path.join(root.real, relativePath);
  let stat;
  try {
    stat = await fs.lstat(absolute);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return "deleted";
    }
    throw error;
  }

  if (stat.isSymbolicLink()) {
    return sha256(`symlink:${await fs.readlink(absolute)}`);
  }
  if (!stat.isFile()) {
    return sha256(`non-file:${stat.mode}:${stat.size}`);
  }
  const hash = crypto.createHash("sha256");
  hash.update(`file:${stat.mode}:`);
  const handle = await fs.open(absolute, "r");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    const openedStat = await handle.stat({ bigint: true });
    requireCondition(
      openedStat.size <= BigInt(Number.MAX_SAFE_INTEGER),
      `File is too large to fingerprint safely: ${relativePath}`,
    );
    const openedSize = Number(openedStat.size);
    let position = 0;
    while (position < openedSize) {
      const { bytesRead } = await handle.read(
        buffer,
        0,
        buffer.length,
        position,
      );
      if (bytesRead === 0) {
        break;
      }
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
    const closedStat = await handle.stat({ bigint: true });
    requireCondition(
      openedStat.size === closedStat.size &&
        openedStat.mtimeNs === closedStat.mtimeNs &&
        openedStat.ino === closedStat.ino,
      `File changed while its fingerprint was captured: ${relativePath}`,
    );
  } finally {
    await handle.close();
  }
  return hash.digest("hex");
}

async function pathDigests(root, paths) {
  const entries = {};
  for (const relativePath of paths) {
    entries[relativePath] = await digestPath(root, relativePath);
  }
  return entries;
}

async function worktreeFingerprint(root) {
  const head = git(root, ["rev-parse", "HEAD"]).stdout.trim();
  const paths = currentChangedPaths(root);
  const digests = await pathDigests(root, paths);
  return sha256(stableStringify({ head, paths: digests }));
}

async function inspectProject(root) {
  await requireRepositoryRoot(root);
  const head = git(root, ["rev-parse", "HEAD"]).stdout.trim();
  const branchResult = git(
    root,
    ["symbolic-ref", "--quiet", "--short", "HEAD"],
    { allowFailure: true },
  );
  const changedPaths = currentChangedPaths(root);

  const packagePath = path.join(root.real, "package.json");
  const packageExists = await pathExists(packagePath);
  let packageJson = null;
  const observations = [];
  if (packageExists) {
    try {
      packageJson = await readJson(packagePath, "package.json");
    } catch (error) {
      observations.push({
        id: "package-json-invalid",
        detail: error.message,
      });
    }
  }

  let profile = "generic";
  if (packageExists) {
    profile = "node";
  } else if (
    (await pathExists(path.join(root.real, "Package.swift"))) ||
    (await pathExists(path.join(root.real, "project.pbxproj")))
  ) {
    profile = "apple";
  } else if (await pathExists(path.join(root.real, "Cargo.toml"))) {
    profile = "rust";
  } else if (
    (await pathExists(path.join(root.real, "pyproject.toml"))) ||
    (await pathExists(path.join(root.real, "requirements.txt")))
  ) {
    profile = "python";
  }

  let packageManager = null;
  const packageManagerField = packageJson?.packageManager;
  if (typeof packageManagerField === "string" && packageManagerField) {
    packageManager = packageManagerField.split("@", 1)[0];
  } else {
    for (const [lockfile, manager] of [
      ["bun.lock", "bun"],
      ["bun.lockb", "bun"],
      ["pnpm-lock.yaml", "pnpm"],
      ["yarn.lock", "yarn"],
      ["package-lock.json", "npm"],
    ]) {
      if (await pathExists(path.join(root.real, lockfile))) {
        packageManager = manager;
        break;
      }
    }
    if (!packageManager && packageExists) {
      packageManager = "npm";
    }
  }

  const scripts =
    packageJson?.scripts &&
    typeof packageJson.scripts === "object" &&
    !Array.isArray(packageJson.scripts)
      ? Object.keys(packageJson.scripts).sort()
      : [];

  const instructionCandidates = [
    "AGENTS.md",
    "AGENT.md",
    "CLAUDE.md",
    "CONTRIBUTING.md",
    "STATE.md",
    "ROADMAP.md",
    ".github/copilot-instructions.md",
  ];
  const instructionFiles = [];
  for (const candidate of instructionCandidates) {
    if (await pathExists(path.join(root.real, candidate))) {
      instructionFiles.push(candidate);
    }
  }

  return {
    root: root.real,
    profile,
    package_manager: packageManager,
    scripts,
    instruction_files: instructionFiles,
    git: {
      head,
      branch: branchResult.status === 0 ? branchResult.stdout.trim() : null,
    },
    changed_paths: changedPaths,
    clean: changedPaths.length === 0,
    worktree_fingerprint: await worktreeFingerprint(root),
    observations,
  };
}

function validateGlob(pattern, label) {
  requireString(pattern, label);
  requireCondition(!path.isAbsolute(pattern), `${label} must be relative`);
  requireCondition(!pattern.includes("\\"), `${label} must use forward slashes`);
  requireCondition(!pattern.includes("\0"), `${label} contains an invalid byte`);
  requireCondition(
    !/[{}\[\]]/.test(pattern),
    `${label} supports only literal paths, *, **, and ? wildcards`,
  );
  requireCondition(
    !pattern.split("/").includes(".."),
    `${label} cannot escape the project root`,
  );
}

function validateGoal(goal) {
  requireKnownKeys(
    goal,
    new Set([
      "schema_version",
      "mode",
      "objective",
      "scope",
      "acceptance_criteria",
      "invariants",
      "gates",
      "autonomy",
      "non_goals",
      "stopping",
    ]),
    "goal",
  );
  requireCondition(
    goal.schema_version === SCHEMA_VERSION,
    `schema_version must be ${SCHEMA_VERSION}`,
  );
  requireCondition(goal.mode === "brownfield", "mode must be brownfield");
  requireString(goal.objective, "objective", 20);

  const scope = requireObject(goal.scope, "scope");
  requireKnownKeys(
    scope,
    new Set(["include", "exclude", "protected"]),
    "scope",
  );
  for (const key of ["include", "exclude", "protected"]) {
    const patterns = requireStringArray(scope[key], `scope.${key}`, {
      nonempty: key === "include",
    });
    patterns.forEach((pattern, index) =>
      validateGlob(pattern, `scope.${key}[${index}]`),
    );
  }
  requireCondition(
    !scope.include.some(
      (pattern) => {
        const normalized = pattern.replace(/^(\.\/)+/, "");
        return (
          normalized === SIDECAR_DIRECTORY ||
          normalized.startsWith(`${SIDECAR_DIRECTORY}/`)
        );
      },
    ),
    `scope.include cannot own ${SIDECAR_DIRECTORY}`,
  );

  requireCondition(
    Array.isArray(goal.acceptance_criteria) &&
      goal.acceptance_criteria.length > 0,
    "acceptance_criteria must be a non-empty array",
  );
  const criterionIds = new Set();
  for (const [index, criterionValue] of goal.acceptance_criteria.entries()) {
    const label = `acceptance_criteria[${index}]`;
    const criterion = requireObject(criterionValue, label);
    requireKnownKeys(criterion, new Set(["id", "description"]), label);
    const id = requireString(criterion.id, `${label}.id`);
    requireCondition(
      /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id),
      `${label}.id is invalid`,
    );
    requireCondition(!criterionIds.has(id), `duplicate acceptance criterion: ${id}`);
    criterionIds.add(id);
    requireString(criterion.description, `${label}.description`, 10);
  }

  requireCondition(
    Array.isArray(goal.invariants) && goal.invariants.length > 0,
    "invariants must be a non-empty array",
  );
  const invariantIds = new Set();
  for (const [index, invariantValue] of goal.invariants.entries()) {
    const label = `invariants[${index}]`;
    const invariant = requireObject(invariantValue, label);
    requireKnownKeys(invariant, new Set(["id", "description"]), label);
    const id = requireString(invariant.id, `${label}.id`);
    requireCondition(!invariantIds.has(id), `duplicate invariant: ${id}`);
    invariantIds.add(id);
    requireString(invariant.description, `${label}.description`, 10);
  }

  requireCondition(
    Array.isArray(goal.gates) && goal.gates.length > 0,
    "gates must be a non-empty array",
  );
  const gateIds = new Set();
  let requiredGateCount = 0;
  for (const [index, gateValue] of goal.gates.entries()) {
    const label = `gates[${index}]`;
    const gate = requireObject(gateValue, label);
    requireKnownKeys(
      gate,
      new Set([
        "id",
        "kind",
        "description",
        "command",
        "timeout_seconds",
        "required",
        "baseline_policy",
      ]),
      label,
    );
    const id = requireString(gate.id, `${label}.id`);
    requireCondition(!gateIds.has(id), `duplicate gate: ${id}`);
    gateIds.add(id);
    requireCondition(GATE_KINDS.has(gate.kind), `${label}.kind is invalid`);
    requireString(gate.description, `${label}.description`, 10);
    requireCondition(
      Array.isArray(gate.command) &&
        gate.command.length > 0 &&
        gate.command.every(
          (part) => typeof part === "string" && part.length > 0,
        ),
      `${label}.command must be a non-empty argv array`,
    );
    const executable = path.basename(gate.command[0]).toLowerCase();
    requireCondition(
      !new Set([
        "sh",
        "bash",
        "zsh",
        "fish",
        "cmd",
        "cmd.exe",
        "powershell",
        "powershell.exe",
        "pwsh",
        "pwsh.exe",
      ]).has(executable),
      `${label}.command cannot invoke a command shell`,
    );
    requireCondition(
      Number.isInteger(gate.timeout_seconds) &&
        gate.timeout_seconds >= 1 &&
        gate.timeout_seconds <= 3_600,
      `${label}.timeout_seconds must be between 1 and 3600`,
    );
    requireBoolean(gate.required, `${label}.required`);
    requiredGateCount += Number(gate.required);
    requireCondition(
      BASELINE_POLICIES.has(gate.baseline_policy),
      `${label}.baseline_policy is invalid`,
    );
    if (gate.kind === "optional") {
      requireCondition(!gate.required, `${label} cannot be optional and required`);
    }
  }
  requireCondition(requiredGateCount > 0, "at least one gate must be required");

  const autonomy = requireObject(goal.autonomy, "autonomy");
  requireKnownKeys(
    autonomy,
    new Set(["allowed", "ask_before"]),
    "autonomy",
  );
  requireStringArray(autonomy.allowed, "autonomy.allowed", { nonempty: true });
  requireStringArray(autonomy.ask_before, "autonomy.ask_before", {
    nonempty: true,
  });
  requireStringArray(goal.non_goals, "non_goals");

  const stopping = requireObject(goal.stopping, "stopping");
  requireKnownKeys(
    stopping,
    new Set(["stagnation_threshold", "independent_review_required"]),
    "stopping",
  );
  requireCondition(
    Number.isInteger(stopping.stagnation_threshold) &&
      stopping.stagnation_threshold >= 2 &&
      stopping.stagnation_threshold <= 10,
    "stopping.stagnation_threshold must be between 2 and 10",
  );
  requireBoolean(
    stopping.independent_review_required,
    "stopping.independent_review_required",
  );
  return goal;
}

function goalHash(goal) {
  return sha256(stableStringify(goal));
}

async function loadGoal(root, requestedPath) {
  const goalPath = await safeProjectPath(root, requestedPath ?? DEFAULT_GOAL);
  const goal = validateGoal(await readJson(goalPath, "goal contract"));
  return { goalPath, goal, hash: goalHash(goal) };
}

function initialState(goal, hash, baselineHash) {
  return {
    schema_version: SCHEMA_VERSION,
    mode: "brownfield",
    goal_hash: hash,
    baseline_hash: baselineHash,
    accepted_at: now(),
    phase: "BASELINE",
    current_action: "Capture every required baseline gate before implementation.",
    acceptance_criteria: goal.acceptance_criteria.map((criterion) => ({
      id: criterion.id,
      status: "PENDING",
      evidence: null,
      worktree_fingerprint: null,
    })),
    invariants: goal.invariants.map((invariant) => ({
      id: invariant.id,
      status: "PENDING",
      evidence: null,
      worktree_fingerprint: null,
    })),
    gates: goal.gates.map((gate) => ({
      id: gate.id,
      baseline: {
        status: "PENDING",
        failure_fingerprint: null,
        evidence: null,
        worktree_fingerprint: null,
      },
      current: {
        status: "PENDING",
        failure_fingerprint: null,
        evidence: null,
        worktree_fingerprint: null,
      },
    })),
    review: {
      status: "PENDING",
      independence: "pending",
      evidence: null,
      worktree_fingerprint: null,
    },
    attempts: [],
    stagnation: {
      threshold: goal.stopping.stagnation_threshold,
      fingerprint: null,
      streak: 0,
      best_progress_ids: [],
      stalled: false,
    },
  };
}

function validateStateHeader(state) {
  requireCondition(
    state.schema_version === SCHEMA_VERSION,
    "state schema is unsupported",
  );
  requireCondition(state.mode === "brownfield", "state mode must be brownfield");
  requireString(state.goal_hash, "state.goal_hash");
  requireString(state.baseline_hash, "state.baseline_hash");
  requireCondition(
    /^[a-f0-9]{64}$/.test(state.goal_hash),
    "state.goal_hash must be a SHA-256 hash",
  );
  requireCondition(
    /^[a-f0-9]{64}$/.test(state.baseline_hash),
    "state.baseline_hash must be a SHA-256 hash",
  );
  requireCondition(PHASES.has(state.phase), `state phase is invalid: ${state.phase}`);
  requireString(state.current_action, "state.current_action");
  return state;
}

function validateRecordedResult(record, label) {
  if (record.status === "PENDING") {
    requireCondition(
      record.evidence === null && record.worktree_fingerprint === null,
      `${label} PENDING state cannot contain evidence`,
    );
    return;
  }
  requireCondition(
    record.evidence !== null &&
      typeof record.evidence === "object" &&
      !Array.isArray(record.evidence),
    `${label} cannot be ${record.status} without evidence`,
  );
  const evidence = record.evidence;
  requireCondition(
    Object.keys(evidence).length > 0,
    `${label} cannot be ${record.status} without evidence`,
  );
  requireString(
    record.worktree_fingerprint,
    `${label}.worktree_fingerprint`,
  );
}

function validateState(state, goal) {
  validateStateHeader(state);
  requireCondition(
    Array.isArray(state.acceptance_criteria),
    "state.acceptance_criteria must be an array",
  );
  requireCondition(
    Array.isArray(state.invariants),
    "state.invariants must be an array",
  );
  requireCondition(Array.isArray(state.gates), "state.gates must be an array");
  requireCondition(Array.isArray(state.attempts), "state.attempts must be an array");

  const expectedCriteria = goal.acceptance_criteria.map((item) => item.id).sort();
  const actualCriteria = state.acceptance_criteria.map((item) => item.id).sort();
  requireCondition(
    stableStringify(expectedCriteria) === stableStringify(actualCriteria),
    "state acceptance criteria do not match the goal",
  );
  for (const criterion of state.acceptance_criteria) {
    requireCondition(
      CRITERION_STATUSES.has(criterion.status),
      `invalid criterion status for ${criterion.id}`,
    );
    validateRecordedResult(
      criterion,
      `acceptance criterion ${criterion.id}`,
    );
  }

  const expectedInvariants = goal.invariants.map((item) => item.id).sort();
  const actualInvariants = state.invariants.map((item) => item.id).sort();
  requireCondition(
    stableStringify(expectedInvariants) === stableStringify(actualInvariants),
    "state invariants do not match the goal",
  );
  for (const invariant of state.invariants) {
    requireCondition(
      CRITERION_STATUSES.has(invariant.status),
      `invalid invariant status for ${invariant.id}`,
    );
    validateRecordedResult(invariant, `invariant ${invariant.id}`);
  }

  const expectedGates = goal.gates.map((item) => item.id).sort();
  const actualGates = state.gates.map((item) => item.id).sort();
  requireCondition(
    stableStringify(expectedGates) === stableStringify(actualGates),
    "state gates do not match the goal",
  );
  for (const gate of state.gates) {
    requireCondition(
      GATE_STATUSES.has(gate.baseline?.status),
      `invalid baseline gate status for ${gate.id}`,
    );
    requireCondition(
      GATE_STATUSES.has(gate.current?.status),
      `invalid current gate status for ${gate.id}`,
    );
    validateRecordedResult(gate.baseline, `gate ${gate.id} baseline`);
    validateRecordedResult(gate.current, `gate ${gate.id} current`);
    if (gate.baseline.status === "FAIL") {
      requireString(
        gate.baseline.failure_fingerprint,
        `gate ${gate.id} baseline.failure_fingerprint`,
      );
    }
    if (gate.current.status === "FAIL") {
      requireString(
        gate.current.failure_fingerprint,
        `gate ${gate.id} current.failure_fingerprint`,
      );
    }
  }

  requireCondition(
    REVIEW_STATUSES.has(state.review?.status),
    "state review status is invalid",
  );
  requireCondition(
    INDEPENDENCE_STATES.has(state.review?.independence),
    "state review independence is invalid",
  );
  validateRecordedResult(state.review, "review");
  if (state.review.status === "PENDING") {
    requireCondition(
      state.review.independence === "pending",
      "pending review must have pending independence",
    );
  } else {
    requireCondition(
      state.review.independence !== "pending",
      "recorded review requires an independence classification",
    );
  }
  const stagnation = requireObject(state.stagnation, "state.stagnation");
  requireCondition(
    stagnation.threshold === goal.stopping.stagnation_threshold,
    "state stagnation threshold does not match the goal",
  );
  requireCondition(
    Number.isInteger(stagnation.streak) && stagnation.streak >= 0,
    "state stagnation streak is invalid",
  );
  requireStringArray(
    stagnation.best_progress_ids,
    "state.stagnation.best_progress_ids",
  );
  requireBoolean(stagnation.stalled, "state.stagnation.stalled");
  return state;
}

function validateBaseline(baseline) {
  requireCondition(
    baseline.schema_version === SCHEMA_VERSION,
    "baseline schema is unsupported",
  );
  requireCondition(
    baseline.mode === "brownfield",
    "baseline mode must be brownfield",
  );
  requireString(baseline.worktree_fingerprint, "baseline.worktree_fingerprint");
  const gitData = requireObject(baseline.git, "baseline.git");
  requireString(gitData.head, "baseline.git.head");
  requireStringArray(gitData.dirty_paths, "baseline.git.dirty_paths");
  requireObject(gitData.dirty_path_digests, "baseline.git.dirty_path_digests");
  return baseline;
}

function baselineHash(baseline) {
  return sha256(stableStringify(baseline));
}

async function acceptGoal(
  root,
  requestedPath,
  expectedHash,
  expectedBaselineFingerprint,
) {
  requireString(expectedHash, "--goal-hash");
  requireCondition(
    /^[a-f0-9]{64}$/.test(expectedHash),
    "--goal-hash must be a SHA-256 hash returned by validate-goal",
  );
  requireString(expectedBaselineFingerprint, "--baseline-fingerprint");
  requireCondition(
    /^[a-f0-9]{64}$/.test(expectedBaselineFingerprint),
    "--baseline-fingerprint must be a SHA-256 hash returned by validate-goal",
  );
  const loadedGoal = await loadGoal(root, requestedPath);
  requireCondition(
    expectedHash === loadedGoal.hash,
    "The goal changed after validation; present the new contract before accepting it",
  );
  const currentBaselineFingerprint = await worktreeFingerprint(root);
  requireCondition(
    expectedBaselineFingerprint === currentBaselineFingerprint,
    "The project baseline changed after validation; inspect and present the updated starting point before accepting",
  );
  const statePath = await safeProjectPath(root, DEFAULT_STATE);
  const baselinePath = await safeProjectPath(root, DEFAULT_BASELINE);

  if (await pathExists(statePath)) {
    const state = validateStateHeader(
      await readJson(statePath, "Brownfield state"),
    );
    if (state.goal_hash === loadedGoal.hash) {
      validateState(state, loadedGoal.goal);
      requireCondition(
        await pathExists(baselinePath),
        "Accepted state exists without a baseline",
      );
      const existingBaseline = validateBaseline(
        await readJson(baselinePath, "Brownfield baseline"),
      );
      requireCondition(
        state.baseline_hash === baselineHash(existingBaseline),
        "The accepted baseline changed after acceptance",
      );
      return {
        status: "ALREADY_ACCEPTED",
        goal_hash: loadedGoal.hash,
        baseline_hash: state.baseline_hash,
      };
    }
    throw new ContractError(
      "A different goal is already accepted; renegotiation requires an explicit new mission",
    );
  }
  requireCondition(
    !(await pathExists(baselinePath)),
    "A baseline exists without accepted state; inspect it before retrying",
  );

  const inspection = await inspectProject(root);
  const dirtyPathDigests = await pathDigests(root, inspection.changed_paths);
  const confirmedBaselineFingerprint = await worktreeFingerprint(root);
  requireCondition(
    confirmedBaselineFingerprint === expectedBaselineFingerprint,
    "The project baseline changed while acceptance was being recorded; inspect it again",
  );
  const baseline = {
    schema_version: SCHEMA_VERSION,
    mode: "brownfield",
    captured_at: now(),
    worktree_fingerprint: confirmedBaselineFingerprint,
    git: {
      head: inspection.git.head,
      branch: inspection.git.branch,
      dirty_paths: inspection.changed_paths,
      dirty_path_digests: dirtyPathDigests,
    },
    detected: {
      profile: inspection.profile,
      package_manager: inspection.package_manager,
      scripts: inspection.scripts,
      instruction_files: inspection.instruction_files,
      observations: inspection.observations,
    },
  };
  const acceptedBaselineHash = baselineHash(baseline);
  const state = initialState(
    loadedGoal.goal,
    loadedGoal.hash,
    acceptedBaselineHash,
  );
  const evidencePath = await safeProjectPath(
    root,
    `${SIDECAR_DIRECTORY}/evidence`,
  );

  await fs.mkdir(evidencePath, { recursive: true });
  try {
    await atomicWriteJson(baselinePath, baseline);
    await atomicWriteJson(statePath, state);
  } catch (error) {
    await fs.rm(baselinePath, { force: true }).catch(() => {});
    await fs.rm(statePath, { force: true }).catch(() => {});
    throw error;
  }

  return {
    status: "ACCEPTED",
    goal_hash: loadedGoal.hash,
    baseline_hash: acceptedBaselineHash,
    baseline: DEFAULT_BASELINE,
    state: DEFAULT_STATE,
  };
}

async function loadMission(root, requestedGoalPath) {
  const loadedGoal = await loadGoal(root, requestedGoalPath);
  const statePath = await safeProjectPath(root, DEFAULT_STATE);
  const baselinePath = await safeProjectPath(root, DEFAULT_BASELINE);
  const state = validateStateHeader(
    await readJson(statePath, "Brownfield state"),
  );
  const goalChanged = state.goal_hash !== loadedGoal.hash;
  if (!goalChanged) {
    validateState(state, loadedGoal.goal);
  }
  const baseline = validateBaseline(
    await readJson(baselinePath, "Brownfield baseline"),
  );
  const baselineChanged = state.baseline_hash !== baselineHash(baseline);
  return {
    ...loadedGoal,
    state,
    statePath,
    baseline,
    baselinePath,
    goalChanged,
    baselineChanged,
  };
}

function globToRegExp(pattern) {
  while (pattern.startsWith("./")) {
    pattern = pattern.slice(2);
  }
  let expression = "^";
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === "*") {
      if (pattern[index + 1] === "*") {
        index += 1;
        if (pattern[index + 1] === "/") {
          index += 1;
          expression += "(?:.*/)?";
        } else {
          expression += ".*";
        }
      } else {
        expression += "[^/]*";
      }
    } else if (character === "?") {
      expression += "[^/]";
    } else {
      expression += character.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    }
  }
  expression += "$";
  return new RegExp(expression);
}

function matchesAny(relativePath, patterns) {
  return patterns.some((pattern) => globToRegExp(pattern).test(relativePath));
}

async function changedSinceAcceptance(root, baseline) {
  const revisionPaths = changedPathsFromRevision(root, baseline.git.head);
  const revisionPathSet = new Set(revisionPaths);
  const candidates = new Set([
    ...revisionPaths,
    ...baseline.git.dirty_paths,
  ]);
  const changed = [];

  for (const relativePath of [...candidates].sort()) {
    const currentDigest = await digestPath(root, relativePath);
    if (
      Object.hasOwn(baseline.git.dirty_path_digests, relativePath) &&
      baseline.git.dirty_path_digests[relativePath] === currentDigest
    ) {
      continue;
    }
    if (
      !Object.hasOwn(baseline.git.dirty_path_digests, relativePath) &&
      !revisionPathSet.has(relativePath)
    ) {
      continue;
    }
    changed.push(relativePath);
  }
  return changed;
}

async function symlinkEscapesProject(root, relativePath) {
  const absolute = path.join(root.real, relativePath);
  let stat;
  try {
    stat = await fs.lstat(absolute);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return false;
    }
    throw error;
  }
  if (!stat.isSymbolicLink()) {
    return false;
  }
  const link = await fs.readlink(absolute);
  const lexicalTarget = path.resolve(path.dirname(absolute), link);
  let resolvedTarget = lexicalTarget;
  try {
    resolvedTarget = await fs.realpath(lexicalTarget);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
  return relativeInside(root.real, resolvedTarget) === null;
}

async function scopeStatus(root, goal, baseline) {
  const changed = await changedSinceAcceptance(root, baseline);
  const violations = [];
  for (const relativePath of changed) {
    const violatesPatterns =
      matchesAny(relativePath, goal.scope.exclude) ||
      matchesAny(relativePath, goal.scope.protected) ||
      !matchesAny(relativePath, goal.scope.include);
    if (
      violatesPatterns ||
      (await symlinkEscapesProject(root, relativePath))
    ) {
      violations.push(relativePath);
    }
  }
  return {
    changed_paths: changed,
    violations,
  };
}

function findById(items, id, label) {
  const item = items.find((candidate) => candidate.id === id);
  requireCondition(item, `Unknown ${label}: ${id}`);
  return item;
}

function conciseOutput(stdout, stderr) {
  const combined = [stdout, stderr]
    .filter((value) => typeof value === "string" && value.trim())
    .map((value) => value.trim())
    .join("\n");
  if (!combined) {
    return "(no output)";
  }
  if (combined.length <= MAX_COMMAND_OUTPUT) {
    return combined;
  }
  return combined.slice(-MAX_COMMAND_OUTPUT);
}

function automaticFailureFingerprint(command, exitCode, signal, output) {
  return `auto-${sha256(
    stableStringify({ command, exitCode, signal, output }),
  )}`;
}

function requiredBaselineMissing(goal, state) {
  return goal.gates
    .filter((gate) => gate.required)
    .filter(
      (gate) =>
        findById(state.gates, gate.id, "state gate").baseline.status ===
        "PENDING",
    )
    .map((gate) => gate.id);
}

function clearStagnation(state) {
  state.stagnation.fingerprint = null;
  state.stagnation.streak = 0;
  state.stagnation.best_progress_ids = [];
  state.stagnation.stalled = false;
}

function requireMissionUnchanged(mission) {
  requireCondition(!mission.goalChanged, "The accepted goal has changed");
  requireCondition(
    !mission.baselineChanged,
    "The accepted baseline has changed",
  );
}

async function runGate(root, mission, gateId, stage, suppliedFingerprint) {
  requireMissionUnchanged(mission);
  requireCondition(
    stage === "baseline" || stage === "current",
    "Gate stage must be baseline or current",
  );
  const gate = findById(mission.goal.gates, gateId, "gate");
  const gateState = findById(mission.state.gates, gateId, "state gate");

  const beforeFingerprint = await worktreeFingerprint(root);
  const previouslyAccepted =
    stage === "current"
      ? gateMeetsPolicy(gate, gateState, beforeFingerprint).accepted
      : false;
  if (stage === "baseline") {
    requireCondition(
      beforeFingerprint === mission.baseline.worktree_fingerprint,
      "The worktree changed after goal acceptance; baseline gates must run before implementation",
    );
  } else {
    requireCondition(
      requiredBaselineMissing(mission.goal, mission.state).length === 0,
      "Every required baseline gate must run before current gates",
    );
    const scope = await scopeStatus(root, mission.goal, mission.baseline);
    requireCondition(
      scope.violations.length === 0,
      `Current work exceeds accepted scope: ${scope.violations.join(", ")}`,
    );
  }

  const result = runProcess(gate.command[0], gate.command.slice(1), root.real, {
    timeout: gate.timeout_seconds * 1_000,
  });
  let processError = "";
  if (result.error?.code === "ETIMEDOUT") {
    processError = `Timed out after ${gate.timeout_seconds} seconds.`;
  } else if (result.error) {
    processError = `Could not execute command: ${result.error.message}`;
  } else if (result.signal) {
    processError = `Command terminated by signal ${result.signal}.`;
  }
  const output = conciseOutput(
    [processError, result.stdout].filter(Boolean).join("\n"),
    result.stderr,
  );
  const exitCode = result.status;
  const signal = result.signal ?? null;
  const status = exitCode === 0 ? "PASS" : "FAIL";
  const afterFingerprint = await worktreeFingerprint(root);
  if (stage === "baseline") {
    requireCondition(
      afterFingerprint === mission.baseline.worktree_fingerprint,
      `Baseline gate ${gateId} changed the project worktree`,
    );
  }
  const failureFingerprint =
    status === "FAIL"
      ? suppliedFingerprint?.trim() ||
        automaticFailureFingerprint(gate.command, exitCode, signal, output)
      : null;

  gateState[stage] = {
    status,
    failure_fingerprint: failureFingerprint,
    evidence: {
      command: gate.command,
      exit_code: exitCode,
      signal,
      output,
      captured_at: now(),
    },
    worktree_fingerprint: afterFingerprint,
  };
  const currentlyAccepted =
    stage === "current" &&
    gateMeetsPolicy(gate, gateState, afterFingerprint).accepted;
  if (
    currentlyAccepted &&
    !previouslyAccepted
  ) {
    clearStagnation(mission.state);
  }

  const missingBaseline = requiredBaselineMissing(mission.goal, mission.state);
  if (stage === "baseline" && missingBaseline.length === 0) {
    mission.state.phase = "BUILD";
    mission.state.current_action = `Work on acceptance criterion ${mission.goal.acceptance_criteria[0].id}.`;
  } else if (currentlyAccepted) {
    mission.state.phase = "VERIFY";
    mission.state.current_action = "Evaluate the remaining fresh evidence.";
  } else if (stage === "current") {
    mission.state.phase = "REPAIR";
    mission.state.current_action = `Diagnose and repair gate ${gateId}.`;
  }

  validateState(mission.state, mission.goal);
  await atomicWriteJson(mission.statePath, mission.state);
  return {
    gate_id: gateId,
    stage,
    status,
    exit_code: exitCode,
    signal,
    failure_fingerprint: failureFingerprint,
    output,
  };
}

async function recordCriterion(
  root,
  mission,
  criterionId,
  status,
  evidence,
) {
  requireMissionUnchanged(mission);
  requireCondition(
    requiredBaselineMissing(mission.goal, mission.state).length === 0,
    "Every required baseline gate must run before criterion evidence is recorded",
  );
  const scope = await scopeStatus(root, mission.goal, mission.baseline);
  requireCondition(
    scope.violations.length === 0,
    `Current work exceeds accepted scope: ${scope.violations.join(", ")}`,
  );
  requireCondition(
    status === "PASS" || status === "FAIL",
    "Criterion status must be PASS or FAIL",
  );
  requireString(evidence, "criterion evidence");
  findById(mission.goal.acceptance_criteria, criterionId, "acceptance criterion");
  const criterionState = findById(
    mission.state.acceptance_criteria,
    criterionId,
    "state acceptance criterion",
  );
  const fingerprint = await worktreeFingerprint(root);
  const previouslyFresh =
    criterionState.status === "PASS" &&
    criterionState.worktree_fingerprint === fingerprint;
  criterionState.status = status;
  criterionState.evidence = {
    summary: evidence.trim(),
    captured_at: now(),
  };
  criterionState.worktree_fingerprint = fingerprint;
  if (status === "PASS" && !previouslyFresh) {
    clearStagnation(mission.state);
  }
  mission.state.phase = status === "PASS" ? "VERIFY" : "REPAIR";
  mission.state.current_action =
    status === "PASS"
      ? "Evaluate the remaining fresh evidence."
      : `Repair acceptance criterion ${criterionId}.`;
  validateState(mission.state, mission.goal);
  await atomicWriteJson(mission.statePath, mission.state);
  return {
    criterion_id: criterionId,
    status,
    evidence: evidence.trim(),
  };
}

async function recordInvariant(
  root,
  mission,
  invariantId,
  status,
  evidence,
) {
  requireMissionUnchanged(mission);
  requireCondition(
    requiredBaselineMissing(mission.goal, mission.state).length === 0,
    "Every required baseline gate must run before invariant evidence is recorded",
  );
  const scope = await scopeStatus(root, mission.goal, mission.baseline);
  requireCondition(
    scope.violations.length === 0,
    `Current work exceeds accepted scope: ${scope.violations.join(", ")}`,
  );
  requireCondition(
    status === "PASS" || status === "FAIL",
    "Invariant status must be PASS or FAIL",
  );
  requireString(evidence, "invariant evidence");
  findById(mission.goal.invariants, invariantId, "invariant");
  const invariantState = findById(
    mission.state.invariants,
    invariantId,
    "state invariant",
  );
  const fingerprint = await worktreeFingerprint(root);
  const previouslyFresh =
    invariantState.status === "PASS" &&
    invariantState.worktree_fingerprint === fingerprint;
  invariantState.status = status;
  invariantState.evidence = {
    summary: evidence.trim(),
    captured_at: now(),
  };
  invariantState.worktree_fingerprint = fingerprint;
  if (status === "PASS" && !previouslyFresh) {
    clearStagnation(mission.state);
  }
  mission.state.phase = status === "PASS" ? "VERIFY" : "REPAIR";
  mission.state.current_action =
    status === "PASS"
      ? "Evaluate the remaining fresh evidence."
      : `Repair protected invariant ${invariantId}.`;
  validateState(mission.state, mission.goal);
  await atomicWriteJson(mission.statePath, mission.state);
  return {
    invariant_id: invariantId,
    status,
    evidence: evidence.trim(),
  };
}

async function recordReview(
  root,
  mission,
  status,
  independence,
  evidence,
) {
  requireMissionUnchanged(mission);
  requireCondition(
    requiredBaselineMissing(mission.goal, mission.state).length === 0,
    "Every required baseline gate must run before review evidence is recorded",
  );
  const scope = await scopeStatus(root, mission.goal, mission.baseline);
  requireCondition(
    scope.violations.length === 0,
    `Current work exceeds accepted scope: ${scope.violations.join(", ")}`,
  );
  requireCondition(
    status === "PASS" || status === "FAIL",
    "Review status must be PASS or FAIL",
  );
  requireCondition(
    independence === "independent" || independence === "limited",
    "Review independence must be independent or limited",
  );
  requireString(evidence, "review evidence");
  const fingerprint = await worktreeFingerprint(root);
  const previouslyFresh =
    mission.state.review.status === "PASS" &&
    mission.state.review.independence === "independent" &&
    mission.state.review.worktree_fingerprint === fingerprint;
  mission.state.review = {
    status,
    independence,
    evidence: {
      summary: evidence.trim(),
      captured_at: now(),
    },
    worktree_fingerprint: fingerprint,
  };
  if (status === "PASS" && independence === "independent" && !previouslyFresh) {
    clearStagnation(mission.state);
  }
  mission.state.phase = status === "PASS" ? "REVIEW" : "REPAIR";
  if (status === "PASS" && independence === "independent") {
    mission.state.current_action = "Evaluate final completion evidence.";
  } else if (status === "PASS") {
    mission.state.current_action =
      "Obtain an independent review; the current review is limited.";
  } else {
    mission.state.current_action =
      "Repair the highest-impact independent review finding.";
  }
  validateState(mission.state, mission.goal);
  await atomicWriteJson(mission.statePath, mission.state);
  return {
    status,
    independence,
    evidence: evidence.trim(),
  };
}

function isStrictSuperset(candidate, previous) {
  const candidateSet = new Set(candidate);
  const previousSet = new Set(previous);
  return (
    candidateSet.size > previousSet.size &&
    [...previousSet].every((item) => candidateSet.has(item))
  );
}

async function currentProgressIds(root, mission) {
  const fingerprint = await worktreeFingerprint(root);
  const ids = [];
  for (const criterion of mission.state.acceptance_criteria) {
    if (
      criterion.status === "PASS" &&
      criterion.worktree_fingerprint === fingerprint
    ) {
      ids.push(`criterion:${criterion.id}`);
    }
  }
  for (const invariant of mission.state.invariants) {
    if (
      invariant.status === "PASS" &&
      invariant.worktree_fingerprint === fingerprint
    ) {
      ids.push(`invariant:${invariant.id}`);
    }
  }
  for (const gate of mission.goal.gates.filter((item) => item.required)) {
    const gateState = findById(mission.state.gates, gate.id, "state gate");
    if (
      gateState.current.status === "PASS" &&
      gateState.current.worktree_fingerprint === fingerprint
    ) {
      ids.push(`gate:${gate.id}`);
    }
  }
  return ids.sort();
}

async function recordFailure(root, mission, fingerprint, summary) {
  requireMissionUnchanged(mission);
  requireString(fingerprint, "failure fingerprint");
  requireString(summary, "failure summary");
  const progressIds = await currentProgressIds(root, mission);
  const stagnation = mission.state.stagnation;
  const sameFailure = stagnation.fingerprint === fingerprint.trim();
  const improved =
    sameFailure && isStrictSuperset(progressIds, stagnation.best_progress_ids);

  if (!sameFailure || improved) {
    stagnation.streak = 1;
    stagnation.best_progress_ids = progressIds;
  } else {
    stagnation.streak += 1;
    stagnation.best_progress_ids = [
      ...new Set([...stagnation.best_progress_ids, ...progressIds]),
    ].sort();
  }
  stagnation.fingerprint = fingerprint.trim();
  stagnation.stalled = stagnation.streak >= stagnation.threshold;
  mission.state.attempts.push({
    failure_fingerprint: fingerprint.trim(),
    summary: summary.trim(),
    progress_ids: progressIds,
    recorded_at: now(),
  });
  mission.state.attempts = mission.state.attempts.slice(-MAX_ATTEMPTS);
  mission.state.phase = stagnation.stalled ? "STALLED" : "REPAIR";
  mission.state.current_action = stagnation.stalled
    ? "Use one independent diagnostic angle before asking the user."
    : `Attempt a targeted repair for ${fingerprint.trim()}.`;

  validateState(mission.state, mission.goal);
  await atomicWriteJson(mission.statePath, mission.state);
  return {
    fingerprint: stagnation.fingerprint,
    streak: stagnation.streak,
    threshold: stagnation.threshold,
    improved,
    stalled: stagnation.stalled,
    progress_ids: progressIds,
  };
}

function gateMeetsPolicy(gate, gateState, currentFingerprint) {
  const currentFresh =
    gateState.current.worktree_fingerprint === currentFingerprint;
  if (!currentFresh) {
    return { accepted: false, tolerated: false };
  }
  if (gateState.current.status === "PASS") {
    return { accepted: true, tolerated: false };
  }
  if (
    gate.baseline_policy === "no-regression" &&
    gateState.baseline.status === "FAIL" &&
    gateState.current.status === "FAIL" &&
    gateState.baseline.failure_fingerprint &&
    gateState.baseline.failure_fingerprint ===
      gateState.current.failure_fingerprint
  ) {
    return { accepted: true, tolerated: true };
  }
  return { accepted: false, tolerated: false };
}

async function completionStatus(root, mission) {
  if (mission.goalChanged) {
    return {
      status: "GOAL_CHANGED",
      accepted_goal_hash: mission.state.goal_hash,
      current_goal_hash: mission.hash,
      missing_acceptance: [],
      stale_acceptance: [],
      missing_invariants: [],
      stale_invariants: [],
      missing_gates: [],
      stale_gates: [],
      tolerated_preexisting_failures: [],
      scope_violations: [],
      review: "UNKNOWN",
      stagnation: { ...mission.state.stagnation },
    };
  }
  if (mission.baselineChanged) {
    return {
      status: "BASELINE_CHANGED",
      accepted_baseline_hash: mission.state.baseline_hash,
      current_baseline_hash: baselineHash(mission.baseline),
      missing_acceptance: [],
      stale_acceptance: [],
      missing_invariants: [],
      stale_invariants: [],
      missing_gates: [],
      stale_gates: [],
      tolerated_preexisting_failures: [],
      scope_violations: [],
      review: "UNKNOWN",
      stagnation: { ...mission.state.stagnation },
    };
  }

  const currentFingerprint = await worktreeFingerprint(root);
  const scope = await scopeStatus(root, mission.goal, mission.baseline);
  const missingBaseline = requiredBaselineMissing(mission.goal, mission.state);
  const missingAcceptance = [];
  const staleAcceptance = [];
  for (const criterion of mission.state.acceptance_criteria) {
    if (criterion.status !== "PASS") {
      missingAcceptance.push(criterion.id);
    } else if (criterion.worktree_fingerprint !== currentFingerprint) {
      missingAcceptance.push(criterion.id);
      staleAcceptance.push(criterion.id);
    }
  }

  const missingInvariants = [];
  const staleInvariants = [];
  for (const invariant of mission.state.invariants) {
    if (invariant.status !== "PASS") {
      missingInvariants.push(invariant.id);
    } else if (invariant.worktree_fingerprint !== currentFingerprint) {
      missingInvariants.push(invariant.id);
      staleInvariants.push(invariant.id);
    }
  }

  const missingGates = [];
  const staleGates = [];
  const tolerated = [];
  for (const gate of mission.goal.gates.filter((item) => item.required)) {
    const gateState = findById(mission.state.gates, gate.id, "state gate");
    if (
      gateState.current.status !== "PENDING" &&
      gateState.current.worktree_fingerprint !== currentFingerprint
    ) {
      staleGates.push(gate.id);
    }
    const policy = gateMeetsPolicy(gate, gateState, currentFingerprint);
    if (!policy.accepted) {
      missingGates.push(gate.id);
    } else if (policy.tolerated) {
      tolerated.push(gate.id);
    }
  }

  let review = "NOT_REQUIRED";
  if (mission.goal.stopping.independent_review_required) {
    if (mission.state.review.status !== "PASS") {
      review =
        mission.state.review.status === "FAIL"
          ? "FAIL"
          : "PENDING";
    } else if (mission.state.review.independence !== "independent") {
      review = "LIMITED";
    } else if (
      mission.state.review.worktree_fingerprint !== currentFingerprint
    ) {
      review = "STALE";
    } else {
      review = "PASS";
    }
  }

  let status = "NEEDS_EVIDENCE";
  if (scope.violations.length > 0) {
    status = "NEEDS_DECISION";
  } else if (mission.state.stagnation.stalled) {
    status = "STALLED";
  } else if (missingBaseline.length > 0) {
    status = "NEEDS_BASELINE";
  } else if (
    missingAcceptance.length === 0 &&
    missingInvariants.length === 0 &&
    missingGates.length === 0 &&
    (review === "PASS" || review === "NOT_REQUIRED")
  ) {
    status = "VERIFIED";
  }

  return {
    status,
    worktree_fingerprint: currentFingerprint,
    missing_baseline_gates: missingBaseline,
    missing_acceptance: missingAcceptance,
    stale_acceptance: staleAcceptance,
    missing_invariants: missingInvariants,
    stale_invariants: staleInvariants,
    missing_gates: missingGates,
    stale_gates: staleGates,
    tolerated_preexisting_failures: tolerated,
    changed_paths: scope.changed_paths,
    scope_violations: scope.violations,
    review,
    stagnation: { ...mission.state.stagnation },
  };
}

async function nextAction(root, mission) {
  const completion = await completionStatus(root, mission);
  if (completion.status === "VERIFIED") {
    return {
      status: "VERIFIED",
      kind: "complete",
      action: "The accepted Brownfield goal is verified.",
    };
  }
  if (
    completion.status === "GOAL_CHANGED" ||
    completion.status === "BASELINE_CHANGED" ||
    completion.status === "NEEDS_DECISION"
  ) {
    return {
      status: completion.status,
      kind: "user-decision",
      action:
        completion.status === "GOAL_CHANGED"
          ? "Renegotiate and explicitly accept the changed goal."
          : completion.status === "BASELINE_CHANGED"
            ? "Restore the accepted baseline record before continuing."
          : "Resolve the out-of-scope project changes before continuing.",
      scope_violations: completion.scope_violations,
    };
  }
  if (completion.status === "STALLED") {
    return {
      status: "STALLED",
      kind: "independent-diagnosis",
      action: "Use one independent diagnostic angle before escalation.",
    };
  }
  if (completion.missing_baseline_gates?.length > 0) {
    return {
      status: completion.status,
      kind: "baseline-gate",
      id: completion.missing_baseline_gates[0],
      action: `Run baseline gate ${completion.missing_baseline_gates[0]}.`,
    };
  }
  if (completion.missing_acceptance.length > 0) {
    return {
      status: completion.status,
      kind: "acceptance-criterion",
      id: completion.missing_acceptance[0],
      action: `Implement or re-prove acceptance criterion ${completion.missing_acceptance[0]}.`,
    };
  }
  if (completion.missing_invariants.length > 0) {
    return {
      status: completion.status,
      kind: "protected-invariant",
      id: completion.missing_invariants[0],
      action: `Exercise and prove protected invariant ${completion.missing_invariants[0]}.`,
    };
  }
  if (completion.missing_gates.length > 0) {
    return {
      status: completion.status,
      kind: "current-gate",
      id: completion.missing_gates[0],
      action: `Run or repair current gate ${completion.missing_gates[0]}.`,
    };
  }
  return {
    status: completion.status,
    kind: "independent-review",
    action: "Obtain a fresh independent review of the integrated result.",
  };
}

async function status(root, mission) {
  return {
    objective: mission.goal.objective,
    phase: mission.state.phase,
    current_action: mission.state.current_action,
    goal_hash: mission.state.goal_hash,
    completion: await completionStatus(root, mission),
    next: await nextAction(root, mission),
  };
}

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

async function main() {
  const { command, options } = parseCli(process.argv.slice(2));
  if (options.help || command === "help") {
    process.stdout.write(`${USAGE}\n`);
    return;
  }
  const root = await resolveProjectRoot(options.project ?? ".");

  if (command === "inspect") {
    print(await inspectProject(root));
    return;
  }
  if (command === "validate-goal") {
    const loaded = await loadGoal(root, options.goal);
    print({
      valid: true,
      schema_version: loaded.goal.schema_version,
      goal_hash: loaded.hash,
      baseline_fingerprint: await worktreeFingerprint(root),
      acceptance_criteria: loaded.goal.acceptance_criteria.map(
        (criterion) => criterion.id,
      ),
      required_gates: loaded.goal.gates
        .filter((gate) => gate.required)
        .map((gate) => gate.id),
    });
    return;
  }
  if (command === "accept") {
    requireString(options["goal-hash"], "--goal-hash");
    requireString(
      options["baseline-fingerprint"],
      "--baseline-fingerprint",
    );
    print(
      await acceptGoal(
        root,
        options.goal,
        options["goal-hash"],
        options["baseline-fingerprint"],
      ),
    );
    return;
  }

  const mission = await loadMission(root, options.goal);
  if (command === "status") {
    print(await status(root, mission));
  } else if (command === "next") {
    print(await nextAction(root, mission));
  } else if (command === "check-scope") {
    if (mission.goalChanged) {
      print({
        status: "GOAL_CHANGED",
        accepted_goal_hash: mission.state.goal_hash,
        current_goal_hash: mission.hash,
      });
    } else if (mission.baselineChanged) {
      print({
        status: "BASELINE_CHANGED",
        accepted_baseline_hash: mission.state.baseline_hash,
        current_baseline_hash: baselineHash(mission.baseline),
      });
    } else {
      print({
        status: "OK",
        ...(await scopeStatus(root, mission.goal, mission.baseline)),
      });
    }
  } else if (command === "check-completion") {
    print(await completionStatus(root, mission));
  } else if (command === "run-gate") {
    requireString(options.gate, "--gate");
    requireString(options.stage, "--stage");
    print(
      await runGate(
        root,
        mission,
        options.gate,
        options.stage,
        options["failure-fingerprint"],
      ),
    );
  } else if (command === "record-criterion") {
    requireString(options.criterion, "--criterion");
    requireString(options.status, "--status");
    requireString(options.evidence, "--evidence");
    print(
      await recordCriterion(
        root,
        mission,
        options.criterion,
        options.status,
        options.evidence,
      ),
    );
  } else if (command === "record-invariant") {
    requireString(options.invariant, "--invariant");
    requireString(options.status, "--status");
    requireString(options.evidence, "--evidence");
    print(
      await recordInvariant(
        root,
        mission,
        options.invariant,
        options.status,
        options.evidence,
      ),
    );
  } else if (command === "record-review") {
    requireString(options.status, "--status");
    requireString(options.independence, "--independence");
    requireString(options.evidence, "--evidence");
    print(
      await recordReview(
        root,
        mission,
        options.status,
        options.independence,
        options.evidence,
      ),
    );
  } else if (command === "record-failure") {
    requireString(options.fingerprint, "--fingerprint");
    requireString(options.summary, "--summary");
    print(
      await recordFailure(
        root,
        mission,
        options.fingerprint,
        options.summary,
      ),
    );
  } else {
    throw new ContractError(`Unknown command: ${command}`);
  }
}

main().catch((error) => {
  const message =
    error instanceof ContractError ? error.message : `Unexpected error: ${error.message}`;
  process.stderr.write(`${JSON.stringify({ error: message })}\n`);
  process.exitCode = 2;
});
