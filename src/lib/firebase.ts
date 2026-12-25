import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-9391acf8-da2e-4e84-a96b-f52a5c8a5ded';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

export const DRIVE_OWNER_EMAIL = 'eozsarikamis@gmail.com';
export const AUTHORIZED_EMAILS = [
  'eozsarikamis@gmail.com',
  'adkaridesyuvasi@gmail.com',
] as const;

export const UNAUTHORIZED_ACCESS_MESSAGE =
  'Bu uygulamaya erişim yetkiniz bulunmamaktadır.';

export function isEmailAuthorized(email?: string | null): boolean {
  if (!email) return false;
  return (AUTHORIZED_EMAILS as readonly string[]).includes(email.trim().toLowerCase());
}

export function isDriveAuthorizedEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === DRIVE_OWNER_EMAIL;
}

export class UnauthorizedAccountError extends Error {
  constructor(message = UNAUTHORIZED_ACCESS_MESSAGE) {
    super(message);
    this.name = 'UnauthorizedAccountError';
  }
}

export const WORKSPACE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

export const googleProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}

// In-memory OAuth access token cache (never persisted to localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function setCachedDriveAccessToken(token: string | null) {
  cachedDriveAccessToken = token;
  for (const listener of tokenListeners) {
    listener(token);
  }
}

export function subscribeDriveAccessToken(
  listener: (token: string | null) => void
): () => void {
  tokenListeners.add(listener);
  listener(cachedDriveAccessToken);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  setCachedDriveAccessToken(null);
}

// Clear cached Drive access token automatically on sign-out or for non-Drive accounts
onAuthStateChanged(auth, (user) => {
  if (!user || !isDriveAuthorizedEmail(user.email)) {
    setCachedDriveAccessToken(null);
  }
});

// Standard Google login for the app (checks email whitelist; caches Drive token immediately for DRIVE_OWNER_EMAIL)
export async function signInWithGoogleApp(): Promise<{
  user: User;
  driveAccessToken: string | null;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(auth, provider);
  if (!isEmailAuthorized(result.user.email)) {
    await signOutHatchery();
    throw new UnauthorizedAccountError(UNAUTHORIZED_ACCESS_MESSAGE);
  }

  let driveAccessToken: string | null = null;
  if (isDriveAuthorizedEmail(result.user.email)) {
    const credential = GoogleAuthProvider.credentialFromResult(result);
    driveAccessToken = credential?.accessToken ?? null;
    if (driveAccessToken) {
      setCachedDriveAccessToken(driveAccessToken);
    }
  } else {
    setCachedDriveAccessToken(null);
  }

  return { user: result.user, driveAccessToken };
}

// Google Drive OAuth connection — strictly restricted to DRIVE_OWNER_EMAIL (eozsarikamis@gmail.com)
export async function connectGoogleDriveAccount(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  if (auth.currentUser && !isDriveAuthorizedEmail(auth.currentUser.email)) {
    setCachedDriveAccessToken(null);
    throw new Error(
      `Google Drive yedekleme özelliği yalnızca ${DRIVE_OWNER_EMAIL} hesabı için aktiftir.`
    );
  }

  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    login_hint: DRIVE_OWNER_EMAIL,
  });

  const result = await signInWithPopup(auth, provider);

  if (!isEmailAuthorized(result.user.email)) {
    await signOutHatchery();
    throw new UnauthorizedAccountError(UNAUTHORIZED_ACCESS_MESSAGE);
  }

  if (!isDriveAuthorizedEmail(result.user.email)) {
    setCachedDriveAccessToken(null);
    throw new Error(
      `Google Drive yedekleme özelliği yalnızca ${DRIVE_OWNER_EMAIL} hesabı için aktiftir.`
    );
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken ?? null;
  if (accessToken) {
    setCachedDriveAccessToken(accessToken);
  }
  return { user: result.user, accessToken };
}

export async function reauthenticateCurrentGoogleUser(): Promise<User> {
  const currentUser = auth.currentUser;
  if (!currentUser || !isEmailAuthorized(currentUser.email)) {
    throw new UnauthorizedAccountError(UNAUTHORIZED_ACCESS_MESSAGE);
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
    ...(currentUser.email ? { login_hint: currentUser.email } : {}),
  });

  const result = await reauthenticateWithPopup(currentUser, provider);
  if (
    result.user.uid !== currentUser.uid ||
    !result.user.emailVerified ||
    !isEmailAuthorized(result.user.email)
  ) {
    throw new UnauthorizedAccountError(
      'Kimlik doğrulaması yalnızca oturum açtığınız yetkili Google hesabı ile yapılabilir.'
    );
  }

  return result.user;
}

export async function signOutHatchery(): Promise<void> {
  setCachedDriveAccessToken(null);
  await signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
