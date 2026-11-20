'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { doc } from 'firebase/firestore';
import { useTheme } from 'next-themes';
import { useDoc, useFirestore, useMemoFirebase } from '@/firebase';
import { SystemSettings } from '@/lib/types';
import {
  BrandingConfig,
  DEFAULT_BRANDING_CONFIG,
  THEME_PRESETS,
  getContrastForegroundHsl,
  getRadiusCssValue,
  hexToHslTriplet,
  isLightHex,
  mergeBrandingConfig,
} from '@/lib/branding';

interface BrandingContextValue {
  branding: BrandingConfig;
  publishedBranding: BrandingConfig;
  rawSettings: SystemSettings | null;
  isLoading: boolean;
  draftOverride: Partial<BrandingConfig> | null;
  setDraftOverride: React.Dispatch<React.SetStateAction<Partial<BrandingConfig> | null>>;
}

const BrandingContext = createContext<BrandingContextValue>({
  branding: DEFAULT_BRANDING_CONFIG,
  publishedBranding: DEFAULT_BRANDING_CONFIG,
  rawSettings: null,
  isLoading: false,
  draftOverride: null,
  setDraftOverride: () => {},
});

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const db = useFirestore();
  const { resolvedTheme } = useTheme();
  const [draftOverride, setDraftOverride] = useState<Partial<BrandingConfig> | null>(null);

  const brandingRef = useMemoFirebase(() => {
    if (!db) return null;
    return doc(db, 'system_settings', 'branding');
  }, [db]);

  const { data: rawSettings, isLoading } = useDoc<SystemSettings>(brandingRef);

  const publishedBranding = useMemo(
    () => mergeBrandingConfig(rawSettings),
    [rawSettings]
  );

  const branding = useMemo(() => {
    if (!draftOverride) return publishedBranding;
    return mergeBrandingConfig({ ...publishedBranding, ...draftOverride });
  }, [publishedBranding, draftOverride]);

  const isDark = resolvedTheme === 'dark';

  // Apply live CSS variables and structural data attributes to <html>
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;

    const matchedPreset = THEME_PRESETS.find((p) => p.id === branding.themePreset);
    const lightPrimary = branding.primaryColorHex;
    const accentHex = branding.accentColorHex;

    // Ensure dark mode primary remains crisp and legible on dark slate backgrounds
    const effectivePrimaryHex = isDark
      ? matchedPreset
        ? matchedPreset.darkPrimaryHex
        : isLightHex(lightPrimary)
          ? lightPrimary
          : accentHex
      : lightPrimary;

    root.style.setProperty('--primary', hexToHslTriplet(effectivePrimaryHex));
    root.style.setProperty(
      '--primary-foreground',
      getContrastForegroundHsl(effectivePrimaryHex)
    );
    root.style.setProperty('--accent', hexToHslTriplet(accentHex));
    root.style.setProperty(
      '--accent-foreground',
      getContrastForegroundHsl(accentHex)
    );
    root.style.setProperty('--ring', hexToHslTriplet(accentHex));
    root.style.setProperty('--radius', getRadiusCssValue(branding.borderRadius));

    root.setAttribute('data-tab-style', branding.tabBarStyle);
    root.setAttribute('data-surface-style', branding.surfaceStyle);
    root.setAttribute('data-density', branding.uiDensity);
  }, [
    branding.themePreset,
    branding.primaryColorHex,
    branding.accentColorHex,
    branding.borderRadius,
    branding.tabBarStyle,
    branding.surfaceStyle,
    branding.uiDensity,
    isDark,
  ]);

  const value = useMemo<BrandingContextValue>(
    () => ({
      branding,
      publishedBranding,
      rawSettings: rawSettings || null,
      isLoading,
      draftOverride,
      setDraftOverride,
    }),
    [branding, publishedBranding, rawSettings, isLoading, draftOverride]
  );

  return (
    <BrandingContext.Provider value={value}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
