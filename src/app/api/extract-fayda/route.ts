import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyFirebaseIdToken } from '@/lib/server-auth';
import {
  ExtractedFaydaSlip,
  normalizePhone,
  normalizeRid,
  normalizeSlipDate,
} from '@/lib/fayda-slip';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_DATA_URL_BYTES = 4 * 1024 * 1024; // 4 MB decoded limit for Groq base64 vision inputs
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const requestSchema = z.object({
  imageDataUrl: z.string().min(32).max(6_000_000),
});

const rawExtractedSchema = z.object({
  registrationNumber: z.string().optional().nullable(),
  fullNameEnglish: z.string().optional().nullable(),
  fullNameAmharic: z.string().optional().nullable(),
  dateOfBirth: z.string().optional().nullable(),
  gender: z.string().optional().nullable(),
  nationality: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  regOfficer: z.string().optional().nullable(),
  regCenter: z.string().optional().nullable(),
  registrationDate: z.string().optional().nullable(),
});

const DEFAULT_VISION_MODELS = [
  'qwen/qwen3.8-27b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
];

const EXTRACTION_PROMPT = [
  'You are an OCR extraction engine for Ethiopian Fayda Digital ID Registration Confirmation slips.',
  'Carefully inspect the attached image and extract every visible field accurately.',
  'Return ONLY a valid JSON object matching these exact keys (use "" when a field is missing or unreadable):',
  '{',
  '  "registrationNumber": "the exact 29-digit numeric Registration Number with no spaces",',
  '  "fullNameEnglish": "English Full Name (Latin letters only)",',
  '  "fullNameAmharic": "Amharic Full Name (Ge\'ez script if present)",',
  '  "dateOfBirth": "exact Date of Birth text as printed (including both calendars if shown)",',
  '  "gender": "Male or Female (in English)",',
  '  "nationality": "Nationality (e.g. Ethiopian)",',
  '  "phone": "Phone No. digits only (e.g. 0969803512)",',
  '  "regOfficer": "Reg. Officer username or name",',
  '  "regCenter": "Reg. Center name",',
  '  "registrationDate": "Date printed at bottom right of the slip (e.g. 19/12/2026 11:03 AM)"',
  '}',
  'Double-check every single digit of registrationNumber carefully so none are skipped, duplicated, or swapped.',
  'Do not wrap with markdown commentary or extra keys.',
].join('\n');

function validateImageDataUrl(dataUrl: string): { ok: true; mime: string } | { ok: false; error: string } {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { ok: false, error: 'Unsupported image format. Upload a PNG, JPG, or WebP image.' };
  }
  const mime = match[1].toLowerCase();
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    return { ok: false, error: 'Unsupported image type. Upload a PNG, JPG, or WebP image.' };
  }
  const base64Clean = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.floor((base64Clean.length * 3) / 4);
  if (estimatedBytes === 0) {
    return { ok: false, error: 'Image file appears empty.' };
  }
  if (estimatedBytes > MAX_DATA_URL_BYTES) {
    return { ok: false, error: 'Image is too large after compression. Please use an image under 4 MB.' };
  }
  return { ok: true, mime };
}

function parseJsonObjectFromModelText(content: string): Record<string, unknown> | null {
  const trimmed = content.trim();
  if (!trimmed) return null;

  const candidates: string[] = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    candidates.push(fenced[1].trim());
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function cleanString(value?: string | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeGender(raw?: string | null): string {
  const text = cleanString(raw).toLowerCase();
  if (!text) return '';
  if (text.includes('male') && !text.includes('female')) return 'Male';
  if (text.includes('ወንድ')) return 'Male';
  if (text.includes('female') || text.includes('ሴት')) return 'Female';
  return cleanString(raw);
}

export async function POST(req: NextRequest) {
  const uid = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!uid) {
    return NextResponse.json(
      { error: 'Please sign in to scan Fayda registration slips.' },
      { status: 401 }
    );
  }

  const groqApiKey = (process.env['GROQ_API_KEY'] || '').trim();
  if (!groqApiKey) {
    return NextResponse.json(
      {
        error:
          'GROQ_API_KEY is not configured on the server yet. Add it in your environment secrets and try again.',
        code: 'MISSING_API_KEY',
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsedBody = requestSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json({ error: 'A valid image upload is required.' }, { status: 400 });
  }

  const validation = validateImageDataUrl(parsedBody.data.imageDataUrl);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const rawConfiguredModel = (process.env['GROQ_VISION_MODEL'] || '').trim();
  const configuredModel =
    rawConfiguredModel && !rawConfiguredModel.startsWith('gsk_') && !/\s/.test(rawConfiguredModel)
      ? rawConfiguredModel
      : '';
  const modelsToTry = configuredModel
    ? [configuredModel, ...DEFAULT_VISION_MODELS.filter((m) => m !== configuredModel)]
    : DEFAULT_VISION_MODELS;

  let lastErrorMessage = 'Unable to extract details from this image.';
  let lastStatus = 502;

  for (const model of modelsToTry) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${groqApiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 800,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: EXTRACTION_PROMPT },
                {
                  type: 'image_url',
                  image_url: {
                    url: parsedBody.data.imageDataUrl,
                  },
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        const errCode = String(errPayload?.error?.code || '');
        const errMsg = String(errPayload?.error?.message || `Groq API error (${response.status})`);

        // Auth failure won't succeed with another model
        if (response.status === 401 || response.status === 403) {
          return NextResponse.json(
            { error: 'Groq API authentication failed. Verify GROQ_API_KEY in server settings.' },
            { status: 502 }
          );
        }

        // Try next candidate model if current one is unavailable/decommissioned/non-vision
        const isModelUnavailable =
          response.status === 404 ||
          errCode === 'model_not_found' ||
          errCode === 'model_decommissioned' ||
          /model.*(not found|decommissioned|does not exist|not support.*image|vision)/i.test(errMsg);

        lastErrorMessage = errMsg;
        lastStatus = response.status === 429 ? 429 : 502;

        if (isModelUnavailable) {
          continue;
        }
        return NextResponse.json({ error: lastErrorMessage }, { status: lastStatus });
      }

      const data = await response.json();
      const rawText = data?.choices?.[0]?.message?.content;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        lastErrorMessage = 'The AI model returned an empty response.';
        continue;
      }

      const parsedJson = parseJsonObjectFromModelText(rawText);
      if (!parsedJson) {
        lastErrorMessage = 'The AI model returned an unreadable format. Please retry with a clearer image.';
        continue;
      }

      const validated = rawExtractedSchema.safeParse(parsedJson);
      if (!validated.success) {
        lastErrorMessage = 'Extracted fields did not match expected slip format.';
        continue;
      }

      const raw = validated.data;
      const rawDate = cleanString(raw.registrationDate);
      const extracted: ExtractedFaydaSlip = {
        registrationNumber: normalizeRid(raw.registrationNumber),
        fullNameEnglish: cleanString(raw.fullNameEnglish),
        fullNameAmharic: cleanString(raw.fullNameAmharic),
        dateOfBirth: cleanString(raw.dateOfBirth),
        gender: normalizeGender(raw.gender),
        nationality: cleanString(raw.nationality),
        phone: normalizePhone(raw.phone),
        regOfficer: cleanString(raw.regOfficer),
        regCenter: cleanString(raw.regCenter),
        registrationDate: normalizeSlipDate(rawDate),
        rawRegistrationDate: rawDate,
      };

      const hasAnyValue = Boolean(
        extracted.registrationNumber ||
          extracted.fullNameEnglish ||
          extracted.phone ||
          extracted.regCenter ||
          extracted.regOfficer
      );

      if (!hasAnyValue) {
        return NextResponse.json(
          {
            error:
              'No Fayda slip fields were detected in this image. Please upload a clearer photo or screenshot.',
          },
          { status: 422 }
        );
      }

      return NextResponse.json({
        data: extracted,
        modelUsed: model,
      });
    } catch (error) {
      lastErrorMessage =
        error instanceof Error && error.name === 'TimeoutError'
          ? 'The AI scan timed out. Please try again with a smaller or clearer image.'
          : 'Network error while contacting Groq Vision API.';
      lastStatus = 502;
    }
  }

  return NextResponse.json({ error: lastErrorMessage }, { status: lastStatus });
}
