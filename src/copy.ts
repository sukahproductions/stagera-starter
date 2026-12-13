
// Every word the pages show lives here, so it can be changed in one place.
export const copy = {
  appTitle: "Shop app",
  fakeBanner: "Made-up data. Nothing here is your shop, and nothing is sent to Stagera.",
  topBar: {
    today: "Today",
    gearOut: "Gear out",
    signOut: "Sign out",
    loadingName: "Loading",
  },
  signIn: {
    title: "Connect Stagera",
    body: "Sign in with your Stagera admin login. Your sign-in stays on this computer.",
    button: "Connect Stagera",
    errors: {
      state_mismatch: "That sign-in link was old or did not match. Please connect again.",
      access_denied: "Sign-in was cancelled.",
      authorization_failed: "Stagera did not finish the sign-in. Please connect again.",
      token_exchange_failed: "Stagera did not accept the sign-in. Please connect again.",
      client_registration_failed: "This app could not register with Stagera. Check your connection and try again.",
    },
    unknownError: "Sign-in did not finish. Please connect again.",
  },
  states: {
    errorTitle: "Something went wrong",
    retry: "Try again",
    reconnect: "Reconnect",
  },
  errors: {
    signed_out: "You are signed out of Stagera.",
    not_found: "We could not find that in Stagera.",
    forbidden: "Your Stagera login cannot see this.",
    insufficient_scope: "Your role cannot see this.",
    mcp_permission_required: "This connection was not given permission for that. An admin can change it in Stagera.",
    mcp_action_permission_required: "This connection was not given permission to make that change. An admin can turn it on in Stagera.",
    rate_limited: "Too many requests. Wait a moment and try again.",
    upstream_unavailable: "Stagera could not be reached. Try again in a moment.",
    prepare_expired: "That summary expired. Please review the change again.",
    not_prepared: "That change was already used or was never reviewed. Please review it again.",
    network: "This app could not reach its local server. Is npm run dev still running?",
    stagera_unavailable: "Stagera did not answer, try again.",
    reconnect_suggested: "Stagera has not answered for a while. Try again, or reconnect.",
    outcome_unknown: "This may have gone through. Check Stagera before trying again.",
    action_not_enabled: "This change is not turned on for this app. The owner decides which changes it can make.",
    result_too_large: "Too much to show at once. Try fewer days or a narrower filter.",
    upstream_too_large: "Too much to show at once. Try fewer days or a narrower filter.",
    local_key_required: "Open the link printed in your terminal.",
  },
  unknownError: "Stagera returned an error.",
  today: {
    title: "Today",
    loading: "Loading today's jobs",
    empty: "No crew calls today or tomorrow.",
    emptyDay: "No crew calls.",
    todayHeading: "Today",
    tomorrowHeading: "Tomorrow",
    firstCall: "First call",
    noCall: "Call time not set",
    openSpots: (n: number) => (n === 1 ? "1 spot open" : `${n} spots open`),
    nobodyYet: "Nobody booked yet",
  },
  job: {
    loading: "Loading job",
    schedule: "Schedule",
    crew: "Crew",
    gear: "Gear",
    loadIn: "Load in",
    show: "Show",
    loadOut: "Load out",
    noSchedule: "No times set yet.",
    noCrew: "No crew spots on this job yet.",
    noGear: "No gear on this job yet.",
    assign: "Assign",
    pickCrew: "Crew member",
    pickPlaceholder: "Choose a crew member",
    review: "Review",
    cancel: "Cancel",
    loadingCrew: "Loading crew",
    preparing: "Checking with Stagera",
    assigned: "Done. Stagera has the change.",
    open: (n: number) => (n === 1 ? "1 open" : `${n} open`),
    qty: (n: number | null | undefined) => (n == null ? "" : `x${n}`),
    back: "Back to today",
  },
  gear: {
    title: "Gear out",
    loading: "Loading gear that is out",
    empty: "Nothing is checked out right now.",
    due: "Due back",
    overdue: "Overdue",
    noDate: "No return date",
  },
  confirm: {
    title: "Check this before it happens",
    sendsOutside: "This sends something to people outside your team.",
    needsApproval: "An owner or admin approves this in Stagera before it takes effect.",
    yes: "Yes, do it",
    no: "Cancel",
    close: "Close",
    whatChanges: "What changes",
    on: "On",
    none: "none",
    working: "Working",
    expires: "This summary is good for five minutes.",
  },
} as const;

/** The words for an error code, if there are any. */
export function errorCopy(code: string): string | undefined {
  return (copy.errors as Record<string, string>)[code];
}

/** The words for a sign-in problem passed back to the page, if there are any. */
export function signInErrorCopy(code: string): string | undefined {
  return (copy.signIn.errors as Record<string, string>)[code];
}
