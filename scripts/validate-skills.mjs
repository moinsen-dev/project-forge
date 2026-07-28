#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsRoot = path.join(root, "skills");
const errors = [];
const skillNames = await fs.readdir(skillsRoot);

function parseFrontmatter(source, file) {
  const match = source.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) {
    errors.push(`${file}: missing YAML frontmatter`);
    return {};
  }

  const result = {};
  for (const line of match[1].split("\n")) {
    const field = line.match(/^([a-z][a-z0-9-]*):\s*(.+)$/);
    if (field) {
      result[field[1]] = field[2].replace(/^["']|["']$/g, "");
    }
  }
  return result;
}

for (const directoryName of skillNames.sort()) {
  const skillDirectory = path.join(skillsRoot, directoryName);
  const stat = await fs.stat(skillDirectory);
  if (!stat.isDirectory()) {
    continue;
  }

  const skillFile = path.join(skillDirectory, "SKILL.md");
  let source;
  try {
    source = await fs.readFile(skillFile, "utf8");
  } catch {
    errors.push(`${directoryName}: missing SKILL.md`);
    continue;
  }

  const frontmatter = parseFrontmatter(source, skillFile);
  if (frontmatter.name !== directoryName) {
    errors.push(
      `${directoryName}: frontmatter name must match its parent directory`,
    );
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.name ?? "")) {
    errors.push(`${directoryName}: invalid skill name`);
  }
  if (!frontmatter.description) {
    errors.push(`${directoryName}: description is required`);
  } else if (frontmatter.description.length > 1024) {
    errors.push(`${directoryName}: description exceeds 1024 characters`);
  }
  if (source.split("\n").length > 500) {
    errors.push(`${directoryName}: SKILL.md exceeds 500 lines`);
  }

  const links = source.matchAll(/\]\(([^)]+)\)/g);
  for (const link of links) {
    const target = link[1].split("#")[0];
    if (!target || /^[a-z]+:/i.test(target)) {
      continue;
    }
    try {
      await fs.access(path.resolve(skillDirectory, target));
    } catch {
      errors.push(`${directoryName}: broken reference ${target}`);
    }
  }

  if (/(^|\s)\/loop\b/im.test(source) || /\bultracode\b/i.test(source)) {
    errors.push(`${directoryName}: contains agent-specific control language`);
  }
}

const templateRoot = path.join(
  skillsRoot,
  "project-forge",
  "assets",
  "templates",
  "threejs-game",
);
const expectedTemplates = [
  "prompt.md.tmpl",
  "ARCHITECTURE.md.tmpl",
  "AGENTS.md.tmpl",
  "ASSIGNMENTS.md.tmpl",
  "QUALITY_GATES.md.tmpl",
];

for (const template of expectedTemplates) {
  try {
    await fs.access(path.join(templateRoot, template));
  } catch {
    errors.push(`Missing threejs-game template: ${template}`);
  }
}

if (errors.length > 0) {
  process.stderr.write("Skill validation failed:\n");
  for (const error of errors) {
    process.stderr.write(`- ${error}\n`);
  }
  process.exitCode = 1;
} else {
  process.stdout.write(`Validated ${skillNames.length} skills\n`);
}
