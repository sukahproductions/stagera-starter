// How the one-time link reaches the owner's browser without leaking.
//  - It is printed only to a real terminal (a person), never to a pipe, so a
//    coding assistant running `npm run dev` does not get it. Made-up data mode
//    (`npm run dev:fake`) has nothing to protect and prints anywhere.
//  - The browser is opened on an owner-only file in the state folder that
//    forwards to the link, so the secret never appears in a process's
//    arguments (visible in the process list on macOS and Linux, and to other
//    tools on Windows). The file is deleted once the link is used, and at exit.
import { spawn as nodeSpawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { FileStore } from "./session-store";

export type LinkPolicy = "print" | "refuse";

export function loginLinkPolicy(input: { fake: boolean; stdoutIsTTY: boolean }): LinkPolicy {
  return input.fake || input.stdoutIsTTY ? "print" : "refuse";
}

function escapeAttribute(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Writes the forwarding page and returns its file name and path. */
export function writeOpenerFile(store: FileStore, url: string): { name: string; path: string } {
  const name = `open-${randomBytes(8).toString("hex")}.html`;
  const target = escapeAttribute(url);
  const html = [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="referrer" content="no-referrer">',
    `<meta http-equiv="refresh" content="0;url=${target}">`,
    "<title>Shop app</title></head><body></body></html>",
    "",
  ].join("\n");
  return { name, path: store.writeText(name, html) };
}

/** The command that opens a file in the default browser. Only the file path is passed. */
export function browserCommand(file: string, platform: NodeJS.Platform): [string, string[]] {
  if (platform === "win32") return ["rundll32", ["url.dll,FileProtocolHandler", file]];
  if (platform === "darwin") return ["open", [file]];
  return ["xdg-open", [file]];
}

type Child = { on: (event: "error", handler: () => void) => unknown; unref: () => void };
export type OpenDeps = {
  platform: NodeJS.Platform;
  spawn: (command: string, args: string[]) => Child;
  onError?: () => void;
};

export const defaultSpawn: OpenDeps["spawn"] = (command, args) =>
  nodeSpawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });

const defaultDeps: OpenDeps = { platform: process.platform, spawn: defaultSpawn };

export function openInBrowser(file: string, deps: OpenDeps = defaultDeps): void {
  const [command, args] = browserCommand(file, deps.platform);
  try {
    const child = deps.spawn(command, args);
    child.on("error", () => deps.onError?.());
    child.unref();
  } catch {
    deps.onError?.();
  }
}

/**
 * What `npm run dev` does to open the browser: write the owner-only forwarding
 * file and open that file, never the link. Returns the file's path.
 */
export function openOwnerLink(app: { writeOpenerFile: () => string }, deps: OpenDeps = defaultDeps): string {
  const file = app.writeOpenerFile();
  openInBrowser(file, deps);
  return file;
}
