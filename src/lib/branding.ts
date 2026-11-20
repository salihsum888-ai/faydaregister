import type {
  AnnouncementTone,
  BorderRadiusScale,
  LogoShape,
  MobileDockStyle,
  NavStyle,
  SurfaceStyle,
  SystemSettings,
  TabBarStyle,
  ThemePresetId,
  ToastPosition,
  ToastStyle,
  UiDensity,
} from './types';

export const DEFAULT_LOGO = '/fayda-logo.png';

const ALLOWED_REMOTE_IMAGE_HOSTS = new Set([
  'placehold.co',
  'images.unsplash.com',
  'picsum.photos',
  'api.dicebear.com',
  'lh3.googleusercontent.com',
  'firebasestorage.googleapis.com',
]);

const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

export interface BrandingConfig {
  bureauName: string;
  bureauTagline: string;
  logoUrl: string;
  logoShape: LogoShape;
  contactEmail: string;
  contactPhone: string;
  officeAddress: string;
  operationalHours: string;
  systemProtocol: string;
  maintenanceMode: boolean;
  maintenanceTitle: string;
  maintenanceMessage: string;
  maintenanceEndTime: string;
  maintenanceAutoDisable: boolean;
  maintenanceAllowStatusCheck: boolean;
  maintenanceAllowedEmails: string[];
  publicLookupEnabled: boolean;
  primaryLanguage: string;
  dateFormat: string;
  slaTargetPct: number;
  navStyle: NavStyle;
  tabBarStyle: TabBarStyle;
  mobileDockStyle: MobileDockStyle;
  toastStyle: ToastStyle;
  toastPosition: ToastPosition;
  toastDurationMs: number;
  toastShowProgress: boolean;
  themePreset: ThemePresetId;
  primaryColorHex: string;
  accentColorHex: string;
  surfaceStyle: SurfaceStyle;
  borderRadius: BorderRadiusScale;
  uiDensity: UiDensity;
  announcementEnabled: boolean;
  announcementText: string;
  announcementTone: AnnouncementTone;
  announcementDismissible: boolean;
}

export interface ThemePresetDefinition {
  id: Exclude<ThemePresetId, 'custom'>;
  name: string;
  subtitle: string;
  primaryHex: string;
  accentHex: string;
  darkPrimaryHex: string;
}

export const THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: 'fayda-navy',
    name: 'Fayda Official',
    subtitle: 'Deep Navy & Rose',
    primaryHex: '#0E1744',
    accentHex: '#EC4899',
    darkPrimaryHex: '#EC4899',
  },
  {
    id: 'emerald-civic',
    name: 'Civic Emerald',
    subtitle: 'Forest & Mint',
    primaryHex: '#065F46',
    accentHex: '#10B981',
    darkPrimaryHex: '#34D399',
  },
  {
    id: 'royal-indigo',
    name: 'Federal Indigo',
    subtitle: 'Indigo & Cobalt',
    primaryHex: '#1E3A8A',
    accentHex: '#3B82F6',
    darkPrimaryHex: '#60A5FA',
  },
  {
    id: 'amber-sovereign',
    name: 'Sovereign Gold',
    subtitle: 'Slate & Amber',
    primaryHex: '#1E293B',
    accentHex: '#D97706',
    darkPrimaryHex: '#F59E0B',
  },
  {
    id: 'crimson-bureau',
    name: 'Bureau Crimson',
    subtitle: 'Graphite & Ruby',
    primaryHex: '#27272A',
    accentHex: '#E11D48',
    darkPrimaryHex: '#FB7185',
  },
];

export const DEFAULT_BRANDING_CONFIG: BrandingConfig = {
  bureauName: 'FaydaTrack',
  bureauTagline: 'National Registration & Verification Hub',
  logoUrl: DEFAULT_LOGO,
  logoShape: 'rounded',
  contactEmail: 'support@fayda.com',
  contactPhone: '+251 11 000 0000',
  officeAddress: 'Addis Ababa, HQ',
  operationalHours: 'Mon-Fri, 8:30 AM - 5:30 PM',
  systemProtocol: 'Protocol v4.2',
  maintenanceMode: false,
  maintenanceTitle: 'Scheduled System Maintenance',
  maintenanceMessage:
    'The portal is undergoing scheduled institutional maintenance. Authorized administrators may still sign in.',
  maintenanceEndTime: '',
  maintenanceAutoDisable: true,
  maintenanceAllowStatusCheck: false,
  maintenanceAllowedEmails: [],
  publicLookupEnabled: true,
  primaryLanguage: 'English',
  dateFormat: 'MMM dd, yyyy',
  slaTargetPct: 85,
  navStyle: 'floating-glass',
  tabBarStyle: 'clay-3d',
  mobileDockStyle: 'clay-dock',
  toastStyle: 'striped-bar',
  toastPosition: 'bottom-right',
  toastDurationMs: 4500,
  toastShowProgress: true,
  themePreset: 'fayda-navy',
  primaryColorHex: '#0E1744',
  accentColorHex: '#EC4899',
  surfaceStyle: 'glass',
  borderRadius: 'rounded',
  uiDensity: 'comfortable',
  announcementEnabled: false,
  announcementText: '',
  announcementTone: 'info',
  announcementDismissible: true,
};

export function mergeBrandingConfig(
  raw?: Partial<SystemSettings> | Partial<BrandingConfig> | null
): BrandingConfig {
  if (!raw) return { ...DEFAULT_BRANDING_CONFIG };
  const cleanedEmails = Array.isArray(raw.maintenanceAllowedEmails)
    ? Array.from(
        new Set(
          raw.maintenanceAllowedEmails
            .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
            .filter(Boolean)
        )
      )
    : [];

  return {
    bureauName: (raw.bureauName || DEFAULT_BRANDING_CONFIG.bureauName).trim(),
    bureauTagline:
      raw.bureauTagline !== undefined
        ? raw.bureauTagline
        : DEFAULT_BRANDING_CONFIG.bureauTagline,
    logoUrl: resolveSafeLogoUrl(raw.logoUrl),
    logoShape: raw.logoShape || DEFAULT_BRANDING_CONFIG.logoShape,
    contactEmail: raw.contactEmail ?? DEFAULT_BRANDING_CONFIG.contactEmail,
    contactPhone: raw.contactPhone ?? DEFAULT_BRANDING_CONFIG.contactPhone,
    officeAddress: raw.officeAddress ?? DEFAULT_BRANDING_CONFIG.officeAddress,
    operationalHours:
      raw.operationalHours ?? DEFAULT_BRANDING_CONFIG.operationalHours,
    systemProtocol:
      raw.systemProtocol || DEFAULT_BRANDING_CONFIG.systemProtocol,
    maintenanceMode: !!raw.maintenanceMode,
    maintenanceTitle:
      raw.maintenanceTitle || DEFAULT_BRANDING_CONFIG.maintenanceTitle,
    maintenanceMessage:
      raw.maintenanceMessage || DEFAULT_BRANDING_CONFIG.maintenanceMessage,
    maintenanceEndTime: raw.maintenanceEndTime || '',
    maintenanceAutoDisable: raw.maintenanceAutoDisable !== false,
    maintenanceAllowStatusCheck: !!raw.maintenanceAllowStatusCheck,
    maintenanceAllowedEmails: cleanedEmails,
    publicLookupEnabled: raw.publicLookupEnabled !== false,
    primaryLanguage:
      raw.primaryLanguage || DEFAULT_BRANDING_CONFIG.primaryLanguage,
    dateFormat: raw.dateFormat || DEFAULT_BRANDING_CONFIG.dateFormat,
    slaTargetPct:
      typeof raw.slaTargetPct === 'number' &&
      raw.slaTargetPct >= 50 &&
      raw.slaTargetPct <= 99
        ? Math.round(raw.slaTargetPct)
        : DEFAULT_BRANDING_CONFIG.slaTargetPct,
    navStyle: raw.navStyle || DEFAULT_BRANDING_CONFIG.navStyle,
    tabBarStyle: raw.tabBarStyle || DEFAULT_BRANDING_CONFIG.tabBarStyle,
    mobileDockStyle:
      raw.mobileDockStyle || DEFAULT_BRANDING_CONFIG.mobileDockStyle,
    toastStyle: raw.toastStyle || DEFAULT_BRANDING_CONFIG.toastStyle,
    toastPosition: raw.toastPosition || DEFAULT_BRANDING_CONFIG.toastPosition,
    toastDurationMs:
      typeof raw.toastDurationMs === 'number' &&
      raw.toastDurationMs >= 2000 &&
      raw.toastDurationMs <= 12000
        ? raw.toastDurationMs
        : DEFAULT_BRANDING_CONFIG.toastDurationMs,
    toastShowProgress: raw.toastShowProgress !== false,
    themePreset: raw.themePreset || DEFAULT_BRANDING_CONFIG.themePreset,
    primaryColorHex: normalizeHex(
      raw.primaryColorHex,
      DEFAULT_BRANDING_CONFIG.primaryColorHex
    ),
    accentColorHex: normalizeHex(
      raw.accentColorHex,
      DEFAULT_BRANDING_CONFIG.accentColorHex
    ),
    surfaceStyle: raw.surfaceStyle || DEFAULT_BRANDING_CONFIG.surfaceStyle,
    borderRadius: raw.borderRadius || DEFAULT_BRANDING_CONFIG.borderRadius,
    uiDensity: raw.uiDensity || DEFAULT_BRANDING_CONFIG.uiDensity,
    announcementEnabled: !!raw.announcementEnabled,
    announcementText: raw.announcementText ?? '',
    announcementTone:
      raw.announcementTone || DEFAULT_BRANDING_CONFIG.announcementTone,
    announcementDismissible: raw.announcementDismissible !== false,
  };
}

/**
 * Evaluates whether Maintenance Mode is actively locking the portal right now,
 * automatically respecting `maintenanceAutoDisable` when `maintenanceEndTime` has passed.
 */
export function isMaintenanceActiveNow(
  config: Pick<
    BrandingConfig,
    'maintenanceMode' | 'maintenanceEndTime' | 'maintenanceAutoDisable'
  >,
  nowMs: number = Date.now()
): boolean {
  if (!config.maintenanceMode) return false;
  if (config.maintenanceAutoDisable && config.maintenanceEndTime) {
    const endMs = Date.parse(config.maintenanceEndTime);
    if (!Number.isNaN(endMs) && nowMs >= endMs) {
      return false;
    }
  }
  return true;
}

export function isEmailWhitelistedForMaintenance(
  email?: string | null,
  allowedEmails?: string[]
): boolean {
  if (!email || !Array.isArray(allowedEmails) || allowedEmails.length === 0) {
    return false;
  }
  const normalized = email.trim().toLowerCase();
  return allowedEmails.some((item) => item.trim().toLowerCase() === normalized);
}

/**
 * Resolves a branding logo URL to a safe, fast asset path for next/image.
 * Supports local bundled assets, validated compressed data URIs, and configured HTTPS hosts.
 */
export function resolveSafeLogoUrl(url?: string | null): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return DEFAULT_LOGO;

  // Local public asset path
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  // Validated base64 image data URI (uploaded via Branding Studio)
  if (trimmed.startsWith('data:image/')) {
    if (trimmed.length <= 220_000 && SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
      return trimmed;
    }
    return DEFAULT_LOGO;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();

    // Map legacy upstream logo hosts directly to our local bundled logo
    if (host === 'services.eaes.et' || host === 'imgs.search.brave.com') {
      return DEFAULT_LOGO;
    }

    if (parsed.protocol === 'https:' && ALLOWED_REMOTE_IMAGE_HOSTS.has(host)) {
      return trimmed;
    }
  } catch {
    return DEFAULT_LOGO;
  }

  return DEFAULT_LOGO;
}

export function normalizeHex(input?: string | null, fallback = '#0E1744'): string {
  if (!input) return fallback;
  const cleaned = input.trim();
  const match = /^#?([0-9a-fA-F]{6})$/.exec(cleaned);
  if (match) return `#${match[1].toUpperCase()}`;
  const shortMatch = /^#?([0-9a-fA-F]{3})$/.exec(cleaned);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const safe = normalizeHex(hex);
  const intVal = parseInt(safe.slice(1), 16);
  return {
    r: (intVal >> 16) & 255,
    g: (intVal >> 8) & 255,
    b: intVal & 255,
  };
}

export function hexToHslTriplet(hex: string): string {
  const { r: r255, g: g255, b: b255 } = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

export function isLightHex(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  // Relative luminance heuristic
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

export function getContrastForegroundHsl(hex: string): string {
  return isLightHex(hex) ? '222 47% 11%' : '210 40% 98%';
}

export function getLogoShapeClass(shape?: LogoShape | null): string {
  switch (shape) {
    case 'circle':
      return 'rounded-full';
    case 'square':
      return 'rounded-md';
    case 'rounded':
    default:
      return 'rounded-xl';
  }
}

export function getLogoInnerShapeClass(shape?: LogoShape | null): string {
  switch (shape) {
    case 'circle':
      return 'rounded-full';
    case 'square':
      return 'rounded-[4px]';
    case 'rounded':
    default:
      return 'rounded-lg';
  }
}

export function getRadiusCssValue(scale?: BorderRadiusScale | null): string {
  switch (scale) {
    case 'sharp':
      return '0.45rem';
    case 'balanced':
      return '0.75rem';
    case 'pill':
      return '1.35rem';
    case 'rounded':
    default:
      return '1rem';
  }
}

/**
 * Compresses an uploaded image File client-side into a crisp <=256x256 PNG/WebP data URI
 * safe for storage inside Firestore `system_settings/branding`.
 */
export async function compressLogoFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid PNG, JPG, or WebP image file.');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Image file is too large (maximum 6 MB before compression).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const MAX_DIM = 240;
    const scale = Math.min(1, MAX_DIM / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas compression unavailable.');

    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer WebP for smaller Firestore footprint with transparency, fallback to PNG
    let dataUrl = canvas.toDataURL('image/webp', 0.88);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 140_000) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (dataUrl.length > 190_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    }
    if (dataUrl.length > 215_000) {
      throw new Error('Compressed logo still exceeds safe size. Please use a simpler logo image.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
