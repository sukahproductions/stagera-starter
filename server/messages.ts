
// Messages the local server returns with an error code. The pages show their
// own wording for each code (src/copy.ts); these are for whoever reads the
// raw reply, such as the shop's developer or Claude.
export const messages = {
  wrong_host: "This app only answers on 127.0.0.1 or localhost.",
  local_key_required: "Open the link printed in your terminal first. It signs this browser in to the app on this computer.",
  missing_starter_header: "Calls to /api need the X-Starter: 1 header. Use the helpers in src/lib.",
  foreign_origin: "Calls from other sites are refused.",
  signed_out: "Not signed in to Stagera. Open the app and connect again.",
  session_changed: "Your sign-in changed. Reload the app before continuing.",
  invalid_preview: "Stagera did not return a complete preview. No change was submitted.",
  upstream_not_json: "Stagera did not return a valid response.",
  stagera_unavailable: "Stagera did not answer, try again.",
  reconnect_suggested: "Stagera has not answered for a while. Try again, or reconnect.",
  read_only_proxy:
    "Only reads go through /api/stagera. To change something, use /api/actions/prepare, show the summary, then /api/actions/execute.",
  invalid_path: "That path is not a Stagera API read.",
  not_a_read: "Actions are not reads. Use /api/actions/prepare, then /api/actions/execute.",
  invalid_query: "That query string is not allowed.",
  unknown_action: "That action is not in Stagera's action list (spec/actions.json).",
  action_not_enabled:
    "This action is not turned on for this app. Ask the owner first; if they say yes, add its name to stagera.actions.json.",
  invalid_body: "The request body must be JSON in the documented shape.",
  not_prepared: "Nothing was prepared with that id, or it was already used. Prepare it again and show the summary.",
  prepare_expired: "The summary expired (five minutes). Prepare it again and show the new summary.",
  outcome_unknown: "This may have gone through. Check Stagera before trying again.",
  upstream_unavailable: "Stagera could not be reached. Try again in a moment.",
  upstream_too_large: "Stagera's reply was too large to pass on. Ask for less, for example a shorter date range.",
  not_found: "Not found.",
  forbidden: "Forbidden.",
} as const;

export type MessageCode = keyof typeof messages;

/** Words on the few plain pages the server writes itself. */
export const pageText = {
  title: "Shop app",
  openTerminalLink: "Open the link printed in your terminal.",
  wrongLink: "That link is old or wrong. Open the link printed in your terminal.",
  continue: "Continue",
} as const;
