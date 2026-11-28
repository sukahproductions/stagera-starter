// Loading, empty and error rows, the same on every page.
import { copy, errorCopy } from "../copy";
import { SIGNED_OUT_EVENT, starterFetch, type StageraError } from "../lib/api";

export function Loading({ label }: { label: string }) {
  return (
    <p role="status" className="px-4 py-6 text-sm text-neutral-500">
      {label}
    </p>
  );
}

export function Empty({ label }: { label: string }) {
  return <p className="px-4 py-6 text-sm text-neutral-500">{label}</p>;
}

export function messageFor(error: StageraError): string {
  return errorCopy(error.code) ?? (error.message && error.message !== error.code ? error.message : copy.unknownError);
}

/** Signs out (only when the person clicks Reconnect), so they can connect again. */
function reconnect(): void {
  void starterFetch("/api/signout", { method: "POST" }).finally(() => window.dispatchEvent(new Event(SIGNED_OUT_EVENT)));
}

export function ErrorState({ error, onRetry }: { error: StageraError; onRetry?: () => void }) {
  return (
    <div role="alert" className="mx-4 my-4 border-l-2 border-red-600 bg-red-50 px-3 py-2">
      <p className="text-sm font-medium text-red-900">{copy.states.errorTitle}</p>
      <p className="text-sm text-red-800">{messageFor(error)}</p>
      <div className="mt-2 flex gap-4">
        {onRetry && (
          <button type="button" onClick={onRetry} className="text-sm font-medium text-red-900 underline">
            {copy.states.retry}
          </button>
        )}
        {error.code === "reconnect_suggested" && (
          <button type="button" onClick={reconnect} className="text-sm font-medium text-red-900 underline">
            {copy.states.reconnect}
          </button>
        )}
      </div>
    </div>
  );
}

export function SectionTitle({ children }: { children: string }) {
  return (
    <h2 className="border-b border-neutral-200 px-4 pb-1 pt-5 text-xs font-medium uppercase tracking-wide text-neutral-500">
      {children}
    </h2>
  );
}
