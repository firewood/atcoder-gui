import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { TestManager } from "../test.js";
import { ConfigManager } from "../config.js";
import { BuildManager } from "../build.js";
import * as fs from "fs";
import { runWithTimeout } from "../run-process.js";
import * as utils from "../utils.js";

vi.mock("fs");
vi.mock("../run-process.js");
vi.mock("../config.js");
vi.mock("../build.js");
vi.mock("../utils.js");

describe("TestManager timeout handling", () => {
  let testManager: TestManager;
  let configManager: ConfigManager;
  let buildManager: BuildManager;

  beforeEach(() => {
    vi.resetAllMocks();
    configManager = new ConfigManager() as any;
    buildManager = new BuildManager(configManager) as any;
    testManager = new TestManager(configManager, buildManager);

    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps reading and running cases in the original directory after navigation", async () => {
    const cwd = process.cwd();
    const current = vi.spyOn(process, "cwd").mockReturnValue(cwd);
    vi.mocked(buildManager.run).mockResolvedValue(true);
    vi.mocked(fs.existsSync).mockReturnValue(true);
    vi.mocked(fs.readdirSync as (path: string) => string[]).mockReturnValue(["in_1.txt", "in_2.txt"]);
    vi.mocked(fs.readFileSync).mockReturnValueOnce('{"code_filename":"main.cpp"}').mockReturnValue("1");
    vi.mocked(runWithTimeout).mockImplementation(async () => {
      current.mockReturnValue(join(cwd, "other"));
      return { stdout: "1", exitCode: 0, signal: null, timedOut: false };
    });

    await testManager.run([]);

    expect(fs.existsSync).toHaveBeenCalledWith(join(cwd, "out_2.txt"));
    expect(fs.readFileSync).toHaveBeenCalledWith(join(cwd, "in_2.txt"), "utf-8");
    expect(fs.readFileSync).toHaveBeenCalledWith(join(cwd, "out_2.txt"), "utf-8");
    expect(runWithTimeout).toHaveBeenNthCalledWith(2, expect.any(String), "1", undefined, cwd);
  });

  it("should handle timeout when execution exceeds timeout_ms", async () => {
    // Mock metadata.json
    const metadata = {
      code_filename: "main.cpp",
      timeout_ms: 1000,
    };

    (fs.existsSync as any).mockImplementation((path: string) => {
      if (path === join(process.cwd(), "metadata.json")) return true;
      if (path === join(process.cwd(), "in_1.txt")) return true;
      if (path === join(process.cwd(), "out_1.txt")) return true;
      return false;
    });

    (fs.readFileSync as any).mockImplementation((path: string) => {
      if (path === join(process.cwd(), "metadata.json")) return JSON.stringify(metadata);
      if (path === join(process.cwd(), "in_1.txt")) return "input";
      if (path === join(process.cwd(), "out_1.txt")) return "output";
      return "";
    });

    (fs.readdirSync as any).mockReturnValue(["main.cpp", "metadata.json", "in_1.txt", "out_1.txt"]);

    // Mock buildManager.run to return true
    (buildManager.run as any).mockResolvedValue(true);

    // Mock runWithTimeout to report a timeout
    (runWithTimeout as any).mockResolvedValue({ stdout: "", timedOut: true, exitCode: null, signal: "SIGKILL" });

    await testManager.run([]);

    expect(runWithTimeout).toHaveBeenCalledWith(expect.stringMatching(/\.?\/?main/), "input", 1000, process.cwd());
    // \x1b[33m is yellow (TLE)
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("# in_1.txt ... \x1b[33mTLE\x1b[0m"));
    expect(utils.logError).toHaveBeenCalledWith("Some cases FAILED (passed 0 of 1)");
  });

  it("should handle WA when output does not match expected", async () => {
    // Mock metadata.json
    const metadata = {
      code_filename: "main.cpp",
      timeout_ms: 1000,
    };

    (fs.existsSync as any).mockImplementation((path: string) => {
      if (path === join(process.cwd(), "metadata.json")) return true;
      if (path === join(process.cwd(), "in_1.txt")) return true;
      if (path === join(process.cwd(), "out_1.txt")) return true;
      return false;
    });

    (fs.readFileSync as any).mockImplementation((path: string) => {
      if (path === join(process.cwd(), "metadata.json")) return JSON.stringify(metadata);
      if (path === join(process.cwd(), "in_1.txt")) return "100\n";
      if (path === join(process.cwd(), "out_1.txt")) return "1\n";
      return "";
    });

    (fs.readdirSync as any).mockReturnValue(["main.cpp", "metadata.json", "in_1.txt", "out_1.txt"]);

    // Mock buildManager.run to return true
    (buildManager.run as any).mockResolvedValue(true);

    // Mock runWithTimeout to return incorrect output
    (runWithTimeout as any).mockResolvedValue({ stdout: "2", timedOut: false, exitCode: 0, signal: null });

    await testManager.run([]);

    expect(console.log).toHaveBeenCalledWith("# in_1.txt ... \x1b[31mWA\x1b[0m");
    expect(console.log).toHaveBeenCalledWith("\x1b[95m[Input]\x1b[0m");
    expect(console.log).toHaveBeenCalledWith("100");
    expect(console.log).toHaveBeenCalledWith("\x1b[95m[Expected]\x1b[0m");
    expect(console.log).toHaveBeenCalledWith("1");
    expect(console.log).toHaveBeenCalledWith("\x1b[95m[Received]\x1b[0m");
    expect(console.log).toHaveBeenCalledWith("2");
    expect(utils.logError).toHaveBeenCalledWith("Some cases FAILED (passed 0 of 1)");
  });

  it("should print success message when all cases pass", async () => {
    // Mock metadata.json
    const metadata = {
      code_filename: "main.cpp",
      timeout_ms: 1000,
    };

    (fs.existsSync as any).mockImplementation((path: string) => {
      if (path === join(process.cwd(), "metadata.json")) return true;
      if (path === join(process.cwd(), "in_1.txt")) return true;
      if (path === join(process.cwd(), "out_1.txt")) return true;
      return false;
    });

    (fs.readFileSync as any).mockImplementation((path: string) => {
      if (path === join(process.cwd(), "metadata.json")) return JSON.stringify(metadata);
      if (path === join(process.cwd(), "in_1.txt")) return "100\n";
      if (path === join(process.cwd(), "out_1.txt")) return "1\n";
      return "";
    });

    (fs.readdirSync as any).mockReturnValue(["main.cpp", "metadata.json", "in_1.txt", "out_1.txt"]);

    // Mock buildManager.run to return true
    (buildManager.run as any).mockResolvedValue(true);

    // Mock runWithTimeout to return correct output
    (runWithTimeout as any).mockResolvedValue({ stdout: "1", timedOut: false, exitCode: 0, signal: null });

    await testManager.run([]);

    expect(console.log).toHaveBeenCalledWith("# in_1.txt ... \x1b[32mPASSED\x1b[0m");
    expect(utils.logSuccess).toHaveBeenCalledWith("Passed all test cases!!!");
  });

  it("should not run tests if build fails", async () => {
    (fs.existsSync as any).mockImplementation((path: string) => {
      if (path === join(process.cwd(), "metadata.json")) return true;
      return false;
    });

    // Mock buildManager.run to return false
    (buildManager.run as any).mockResolvedValue(false);

    await testManager.run([]);

    // Should not have called fs.readdirSync to look for test cases
    expect(fs.readdirSync).not.toHaveBeenCalled();
    // Should not have run the program
    expect(runWithTimeout).not.toHaveBeenCalled();
  });
});
