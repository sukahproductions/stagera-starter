// PKCE (RFC 7636) with S256 only, and the OAuth state value.
import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes as base64url: 43 characters, inside the 43 to 128 range. */
export function createVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function challengeFor(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function createState(): string {
  return randomBytes(32).toString("base64url");
}
