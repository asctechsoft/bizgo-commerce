/**
 * Firebase is used for ONE thing: letting a customer prove they own a Google account. The browser gets a Firebase ID
 * token and hands it to our API (`POST /v1/auth/firebase`), which verifies it on the server and issues BizGo's own
 * session. Nothing about roles, orders or prices lives in Firebase.
 *
 * The values below are public web identifiers (not secrets) but are still environment-specific, so they come from
 * `NEXT_PUBLIC_FIREBASE_*` and the Google button stays hidden when they are not set.
 */
const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const googleSignInAvailable = Boolean(
  config.apiKey && config.authDomain && config.projectId && config.appId,
);

/** What the UI should say about a failed popup. `silent` = the user simply closed it. */
export type GoogleFailure =
  | 'silent'
  | 'popupBlocked'
  | 'unauthorizedDomain'
  | 'notEnabled'
  | 'failed';

export function classifyGoogleError(e: unknown): GoogleFailure {
  const code =
    typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return 'silent';
    case 'auth/popup-blocked':
      return 'popupBlocked';
    case 'auth/unauthorized-domain':
      return 'unauthorizedDomain';
    case 'auth/operation-not-allowed':
      return 'notEnabled';
    default:
      return 'failed';
  }
}

async function firebaseAuth() {
  const [{ getApp, getApps, initializeApp }, { getAuth }] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
  ]);
  return getAuth(getApps().length ? getApp() : initializeApp(config));
}

/** Opens the Google account chooser and returns a fresh Firebase ID token. Throws a Firebase error on failure. */
export async function signInWithGoogle(): Promise<string> {
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  const auth = await firebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  return credential.user.getIdToken();
}

/** BizGo's own session is what matters after login; do not leave a second Firebase session in the browser. */
export async function forgetFirebaseSession(): Promise<void> {
  try {
    const { signOut } = await import('firebase/auth');
    await signOut(await firebaseAuth());
  } catch {
    // Best effort: failing to clear Firebase's local state must not break an already successful login.
  }
}
