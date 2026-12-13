import type { IncomingMessage, ServerResponse } from "node:http";
import type { SignInResult } from "./auth";

export interface SessionManager {
  startSignIn(req: IncomingMessage, res: ServerResponse): Promise<string>;
  completeSignIn(req: IncomingMessage, res: ServerResponse, query: URLSearchParams): Promise<SignInResult>;
  signedIn(req: IncomingMessage): boolean;
  expiresAt(req: IncomingMessage): number | null;
  reconnectSuggested(req: IncomingMessage): boolean;
  signOut(req: IncomingMessage, res: ServerResponse): void;
  forceRefresh(req: IncomingMessage, res: ServerResponse): Promise<void>;
  accessToken(req: IncomingMessage, res: ServerResponse): Promise<string | null>;
}

export interface ModeHandler {
  readonly isHosted: boolean;
  readonly auth: SessionManager;
  handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void>;
}
