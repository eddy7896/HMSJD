/**
 * Real Firebase ID token verification behind the TokenVerifier seam (ADR-0002, ADR-0023).
 * Firebase is used only to verify sign-in tokens: no Firestore, no Google provider. Checking revocation
 * makes the Admin SDK call the Admin API, so outside Google's own hosting the server needs Admin
 * credentials (application default credentials or GOOGLE_APPLICATION_CREDENTIALS). Those are a server
 * secret kept outside the repository (ADR-0012), never in code, env examples or logs.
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
  const rawEmulatorHost = env.FIREBASE_AUTH_EMULATOR_HOST;
  const emulatorHost = rawEmulatorHost?.trim() || undefined;
  if (production && !projectId) {
    throw new Error('FIREBASE_PROJECT_ID is required in production.');
  }
  // Judge the raw value: a whitespace-only host is still a set variable.
  if (production && rawEmulatorHost) {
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
export function createFirebaseVerifier(
  deps: {
    auth?: FirebaseAuthLike;
    projectId?: string;
    loadAuth?: (projectId: string) => Promise<FirebaseAuthLike>;
  } = {},
): TokenVerifier {
  let authPromise: Promise<FirebaseAuthLike> | undefined;
  return async (token) => {
    let auth = deps.auth;
    if (!auth) {
      if (!deps.projectId) throw new Error('Firebase project id missing.');
      const load = deps.loadAuth ?? loadAuth;
      authPromise ??= load(deps.projectId);
      const pending = authPromise;
      try {
        auth = await pending;
      } catch (error) {
        if (authPromise === pending) authPromise = undefined; // fail closed now, retry on the next request
        throw error;
      }
    }
    const decoded = await auth.verifyIdToken(token, true);
    return decoded.phone_number ? { uid: decoded.uid, phoneNumber: decoded.phone_number } : { uid: decoded.uid };
  };
}
