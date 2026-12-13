import { mkdirSync, writeFileSync } from "fs";
import { dirname } from "path";
import type { BrowserContext } from "playwright";
import { describe, it, expect } from "vitest";
import os from "os";
import { ConfigManager } from "../config";
import { SessionManager } from "../session";

describe("FileStore test isolation", () => {
  it("ConfigManager(useUserConfig=true) resolves under tmp dir, not real ~/.config", () => {
    const cm = new ConfigManager(true);
    expect(cm.path.startsWith(os.tmpdir())).toBe(true);
    expect(cm.path).not.toMatch(/^\/home\/[^/]+\/\.config/);
    expect(cm.path).not.toMatch(/^\/Users\/[^/]+\/Library/);
  });

  it("SessionManager (defaults to useUserConfig=true) resolves under tmp dir", () => {
    const sm = new SessionManager();
    expect(sm.path.startsWith(os.tmpdir())).toBe(true);
  });
});

describe("SessionManager", () => {
  it("restores legacy cookies and saves updates without collecting localStorage", async () => {
    const path = new SessionManager().path;
    const origins = [{ origin: "https://example.org", localStorage: [{ name: "key", value: "value" }] }];
    const cookies = [{ name: "session", value: "old", domain: "example.org", path: "/" }];
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ cookies, origins }));

    const session = new SessionManager();
    expect(session.getStorageState()).toEqual({ cookies, origins: [] });

    const updated = [{ ...cookies[0], value: "new" }];
    await session.saveStorageState({ cookies: async () => updated } as BrowserContext);
    expect(new SessionManager().getStorageState()).toEqual({ cookies: updated, origins: [] });
  });
});
