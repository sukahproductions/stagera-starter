// Sabotage for this group: put a timestamp in the header that
// scripts/gen-api.ts writes. "gen:api is deterministic and matches the
// committed file" goes red.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { generateApiTypes } from "../../scripts/gen-api";
import { generateContext, type ActionCatalog } from "../../scripts/gen-context";

const root = resolve(__dirname, "../..");
const specText = readFileSync(resolve(root, "spec/openapi.json"), "utf8");
const spec = JSON.parse(specText) as { info: { version: string }; paths: Record<string, Record<string, unknown>> };
const catalog = JSON.parse(readFileSync(resolve(root, "spec/actions.json"), "utf8")) as ActionCatalog;
const shapes = readFileSync(resolve(root, "src/api/shapes.ts"), "utf8");

describe("generators", () => {
  it("gen:api is deterministic and matches the committed file", async () => {
    const first = await generateApiTypes(specText);
    const second = await generateApiTypes(specText);
    expect(first).toBe(second);
    expect(first.split("\n").slice(0, 6).join("\n")).toContain(`API version ${spec.info.version}`);
    const committed = readFileSync(resolve(root, "src/api/schema.d.ts"), "utf8");
    expect(committed).toBe(first);
  }, 60_000);

  it("gen:context is deterministic and matches the committed files", () => {
    const first = generateContext(specText, catalog, shapes);
    const second = generateContext(specText, catalog, shapes);
    expect(first).toEqual(second);
    expect(readFileSync(resolve(root, "docs/ai-context.md"), "utf8")).toBe(first.aiContext);
    expect(readFileSync(resolve(root, "llms.txt"), "utf8")).toBe(first.llms);
  });

  it("keeps ai-context whole-readable and complete", () => {
    const { aiContext } = generateContext(specText, catalog, shapes);
    expect(aiContext.split("\n").length).toBeLessThan(1500);
    const reads = Object.entries(spec.paths)
      .filter(([, ops]) => "get" in ops)
      .map(([path]) => path);
    for (const path of reads) expect(aiContext, path).toContain(`\`GET ${path}\``);
    for (const action of catalog.actions) expect(aiContext, action.name).toContain(`\`${action.name}\``);
    expect(aiContext).not.toContain("\u2014");
  });

  it("has one catalog entry for every action in the pinned spec", () => {
    const fromSpec = Object.keys(spec.paths)
      .filter((p) => p.startsWith("/actions/") && p.endsWith("/prepare"))
      .map((p) => p.slice("/actions/".length, -"/prepare".length).replaceAll("/", "."))
      .sort();
    expect(catalog.actions.map((a) => a.name)).toEqual(fromSpec);
    expect(catalog.apiVersion).toBe(spec.info.version);
  });

  // Sabotage: drop the shapes section from scripts/gen-context.ts; this goes red.
  it("fills in replies the spec leaves untyped, with limits and error codes", () => {
    const { aiContext } = generateContext(specText, catalog, shapes);
    expect(aiContext).toContain("src/api/shapes.ts");
    expect(aiContext).toContain("stageraGetAs<T>");
    expect(aiContext).toContain("KnownActionInputs");
    const line = (start: string) => aiContext.split("\n").find((l) => l.startsWith(start)) ?? "";
    expect(line("- `Slot`")).toContain("call_time");
    expect(line("- `GET /shift_role_slots`")).toContain("at most 31 days");
    expect(line("- `GET /shift_role_slots`")).toContain("422 result_too_large");
    expect(line("- `GET /events`")).toContain("limit at most 100");
  });
});
