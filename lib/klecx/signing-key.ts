/**
 * Checks `BACKOFFICE_SIGNING_KEY` without ever repeating it: the private
 * Ed25519 JWK printed by Klecx's `scripts/generate-signing-key.mjs`
 * (`{"kty":"OKP","crv":"Ed25519","x":…,"d":…,"kid":…}`). Returns what's wrong,
 * or null when it can sign.
 */
export function signingKeyProblem(
  value: string,
  keyId: string | undefined
): string | null {
  let jwk: unknown;
  try {
    jwk = JSON.parse(value);
  } catch {
    return "must be a JSON Web Key (the private JWK printed by Klecx's scripts/generate-signing-key.mjs)";
  }
  if (!jwk || typeof jwk !== "object" || Array.isArray(jwk))
    return "must be one JSON Web Key object";
  const k = jwk as Record<string, unknown>;
  if (k.kty !== "OKP" || k.crv !== "Ed25519")
    return "must be an Ed25519 key (kty OKP, crv Ed25519)";
  if (typeof k.x !== "string" || typeof k.d !== "string" || !k.d) {
    return 'must be the private key (with its "d" member), not the public one';
  }
  if (k.kid !== undefined && keyId !== undefined && k.kid !== keyId) {
    return "has a different kid from BACKOFFICE_KEY_ID (they must come from the same key pair)";
  }
  return null;
}
