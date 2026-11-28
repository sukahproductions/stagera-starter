// npm run check:deps
//
// Proves a fresh clone works on its own. Two checks:
// 1. Every package imported anywhere in src, server, scripts, tests and the
//    config files is declared in package.json (not just present because some
//    other package pulled it in).
// 2. Every declared package resolves from THIS repo's node_modules. Node looks
//    for packages in node_modules folders up the directory tree, so a package
//    missing here can be found silently in a node_modules above the repo (for
//    example C:\node_modules) and then fail on someone else's machine.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type DependencyReport = {
  checked: number;
  undeclared: string[];
  resolvedOutside: string[];
};

const SOURCE_DIRS = ["src", "server", "scripts", "tests"];
const ROOT_FILES = ["vite.config.ts", "eslint.config.js"];
const IMPORT = /(?:^|[\s;])(?:import|export)\s[^"'`]*?from\s*["']([^"']+)["']|(?:^|[\s;(])import\s*\(\s*["']([^"']+)["']\s*\)|(?:^|[\s;])import\s*["']([^"']+)["']/gm;

function packageName(specifier: string): string | null {
  if (specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("node:")) return null;
  if (builtinModules.includes(specifier)) return null;
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? `${parts[0]}/${parts[1]}` : (parts[0] ?? null);
}

function sourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|mjs)$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
    }
  };
  for (const dir of SOURCE_DIRS) walk(join(root, dir));
  for (const file of ROOT_FILES) if (existsSync(join(root, file))) out.push(join(root, file));
  return out;
}

/** Where Node would find `name` when required from `fromDir`: the first node_modules on the way up. */
function locate(name: string, fromDir: string): string | null {
  const req = createRequire(join(fromDir, "noop.js"));
  for (const dir of req.resolve.paths(name) ?? []) {
    const candidate = join(dir, name, "package.json");
    if (existsSync(candidate)) return realpathSync(candidate);
  }
  return null;
}

export function checkDependencies(root: string): DependencyReport {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const declared = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
  const imported = new Map<string, string>();
  for (const file of sourceFiles(root)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(IMPORT)) {
      const name = packageName(match[1] ?? match[2] ?? match[3] ?? "");
      if (name && !imported.has(name)) imported.set(name, relative(root, file).replaceAll("\\", "/"));
    }
  }
  const undeclared = [...imported.entries()]
    .filter(([name]) => !declared.has(name))
    .map(([name, file]) => `${name} (imported in ${file})`)
    .sort();
  const ownModules = realpathSync(join(root, "node_modules")) + sep;
  const resolvedOutside: string[] = [];
  for (const name of [...new Set([...declared, ...imported.keys()])].sort()) {
    const found = locate(name, root);
    if (!found) resolvedOutside.push(`${name} (not installed)`);
    else if (!found.startsWith(ownModules)) resolvedOutside.push(`${name} (found at ${found})`);
  }
  return { checked: declared.size + imported.size, undeclared, resolvedOutside };
}

function main(): void {
  const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
  const report = checkDependencies(root);
  if (report.undeclared.length || report.resolvedOutside.length) {
    for (const line of report.undeclared) console.error(`Not in package.json: ${line}`);
    for (const line of report.resolvedOutside) console.error(`Not resolved from this repo: ${line}`);
    process.exit(1);
  }
  console.log(`Dependencies OK: ${report.checked} checks, all from ${join(root, "node_modules")}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
