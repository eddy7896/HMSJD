/**
 * Real Firebase ID token verification behind the TokenVerifier seam (ADR-0002, ADR-0023).
 * Firebase is used only to verify sign-in tokens: no Firestore, no Google provider, no service-account
 * key. The Admin SDK uses the project id (and application default credentials where the host has them).
 */
import type { TokenVerifier } from './verifyToken.ts';

export interface FirebaseAuthLike {
  verifyIdToken(token: string, checkRevoked?: boolean): Promise<{ uid: string; phone_number?: string }>;
}

export type FirebaseConfig =
  | { enabled: false }
  | { enabled: true; projectId: string; emulatorHost: string | undefined };

/**
 * Reads the Firebase settings from the environment. Production requires FIREBASE_PROJECT_ID (throws
 * otherwise) and never talks to the emulator. Outside production, no project id means the real verifier
 * stays off (test tokens only).
 */
export function resolveFirebaseConfig(env: Record<string, string | undefined>): FirebaseConfig {
  const production = env.NODE_ENV === 'production';
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const emulatorHost = env.FIREBASE_AUTH_EMULATOR_HOST?.trim() || undefined;
  if (production && !projectId) {
    throw new Error('FIREBASE_PROJECT_ID is required in production.');
  }
  if (production && emulatorHost) {
    throw new Error('FIREBASE_AUTH_EMULATOR_HOST must not be set in production.');
  }
  if (!projectId) return { enabled: false };
  return { enabled: true, projectId, emulatorHost };
}

/** Lazily loads the Admin SDK so tests and test-token runs need neither it nor the network. */
async function loadAuth(projectId: string): Promise<FirebaseAuthLike> {
  const { getApps, initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const app = getApps().find((candidate) => candidate.name === 'hmsjd') ?? initializeApp({ projectId }, 'hmsjd');
  return getAuth(app);
}

/**
 * Builds the verifier. Revocation is always checked. Errors propagate: verifyBearerHeader turns them into
 * a null identity, so the caller gets 401.
 */
export function createFirebaseVerifier(deps: { auth?: FirebaseAuthLike; projectId?: string } = {}): TokenVerifier {
  let authPromise: Promise<FirebaseAuthLike> | undefined;
  return async (token) => {
    let auth = deps.auth;
    if (!auth) {
      if (!deps.projectId) throw new Error('Firebase project id missing.');
      authPromise ??= loadAuth(deps.projectId);
      auth = await authPromise;
    }
    const decoded = await auth.verifyIdToken(token, true);
    return decoded.phone_number ? { uid: decoded.uid, phoneNumber: decoded.phone_number } : { uid: decoded.uid };
  };
}
