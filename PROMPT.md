<!-- DRAFT COPY (Cruz) -->
# Setup prompt for Claude Code

Open a terminal in this folder, start Claude Code, and paste everything below the line.

---

You are setting up this shop's own app on Stagera. Work through these steps in order and tell me briefly how each one went.

1. Connect the Stagera MCP so you can look things up in Stagera while you build:
   `claude mcp add --transport http stagera https://mcp.stageraos.dev/mcp`
   When Stagera asks me which actions to allow, I leave every action group unticked, so this connection is read only. Changes made through it would skip this app's confirm step, so it only looks things up.
2. Read `CLAUDE.md`, then `docs/ai-context.md`. Follow the rules in `CLAUDE.md` for everything you do here. Never read, print or copy the session folder named there.
3. Check that Node is version 22.12 or newer (`node --version`), then run `npm install`. A warning about esbuild and allow-scripts is expected.
4. Run `npm run dev:fake` and tell me to look: it shows the app with made-up data. Use `npm run dev:fake` and the tests yourself for everything you build and check.
5. Ask me to start the real app, then wait. I run `npm run dev` in my own terminal; it prints a one-time link and opens it in my browser. Never run `npm run dev` yourself and never open that link. If the page says to open the link from the terminal, look in the terminal window where you ran `npm run dev`, not in this chat. I click Connect Stagera, sign in with my Stagera admin login and approve the connection. If I want this app to book crew, I tick Operations and scheduling on that page.
6. When I say I am signed in, ask me what the top bar shows. It should show our company name and today's crew calls. If anything fails, stop, tell me the error code, and do not edit `server/` or the sign-in code.
7. Run `npm run check` and make sure it passes.
8. Ask me what I want to build first. Ask one short question at a time until you know which page or tool, what it shows and who uses it.
9. Build it as a new page following "Add a page in five steps" in `CLAUDE.md`: test first, then the page, then the route, then `npm run check`. If it changes anything in Stagera, copy `src/components/AssignCrew.tsx`, and ask me before you add its action to `stagera.actions.json`. Ask me before anything that sends something to a client or crew, or touches pay, tax or payments.
10. Show me the page running and ask what to change.
