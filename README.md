# Stagera starter app

A template for building your shop's own app on top of Stagera. Read data, show it the way your crew needs, and safely assign crew or check out gear using Stagera's actions.

## Local Mode (5-minute start)

Run it locally on your own computer. In local mode, you sign in as an admin and can run actions (like assigning crew). Your tokens stay on your computer.

1. Install Node.js 22.12 or newer.
2. Run `npm install`.
3. Run `npm run dev`.
4. Open the link printed in your terminal to connect Stagera.

## Hosted Mode (Deploying for your team)

Host the app for your whole crew. Hosted mode is **read-only** (actions are blocked). Staff and crew sign in with their own Stagera logins and see only what their role allows.

1. **Register your app in Stagera:**
   - Go to **Settings > Developer > Your apps** as an admin.
   - Click **Create app**.
   - Name it and set the Redirect URI (e.g., `https://your-app.com/oauth/callback` or `http://localhost:8080/oauth/callback` for dev).
   - Check the capability groups your pages need (Jobs, Crew, Inventory, etc.).
   - Copy the Client ID.

2. **Deploy to a Node.js host (Render, Railway, Fly, Vercel with a store):**
   - Provide the following environment variables:
     - `STAGERA_MODE=hosted`
     - `STAGERA_CLIENT_ID=your_client_id`
     - `STAGERA_REDIRECT_URI=your_redirect_uri`
     - `STAGERA_SESSION_SECRET=a_secure_random_string_at_least_32_bytes_long`
     - `PORT=8080` (or whatever your host requires)

   *(Note: The built-in session store is in-memory. If deploying to a serverless platform like Vercel, you will need to implement a persistent session store behind the `SessionManager` interface. The built-in memory store enforces a maximum of 10,000 active sessions, expires sessions idle for 12 hours, and forces a re-login every 7 days.)*

3. **Build and start:**
   - `npm run build`
   - `npm start`

## License

MIT License (Copyright (c) 2026 Stagera Inc.)

## Notes

- `npm install` may warn that esbuild has install scripts not covered by allow-scripts.
- Before your first commit, git needs your name and email: `git config user.name "Your Name"`.
- Revoke access via Stagera Settings > AI Connections > Connected apps.
- Ensure Operations and scheduling is checked when prompted to allow actions.
- a program running as you can still use the local server.
- The link works for the whole run and stays in your browser history.
- close the terminal when you are done.
- If `node --version` fails or shows an older version, install the LTS version from nodejs.org, then open a new terminal.
- Open a terminal in this folder first (on Windows, right-click the folder in File Explorer and choose Open in Terminal).
- Stop `npm run dev:fake` with Ctrl+C before you run `npm run dev`; both use port 8719, and the second one will not start.
- If you close the tab, open the link from the terminal again; the plain address http://127.0.0.1:8719 on its own only asks you for that link.
