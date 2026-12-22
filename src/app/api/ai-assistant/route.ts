import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyFirebaseIdToken } from '@/lib/server-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LANGUAGE_NAMES: Record<'en' | 'am' | 'om' | 'so', string> = {
  en: 'English',
  am: 'Amharic (አማርኛ)',
  om: 'Afaan Oromo (Afaan Oromoo)',
  so: 'Somali (Af-Soomaali)',
};

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(2000),
});

const workspaceContextSchema = z
  .object({
    route: z.string().max(120).optional(),
    role: z.enum(['admin', 'officer', 'user']).optional(),
    userName: z.string().max(100).optional(),
    totalRegistrations: z.number().int().nonnegative().max(1_000_000).optional(),
    processed: z.number().int().nonnegative().max(1_000_000).optional(),
    processing: z.number().int().nonnegative().max(1_000_000).optional(),
    pendingReview: z.number().int().nonnegative().max(1_000_000).optional(),
    rejected: z.number().int().nonnegative().max(1_000_000).optional(),
    failed: z.number().int().nonnegative().max(1_000_000).optional(),
    todayCount: z.number().int().nonnegative().max(100_000).optional(),
  })
  .optional();

const requestSchema = z.object({
  messages: z.array(messageSchema).min(1).max(16),
  locale: z.enum(['en', 'am', 'om', 'so']).optional().default('en'),
  context: workspaceContextSchema,
});

const DEFAULT_CHAT_MODELS = [
  'openai/gpt-oss-120b',
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-20b',
];

function buildSystemPrompt(
  locale: 'en' | 'am' | 'om' | 'so',
  context?: z.infer<typeof workspaceContextSchema>
): string {
  const languageName = LANGUAGE_NAMES[locale] || 'English';

  const contextLines: string[] = [];
  if (context?.role) contextLines.push(`User role: ${context.role}`);
  if (context?.route) contextLines.push(`Current page: ${context.route}`);
  if (typeof context?.totalRegistrations === 'number') {
    contextLines.push(
      `Live registration counts (scoped to user): Total=${context.totalRegistrations}, Processed=${context.processed ?? 0}, Processing=${context.processing ?? 0}, Pending Review=${context.pendingReview ?? 0}, Rejected=${context.rejected ?? 0}, Failed=${context.failed ?? 0}, Today=${context.todayCount ?? 0}`
    );
  }

  return [
    'You are the FaydaTrack Operations Assistant, embedded inside the FaydaTrack web app for Ethiopian Fayda Digital ID field officers and administrators.',
    'Keep answers concise, practical, accurate, and easy to scan with short paragraphs or plain bullet lines (- ...). Do not use raw HTML or huge tables.',
    `IMPORTANT: Always respond in natural, clear ${languageName}.`,
    'Key FaydaTrack workflows you know well:',
    '- Registration Records (/full-registration and /registrations): manage 29-digit Registration IDs (RID), track statuses (Pending Review, Processing, Processed, Rejected, Failed), assign institutions/schools, export Excel/PDF, and use Scan Fayda Slip (AI) or Bulk Slip Upload to auto-fill slips.',
    '- Verification Terminal (/status-check): check Processing/Pending records against the portal and update status + rejection reason (Biometric Match or Rejected by Supervisor).',
    '- Resend FAN (/resend): look up applicants by name, RID, phone, or institution, copy their phone/RID, and assist via id.et/help while logging verification checks.',
    '- Daily Reports (/daily-registrations) & Performance (/full-performance): log Ethio Telecom / Safaricom daily registration counts and compare trends.',
    '- Institutions & Schools (/schools-students): manage school and organization batch registrations.',
    '- Admin Console (/admin, /admin/officers, /admin/audit-ledger, /admin/settings, /admin/announcements, /admin/reports-entry): restricted to administrators.',
    '- Team Chat & Calls (/communication) and Meetings & Exams (/meetings): collaborate with field officers.',
    '- Security rules: never ask users to paste passwords, 2FA secrets, or API keys in chat.',
    'When asked for numbers or status summaries, ONLY use the live counts provided below. If a figure is not provided, say you do not have access to it instead of guessing.',
    contextLines.length > 0 ? `Active workspace context:\n${contextLines.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function POST(req: NextRequest) {
  const uid = await verifyFirebaseIdToken(req.headers.get('authorization'));
  if (!uid) {
    return NextResponse.json(
      { error: 'Please sign in to use the AI Assistant.' },
      { status: 401 }
    );
  }

  const groqApiKey = (process.env['GROQ_API_KEY'] || '').trim();
  if (!groqApiKey) {
    return NextResponse.json(
      {
        error:
          'GROQ_API_KEY is not configured on the server yet. Add it in your environment secrets to enable the AI Assistant.',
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

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Please provide a valid message (up to 2,000 characters).' },
      { status: 400 }
    );
  }

  const { messages, locale, context } = parsed.data;
  const trimmedHistory = messages.slice(-12);
  const systemPrompt = buildSystemPrompt(locale, context);

  const rawConfiguredModel = (process.env['GROQ_CHAT_MODEL'] || '').trim();
  const configuredModel =
    rawConfiguredModel && !rawConfiguredModel.startsWith('gsk_') && !/\s/.test(rawConfiguredModel)
      ? rawConfiguredModel
      : '';
  const modelsToTry = configuredModel
    ? [configuredModel, ...DEFAULT_CHAT_MODELS.filter((m) => m !== configuredModel)]
    : DEFAULT_CHAT_MODELS;

  let lastErrorMessage = 'The AI Assistant could not generate a reply right now.';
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
          temperature: 0.35,
          max_tokens: 700,
          messages: [
            { role: 'system', content: systemPrompt },
            ...trimmedHistory.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        const errCode = String(errPayload?.error?.code || '');
        const errMsg = String(errPayload?.error?.message || `Groq API error (${response.status})`);

        if (response.status === 401 || response.status === 403) {
          return NextResponse.json(
            { error: 'Groq API authentication failed. Verify GROQ_API_KEY in server settings.' },
            { status: 502 }
          );
        }

        const isModelUnavailable =
          response.status === 404 ||
          errCode === 'model_not_found' ||
          errCode === 'model_decommissioned' ||
          /model.*(not found|decommissioned|does not exist)/i.test(errMsg);

        lastErrorMessage = errMsg;
        lastStatus = response.status === 429 ? 429 : 502;

        if (isModelUnavailable) {
          continue;
        }
        return NextResponse.json({ error: lastErrorMessage }, { status: lastStatus });
      }

      const data = await response.json();
      const reply = data?.choices?.[0]?.message?.content;
      if (typeof reply !== 'string' || !reply.trim()) {
        lastErrorMessage = 'The AI model returned an empty response.';
        continue;
      }

      return NextResponse.json({
        reply: reply.trim(),
        modelUsed: model,
      });
    } catch (error) {
      lastErrorMessage =
        error instanceof Error && error.name === 'TimeoutError'
          ? 'The AI Assistant timed out. Please try again.'
          : 'Network error while contacting Groq AI.';
      lastStatus = 502;
    }
  }

  return NextResponse.json({ error: lastErrorMessage }, { status: lastStatus });
}
