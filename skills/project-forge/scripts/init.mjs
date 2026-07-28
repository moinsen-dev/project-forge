#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseArgs,
  pathExists,
  printHelpAndExit,
  replaceTokens,
  slugify,
} from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  printHelpAndExit(`
Usage:
  node scripts/init.mjs --template threejs-game --name <name>
    (--concept <text> | --concept-file <path>) [--slug <slug>] [--output <path>]

The target must not contain files. Existing work is never overwritten.
`);
}

const template = args.template ?? "threejs-game";
if (template !== "threejs-game") {
  throw new Error(
    `Unsupported template "${template}". Available templates: threejs-game`,
  );
}

if (!args.name?.trim()) {
  throw new Error("--name is required");
}

if (Boolean(args.concept) === Boolean(args["concept-file"])) {
  throw new Error("Provide exactly one of --concept or --concept-file");
}

const name = args.name.trim();
const slug = args.slug?.trim() || slugify(name);
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  throw new Error(
    "--slug must use lowercase letters, numbers, and single hyphens",
  );
}

const concept = args["concept-file"]
  ? (await fs.readFile(path.resolve(args["concept-file"]), "utf8")).trim()
  : args.concept.trim();

if (concept.length < 20) {
  throw new Error("The concept must contain at least 20 characters");
}

const outputPath = path.resolve(args.output ?? slug);
const outputExists = await pathExists(outputPath);
if (outputExists) {
  const entries = await fs.readdir(outputPath);
  if (entries.length > 0) {
    throw new Error(`Refusing to overwrite non-empty target: ${outputPath}`);
  }
}

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const templateDirectory = path.resolve(
  scriptDirectory,
  "../assets/templates",
  template,
);
const temporaryPath = path.join(
  path.dirname(outputPath),
  `.${path.basename(outputPath)}.forge-${process.pid}`,
);

const project = {
  schema_version: 1,
  name,
  slug,
  template,
  phase: "discovery",
  concept,
  quality_target: "premium-commercial",
  assumptions: [
    "The first milestone is a single integrated vertical slice.",
    "The browser runtime uses Vite, Three.js, and WebGL2.",
    "Missing product decisions remain discovery work, not implicit scope.",
  ],
  excluded_scope: [
    "multiplayer",
    "accounts",
    "online services",
    "large content volume before the central interaction is proven",
  ],
  required_capabilities: ["filesystem", "command-execution"],
  optional_capabilities: [
    "isolated-workers",
    "parallel-workers",
    "browser-automation",
    "visual-capture",
    "audio-inspection",
    "performance-profiler",
    "reference-access",
  ],
};

const state = {
  schema_version: 1,
  project: slug,
  phase: "discovery",
  updated_at: null,
  slices: [
    { id: "discovery", status: "active" },
    { id: "bootstrap", status: "pending" },
    { id: "vertical-slice", status: "pending" },
    { id: "harness", status: "pending" },
    { id: "acceptance", status: "pending" },
  ],
  gates: [
    { id: "contract", status: "unverified" },
    { id: "build", status: "unverified" },
    { id: "core-loop", status: "unverified" },
    { id: "interaction", status: "unverified" },
    { id: "visual", status: "unverified" },
    { id: "accessibility", status: "unverified" },
    { id: "determinism", status: "unverified" },
    { id: "performance", status: "unverified" },
    { id: "originality", status: "unverified" },
    { id: "final-review", status: "unverified" },
    { id: "final-verification", status: "unverified" },
  ],
};

try {
  await fs.rm(temporaryPath, { recursive: true, force: true });
  await fs.mkdir(temporaryPath, { recursive: true });

  const templateFiles = await fs.readdir(templateDirectory);
  for (const templateFile of templateFiles) {
    if (!templateFile.endsWith(".tmpl")) {
      continue;
    }

    const source = await fs.readFile(
      path.join(templateDirectory, templateFile),
      "utf8",
    );
    const output = replaceTokens(source, {
      PROJECT_NAME: name,
      PROJECT_SLUG: slug,
      CONCEPT: concept,
    });
    const destination = path.join(
      temporaryPath,
      templateFile.replace(/\.tmpl$/, ""),
    );
    await fs.writeFile(destination, output, "utf8");
  }

  await fs.writeFile(
    path.join(temporaryPath, "project.yaml"),
    `${JSON.stringify(project, null, 2)}\n`,
    "utf8",
  );
  await fs.writeFile(
    path.join(temporaryPath, "forge-state.json"),
    `${JSON.stringify(state, null, 2)}\n`,
    "utf8",
  );
  await fs.mkdir(path.join(temporaryPath, "evidence", "reports"), {
    recursive: true,
  });
  await fs.writeFile(
    path.join(temporaryPath, "evidence", ".gitkeep"),
    "",
    "utf8",
  );
  await fs.writeFile(
    path.join(temporaryPath, "evidence", "reports", ".gitkeep"),
    "",
    "utf8",
  );

  if (outputExists) {
    await fs.rmdir(outputPath);
  }
  await fs.rename(temporaryPath, outputPath);
} catch (error) {
  await fs.rm(temporaryPath, { recursive: true, force: true });
  throw error;
}

process.stdout.write(
  [
    `Created ${name} at ${outputPath}`,
    "Phase: discovery",
    "Next: replace generic defaults, define named review states, then validate.",
  ].join("\n") + "\n",
);
