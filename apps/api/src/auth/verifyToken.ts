/**
 * Firebase ID token verification with strict production guard (ADR-0002).
 */

export interface VerifiedIdentity {
  uid: string;
  phoneNumber?: string;
}

export type TokenVerifier = (token: string) => Promise<VerifiedIdentity>;

export interface VerifyOptions {
  nodeEnv: string;
  allowTestTokens?: boolean;
  verifier?: TokenVerifier;
}

/**
 * Extracts and verifies a Bearer token. Test tokens are always rejected in production.
 * In non-production with allowTestTokens, accepts `test:<uid>` or `test:<uid>|<phoneE164>`.
 */
export async function verifyBearerHeader(
  authorizationHeader: string | undefined,
  options: VerifyOptions,
): Promise<VerifiedIdentity | null> {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    return null;
  }

  const token = authorizationHeader.slice('Bearer '.length).trim();
  if (!token) {
    return null;
  }

  if (token.startsWith('test:')) {
    if (options.nodeEnv === 'production' || !options.allowTestTokens) {
      return null;
    }
    const raw = token.slice('test:'.length).trim();
    if (!raw) {
      return null;
    }
    const [uidPart, phonePart] = raw.split('|');
    const uid = uidPart?.trim();
    const phoneNumber = phonePart?.trim();
    if (!uid) {
      return null;
    }
    return phoneNumber ? { uid, phoneNumber } : { uid };
  }

  if (!options.verifier) {
    return null;
  }

  try {
    return await options.verifier(token);
  } catch {
    return null;
  }
}
