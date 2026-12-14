import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, it, expect } from "vitest";
import { runWithTimeout } from "../run-process.js";

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(process.platform === "win32")("runWithTimeout", () => {
  it("returns stdout and exit code", async () => {
    const result = await runWithTimeout("cat", "hello\n", 5000);
    expect(result).toEqual({ stdout: "hello\n", timedOut: false, exitCode: 0, signal: null });
  });

  it("accepts exactly 1 MiB and stops excessive output before timeout", async () => {
    const result = await runWithTimeout("head -c 1048576 /dev/zero", "", 3000);
    expect(result.stdout.length).toBe(1048576);
    await expect(runWithTimeout("yes", "", 3000)).rejects.toThrow("exceeded 1 MiB");
  });

  it("reports a non-zero exit code", async () => {
    const result = await runWithTimeout("exit 3", "", 5000);
    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(3);
  });

  it.each(["SIGTERM", "SIGHUP"] as const)("kills the detached program on %s", async (signal) => {
    const runner = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `import { runWithTimeout } from "./src/run-process.ts";
       const result = runWithTimeout("echo $$ >&2; exec sleep 10", "", 8000);
       process.send("ready");
       await result;`,
      ],
      { stdio: ["ignore", "ignore", "pipe", "ipc"] },
    );
    const closed = once(runner, "close");
    const [[data]] = await Promise.all([once(runner.stderr!, "data"), once(runner, "message")]);
    const pid = Number(data.toString().trim());
    runner.kill(signal);
    expect(await closed).toEqual([null, signal]);
    expect(pid).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 100));
    expect(isAlive(pid)).toBe(false);
  });

  it("kills the program and its descendants on timeout", async () => {
    // The shell keeps an infinite-loop child; print its pid, then wait on it.
    const result = await runWithTimeout("sh -c 'while :; do :; done' & echo $!; wait", "", 500);
    expect(result.timedOut).toBe(true);

    const pid = Number(result.stdout.trim());
    expect(pid).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 100));
    expect(isAlive(pid)).toBe(false);
  });
});
