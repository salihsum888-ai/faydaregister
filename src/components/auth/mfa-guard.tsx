'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { doc } from 'firebase/firestore';
import { useUser, useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import { UserProfile } from '@/lib/types';
import { VerificationAnimation } from '@/components/auth/verification-animation';
import { SuspendedAccountScreen } from '@/components/auth/suspended-screen';
import { useTranslation } from '@/i18n/language-provider';
import { isOfficerCurrentlySuspended } from '@/lib/presence';

/**
 * MFA, Suspension & Role Guard Component
 * Enforces mandatory UID-bound OTP verification, live account suspension lockout,
 * and restricts /admin/* routes strictly to administrators.
 */
export function MfaGuard({ children }: { children: React.ReactNode }) {
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation();
  const [isVerified, setIsVerified] = useState<boolean | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile, isLoading: isProfileLoading } = useDoc<UserProfile>(userProfileRef);

  const isAdminRoute = pathname.startsWith('/admin');
  const isPublicPage = pathname === '/login' || pathname === '/';

  // Tick every 30s only when user has a timed suspension so auto-reactivation lifts live
  const hasTimedSuspension = Boolean(profile?.isSuspended && profile?.suspendedUntil);
  useEffect(() => {
    if (!hasTimedSuspension) return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [hasTimedSuspension, profile?.suspendedUntil]);

  const isSuspendedNow = Boolean(
    user && profile && profile.role !== 'admin' && isOfficerCurrentlySuspended(profile, nowMs)
  );

  useEffect(() => {
    if (isUserLoading) return;

    if (!user) {
      sessionStorage.removeItem('fayda_mfa_verified');
      sessionStorage.removeItem('fayda_mfa_verified_uid');
      setIsVerified(false);
      if (!isPublicPage) {
        router.replace('/login');
      }
      return;
    }

    // If user's Firestore profile was revoked/deleted, redirect to /login for clean sign-out
    if (!isProfileLoading && !profile && !isPublicPage) {
      sessionStorage.removeItem('fayda_mfa_verified');
      sessionStorage.removeItem('fayda_mfa_verified_uid');
      router.replace('/login');
      setIsVerified(false);
      return;
    }

    // Authenticated user check: bind MFA verification to the active user's UID
    const mfaDisabledByAdmin = !isProfileLoading && profile?.twoFactorEnabled === false;
    if (mfaDisabledByAdmin) {
      sessionStorage.setItem('fayda_mfa_verified', 'true');
      sessionStorage.setItem('fayda_mfa_verified_uid', user.uid);
    }

    const mfaFlag = sessionStorage.getItem('fayda_mfa_verified') === 'true';
    const mfaUid = sessionStorage.getItem('fayda_mfa_verified_uid');
    const mfaSatisfied = mfaDisabledByAdmin || (mfaFlag && mfaUid === user.uid);

    if (!mfaSatisfied && !isPublicPage && !isSuspendedNow) {
      if (!isProfileLoading) {
        setIsVerified(false);
        router.replace('/login');
      }
      return;
    }

    // Role-based access control for /admin/* routes
    if (isAdminRoute && !isProfileLoading) {
      if (!profile || profile.role !== 'admin') {
        router.replace('/dashboard');
        setIsVerified(false);
        return;
      }
    }

    setIsVerified(true);
  }, [
    user,
    isUserLoading,
    isProfileLoading,
    profile,
    pathname,
    isPublicPage,
    isAdminRoute,
    isSuspendedNow,
    router,
  ]);

  // Real-time Account Suspension Gate (applies immediately across all protected routes)
  if (!isPublicPage && isSuspendedNow && profile) {
    return <SuspendedAccountScreen profile={profile} />;
  }

  const isChecking =
    isUserLoading ||
    !user ||
    (user && isVerified === null) ||
    (user && !isPublicPage && (isProfileLoading || !profile)) ||
    (user && isAdminRoute && (isProfileLoading || profile?.role !== 'admin'));

  if (isChecking && !isPublicPage) {
    return (
      <div className="flex h-screen items-center justify-center bg-background px-4">
        <div className="w-full max-w-sm rounded-[32px] border border-border bg-card shadow-xl">
          <VerificationAnimation
            variant="session"
            userName={profile?.fullName}
            userRole={
              profile?.role === 'admin'
                ? t.common.adminRole
                : profile?.role
                ? t.common.officerRole
                : undefined
            }
            durationMs={600}
            compact
          />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
