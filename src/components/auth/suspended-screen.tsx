'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { signOut } from 'firebase/auth';
import { doc } from 'firebase/firestore';
import { Ban, Calendar, Clock, LogOut, Mail, Phone, ShieldAlert } from 'lucide-react';
import { useAuth, useFirestore, useUser } from '@/firebase';
import { updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { useBranding } from '@/components/branding/branding-provider';
import { getLogoInnerShapeClass, getLogoShapeClass, resolveSafeLogoUrl } from '@/lib/branding';
import { UserProfile } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface SuspendedAccountScreenProps {
  profile: UserProfile;
  onSignedOut?: () => void;
}

function formatDateTime(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

export function SuspendedAccountScreen({ profile, onSignedOut }: SuspendedAccountScreenProps) {
  const auth = useAuth();
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();
  const { branding } = useBranding();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const logoUrl = resolveSafeLogoUrl(branding.logoUrl);
  const formattedSuspendedAt = formatDateTime(profile.suspendedAt);
  const formattedUntil = formatDateTime(profile.suspendedUntil);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      if (db && user?.uid) {
        updateDocumentNonBlocking(doc(db, 'users', user.uid), {
          isOnline: false,
          lastSeenAt: new Date().toISOString(),
        });
      }
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('fayda_mfa_verified');
        sessionStorage.removeItem('fayda_mfa_verified_uid');
      }
      await signOut(auth);
      if (onSignedOut) {
        onSignedOut();
      } else {
        router.replace('/login');
      }
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-lg rounded-3xl border border-rose-500/25 bg-card/95 backdrop-blur-2xl shadow-2xl p-7 sm:p-10 text-center space-y-6">
        <div className="flex flex-col items-center gap-4">
          <div
            className={cn(
              'relative h-14 w-14 overflow-hidden border border-border bg-muted/50 p-2 shadow-sm',
              getLogoShapeClass(branding.logoShape)
            )}
          >
            <div
              className={cn(
                'relative h-full w-full overflow-hidden',
                getLogoInnerShapeClass(branding.logoShape)
              )}
            >
              <Image
                src={logoUrl}
                alt={branding.bureauName}
                fill
                sizes="56px"
                className="object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-bold text-rose-600 dark:text-rose-400">
            <Ban className="h-3.5 w-3.5 shrink-0" />
            Account Suspended
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
              Your Account Has Been Suspended
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {profile.fullName || 'Officer'}, your credentials ({profile.email}) are currently
              suspended by an administrator and portal access is restricted.
            </p>
          </div>
        </div>

        {/* Suspension Details & Reason */}
        <div className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] dark:bg-rose-950/20 p-4 sm:p-5 text-left space-y-3">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span>Reason for Suspension</span>
          </div>
          <p className="text-sm font-semibold text-foreground leading-relaxed break-words">
            {profile.suspendedReason?.trim() ||
              'Administrative hold pending compliance verification.'}
          </p>

          <div className="pt-3 mt-1 border-t border-border/70 space-y-2 text-xs text-muted-foreground">
            {formattedSuspendedAt && (
              <div className="flex items-center gap-2">
                <Calendar className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span>
                  Suspended on:{' '}
                  <strong className="text-foreground font-semibold">{formattedSuspendedAt}</strong>
                </span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-primary shrink-0" />
              {formattedUntil ? (
                <span>
                  Scheduled automatic reactivation:{' '}
                  <strong className="text-foreground font-semibold">{formattedUntil}</strong>
                </span>
              ) : (
                <span>
                  Duration:{' '}
                  <strong className="text-foreground font-semibold">
                    Indefinite (until reactivated by an administrator)
                  </strong>
                </span>
              )}
            </div>
          </div>
        </div>

        {(branding.contactEmail || branding.contactPhone) && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground">
              If you believe this was in error, contact bureau administration:
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-muted-foreground">
              {branding.contactEmail && (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-primary" />
                  {branding.contactEmail}
                </span>
              )}
              {branding.contactPhone && (
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <Phone className="h-3.5 w-3.5 text-primary" />
                  {branding.contactPhone}
                </span>
              )}
            </div>
          </div>
        )}

        <Button
          type="button"
          onClick={handleSignOut}
          disabled={isSigningOut}
          className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs"
        >
          <LogOut className="h-4 w-4 mr-2" />
          {isSigningOut ? 'Signing Out...' : 'Sign Out'}
        </Button>
      </div>
    </div>
  );
}
