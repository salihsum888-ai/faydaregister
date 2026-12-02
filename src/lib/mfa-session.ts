'use client';

const MFA_VERIFIED_KEY = 'fayda_mfa_verified';
const MFA_VERIFIED_UID_KEY = 'fayda_mfa_verified_uid';

/**
 * Checks whether MFA has been verified for the given Firebase user UID.
 * Uses localStorage so closing a browser tab and opening a new tab preserves
 * the verified session alongside Firebase Auth persistence, while remaining
 * strictly bound to the user's UID and cleared on sign-out.
 */
export function isMfaSessionVerified(uid: string | null | undefined): boolean {
  if (typeof window === 'undefined' || !uid) return false;
  try {
    const flag = window.localStorage.getItem(MFA_VERIFIED_KEY) === 'true';
    const storedUid = window.localStorage.getItem(MFA_VERIFIED_UID_KEY);
    if (flag && storedUid === uid) return true;

    // Migrate legacy sessionStorage entries if present
    const legacyFlag = window.sessionStorage.getItem(MFA_VERIFIED_KEY) === 'true';
    const legacyUid = window.sessionStorage.getItem(MFA_VERIFIED_UID_KEY);
    if (legacyFlag && legacyUid === uid) {
      window.localStorage.setItem(MFA_VERIFIED_KEY, 'true');
      window.localStorage.setItem(MFA_VERIFIED_UID_KEY, uid);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function setMfaSessionVerified(uid: string | null | undefined): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(MFA_VERIFIED_KEY, 'true');
    window.localStorage.setItem(MFA_VERIFIED_UID_KEY, uid);
    window.sessionStorage.setItem(MFA_VERIFIED_KEY, 'true');
    window.sessionStorage.setItem(MFA_VERIFIED_UID_KEY, uid);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearMfaSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(MFA_VERIFIED_KEY);
    window.localStorage.removeItem(MFA_VERIFIED_UID_KEY);
    window.sessionStorage.removeItem(MFA_VERIFIED_KEY);
    window.sessionStorage.removeItem(MFA_VERIFIED_UID_KEY);
  } catch {
    // Ignore storage errors
  }
}
