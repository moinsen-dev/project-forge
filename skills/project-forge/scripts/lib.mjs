import fs from "node:fs/promises";
import path from "node:path";

export const REQUIRED_FILES = [
  "project.yaml",
  "prompt.md",
  "ARCHITECTURE.md",
  "AGENTS.md",
  "ASSIGNMENTS.md",
  "QUALITY_GATES.md",
  "forge-state.json",
];

export const PROJECT_PHASES = new Set([
  "discovery",
  "contracted",
  "production",
  "acceptance",
  "complete",
]);

export const SLICE_STATUSES = new Set([
  "pending",
  "active",
  "review",
  "rework",
  "verify",
  "accepted",
  "blocked",
]);

export const GATE_STATUSES = new Set([
  "unverified",
  "running",
  "passed",
  "failed",
  "blocked",
]);

export function parseArgs(argv) {
  const result = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected argument: ${token}`);
    }

    const key = token.slice(2);
    if (key === "strict" || key === "help") {
      result[key] = true;
      continue;
    }

    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for --${key}`);
    }

    result[key] = value;
    index += 1;
  }

  return result;
}

export function slugify(value) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export async function readJson(filePath, label = path.basename(filePath)) {
  let source;
  try {
    source = await fs.readFile(filePath, "utf8");
  } catch (error) {
    throw new Error(`Cannot read ${label}: ${error.message}`);
  }

  try {
    return JSON.parse(source);
  } catch (error) {
    throw new Error(`${label} must contain valid JSON/YAML 1.2: ${error.message}`);
  }
}

export async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function replaceTokens(source, values) {
  let output = source;
  for (const [key, value] of Object.entries(values)) {
    output = output.split(`{{${key}}}`).join(String(value));
  }
  return output;
}

export function printHelpAndExit(text) {
  process.stdout.write(`${text.trim()}\n`);
  process.exit(0);
}
