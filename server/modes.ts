import type { IncomingMessage, ServerResponse } from "node:http";
import type { SignInResult } from "./auth";
import type { TokenSession } from "./token-session";

export interface SessionManager {
  startSignIn(req: IncomingMessage, res: ServerResponse): Promise<string>;
  completeSignIn(req: IncomingMessage, res: ServerResponse, query: URLSearchParams): Promise<SignInResult>;
  /** A stable identity for one login, including across token refreshes. */
  current(req: IncomingMessage): TokenSession | null;
  signOut(req: IncomingMessage, res: ServerResponse): void;
  close(): void;
}
