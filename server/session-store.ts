// The sign-in state on disk: session.json (tokens) and client.json (the OAuth
// client this copy registered with Stagera), in the per-user folder from
// server/state-dir.ts, outside the repo. The folder and files are owner-only:
// mode 700 and 600 on macOS and Linux, and on Windows an access list that
// holds only the current user (set with icacls, with inheritance removed).
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";

export type StoredSession = {
  clientId: string;
  accessToken: string;
  refreshToken: string | null;
  /** Epoch milliseconds. */
  expiresAt: number;
  scope: string;
};

export type StoredClient = {
  clientId: string;
  redirectUri: string;
};

function windowsAccount(): string {
  const user = userInfo().username;
  const domain = process.env.USERDOMAIN;
  return domain ? `${domain}\\${user}` : user;
}

function protect(path: string, isDir: boolean): void {
  if (process.platform === "win32") {
    const grant = isDir ? `${windowsAccount()}:(OI)(CI)F` : `${windowsAccount()}:F`;
    execFileSync("icacls", [path, "/inheritance:r", "/grant:r", grant], { stdio: "ignore", windowsHide: true });
    return;
  }
  chmodSync(path, isDir ? 0o700 : 0o600);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSession(value: unknown): StoredSession | null {
  if (!isObject(value)) return null;
  const { clientId, accessToken, refreshToken, expiresAt, scope } = value;
  if (
    typeof clientId !== "string" ||
    typeof accessToken !== "string" ||
    !(typeof refreshToken === "string" || refreshToken === null) ||
    typeof expiresAt !== "number" ||
    typeof scope !== "string"
  ) {
    return null;
  }
  return { clientId, accessToken, refreshToken, expiresAt, scope };
}

function parseClient(value: unknown): StoredClient | null {
  if (!isObject(value)) return null;
  const { clientId, redirectUri } = value;
  if (typeof clientId !== "string" || typeof redirectUri !== "string") return null;
  return { clientId, redirectUri };
}

export class StateFolderError extends Error {
  constructor(readonly path: string) {
    super(`Refusing to use ${path}: it is a symbolic link or junction, not a real folder or file.`);
  }
}

/** True when `path` exists and is a symbolic link or (on Windows) a junction. */
function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Refuses a folder or file that is a link, so tokens never land somewhere else. */
export function assertNotLink(path: string): void {
  if (isLink(path)) throw new StateFolderError(path);
}

export class FileStore {
  constructor(private readonly dir: string) {}

  private ensureDir(): void {
    assertNotLink(this.dir);
    if (!existsSync(this.dir)) {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    }
    if (!lstatSync(this.dir).isDirectory()) throw new StateFolderError(this.dir);
    protect(this.dir, true);
  }

  private read(name: string): unknown {
    const file = join(this.dir, name);
    if (isLink(this.dir) || isLink(file) || !existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as unknown;
    } catch {
      return null;
    }
  }

  private write(name: string, value: unknown): void {
    this.writeText(name, `${JSON.stringify(value, null, 2)}\n`);
  }

  /** Writes an owner-only file in the state folder and returns its path. */
  writeText(name: string, text: string): string {
    this.ensureDir();
    const file = join(this.dir, name);
    const temp = `${file}.tmp`;
    assertNotLink(file);
    assertNotLink(temp);
    rmSync(temp, { force: true });
    // Create the file empty, exclusively (never through an existing link) and
    // owner-only first, then fill it, then move it into place, so the content
    // is never readable by anyone else.
    writeFileSync(temp, "", { mode: 0o600, flag: "wx" });
    protect(temp, false);
    writeFileSync(temp, text);
    renameSync(temp, file);
    protect(file, false);
    return file;
  }

  /** Removes a file from the state folder (a link is removed, never followed). */
  remove(name: string): void {
    const file = join(this.dir, name);
    if (isLink(file)) unlinkSync(file);
    else rmSync(file, { force: true });
  }

  /** Names of the files in the state folder. */
  list(): string[] {
    if (isLink(this.dir) || !existsSync(this.dir)) return [];
    return readdirSync(this.dir);
  }

  readSession(): StoredSession | null {
    return parseSession(this.read("session.json"));
  }

  writeSession(session: StoredSession): void {
    this.write("session.json", session);
  }

  clearSession(): void {
    const file = join(this.dir, "session.json");
    if (isLink(file)) {
      unlinkSync(file);
      return;
    }
    rmSync(file, { force: true });
  }

  readClient(): StoredClient | null {
    return parseClient(this.read("client.json"));
  }

  writeClient(client: StoredClient): void {
    this.write("client.json", client);
  }
}
