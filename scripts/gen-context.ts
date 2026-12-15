// npm run gen:context
//
// Writes docs/ai-context.md and llms.txt from the pinned spec/openapi.json and
// spec/actions.json, so the map Claude reads can never drift from the spec the
// types were built from. Same inputs, same bytes (no dates, no randomness).
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type CatalogAction = {
  name: string;
  capability: string;
  target: string;
  destructive: boolean;
  openWorld: boolean;
  needsOwnerApproval: boolean;
};
export type ActionCatalog = { apiVersion: string; source: string; actions: CatalogAction[] };

type Schema = {
  $ref?: string;
  type?: string | string[];
  properties?: Record<string, Schema>;
  items?: Schema;
};
type Parameter = { name?: string; in?: string; $ref?: string; description?: string; schema?: { maximum?: number } };
type Operation = {
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: Parameter[];
  responses?: Record<string, { description?: string; content?: Record<string, { schema?: Schema }> }>;
};
type Spec = {
  info: { version: string; title?: string };
  tags?: { name: string; description?: string }[];
  "x-tagGroups"?: { name: string; tags: string[] }[];
  paths: Record<string, Record<string, Operation>>;
  components?: { schemas?: Record<string, Schema>; parameters?: Record<string, Parameter> };
};

const METHODS = ["get", "post", "put", "patch", "delete"] as const;
const ACTION_GROUP = "Customer MCP actions";
// Which action area changes the records of each read area.
const CHANGED_BY: Record<string, string> = {
  "Jobs and venues": "Job actions",
  Clients: "Client actions",
  Inventory: "Inventory actions",
  "Quotes and invoices": "Quote and invoice actions",
  Crew: "Crew actions",
};

function clean(text: string): string {
  return text.replaceAll("\u2014", "-").replace(/\s+/g, " ").trim();
}

function firstSentence(text: string | undefined, max = 180): string {
  if (!text) return "";
  const plain = clean(text.split(/\n\s*\n|```/)[0] ?? "").replace(/\*\*|`/g, "");
  const cut = plain.match(/^(.*?[.!?])(\s|$)/)?.[1] ?? plain;
  return cut.length > max ? `${cut.slice(0, max - 3).trimEnd()}...` : cut;
}

function deref(spec: Spec, schema: Schema | undefined): Schema | undefined {
  if (!schema?.$ref) return schema;
  const name = schema.$ref.split("/").pop() ?? "";
  return spec.components?.schemas?.[name];
}

function fieldsOf(spec: Spec, op: Operation): string[] {
  const root = deref(spec, op.responses?.["200"]?.content?.["application/json"]?.schema);
  if (!root?.properties) return [];
  const data = deref(spec, root.properties.data);
  const record = deref(spec, data?.items) ?? data;
  const props = record?.properties ?? (data ? undefined : root.properties);
  return props ? Object.keys(props) : [];
}

function parametersOf(spec: Spec, op: Operation): Parameter[] {
  return (op.parameters ?? [])
    .map((p) => (p.$ref ? spec.components?.parameters?.[p.$ref.split("/").pop() ?? ""] : p))
    .filter((p): p is Parameter => !!p);
}

/** Limits and named error codes the spec states for one read, in spec order. */
function limitsOf(spec: Spec, op: Operation): string[] {
  const out: string[] = [];
  const add = (item: string) => {
    if (!out.includes(item)) out.push(item);
  };
  const params = parametersOf(spec, op);
  for (const p of params) {
    if (p.in === "query" && typeof p.schema?.maximum === "number" && p.name) add(`${p.name} at most ${p.schema.maximum}`);
  }
  const texts = [op.description ?? "", ...params.map((p) => p.description ?? "")];
  for (const text of texts) {
    for (const m of text.matchAll(/at most (\d[\d,]*) days/gi)) add(`date range at most ${m[1]} days`);
  }
  const codes: string[] = [];
  for (const text of texts) {
    for (const m of text.matchAll(/\b(4\d\d) `?([a-z][a-z0-9_]{3,})`?/g)) {
      const item = `${m[1]} ${m[2]}`;
      if (!codes.includes(item)) codes.push(item);
    }
  }
  for (const [status, response] of Object.entries(op.responses ?? {})) {
    if (!/^4\d\d$/.test(status) || codes.some((c) => c.startsWith(status))) continue;
    const words = clean(response.description ?? "").split(" ").slice(0, 6).join(" ");
    if (words && words !== "OK") codes.push(`${status} ${words}`);
  }
  return codes.length ? [...out, `errors: ${codes.join(", ")}`] : out;
}

/** Types written by hand in src/api/shapes.ts: name, its comment, and its fields. */
export function shapesOf(shapesText: string): { name: string; about: string; fields: string[] }[] {
  const out: { name: string; about: string; fields: string[] }[] = [];
  const marker = "export type ";
  let from = shapesText.indexOf(marker);
  while (from !== -1) {
    const before = shapesText.slice(0, from);
    const commentEnd = before.trimEnd().endsWith("*/") ? before.trimEnd().length : -1;
    const commentStart = commentEnd === -1 ? -1 : before.lastIndexOf("/**");
    const about = commentStart === -1 ? "" : clean(before.slice(commentStart + 3, commentEnd - 2).split("*").join(" "));
    const nameEnd = shapesText.indexOf(" =", from);
    const name = shapesText.slice(from + marker.length, nameEnd).trim();
    const open = shapesText.indexOf("{", nameEnd);
    const semicolon = shapesText.indexOf(";", nameEnd);
    const fields: string[] = [];
    let base = "";
    if (open !== -1 && (semicolon === -1 || open < semicolon)) {
      base = clean(shapesText.slice(nameEnd + 2, open)).replace(/&$/, "").trim();
      // Walk the braces; a key is a name followed by ":" at depth 1.
      let depth = 0;
      let token = "";
      for (let i = open; i < shapesText.length; i += 1) {
        const ch = shapesText.charAt(i);
        if (ch === "{") depth += 1;
        else if (ch === "}") {
          depth -= 1;
          if (depth === 0) break;
        }
        if (depth === 1 && (ch === ":" || ch === "?") && token && !fields.includes(token)) fields.push(token);
        token = depth === 1 && /[A-Za-z0-9_]/.test(ch) ? token + ch : depth === 1 && (ch === ":" || ch === "?") ? token : "";
      }
    }
    if (fields.length) out.push({ name, about: base ? `${about} ${base} plus:`.trim() : about, fields });
    from = shapesText.indexOf(marker, from + marker.length);
  }
  return out;
}

function queryOf(spec: Spec, op: Operation): string[] {
  return (op.parameters ?? [])
    .map((p) => (p.$ref ? spec.components?.parameters?.[p.$ref.split("/").pop() ?? ""] : p))
    .filter((p): p is Parameter => !!p && p.in === "query" && typeof p.name === "string")
    .map((p) => p.name as string);
}

function list(items: string[], max: number): string {
  if (items.length <= max) return items.join(", ");
  return `${items.slice(0, max).join(", ")} (+${items.length - max} more)`;
}

function actionFlags(a: CatalogAction): string {
  const flags = [a.openWorld ? "sends" : "", a.destructive ? "removes" : "", a.needsOwnerApproval ? "approval" : ""].filter(Boolean);
  return flags.length ? ` [${flags.join(", ")}]` : "";
}

export function generateContext(specText: string, catalog: ActionCatalog, shapesText: string): { aiContext: string; llms: string } {
  const spec = JSON.parse(specText) as Spec;
  const tagInfo = new Map((spec.tags ?? []).map((t) => [t.name, t.description]));
  const groups = spec["x-tagGroups"] ?? [];
  const actionByName = new Map(catalog.actions.map((a) => [a.name, a]));

  const readsByTag = new Map<string, { path: string; op: Operation }[]>();
  const actionsByTag = new Map<string, CatalogAction[]>();
  let restWrites = 0;
  for (const path of Object.keys(spec.paths).sort()) {
    const ops = spec.paths[path] ?? {};
    for (const method of METHODS) {
      const op = ops[method];
      if (!op) continue;
      const tag = op.tags?.[0] ?? "Other";
      if (method === "get") {
        readsByTag.set(tag, [...(readsByTag.get(tag) ?? []), { path, op }]);
      } else if (path.startsWith("/actions/") && path.endsWith("/prepare")) {
        const name = path.slice("/actions/".length, -"/prepare".length).replaceAll("/", ".");
        const action = actionByName.get(name);
        if (action) actionsByTag.set(tag, [...(actionsByTag.get(tag) ?? []), action]);
      } else if (!path.startsWith("/actions/")) {
        restWrites += 1;
      }
    }
  }

  const readCount = [...readsByTag.values()].reduce((n, rows) => n + rows.length, 0);
  const lines: string[] = [
    `<!-- Generated by \`npm run gen:context\` from spec/openapi.json (API ${spec.info.version}), spec/actions.json and src/api/shapes.ts. Do not edit by hand. -->`,
    "# Stagera API map",
    "",
    `Stagera Public API ${spec.info.version}: ${readCount} reads and ${catalog.actions.length} actions in the pinned spec. Access depends on the permissions Stagera grants.`,
    "",
    "- Start with `npm run dev:fake`. Sample saves stay in memory until restart. See [customization examples](customize.md).",
    "- Use `stageraGet(\"/path\", { params, query })` in `src/lib/api.ts`. The Node server adds authorization. Types live in `src/api/schema.d.ts` and `src/api/shapes.ts`.",
    "- Hosted mode is read-only. The additional `GET /me` identity read has a hand-written type. Use `useShop().me` for user_id, role, tier, capability_groups, scopes and sees_prices. Do not assume a display name or unrestricted detail access.",
    "- Check each endpoint's filters and limits. Use `PagedList` with `pagination.next_cursor` for cursor lists. Use `readAllPages` when you need every row.",
    "- The shipped local `stagera.actions.json` enables only `crew.assign`. Get the owner's approval before adding actions. Fake mode also simulates `event.create`, `equipment.update` and `quote.create`. Saving a draft never sends it, reserves gear or creates an invoice.",
    "- Check `enabledActions` and the permission shown for the action. Use `prepare(name, input)` and `<ConfirmAction>` for explicit confirmation. If the outcome is uncertain, check Stagera before trying again.",
    "- Look up `KnownActionInputs` and `describe(name)` in `src/lib/actions.tsx`. Verify new inputs against the action contract before preparing anything. Missing permission can yield 403 `mcp_action_permission_required`.",
    `- This starter cannot use the ${restWrites} plain REST writes in the spec. Never call them.`,
    "- [sends] reaches external recipients. [removes] removes or overwrites data. [approval] needs owner or admin approval in Stagera.",
    "",
  ];

  for (const group of groups) {
    if (group.name === ACTION_GROUP) continue;
    lines.push(`## ${group.name}`, "");
    for (const tag of group.tags) {
      const reads = readsByTag.get(tag) ?? [];
      if (reads.length === 0) continue;
      lines.push(`### ${tag}`);
      const about = firstSentence(tagInfo.get(tag));
      if (about) lines.push(about);
      for (const { path, op } of reads) {
        const query = queryOf(spec, op);
        const fields = fieldsOf(spec, op);
        const parts = [`- \`GET ${path}\` ${clean(op.summary ?? "")}.`];
        if (query.length) parts.push(`Query: ${list(query, 8)}.`);
        if (fields.length) parts.push(`Fields: ${list(fields, 12)}.`);
        const limits = limitsOf(spec, op);
        if (limits.length) parts.push(`Limits: ${limits.join("; ")}.`);
        lines.push(parts.join(" "));
      }
      lines.push("");
    }
    const changedBy = CHANGED_BY[group.name] ?? "Settings actions";
    lines.push(`Changed by: ${changedBy} (below).`, "");
  }

  const seen = new Set<string>();
  for (const tag of Object.keys(Object.fromEntries(readsByTag))) {
    if (groups.some((g) => g.tags.includes(tag))) continue;
    const reads = readsByTag.get(tag) ?? [];
    lines.push(`## ${tag}`, "");
    for (const { path, op } of reads) lines.push(`- \`GET ${path}\` ${clean(op.summary ?? "")}.`);
    lines.push("");
  }

  lines.push(
    "## Replies typed by hand (src/api/shapes.ts)",
    "",
    "For generic object responses, use `stageraGetAs<T>(path, { query })`. The hosted identity read uses `stageraGet(\"/me\")`. These shapes cover the fields used by the pages.",
    "",
  );
  for (const shape of shapesOf(shapesText)) {
    lines.push(`- \`${shape.name}\`${shape.about ? ` ${shape.about}` : ""} Fields: ${shape.fields.join(", ")}.`);
  }
  lines.push("");

  lines.push("## Actions", "", "Name, then the permission it needs, then flags.", "");
  const actionTags = groups.find((g) => g.name === ACTION_GROUP)?.tags ?? [...actionsByTag.keys()].sort();
  for (const tag of actionTags) {
    const actions = (actionsByTag.get(tag) ?? []).slice().sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    if (actions.length === 0) continue;
    lines.push(`### ${tag}`);
    for (const a of actions) {
      seen.add(a.name);
      lines.push(`- \`${a.name}\` (${a.capability})${actionFlags(a)}`);
    }
    lines.push("");
  }
  const rest = catalog.actions.filter((a) => !seen.has(a.name));
  if (rest.length) {
    lines.push("### Other actions");
    for (const a of rest) lines.push(`- \`${a.name}\` (${a.capability})${actionFlags(a)}`);
    lines.push("");
  }

  const aiContext = `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;

  const llms = [
    "# Stagera starter app",
    "",
    "> Build pages for jobs, inventory and quotes. Start with `npm ci` and `npm run dev:fake`. Sample saves reset on restart.",
    "",
    "Local mode allows changes from the owner-approved allowlist after explicit confirmation. Hosted mode is read-only.",
    "",
    "## Start here",
    "- [README.md](README.md) for setup, modes and permissions.",
    "- [CLAUDE.md](CLAUDE.md) for contributor rules and shop vocabulary.",
    "- [docs/customize.md](docs/customize.md) to add a page or job section.",
    "- [docs/ai-context.md](docs/ai-context.md) for the pinned API and hosted identity.",
    "- [PROMPT.md](PROMPT.md) for an optional setup prompt.",
    "",
    "## Code",
    "- [src/starter.ts](src/starter.ts) for branding, navigation and tools.",
    "- [src/extensions.tsx](src/extensions.tsx) for typed pages and job sections.",
    "- [src/lib/access.ts](src/lib/access.ts) for roles, scopes and area visibility.",
    "- [src/lib/api.ts](src/lib/api.ts) for typed reads and pagination.",
    "- [src/lib/actions.tsx](src/lib/actions.tsx) for preparing and confirming changes.",
    "- [src/routes.tsx](src/routes.tsx) for built-in pages.",
    "",
    "## Reference",
    "- [spec/openapi.json](spec/openapi.json) for the pinned Stagera API spec.",
    "- [spec/actions.json](spec/actions.json) for the action list with permissions and flags.",
    "",
  ].join("\n");

  return { aiContext, llms };
}

function main(): void {
  const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
  const specText = readFileSync(resolve(root, "spec/openapi.json"), "utf8");
  const catalog = JSON.parse(readFileSync(resolve(root, "spec/actions.json"), "utf8")) as ActionCatalog;
  const shapesText = readFileSync(resolve(root, "src/api/shapes.ts"), "utf8");
  const { aiContext, llms } = generateContext(specText, catalog, shapesText);
  writeFileSync(resolve(root, "docs/ai-context.md"), aiContext);
  writeFileSync(resolve(root, "llms.txt"), llms);
  console.log(`Wrote docs/ai-context.md (${aiContext.split("\n").length} lines) and llms.txt.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
