'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';
import { Clock, Loader2, PowerOff, Settings, ShieldAlert } from 'lucide-react';
import { useAuth, useDoc, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { setDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { UserProfile } from '@/lib/types';
import { useBranding } from './branding-provider';
import {
  isEmailWhitelistedForMaintenance,
  isMaintenanceActiveNow,
} from '@/lib/branding';
import { MaintenanceScreen } from './maintenance-screen';
import { logAuditAction } from '@/lib/audit';
import { useToast } from '@/hooks/use-toast';

export function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const auth = useAuth();
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const { branding, publishedBranding } = useBranding();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isEndingMaintenance, setIsEndingMaintenance] = useState(false);

  // Use publishedBranding for actual enforcement so unsaved studio drafts never accidentally lock out users
  const effectiveConfig = publishedBranding;

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile, isLoading: isProfileLoading } = useDoc<UserProfile>(userProfileRef);

  // Tick every second when maintenance mode has a scheduled end time so auto-unlock & admin countdown stay live
  useEffect(() => {
    if (!effectiveConfig.maintenanceMode || !effectiveConfig.maintenanceEndTime) {
      return;
    }
    const iv = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [effectiveConfig.maintenanceMode, effectiveConfig.maintenanceEndTime]);

  const maintenanceActive = isMaintenanceActiveNow(effectiveConfig, nowMs);

  const isAdmin = profile?.role === 'admin';
  const isWhitelisted = isEmailWhitelistedForMaintenance(
    user?.email || profile?.email,
    effectiveConfig.maintenanceAllowedEmails
  );

  // Only /login (and optionally /status-check if admin allowed it) are exempt for non-admins
  const isExemptRoute =
    pathname === '/login' ||
    (effectiveConfig.maintenanceAllowStatusCheck && pathname === '/status-check');

  const handleQuickDisableMaintenance = async () => {
    if (!db || !user || !isAdmin) return;
    setIsEndingMaintenance(true);
    try {
      await setDocumentNonBlocking(
        doc(db, 'system_settings', 'branding'),
        {
          maintenanceMode: false,
          maintenanceEndTime: '',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      const actorName =
        profile?.fullName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Administrator';
      logAuditAction(
        db,
        user,
        actorName,
        'BRANDING_UPDATE',
        'branding',
        'Disabled Maintenance Mode immediately via Quick Admin Bar.'
      );
      toast({
        variant: 'success',
        title: 'Maintenance Mode Ended',
        description: 'Portal is now open for all officers and visitors.',
      });
    } finally {
      setIsEndingMaintenance(false);
    }
  };

  const handleLockedSignOut = async () => {
    if (db && user?.uid) {
      await updateDoc(doc(db, 'users', user.uid), {
        isOnline: false,
        lastSeenAt: new Date().toISOString(),
      }).catch(() => {});
    }
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('fayda_mfa_verified');
      sessionStorage.removeItem('fayda_mfa_verified_uid');
    }
    await signOut(auth);
    router.replace('/login');
  };

  if (!maintenanceActive) {
    return <>{children}</>;
  }

  // Always allow /login (or allowed /status-check) without blocking
  if (isExemptRoute) {
    return <>{children}</>;
  }

  // Prevent flashing protected content while auth or profile role is resolving
  if (isUserLoading || (user && isProfileLoading)) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center gap-3 px-4">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-xs font-semibold text-muted-foreground">
          Verifying portal access...
        </p>
      </div>
    );
  }

  // Authorized Admin or Whitelisted Bypass Officer: render full app + top reminder strip
  if (isAdmin || isWhitelisted) {
    const endMs = effectiveConfig.maintenanceEndTime
      ? Date.parse(effectiveConfig.maintenanceEndTime)
      : NaN;
    const remainingMin =
      !Number.isNaN(endMs) && endMs > nowMs
        ? Math.ceil((endMs - nowMs) / 60000)
        : null;

    return (
      <>
        <div className="w-full z-[60] relative bg-amber-500/15 border-b border-amber-500/35 text-amber-950 dark:text-amber-200 print:hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-xs font-bold leading-snug">
                Maintenance Mode Active
                {isWhitelisted && !isAdmin ? ' (Whitelisted Bypass Access)' : ''}
                {' — '}non-admin personnel are locked out.
              </span>
              {remainingMin !== null && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 text-[11px] font-mono font-bold tabular-nums shrink-0">
                  <Clock className="h-3 w-3" />
                  {remainingMin >= 60
                    ? `${Math.floor(remainingMin / 60)}h ${remainingMin % 60}m left`
                    : `${remainingMin}m left`}
                </span>
              )}
            </div>

            {isAdmin && (
              <div className="flex items-center gap-2 shrink-0">
                {pathname !== '/admin/settings' && (
                  <Link
                    href="/admin/settings"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-600/30 bg-background/80 hover:bg-background text-[11px] font-bold text-foreground transition-colors whitespace-nowrap"
                  >
                    <Settings className="h-3 w-3" />
                    Settings
                  </Link>
                )}
                <button
                  type="button"
                  onClick={handleQuickDisableMaintenance}
                  disabled={isEndingMaintenance}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  <PowerOff className="h-3 w-3" />
                  {isEndingMaintenance ? 'Ending...' : 'End Maintenance Now'}
                </button>
              </div>
            )}
          </div>
        </div>
        {children}
      </>
    );
  }

  // Locked-out visitor or non-admin officer: full-screen Maintenance Lock Screen (no Navbar / Mobile Dock)
  return (
    <MaintenanceScreen
      branding={branding}
      signedInEmail={user?.email || profile?.email}
      onSignOut={user ? handleLockedSignOut : undefined}
      onRefresh={() => {
        setNowMs(Date.now());
        router.refresh();
      }}
    />
  );
}
