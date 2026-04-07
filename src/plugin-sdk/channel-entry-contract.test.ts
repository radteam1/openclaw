import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("jiti");
  vi.doUnmock("node:fs");
  vi.doUnmock("node:module");
  vi.doUnmock("node:url");
  vi.doUnmock("../infra/boundary-file-read.js");
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("loadBundledEntryExportSync", () => {
  it("converts Windows absolute paths to file URLs before handing them to jiti", async () => {
    const importerUrl = "file:///C:/openclaw/dist/extensions/signal/setup-entry.js";
    const importerPath = fileURLToPath(importerUrl);
    const resolvedAbsolutePath = path.resolve(path.dirname(importerPath), "./api.js");
    const modulePath = String.raw`C:\openclaw\dist\extensions\signal\api.js`;
    const safeImportPath = "file:///C:/openclaw/dist/extensions/signal/api.js";

    const loader = vi.fn().mockReturnValue({ signalSetupPlugin: {} });
    vi.doMock("jiti", () => ({
      createJiti: vi.fn(() => loader),
    }));
    vi.doMock("node:module", () => ({
      createRequire: vi.fn(() => () => {
        throw new Error("force jiti fallback");
      }),
    }));
    vi.doMock("node:fs", () => ({
      default: {
        closeSync: vi.fn(),
      },
    }));
    vi.doMock("node:url", async (importOriginal) => {
      const actual = await importOriginal<typeof import("node:url")>();
      return {
        ...actual,
        pathToFileURL: vi.fn((value: string) =>
          value === modulePath ? new URL(safeImportPath) : actual.pathToFileURL(value),
        ),
      };
    });
    vi.doMock("../infra/boundary-file-read.js", () => ({
      openBoundaryFileSync: vi.fn(({ absolutePath }: { absolutePath: string }) => ({
        ok: true,
        fd: 1,
        path: absolutePath === resolvedAbsolutePath ? modulePath : absolutePath,
      })),
    }));

    const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform");
    if (!platformDescriptor?.configurable) {
      throw new Error("process.platform is not configurable in this test environment");
    }
    Object.defineProperty(process, "platform", { value: "win32" });

    try {
      const { loadBundledEntryExportSync } = await import("./channel-entry-contract.js");
      loadBundledEntryExportSync(importerUrl, {
        specifier: "./api.js",
        exportName: "signalSetupPlugin",
      });
      expect(loader).toHaveBeenCalledOnce();
      expect(loader).toHaveBeenCalledWith(safeImportPath);
    } finally {
      Object.defineProperty(process, "platform", platformDescriptor);
    }
  });

  it("includes importer and resolved path context when a bundled sidecar is missing", async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "openclaw-channel-entry-contract-"));
    tempDirs.push(tempRoot);

    const pluginRoot = path.join(tempRoot, "dist", "extensions", "telegram");
    fs.mkdirSync(pluginRoot, { recursive: true });

    const importerPath = path.join(pluginRoot, "index.js");
    fs.writeFileSync(importerPath, "export default {};\n", "utf8");

    const { loadBundledEntryExportSync } = await import("./channel-entry-contract.js");

    let thrown: unknown;
    try {
      loadBundledEntryExportSync(pathToFileURL(importerPath).href, {
        specifier: "./src/secret-contract.js",
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).toContain('bundled plugin entry "./src/secret-contract.js" failed to open');
    expect(message).toContain(`from "${importerPath}"`);
    expect(message).toContain(`resolved "${path.join(pluginRoot, "src", "secret-contract.js")}"`);
    expect(message).toContain(`plugin root "${pluginRoot}"`);
    expect(message).toContain('reason "path"');
    expect(message).toContain("ENOENT");
  });
});
