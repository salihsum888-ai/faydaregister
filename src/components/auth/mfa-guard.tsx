'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { doc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { AlertCircle, LogOut, RefreshCcw } from 'lucide-react';
import { useUser, useFirestore, useDoc, useMemoFirebase, useAuth } from '@/firebase';
import { UserProfile } from '@/lib/types';
import { VerificationAnimation } from '@/components/auth/verification-animation';
import { SuspendedAccountScreen } from '@/components/auth/suspended-screen';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/i18n/language-provider';
import { isOfficerCurrentlySuspended } from '@/lib/presence';
import { clearMfaSession, isMfaSessionVerified, setMfaSessionVerified } from '@/lib/mfa-session';

/**
 * MFA, Suspension & Role Guard Component
 * Enforces mandatory UID-bound OTP verification, live account suspension lockout,
 * and restricts /admin/* routes strictly to administrators.
 */
export function MfaGuard({ children }: { children: React.ReactNode }) {
  const { user, isUserLoading } = useUser();
  const auth = useAuth();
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
  const { data: profile, isLoading: isProfileLoading, error: profileError } = useDoc<UserProfile>(userProfileRef);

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
      clearMfaSession();
      setIsVerified(false);
      if (!isPublicPage) {
        router.replace('/login');
      }
      return;
    }

    // If user's Firestore profile was confirmed deleted/revoked, redirect to /login for clean sign-out
    if (!isProfileLoading && !profile && !profileError && !isPublicPage) {
      clearMfaSession();
      router.replace('/login');
      setIsVerified(false);
      return;
    }

    // Authenticated user check: bind MFA verification to the active user's UID across tabs
    const mfaDisabledByAdmin = !isProfileLoading && profile?.twoFactorEnabled === false;
    const needsMfaSetup = Boolean(
      !isProfileLoading && profile && profile.twoFactorEnabled !== false && !profile.twoFactorSecret
    );

    if (needsMfaSetup) {
      clearMfaSession();
    } else if (mfaDisabledByAdmin) {
      setMfaSessionVerified(user.uid);
    }

    const mfaSatisfied = mfaDisabledByAdmin || (!needsMfaSetup && isMfaSessionVerified(user.uid));

    if (!mfaSatisfied && !isPublicPage && !isSuspendedNow) {
      if (!isProfileLoading && !profileError) {
        setIsVerified(false);
        router.replace('/login');
      }
      return;
    }

    // Role-based access control for /admin/* routes
    if (isAdminRoute && !isProfileLoading && !profileError) {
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
    profileError,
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

  // Graceful recovery screen when profile fetch fails (prevents infinite loading spinner offline)
  if (!isPublicPage && user && !isProfileLoading && !profile && profileError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-center shadow-xl space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-foreground">{t.sessionRecovery.title}</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t.sessionRecovery.desc}
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <Button onClick={() => window.location.reload()} className="w-full h-10 font-bold gap-2">
              <RefreshCcw className="h-4 w-4" />
              {t.sessionRecovery.retryBtn}
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                clearMfaSession();
                if (auth) await signOut(auth).catch(() => undefined);
                router.replace('/login');
              }}
              className="w-full h-10 font-semibold gap-2"
            >
              <LogOut className="h-4 w-4" />
              {t.sessionRecovery.signOutBtn}
            </Button>
          </div>
        </div>
      </div>
    );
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
