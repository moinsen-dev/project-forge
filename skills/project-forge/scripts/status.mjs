#!/usr/bin/env node

import path from "node:path";
import { parseArgs, printHelpAndExit, readJson } from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  printHelpAndExit(`
Usage:
  node scripts/status.mjs --project <path>
`);
}

const projectPath = path.resolve(args.project ?? ".");
const project = await readJson(
  path.join(projectPath, "project.yaml"),
  "project.yaml",
);
const state = await readJson(
  path.join(projectPath, "forge-state.json"),
  "forge-state.json",
);

const counts = (items) =>
  items.reduce((result, item) => {
    result[item.status] = (result[item.status] ?? 0) + 1;
    return result;
  }, {});

const formatCounts = (value) =>
  Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([status, count]) => `${status}=${count}`)
    .join(", ");

const openGates = (state.gates ?? []).filter(
  (gate) => gate.status !== "passed",
);

process.stdout.write(
  [
    `Project: ${project.name} (${project.slug})`,
    `Template: ${project.template}`,
    `Phase: ${state.phase}`,
    `Slices: ${formatCounts(counts(state.slices ?? []))}`,
    `Gates: ${formatCounts(counts(state.gates ?? []))}`,
    `Next gate: ${openGates[0]?.id ?? "none"}`,
  ].join("\n") + "\n",
);
