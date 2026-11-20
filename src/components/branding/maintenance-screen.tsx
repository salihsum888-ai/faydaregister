'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  Clock,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  BrandingConfig,
  getLogoInnerShapeClass,
  getLogoShapeClass,
  resolveSafeLogoUrl,
} from '@/lib/branding';
import { cn } from '@/lib/utils';

interface MaintenanceScreenProps {
  branding: BrandingConfig;
  signedInEmail?: string | null;
  onSignOut?: () => Promise<void> | void;
  onRefresh?: () => void;
  isPreviewMode?: boolean;
  onClosePreview?: () => void;
}

function getCountdownParts(targetMs: number, nowMs: number) {
  const diff = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { diff, days, hours, minutes, seconds };
}

export function MaintenanceScreen({
  branding,
  signedInEmail,
  onSignOut,
  onRefresh,
  isPreviewMode = false,
  onClosePreview,
}: MaintenanceScreenProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isSigningOut, setIsSigningOut] = useState(false);

  const endMs = useMemo(() => {
    if (!branding.maintenanceEndTime) return null;
    const parsed = Date.parse(branding.maintenanceEndTime);
    return Number.isNaN(parsed) ? null : parsed;
  }, [branding.maintenanceEndTime]);

  useEffect(() => {
    if (!endMs) return;
    const iv = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [endMs]);

  const countdown = useMemo(() => {
    if (!endMs) return null;
    return getCountdownParts(endMs, nowMs);
  }, [endMs, nowMs]);

  const formattedRestoreTime = useMemo(() => {
    if (!endMs) return null;
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(endMs));
    } catch {
      return null;
    }
  }, [endMs]);

  const logoUrl = resolveSafeLogoUrl(branding.logoUrl);

  const handleSignOutClick = async () => {
    if (!onSignOut) return;
    setIsSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center px-4 py-10 relative">
      {isPreviewMode && onClosePreview && (
        <div className="fixed top-4 inset-x-4 z-50 max-w-xl mx-auto">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-slate-950/95 text-white px-4 py-2.5 shadow-2xl backdrop-blur-xl">
            <span className="text-xs font-bold">
              Admin Lock Screen Preview — Non-admin officers see this full-screen lock
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onClosePreview}
              className="h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0"
            >
              <X className="h-3.5 w-3.5 mr-1" />
              Exit Preview
            </Button>
          </div>
        </div>
      )}

      <div className="w-full max-w-xl rounded-3xl border border-border bg-card/95 backdrop-blur-2xl shadow-2xl p-7 sm:p-10 text-center space-y-6">
        {/* Crest & Status */}
        <div className="flex flex-col items-center gap-4">
          <div
            className={cn(
              'relative h-16 w-16 overflow-hidden border border-border bg-muted/50 p-2 shadow-md',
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
                sizes="64px"
                className="object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-1 text-xs font-bold text-rose-600 dark:text-rose-400">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>{branding.maintenanceTitle || 'Scheduled System Maintenance'}</span>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              {branding.bureauName}
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
              {branding.maintenanceMessage}
            </p>
          </div>
        </div>

        {/* Live Scheduled Restoration Countdown */}
        {countdown && endMs && (
          <div className="rounded-2xl border border-border bg-muted/40 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <Clock className="h-3.5 w-3.5 text-primary" />
              <span>
                {countdown.diff > 0
                  ? 'Estimated Time Until Restoration'
                  : 'Scheduled Window Reached'}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2 sm:gap-3 max-w-sm mx-auto">
              {[
                { label: 'Days', value: countdown.days },
                { label: 'Hours', value: countdown.hours },
                { label: 'Min', value: countdown.minutes },
                { label: 'Sec', value: countdown.seconds },
              ].map((unit) => (
                <div
                  key={unit.label}
                  className="rounded-xl border border-border bg-background py-2.5 px-2 shadow-sm"
                >
                  <div className="text-xl sm:text-2xl font-mono font-extrabold text-foreground tabular-nums leading-none">
                    {String(unit.value).padStart(2, '0')}
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mt-1">
                    {unit.label}
                  </div>
                </div>
              ))}
            </div>

            {formattedRestoreTime && (
              <p className="text-xs text-muted-foreground">
                Expected reopening:{' '}
                <span className="font-semibold text-foreground">
                  {formattedRestoreTime}
                </span>
                {branding.maintenanceAutoDisable && (
                  <span className="ml-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                    (Auto-unlock enabled)
                  </span>
                )}
              </p>
            )}
          </div>
        )}

        {/* Signed-in non-admin officer context */}
        {signedInEmail && !isPreviewMode && (
          <div className="rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground flex flex-wrap items-center justify-center gap-2">
            <span>
              Signed in as{' '}
              <strong className="text-foreground font-semibold">
                {signedInEmail}
              </strong>{' '}
              (Officer access paused)
            </span>
          </div>
        )}

        {/* Primary Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {branding.maintenanceAllowStatusCheck && !isPreviewMode && (
            <Link
              href="/status-check"
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-bold transition-colors whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5 text-primary" />
              Check 29-Digit RID Status
            </Link>
          )}

          {signedInEmail && onSignOut && !isPreviewMode ? (
            <Button
              type="button"
              onClick={handleSignOutClick}
              disabled={isSigningOut}
              className="h-11 px-5 rounded-xl bg-primary text-primary-foreground text-xs font-bold whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5 mr-1.5" />
              {isSigningOut ? 'Signing Out...' : 'Sign Out & Switch to Admin'}
            </Button>
          ) : (
            <Link
              href={isPreviewMode ? '#' : '/login'}
              onClick={isPreviewMode ? (e) => e.preventDefault() : undefined}
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl bg-primary text-primary-foreground text-xs font-bold tracking-wide hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Administrator Sign In
            </Link>
          )}

          {onRefresh && !isPreviewMode && (
            <Button
              type="button"
              variant="outline"
              onClick={onRefresh}
              className="h-11 px-4 rounded-xl text-xs font-bold whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
              Check Status
            </Button>
          )}
        </div>

        {/* Contact Details */}
        {(branding.contactEmail || branding.contactPhone || branding.officeAddress) && (
          <div className="pt-5 border-t border-border flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-muted-foreground">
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
            {branding.officeAddress && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                {branding.officeAddress}
              </span>
            )}
          </div>
        )}

        <p className="text-[11px] font-mono text-muted-foreground/70">
          {branding.systemProtocol}
        </p>
      </div>
    </div>
  );
}
