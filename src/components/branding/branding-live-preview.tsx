'use client';

import { useState } from 'react';
import Image from 'next/image';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Home,
  Info,
  Layout,
  LayoutGrid,
  LineChart,
  Lock,
  Megaphone,
  Moon,
  MoreHorizontal,
  Play,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ToastProgressBar, ToastStatusIcon, ToastVariant } from '@/components/ui/toast';
import {
  BrandingConfig,
  getLogoInnerShapeClass,
  getLogoShapeClass,
  isLightHex,
  resolveSafeLogoUrl,
} from '@/lib/branding';
import { cn } from '@/lib/utils';

interface BrandingLivePreviewProps {
  config: BrandingConfig;
  onFireTestToast: (variant: ToastVariant) => void;
  onPreviewMaintenance?: () => void;
}

const PREVIEW_RADIUS_MAP = {
  sharp: 'rounded-md',
  balanced: 'rounded-xl',
  rounded: 'rounded-2xl',
  pill: 'rounded-[24px]',
} as const;

export function BrandingLivePreview({
  config,
  onFireTestToast,
  onPreviewMaintenance,
}: BrandingLivePreviewProps) {
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [activeMockTab, setActiveMockTab] = useState<'overview' | 'records' | 'sla'>('overview');

  const isDark = previewTheme === 'dark';
  const logoUrl = resolveSafeLogoUrl(config.logoUrl);
  const logoShapeClass = getLogoShapeClass(config.logoShape);
  const logoInnerShapeClass = getLogoInnerShapeClass(config.logoShape);
  const cardRadius = PREVIEW_RADIUS_MAP[config.borderRadius] || 'rounded-2xl';

  const primaryBg = isDark ? config.accentColorHex : config.primaryColorHex;
  const primaryText = isLightHex(primaryBg) ? '#0F172A' : '#FFFFFF';
  const accentBg = config.accentColorHex;

  const ribbonToneClasses = {
    info: 'text-white',
    success: 'bg-emerald-700 text-white',
    warning: 'bg-amber-500 text-slate-950',
    urgent: 'bg-rose-600 text-white',
  } as const;

  const RibbonIcon =
    config.announcementTone === 'success'
      ? CheckCircle2
      : config.announcementTone === 'warning'
        ? AlertTriangle
        : config.announcementTone === 'urgent'
          ? Megaphone
          : Info;

  return (
    <Card className="border border-border bg-card overflow-hidden rounded-3xl shadow-xl">
      <CardHeader className="bg-muted/40 border-b border-border py-3.5 px-5 flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-xs font-extrabold text-foreground tracking-wide uppercase flex items-center gap-2">
          <Layout className="h-3.5 w-3.5 text-primary" />
          Live App Simulator
        </CardTitle>
        <div className="flex items-center gap-1 p-1 bg-background rounded-lg border border-border">
          <button
            type="button"
            onClick={() => setPreviewTheme('light')}
            aria-label="Light preview"
            className={cn(
              'p-1.5 rounded-md transition-all cursor-pointer',
              !isDark
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Sun className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPreviewTheme('dark')}
            aria-label="Dark preview"
            className={cn(
              'p-1.5 rounded-md transition-all cursor-pointer',
              isDark
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Moon className="h-3.5 w-3.5" />
          </button>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 space-y-4">
        {/* Miniature Viewport Frame */}
        <div
          className={cn(
            'rounded-2xl border overflow-hidden transition-colors duration-300',
            isDark
              ? 'bg-[#090E21] border-slate-800 text-slate-100'
              : 'bg-[#EEF1F8] border-slate-200/90 text-slate-900'
          )}
        >
          {/* 1. Announcement Ribbon Preview */}
          {config.announcementEnabled && config.announcementText.trim() && (
            <div
              className={cn(
                'px-3 py-1.5 flex items-center justify-center gap-1.5 text-[10px] font-semibold',
                config.announcementTone !== 'info' && ribbonToneClasses[config.announcementTone]
              )}
              style={
                config.announcementTone === 'info'
                  ? { backgroundColor: primaryBg, color: primaryText }
                  : undefined
              }
            >
              <RibbonIcon className="h-3 w-3 shrink-0" />
              <span className="truncate">{config.announcementText.trim()}</span>
            </div>
          )}

          {/* 2. Navbar Preview */}
          <div
            className={cn(
              config.navStyle === 'docked-bar' || config.navStyle === 'minimal-line'
                ? 'p-0'
                : 'p-3 pb-2'
            )}
          >
            <div
              className={cn(
                'h-11 flex items-center justify-between px-3 transition-all duration-300',
                config.navStyle === 'floating-glass' &&
                  cn(
                    'rounded-full border shadow-sm',
                    isDark
                      ? 'bg-slate-900/90 border-slate-700/80'
                      : 'bg-white/95 border-white shadow-slate-900/5'
                  ),
                config.navStyle === 'clay-3d' &&
                  cn(
                    'rounded-2xl border-2',
                    isDark
                      ? 'bg-slate-800 border-slate-700 shadow-lg'
                      : 'bg-gradient-to-b from-white to-slate-200/80 border-white shadow-md'
                  ),
                config.navStyle === 'docked-bar' &&
                  cn(
                    'border-b',
                    isDark
                      ? 'bg-slate-900 border-slate-800'
                      : 'bg-white border-slate-200'
                  ),
                config.navStyle === 'minimal-line' &&
                  cn(
                    'border-b',
                    isDark
                      ? 'bg-[#090E21] border-slate-800'
                      : 'bg-white/80 border-slate-200'
                  )
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={cn(
                    'relative h-6 w-6 overflow-hidden border p-0.5 shrink-0',
                    logoShapeClass,
                    isDark
                      ? 'bg-slate-800 border-slate-700'
                      : 'bg-slate-100 border-slate-200'
                  )}
                >
                  <div className={cn('relative h-full w-full overflow-hidden', logoInnerShapeClass)}>
                    <Image
                      src={logoUrl}
                      alt={config.bureauName}
                      fill
                      sizes="24px"
                      className="object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                </div>
                <span className="text-[11px] font-extrabold tracking-tight truncate max-w-[100px]">
                  {config.bureauName}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <span
                  className={cn(
                    'px-2 py-0.5 text-[9px] font-bold transition-all',
                    config.navStyle === 'minimal-line'
                      ? 'border-b-2'
                      : config.navStyle === 'floating-glass'
                        ? 'rounded-full'
                        : 'rounded-md'
                  )}
                  style={
                    config.navStyle === 'minimal-line'
                      ? { borderColor: primaryBg, color: primaryBg }
                      : { backgroundColor: primaryBg, color: primaryText }
                  }
                >
                  Home
                </span>
                <span
                  className={cn(
                    'px-1.5 py-0.5 text-[9px] font-semibold opacity-65',
                    isDark ? 'text-slate-300' : 'text-slate-600'
                  )}
                >
                  Intel
                </span>
                <div
                  className="h-5 w-5 rounded-full flex items-center justify-center ml-0.5"
                  style={{ backgroundColor: `${accentBg}22`, color: accentBg }}
                >
                  <Bell className="h-2.5 w-2.5" />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Section Tabs & Surface Card Preview */}
          <div className={cn('p-3 space-y-3', config.uiDensity === 'compact' && 'p-2.5 space-y-2')}>
            {/* Interactive Mini Tab Bar */}
            <div className="space-y-1">
              <p className="text-[9px] font-bold uppercase tracking-wider opacity-55">
                Section Tab Bar ({config.tabBarStyle})
              </p>
              <div
                className={cn(
                  'inline-flex w-full items-center gap-1 transition-all',
                  config.tabBarStyle === 'clay-3d' &&
                    cn(
                      'p-1 rounded-xl border',
                      isDark
                        ? 'bg-slate-900 border-slate-800 shadow-inner'
                        : 'bg-[#E2E8F0] border-white shadow-inner'
                    ),
                  config.tabBarStyle === 'glass-pill' &&
                    cn(
                      'p-1 rounded-xl border backdrop-blur-md',
                      isDark
                        ? 'bg-white/5 border-white/15'
                        : 'bg-white/60 border-white/80'
                    ),
                  config.tabBarStyle === 'underline' &&
                    cn(
                      'border-b pb-0 gap-3',
                      isDark ? 'border-slate-800' : 'border-slate-300/80'
                    ),
                  config.tabBarStyle === 'segmented-solid' &&
                    cn(
                      'p-1 rounded-lg border',
                      isDark
                        ? 'bg-slate-900 border-slate-800'
                        : 'bg-slate-200/80 border-slate-300/70'
                    )
                )}
              >
                {(['overview', 'records', 'sla'] as const).map((tabId) => {
                  const isActive = activeMockTab === tabId;
                  const label = tabId === 'overview' ? 'Overview' : tabId === 'records' ? 'Records' : 'SLA';
                  return (
                    <button
                      key={tabId}
                      type="button"
                      onClick={() => setActiveMockTab(tabId)}
                      className={cn(
                        'flex-1 text-[10px] font-bold py-1.5 px-2 transition-all cursor-pointer whitespace-nowrap',
                        config.tabBarStyle === 'underline'
                          ? cn(
                              'border-b-2 -mb-px rounded-none',
                              isActive ? '' : 'border-transparent opacity-60'
                            )
                          : config.tabBarStyle === 'segmented-solid'
                            ? cn('rounded-md', isActive ? 'shadow-sm' : 'opacity-65')
                            : cn(
                                'rounded-lg',
                                isActive
                                  ? isDark
                                    ? 'bg-slate-700 text-white shadow'
                                    : 'bg-white text-slate-900 shadow-sm'
                                  : 'opacity-65'
                              )
                      )}
                      style={
                        isActive && config.tabBarStyle === 'underline'
                          ? { borderColor: primaryBg, color: primaryBg }
                          : isActive && config.tabBarStyle === 'segmented-solid'
                            ? { backgroundColor: primaryBg, color: primaryText }
                            : undefined
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sample Surface Card & SLA Progress */}
            <div
              className={cn(
                'transition-all duration-300',
                cardRadius,
                config.uiDensity === 'compact' ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5',
                config.surfaceStyle === 'glass' &&
                  cn(
                    'border backdrop-blur-xl',
                    isDark
                      ? 'bg-slate-900/65 border-white/10 shadow-lg'
                      : 'bg-white/75 border-white shadow-md'
                  ),
                config.surfaceStyle === 'clay' &&
                  cn(
                    'border-2',
                    isDark
                      ? 'bg-gradient-to-br from-slate-800 to-slate-900 border-slate-700 shadow-xl'
                      : 'bg-gradient-to-br from-white via-slate-50 to-slate-200/80 border-white shadow-lg'
                  ),
                config.surfaceStyle === 'flat' &&
                  cn(
                    'border shadow-none',
                    isDark
                      ? 'bg-slate-900 border-slate-800'
                      : 'bg-white border-slate-200'
                  )
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold truncate">
                    {config.bureauTagline || 'Registration SLA Performance'}
                  </p>
                  <p className="text-[9.5px] opacity-60">
                    Active Target · {config.systemProtocol}
                  </p>
                </div>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold tabular-nums shrink-0"
                  style={{ backgroundColor: `${accentBg}20`, color: accentBg }}
                >
                  <TrendingUp className="h-2.5 w-2.5" />
                  {config.slaTargetPct}%
                </span>
              </div>

              <div className={cn('h-2 w-full rounded-full overflow-hidden', isDark ? 'bg-slate-800' : 'bg-slate-200')}>
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${config.slaTargetPct}%`, backgroundColor: primaryBg }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[9px] font-semibold opacity-60">
                  Surface: {config.surfaceStyle} · Density: {config.uiDensity}
                </span>
                <span
                  className="px-2.5 py-1 rounded-md text-[9.5px] font-bold"
                  style={{ backgroundColor: primaryBg, color: primaryText }}
                >
                  Primary CTA
                </span>
              </div>
            </div>

            {/* 4. Mobile Dock Preview */}
            <div className="space-y-1 pt-1">
              <p className="text-[9px] font-bold uppercase tracking-wider opacity-55">
                Mobile Dock ({config.mobileDockStyle})
              </p>
              <div
                className={cn(
                  'h-11 flex items-center justify-around px-2 transition-all',
                  config.mobileDockStyle === 'clay-dock' &&
                    cn(
                      'rounded-2xl border-2',
                      isDark
                        ? 'bg-slate-800 border-slate-700 shadow-lg'
                        : 'bg-gradient-to-b from-white to-slate-200 border-white shadow-md'
                    ),
                  config.mobileDockStyle === 'floating-pill' &&
                    cn(
                      'rounded-full border backdrop-blur-md',
                      isDark
                        ? 'bg-slate-900/80 border-white/15'
                        : 'bg-white/85 border-white shadow-sm'
                    ),
                  config.mobileDockStyle === 'edge-bar' &&
                    cn(
                      'rounded-none -mx-3 border-t',
                      isDark
                        ? 'bg-slate-900 border-slate-800'
                        : 'bg-white border-slate-200'
                    )
                )}
              >
                <div
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 text-[9px] font-bold',
                    config.mobileDockStyle === 'floating-pill'
                      ? 'rounded-full'
                      : config.mobileDockStyle === 'edge-bar'
                        ? 'border-t-2 pt-1.5'
                        : 'rounded-lg shadow-sm'
                  )}
                  style={
                    config.mobileDockStyle === 'edge-bar'
                      ? { borderColor: primaryBg, color: primaryBg }
                      : { backgroundColor: primaryBg, color: primaryText }
                  }
                >
                  <Home className="h-3 w-3" />
                  <span>Home</span>
                </div>
                <LayoutGrid className="h-3.5 w-3.5 opacity-45" />
                <LineChart className="h-3.5 w-3.5 opacity-45" />
                <MoreHorizontal className="h-3.5 w-3.5 opacity-45" />
              </div>
            </div>
          </div>
        </div>

        {/* 5. Toast Style Live Preview + Test Trigger */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-foreground">
              Toast Preview
            </p>
            <span className="text-[10px] font-mono text-muted-foreground">
              {config.toastPosition} · {(config.toastDurationMs / 1000).toFixed(1)}s
            </span>
          </div>

          {/* Static visual representation of selected toastStyle */}
          <div className="space-y-1">
            {config.toastStyle === 'solid-banner' ? (
              <div className="overflow-hidden rounded-xl bg-emerald-600 text-white shadow-md">
                <div className="flex items-center gap-2.5 px-3 py-2.5">
                  <div className="h-6 w-6 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                    <Check className="h-3.5 w-3.5 text-white stroke-[2.75]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold leading-tight truncate">
                      Branding Published Live
                    </p>
                    <p className="text-[10.5px] text-white/85 truncate">
                      All active officers updated automatically.
                    </p>
                  </div>
                </div>
                {config.toastShowProgress && (
                  <div className="h-[4px] w-full bg-black/20">
                    <div className="h-full w-2/3 bg-white/85" />
                  </div>
                )}
              </div>
            ) : config.toastStyle === 'frosted-glass' ? (
              <div className="overflow-hidden rounded-2xl border border-white/80 dark:border-white/15 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl shadow-md">
                <div className="flex items-center gap-2.5 px-3 py-2.5">
                  <ToastStatusIcon variant="success" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-tight truncate">
                      Branding Published Live
                    </p>
                    <p className="text-[10.5px] text-muted-foreground truncate">
                      All active officers updated automatically.
                    </p>
                  </div>
                </div>
                {config.toastShowProgress && (
                  <div className="px-2.5 pb-2">
                    <ToastProgressBar variant="success" staticPercent={68} />
                  </div>
                )}
              </div>
            ) : config.toastStyle === 'minimal-clean' ? (
              <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                {config.toastShowProgress && (
                  <div className="h-[3px] w-full bg-muted">
                    <div className="h-full w-2/3 bg-[#2EB85C]" />
                  </div>
                )}
                <div className="flex items-center gap-2.5 px-3 py-2.5">
                  <ToastStatusIcon variant="success" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold leading-tight truncate">
                      Branding Published Live
                    </p>
                    <p className="text-[10.5px] text-muted-foreground truncate">
                      All active officers updated automatically.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-[3px]">
                <div className="flex items-center gap-2.5 rounded-[8px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 shadow-sm">
                  <ToastStatusIcon variant="success" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium leading-tight truncate">
                      Branding Published Live
                    </p>
                    <p className="text-[10.5px] text-muted-foreground truncate">
                      All active officers updated automatically.
                    </p>
                  </div>
                </div>
                {config.toastShowProgress && (
                  <ToastProgressBar variant="success" staticPercent={68} />
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onFireTestToast('success')}
              className="flex-1 h-8 text-[11px] font-bold whitespace-nowrap"
            >
              <Play className="h-3 w-3 mr-1 text-emerald-500" />
              Test Live Toast
            </Button>
          </div>
        </div>

        {/* Status Gate Indicators */}
        <div className="space-y-2.5 pt-1">
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className={cn(
                'rounded-xl border px-3 py-2 flex items-center gap-2',
                config.maintenanceMode
                  ? 'bg-rose-500/10 border-rose-500/25 text-rose-600 dark:text-rose-400'
                  : 'bg-muted/40 border-border text-muted-foreground'
              )}
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider truncate">Maintenance</p>
                <p className="text-[10px] font-mono truncate">
                  {config.maintenanceMode
                    ? config.maintenanceEndTime
                      ? 'TIMED LOCK'
                      : 'LOCKED'
                    : 'OPEN'}
                </p>
              </div>
            </div>
            <div
              className={cn(
                'rounded-xl border px-3 py-2 flex items-center gap-2',
                config.publicLookupEnabled
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-400'
                  : 'bg-muted/40 border-border text-muted-foreground'
              )}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider truncate">RID Lookup</p>
                <p className="text-[10px] font-mono">
                  {config.publicLookupEnabled ? 'PUBLIC' : 'DISABLED'}
                </p>
              </div>
            </div>
          </div>

          {onPreviewMaintenance && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onPreviewMaintenance}
              className="w-full h-8 text-[11px] font-bold whitespace-nowrap"
            >
              <Lock className="h-3 w-3 mr-1.5 text-rose-500" />
              Preview Maintenance Lock Screen
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
