import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillRoot = path.join(root, "skills", "project-forge");
const initScript = path.join(skillRoot, "scripts", "init.mjs");
const validateScript = path.join(skillRoot, "scripts", "validate.mjs");
const statusScript = path.join(skillRoot, "scripts", "status.mjs");

function run(script, args, options = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
    ...options,
  });
}

for (const fixture of [
  ["thrust", "Tetherfall 3D"],
  ["revs", "Apex Vector"],
  ["z", "Sector Zero"],
]) {
  test(`generates and validates the ${fixture[0]} golden fixture`, async () => {
    const temporaryRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), "project-forge-"),
    );
    const output = path.join(temporaryRoot, fixture[0]);

    const generated = run(initScript, [
      "--template",
      "threejs-game",
      "--name",
      fixture[1],
      "--concept-file",
      path.join(root, "tests", "fixtures", `${fixture[0]}.md`),
      "--output",
      output,
    ]);

    assert.equal(generated.status, 0, generated.stderr);
    assert.match(generated.stdout, /Phase: discovery/);

    const validated = run(validateScript, [
      "--project",
      output,
      "--strict",
    ]);
    assert.equal(validated.status, 0, validated.stderr);
    assert.match(validated.stdout, /Project contract valid/);
    assert.match(validated.stdout, /remains in discovery/);

    const project = JSON.parse(
      await fs.readFile(path.join(output, "project.yaml"), "utf8"),
    );
    assert.equal(project.name, fixture[1]);
    assert.equal(project.template, "threejs-game");
    assert.equal(project.phase, "discovery");

    const agentContract = await fs.readFile(
      path.join(output, "AGENTS.md"),
      "utf8",
    );
    assert.doesNotMatch(agentContract, /{{[A-Z0-9_]+}}/);
    assert.doesNotMatch(agentContract, /(^|\s)\/loop\b/im);
    assert.doesNotMatch(agentContract, /\bultracode\b/i);

    const status = run(statusScript, ["--project", output]);
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, new RegExp(`Project: ${fixture[1]}`));
    assert.match(status.stdout, /Next gate: contract/);

    await fs.rm(temporaryRoot, { recursive: true, force: true });
  });
}

test("refuses to overwrite a non-empty target", async () => {
  const temporaryRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "project-forge-"),
  );
  await fs.writeFile(path.join(temporaryRoot, "existing.txt"), "preserve me");

  const generated = run(initScript, [
    "--name",
    "Unsafe Target",
    "--concept",
    "A sufficiently detailed concept that should never overwrite existing work.",
    "--output",
    temporaryRoot,
  ]);

  assert.notEqual(generated.status, 0);
  assert.match(generated.stderr, /Refusing to overwrite non-empty target/);
  assert.equal(
    await fs.readFile(path.join(temporaryRoot, "existing.txt"), "utf8"),
    "preserve me",
  );

  await fs.rm(temporaryRoot, { recursive: true, force: true });
});

test("strict validation rejects agent-specific control language", async () => {
  const temporaryRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), "project-forge-"),
  );
  const output = path.join(temporaryRoot, "portable");

  const generated = run(initScript, [
    "--name",
    "Portable Game",
    "--concept",
    "An original integrated browser game used to test portable project contracts.",
    "--output",
    output,
  ]);
  assert.equal(generated.status, 0, generated.stderr);

  const agentPath = path.join(output, "AGENTS.md");
  await fs.appendFile(agentPath, "\nRun /loop until complete.\n");

  const validated = run(validateScript, [
    "--project",
    output,
    "--strict",
  ]);
  assert.notEqual(validated.status, 0);
  assert.match(validated.stderr, /agent-specific \/loop command/);

  await fs.rm(temporaryRoot, { recursive: true, force: true });
});
