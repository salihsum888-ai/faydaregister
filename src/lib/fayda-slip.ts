export interface ExtractedFaydaSlip {
  registrationNumber: string;
  fullNameEnglish: string;
  fullNameAmharic: string;
  dateOfBirth: string;
  gender: string;
  nationality: string;
  phone: string;
  regOfficer: string;
  regCenter: string;
  registrationDate: string; // Normalized YYYY-MM-DD when possible
  rawRegistrationDate: string;
}

/**
 * Strips non-digits and extracts a 29-digit Fayda Registration Number (RID) if present.
 */
export function normalizeRid(raw?: string | null): string {
  if (!raw) return '';
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length === 29) return digits;
  const match = digits.match(/\d{29}/);
  if (match) return match[0];
  return digits.slice(0, 29);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Normalizes common slip date formats (e.g. "19/12/2026 11:03 AM", "2026-12-19", "19-12-2026")
 * into HTML <input type="date"> format (YYYY-MM-DD). Returns empty string if unparseable or invalid.
 */
export function normalizeSlipDate(raw?: string | null): string {
  if (!raw) return '';
  const text = String(raw).trim();
  if (!text) return '';

  // ISO format YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = text.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (isValidCalendarDate(year, month, day)) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Day-first format DD/MM/YYYY or DD-MM-YYYY (used on Fayda confirmation slips)
  const dmyMatch = text.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (isValidCalendarDate(year, month, day)) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return '';
}

/**
 * Keeps phone digits (with optional leading +) cleanly formatted for Ethiopian numbers.
 */
export function normalizePhone(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : digits;
}

/**
 * Formats secondary extracted slip details for the Notes/Remarks textarea.
 */
export function formatSlipDetailsNote(slip: ExtractedFaydaSlip): string {
  const lines: string[] = [];
  if (slip.fullNameAmharic) lines.push(`Amharic Name: ${slip.fullNameAmharic}`);
  if (slip.dateOfBirth) lines.push(`DOB: ${slip.dateOfBirth}`);
  if (slip.gender) lines.push(`Gender: ${slip.gender}`);
  if (slip.nationality) lines.push(`Nationality: ${slip.nationality}`);
  if (slip.rawRegistrationDate) lines.push(`Slip Date: ${slip.rawRegistrationDate}`);
  return lines.join(' | ');
}

export const ACCEPTED_SLIP_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const MAX_RAW_SLIP_BYTES = 12 * 1024 * 1024; // 12 MB raw upload limit before client resize
const MAX_LOSSLESS_SLIP_BYTES = 1.8 * 1024 * 1024; // Keep small PNG/WebP lossless for sharp digits
const MAX_SLIP_DIMENSION = 1800;

function readBlobAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Keeps small PNG/WebP screenshots lossless and resizes/compresses large photos via Canvas
 * so OCR remains sharp while staying well below Groq's 4 MB base64 image limit.
 */
export async function prepareSlipImageForOcr(file: File): Promise<string> {
  if (
    file.size <= MAX_LOSSLESS_SLIP_BYTES &&
    (file.type === 'image/png' || file.type === 'image/webp')
  ) {
    return readBlobAsDataUrl(file);
  }

  const rawDataUrl = await readBlobAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > MAX_SLIP_DIMENSION || height > MAX_SLIP_DIMENSION) {
          const scale = MAX_SLIP_DIMENSION / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => reject(new Error('Could not decode this image file.'));
    img.src = rawDataUrl;
  });
}

