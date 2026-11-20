'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Info, Megaphone, X } from 'lucide-react';
import { useBranding } from './branding-provider';
import { cn } from '@/lib/utils';

const TONE_STYLES = {
  info: {
    wrapper:
      'bg-primary text-primary-foreground border-b border-white/15',
    icon: Info,
  },
  success: {
    wrapper:
      'bg-emerald-700 text-white border-b border-emerald-500/30',
    icon: CheckCircle2,
  },
  warning: {
    wrapper:
      'bg-amber-500 text-slate-950 border-b border-amber-600/25',
    icon: AlertTriangle,
  },
  urgent: {
    wrapper:
      'bg-rose-600 text-white border-b border-rose-400/30',
    icon: Megaphone,
  },
} as const;

export function GlobalAnnouncementRibbon() {
  const pathname = usePathname();
  const { branding } = useBranding();
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const message = (branding.announcementText || '').trim();
  const storageKey = `fayda_ribbon_dismissed:${branding.announcementTone}:${message}`;

  useEffect(() => {
    if (!message || typeof window === 'undefined') return;
    try {
      const saved = sessionStorage.getItem(storageKey);
      setDismissedKey(saved ? storageKey : null);
    } catch {
      setDismissedKey(null);
    }
  }, [storageKey, message]);

  if (pathname === '/login') return null;
  if (!branding.announcementEnabled || !message) return null;
  if (branding.announcementDismissible && dismissedKey === storageKey) return null;

  const toneConfig = TONE_STYLES[branding.announcementTone] || TONE_STYLES.info;
  const Icon = toneConfig.icon;

  const handleDismiss = () => {
    setDismissedKey(storageKey);
    try {
      sessionStorage.setItem(storageKey, '1');
    } catch {
      // Ignore storage quota errors
    }
  };

  return (
    <div
      role="status"
      className={cn(
        'w-full z-[55] relative transition-colors duration-300 print:hidden',
        toneConfig.wrapper
      )}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-center gap-2.5 text-center">
        <Icon className="h-4 w-4 shrink-0 opacity-90" />
        <p className="text-xs sm:text-[13px] font-semibold tracking-tight leading-snug">
          {message}
        </p>
        {branding.announcementDismissible && (
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss announcement"
            className="ml-2 inline-flex h-6 w-6 items-center justify-center rounded-md opacity-80 hover:opacity-100 hover:bg-black/10 transition-colors shrink-0 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
