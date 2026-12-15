# Setup prompt for Claude Code

Open this repository in Claude Code and paste everything below the line.

---

Help me customize the Stagera starter for my shop. Work in fake mode first. I can explore the sample shop without connecting an account.

1. Read `CLAUDE.md`, `docs/customize.md` and `docs/ai-context.md`. Follow the permission rules. Never read, print or copy the session folder. Use no real shop records for examples.
2. Check `node --version`. Prefer Node 24.15.0 from `.nvmrc`. Supported versions are `^22.22.2 || ^24.15.0 || >=26.0.0`. Run `npm ci` and `npm run dev:fake`. Help me find Jobs, Inventory and Quotes. Explain that sample saves reset when the process restarts.
3. Ask what I want to build, who will use it and what they should see. For branding or navigation start with `src/starter.ts`. To add a page or job section follow `docs/customize.md`. Start with a failing test, use the existing read helpers, check restricted roles and verify the result in fake mode. Run `npm run check`.
4. Keep hosted mode read only. For a local change, show me its action name and ask before editing `stagera.actions.json`. Use `prepare` and `ConfirmAction` as in `src/components/AssignCrew.tsx`. Ask me first about anything that sends messages or changes pay, tax, invoices or payments. This starter never sends quotes or reserves gear automatically.
5. Only if I ask for a separate Stagera MCP connection, help me connect it read only. Leave all action groups unchecked. Never make a change through that connection.
6. Only if I ask to connect real data, stop the fake server and wait. I run `npm run dev` in my own terminal. Never run it yourself, open the private link or ask me to paste it. If the page says to open the link from the terminal, look in the terminal window where you ran `npm run dev`, not in this chat. I click Connect Stagera, sign in as an admin and choose the permissions.
7. If sign-in or permissions fail, report the error code and do not edit `server/` or sign-in code to bypass the problem. Keep developing with made-up data.
