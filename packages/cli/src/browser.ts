import { execFile } from "node:child_process";
import { release } from "node:os";
import { promisify } from "node:util";

export function browserCommands(
  url: string,
  platform: NodeJS.Platform = process.platform,
  kernel = release(),
): [string, ...string[]][] {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) throw new Error("Expected a loopback URL.");
  const windows: [string, ...string[]] = ["cmd.exe", "/c", "start", url];
  if (platform === "darwin") return [["open", url]];
  if (platform === "win32") return [windows];
  if (/microsoft|wsl/i.test(kernel)) return [["wslview", url], windows];
  return [["xdg-open", url]];
}
export async function openBrowser(url: string, signal: AbortSignal) {
  for (const [cmd, ...args] of browserCommands(url)) {
    try {
      await promisify(execFile)(cmd, args, { signal, timeout: 10000 });
      return;
    } catch {
      if (signal.aborted) return;
    }
  }
  console.warn("Could not open the browser. Open the printed URL manually.");
}
