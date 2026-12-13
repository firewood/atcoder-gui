import { spawn, spawnSync, ChildProcess } from "child_process";

export interface RunResult {
  stdout: string;
  timedOut: boolean;
  exitCode: number | null;
  signal: string | null;
}

/**
 * Kill the child together with everything it started.
 *
 * The command runs through a shell (`/bin/sh -c ...` or `cmd /c ...`), and the
 * shell may keep the program as a separate child (dash does not `exec` the
 * last command). Killing only the shell would leave the program running, so
 * kill the whole process group (POSIX) or process tree (Windows).
 */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      // Negative pid: signal every process in the child's process group.
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    // The processes have already exited.
  }
}

/**
 * Run a shell command, feed it `input` on stdin and collect stdout.
 * stderr is passed through to the terminal.
 * When `timeoutMs` elapses, the command and all its descendants are killed.
 */
export function runWithTimeout(command: string, input: string, timeoutMs?: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      shell: true,
      stdio: ["pipe", "pipe", "inherit"],
      // Own process group on POSIX, so the whole group can be killed at once.
      detached: process.platform !== "win32",
      windowsHide: true,
    });

    let stdout = "";
    let timedOut = false;
    child.stdout!.setEncoding("utf-8");
    child.stdout!.on("data", (chunk: string) => {
      stdout += chunk;
    });

    // Being in its own group, the child no longer gets Ctrl+C from the
    // terminal; make sure it does not outlive this process.
    const onExit = (): void => killTree(child);
    process.once("exit", onExit);

    const timer =
      timeoutMs && timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            killTree(child);
          }, timeoutMs)
        : undefined;

    const cleanup = (): void => {
      if (timer) clearTimeout(timer);
      process.removeListener("exit", onExit);
    };

    child.on("error", (err) => {
      cleanup();
      reject(err);
    });
    child.on("close", (exitCode, signal) => {
      cleanup();
      // Kill anything the program left behind in its group.
      if (timedOut) killTree(child);
      resolve({ stdout, timedOut, exitCode, signal });
    });

    // The program may exit without reading all of its input.
    child.stdin!.on("error", () => {});
    child.stdin!.end(input);
  });
}
