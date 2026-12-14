import { spawn, spawnSync, ChildProcess } from "child_process";

// Match the previous execSync maxBuffer in bytes.
const MAX_STDOUT_BYTES = 1024 * 1024;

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
export function runWithTimeout(command: string, input: string, timeoutMs?: number, cwd?: string): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      stdio: ["pipe", "pipe", "inherit"],
      // Own process group on POSIX, so the whole group can be killed at once.
      detached: process.platform !== "win32",
      windowsHide: true,
    });

    const chunks: Buffer[] = [];
    let bytes = 0;
    let timedOut = false;
    child.stdout!.on("data", (chunk: Buffer) => {
      if (timedOut || bytes > MAX_STDOUT_BYTES) return;
      bytes += chunk.length;
      if (bytes > MAX_STDOUT_BYTES) {
        killTree(child);
        return;
      }
      chunks.push(chunk);
    });

    // Being in its own group, the child no longer gets Ctrl+C from the
    // terminal; make sure it does not outlive this process.
    const onExit = (): void => killTree(child);
    process.once("exit", onExit);

    // Default signal termination skips "exit". Re-send the signal after
    // cleanup so the parent still observes the original termination signal.
    const onTerminate = (signal: "SIGTERM" | "SIGHUP"): void => {
      killTree(child);
      if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
    };
    process.once("SIGTERM", onTerminate);
    process.once("SIGHUP", onTerminate);

    const timer =
      timeoutMs && timeoutMs > 0
        ? setTimeout(() => {
            if (bytes > MAX_STDOUT_BYTES) return;
            timedOut = true;
            killTree(child);
          }, timeoutMs)
        : undefined;

    const cleanup = (): void => {
      if (timer) clearTimeout(timer);
      process.removeListener("exit", onExit);
      process.removeListener("SIGTERM", onTerminate);
      process.removeListener("SIGHUP", onTerminate);
    };

    child.on("error", (err) => {
      cleanup();
      reject(err);
    });
    child.on("close", (exitCode, signal) => {
      cleanup();
      // Kill anything the program left behind in its group.
      if (timedOut) killTree(child);
      if (bytes > MAX_STDOUT_BYTES) {
        reject(new Error("Program output exceeded 1 MiB"));
        return;
      }
      resolve({ stdout: Buffer.concat(chunks).toString("utf8"), timedOut, exitCode, signal });
    });

    // The program may exit without reading all of its input.
    child.stdin!.on("error", () => {});
    child.stdin!.end(input);
  });
}
