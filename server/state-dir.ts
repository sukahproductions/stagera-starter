// Where the sign-in state lives: a per-user config folder, never the repo.
//   Windows  %LOCALAPPDATA%\stagera-starter\<id>
//   macOS    ~/Library/Application Support/stagera-starter/<id>
//   Linux    $XDG_CONFIG_HOME/stagera-starter/<id>, or ~/.config/stagera-starter/<id>
// <id> is the first 16 hex characters of a SHA-256 of the repo's real path,
// so two copies of the starter never share a sign-in. Outside the repo, the
// tokens cannot be served by the page server, added to git, synced with a
// Documents folder, or read by a coding assistant working in the repo.
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";

export type Platform = { platform: NodeJS.Platform; env: Record<string, string | undefined>; home: string };

export function stateDirFor(repoRoot: string, sys: Platform = { platform: process.platform, env: process.env, home: homedir() }): string {
  let real = repoRoot;
  try {
    real = realpathSync(repoRoot);
  } catch {
    // A path that does not exist yet still gets a stable id.
  }
  const id = createHash("sha256").update(real).digest("hex").slice(0, 16);
  if (sys.platform === "win32") {
    // Local, not roaming: the sign-in must not follow the user to other machines.
    const base = sys.env.LOCALAPPDATA || win32.join(sys.home, "AppData", "Local");
    return win32.join(base, "stagera-starter", id);
  }
  if (sys.platform === "darwin") {
    return posix.join(sys.home, "Library", "Application Support", "stagera-starter", id);
  }
  const base = sys.env.XDG_CONFIG_HOME || posix.join(sys.home, ".config");
  return posix.join(base, "stagera-starter", id);
}
