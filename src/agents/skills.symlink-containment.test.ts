import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadWorkspaceSkillEntries } from "./skills.js";

const tempDirs: string[] = [];

async function createTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "openclaw-symlink-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0, tempDirs.length).map((dir) => fs.rm(dir, { recursive: true, force: true })),
  );
});

describe("resolveContainedSkillPath symlink fallback", () => {
  it("loads skills when SKILL.md is a symlink pointing outside the resolved root", async () => {
    // Simulate dist-runtime/extensions layout:
    //   base/dist/extensions/my-skill/SKILL.md  (real file)
    //   base/dist-runtime/extensions/my-skill/SKILL.md -> ../../dist/extensions/my-skill/SKILL.md
    //
    // The root is dist-runtime/extensions, which is a real directory.
    // The SKILL.md symlink resolves to dist/extensions/... which is outside
    // the resolved root. The fallback should accept it because the logical
    // path is inside the root.

    const base = await createTempDir();

    // Real file location
    const realSkillDir = path.join(base, "dist", "extensions", "my-skill");
    await fs.mkdir(realSkillDir, { recursive: true });
    await fs.writeFile(
      path.join(realSkillDir, "SKILL.md"),
      `---
name: my-skill
description: A test skill behind a symlink
---
# My Skill
`,
    );

    // dist-runtime with symlinked SKILL.md
    const runtimeSkillDir = path.join(base, "dist-runtime", "extensions", "my-skill");
    await fs.mkdir(runtimeSkillDir, { recursive: true });
    await fs.symlink(path.join(realSkillDir, "SKILL.md"), path.join(runtimeSkillDir, "SKILL.md"));

    const workspaceDir = path.join(base, "workspace");
    await fs.mkdir(workspaceDir, { recursive: true });

    // The extensions root is dist-runtime/extensions
    const extensionsRoot = path.join(base, "dist-runtime", "extensions");

    const entries = loadWorkspaceSkillEntries({
      workspaceDir,
      managedDir: path.join(workspaceDir, ".managed"),
      bundledDir: extensionsRoot,
      pluginDirs: [],
    });

    // The symlinked skill should be found
    const skill = entries.find((e) => e.name === "my-skill");
    expect(skill).toBeDefined();
    expect(skill!.description).toContain("symlink");
  });
});
