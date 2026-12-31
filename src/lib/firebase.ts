/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'pt-BR';

export const googleAuthProvider = new GoogleAuthProvider();

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

export async function refreshCurrentFirebaseUser(): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await auth.currentUser.reload();
  } catch {
    // Ignore transient reload errors (e.g. offline)
  }
}

export async function reauthenticateWithGoogle() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  return reauthenticateWithPopup(user, googleAuthProvider);
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
  displayName?: string
) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  if (displayName?.trim()) {
    try {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 30) });
    } catch {
      // Non-blocking display name sync on Firebase profile
    }
  }
  return cred;
}

export function signInWithEmailPassword(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
}

export async function linkPasswordToCurrentUser(email: string, password: string) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const credential = EmailAuthProvider.credential(email.trim().toLowerCase(), password);
  return linkWithCredential(user, credential);
}

export async function updateCurrentUserPassword(password: string) {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  return updatePassword(user, password);
}

export function requestPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export function hasFirebasePasswordProvider(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'password');
}

export function hasFirebaseGoogleProvider(): boolean {
  const user = auth.currentUser;
  if (!user) return false;
  return user.providerData.some((p) => p.providerId === 'google.com');
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers, credentials: 'include' });
}
