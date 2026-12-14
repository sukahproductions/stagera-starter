// Shown when this app is not signed in to Stagera. The link is a full page
// visit: the local server sends the browser to Stagera's sign-in and consent
// page, and Stagera sends it back to http://127.0.0.1:<port>/oauth/callback.
import { copy, signInErrorCopy } from "../copy";

export function SignIn({ error, hosted }: { error: string | null; hosted: boolean }) {
  return (
    <main className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="text-lg font-semibold text-neutral-900">{hosted ? copy.signIn.hostedTitle : copy.signIn.title}</h1>
      <p className="mt-2 text-sm text-neutral-600">{hosted ? copy.signIn.hostedBody : copy.signIn.body}</p>
      {error && (
        <p role="alert" className="mt-3 border-l-2 border-red-600 bg-red-50 px-3 py-2 text-sm text-red-800">
          {signInErrorCopy(error) ?? copy.signIn.unknownError}
        </p>
      )}
      <a href="/oauth/start" className="mt-4 inline-block bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white">
        {hosted ? copy.signIn.hostedTitle : copy.signIn.button}
      </a>
    </main>
  );
}
