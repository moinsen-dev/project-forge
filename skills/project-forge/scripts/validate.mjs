#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import {
  GATE_STATUSES,
  PROJECT_PHASES,
  REQUIRED_FILES,
  SLICE_STATUSES,
  parseArgs,
  printHelpAndExit,
  readJson,
} from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  printHelpAndExit(`
Usage:
  node scripts/validate.mjs --project <path> [--strict]
`);
}

const projectPath = path.resolve(args.project ?? ".");
const errors = [];
const warnings = [];

function requireCondition(condition, message) {
  if (!condition) {
    errors.push(message);
  }
}

async function readRequired(relativePath) {
  try {
    return await fs.readFile(path.join(projectPath, relativePath), "utf8");
  } catch {
    errors.push(`Missing required file: ${relativePath}`);
    return "";
  }
}

const contents = {};
for (const file of REQUIRED_FILES) {
  contents[file] = await readRequired(file);
}

let project;
let state;
try {
  project = await readJson(path.join(projectPath, "project.yaml"), "project.yaml");
} catch (error) {
  errors.push(error.message);
}

try {
  state = await readJson(
    path.join(projectPath, "forge-state.json"),
    "forge-state.json",
  );
} catch (error) {
  errors.push(error.message);
}

if (project) {
  requireCondition(project.schema_version === 1, "Unsupported project schema");
  requireCondition(
    typeof project.name === "string" && project.name.trim().length > 0,
    "project.yaml requires a name",
  );
  requireCondition(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug ?? ""),
    "project.yaml slug is invalid",
  );
  requireCondition(
    project.template === "threejs-game",
    "project.yaml template must be threejs-game",
  );
  requireCondition(
    PROJECT_PHASES.has(project.phase),
    `Invalid project phase: ${project.phase}`,
  );
  requireCondition(
    typeof project.concept === "string" && project.concept.length >= 20,
    "project.yaml concept is too short",
  );
}

if (state) {
  requireCondition(state.schema_version === 1, "Unsupported state schema");
  requireCondition(
    PROJECT_PHASES.has(state.phase),
    `Invalid state phase: ${state.phase}`,
  );
  requireCondition(Array.isArray(state.slices), "State slices must be an array");
  requireCondition(Array.isArray(state.gates), "State gates must be an array");

  for (const slice of state.slices ?? []) {
    requireCondition(
      typeof slice.id === "string" && slice.id.length > 0,
      "Every slice requires an id",
    );
    requireCondition(
      SLICE_STATUSES.has(slice.status),
      `Invalid slice status for ${slice.id}: ${slice.status}`,
    );
  }

  for (const gate of state.gates ?? []) {
    requireCondition(
      typeof gate.id === "string" && gate.id.length > 0,
      "Every gate requires an id",
    );
    requireCondition(
      GATE_STATUSES.has(gate.status),
      `Invalid gate status for ${gate.id}: ${gate.status}`,
    );
  }

  if (project && state.project !== project.slug) {
    errors.push("forge-state.json project does not match project.yaml slug");
  }
  if (project && state.phase !== project.phase) {
    errors.push("forge-state.json phase does not match project.yaml phase");
  }
}

const requiredSections = {
  "prompt.md": [
    "## Concept",
    "## Core Loop",
    "## First Vertical Slice",
    "## Production Method",
    "## Acceptance",
  ],
  "ARCHITECTURE.md": [
    "## Hard Rules",
    "## Canonical State",
    "## Simulation Order",
    "## Diagnostics",
    "## Performance Budgets",
  ],
  "AGENTS.md": [
    "## Roles",
    "## Capability Fallbacks",
    "## Assignment Contract",
    "## Slice Lifecycle",
    "## Final Acceptance",
  ],
  "ASSIGNMENTS.md": ["| slice | objective |"],
  "QUALITY_GATES.md": ["| gate | scenario | evidence | acceptance | status |"],
};

for (const [file, sections] of Object.entries(requiredSections)) {
  for (const section of sections) {
    if (!contents[file].includes(section)) {
      errors.push(`${file} is missing required section: ${section}`);
    }
  }
}

for (const [file, source] of Object.entries(contents)) {
  if (/{{[A-Z0-9_]+}}/.test(source)) {
    errors.push(`${file} contains unresolved template tokens`);
  }
}

const agentContract = contents["AGENTS.md"];
const nonPortablePatterns = [
  [/(^|\s)\/loop\b/im, "agent-specific /loop command"],
  [/\bultracode\b/i, "agent-specific ultracode directive"],
  [/\bfan out sub-agents\b/i, "agent-specific fan-out phrase"],
];

for (const [pattern, label] of nonPortablePatterns) {
  if (pattern.test(agentContract)) {
    errors.push(`AGENTS.md contains ${label}`);
  }
}

try {
  const evidence = await fs.stat(path.join(projectPath, "evidence"));
  requireCondition(evidence.isDirectory(), "evidence must be a directory");
} catch {
  errors.push("Missing required directory: evidence");
}

if (args.strict && project?.phase === "discovery") {
  warnings.push(
    "Project remains in discovery; broad production should wait for contract freeze.",
  );
}

if (errors.length > 0) {
  process.stderr.write("Project contract validation failed:\n");
  for (const error of errors) {
    process.stderr.write(`- ${error}\n`);
  }
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Project contract valid: ${project?.name ?? projectPath}\n`,
  );
}

for (const warning of warnings) {
  process.stdout.write(`Warning: ${warning}\n`);
}
