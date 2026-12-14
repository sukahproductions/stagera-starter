// The docs say what the code does.
// Sabotage for this group: put back "Node 20.19" in README.md. "names one Node
// version range everywhere" goes red.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "../..");
const read = (f: string) => readFileSync(resolve(root, f), "utf8");

describe("docs", () => {
  it("names one Node version range everywhere", () => {
    const supported = "^22.22.2 || ^24.15.0 || >=26.0.0";
    const pkg = JSON.parse(read("package.json")) as { engines: { node: string } };
    const lock = JSON.parse(read("package-lock.json")) as { packages: { "": { engines: { node: string } } } };
    expect(pkg.engines.node).toBe(supported);
    expect(lock.packages[""].engines.node).toBe(supported);
    expect(read(".nvmrc").trim()).toBe("24.15.0");
    for (const f of ["README.md", "PROMPT.md", "CLAUDE.md"]) {
      const doc = read(f);
      expect(doc, f).not.toMatch(/20\.19|22\.12/);
      expect(doc, f).toContain(supported);
      expect(doc, f).toContain("npm ci");
      expect(doc, f).toContain("npm run dev:fake");
      expect(doc.indexOf("npm run dev:fake"), f).toBeLessThan(doc.indexOf("npm run dev`"));
    }
  });

  it("documents extension points, sample changes and hosted limits", () => {
    const readme = read("README.md");
    for (const term of ["src/starter.ts", "src/extensions.tsx", "docs/customize.md", "GET /me",
      "one long-lived Node process", "crew.assign", "equipment.update", "quote.create", "event.create"]) {
      expect(readme).toContain(term);
    }
    expect(read("docs/customize.md")).toContain("Add a page in five steps");
    expect(read("llms.txt")).toContain("docs/customize.md");
    expect(read("docs/ai-context.md")).toContain("Hosted mode is read-only");
  });

  it("tells the truth about the confirm step and the allowlist", () => {
    const claude = read("CLAUDE.md");
    expect(claude).toContain("stagera.actions.json");
    expect(claude).toContain("src/components/AssignCrew.tsx");
    expect(claude).toContain("npm run dev:fake");
    expect(claude).toMatch(/only the code in `src\/lib\/actions.tsx`/i);
    expect(claude).not.toMatch(/the server and `execute\(\)` both refuse/);
    expect(claude).toMatch(/never read, print or copy the session folder/i);
    expect(claude).toMatch(/Never run `npm run dev` yourself/);
    expect(claude).toMatch(/never open the one-time link/i);
    expect(claude).toContain("npm run check:ages");
    const prompt = read("PROMPT.md");
    expect(prompt).not.toMatch(/fix the cause/);
    expect(prompt).toMatch(/do not edit `server\/`/);
    expect(prompt).toMatch(/read only/i);
    expect(prompt).toMatch(/I run `npm run dev` in my own terminal/);
    expect(prompt).not.toMatch(/^\d+\. Run `npm run dev` and/m);
    const readme = read("README.md");
    expect(readme).toMatch(/git config user\.name/);
    expect(readme).toMatch(/allow-scripts/);
    expect(readme).toMatch(/Connected apps/);
    expect(readme).toMatch(/Operations and scheduling/);
    expect(readme).not.toMatch(/no other page or program/);
    expect(readme).toMatch(/a program running as you can/);
    expect(readme).toMatch(/browser history/);
    expect(readme).toMatch(/close the terminal/i);
    for (const sentence of [
      "If `node --version` fails or shows an older version, install the LTS version from nodejs.org, then open a new terminal.",
      "Open a terminal in this folder first (on Windows, right-click the folder in File Explorer and choose Open in Terminal).",
      "Stop `npm run dev:fake` with Ctrl+C before you run `npm run dev`; both use port 8719, and the second one will not start.",
      "If you close the tab, open the link from the terminal again; the plain address http://127.0.0.1:8719 on its own only asks you for that link.",
    ]) expect(readme).toContain(sentence);
    expect(prompt).toContain("If the page says to open the link from the terminal, look in the terminal window where you ran `npm run dev`, not in this chat.");
    expect(claude).toMatch(/faking a terminal to get it is forbidden/i);
  });
});
