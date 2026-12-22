'use client';

export type KokoroStatus = 'idle' | 'downloading' | 'ready' | 'error';

export interface KokoroVoiceOption {
  id: string;
  label: string;
  accent: string;
  gender: 'female' | 'male';
}

export const KOKORO_VOICES: KokoroVoiceOption[] = [
  { id: 'af_heart', label: 'Heart', accent: 'US', gender: 'female' },
  { id: 'af_bella', label: 'Bella', accent: 'US', gender: 'female' },
  { id: 'af_sky', label: 'Sky', accent: 'US', gender: 'female' },
  { id: 'bf_emma', label: 'Emma', accent: 'UK', gender: 'female' },
  { id: 'am_adam', label: 'Adam', accent: 'US', gender: 'male' },
  { id: 'am_michael', label: 'Michael', accent: 'US', gender: 'male' },
  { id: 'bm_george', label: 'George', accent: 'UK', gender: 'male' },
];

export interface VoicePrefs {
  voiceId: string;
  autoSpeak: boolean;
  kokoroDownloadedBefore: boolean;
}

const VOICE_PREFS_KEY = 'fayda-kokoro-voice-v1';
const KOKORO_CDN_URL = 'https://cdn.jsdelivr.net/npm/kokoro-js@1/+esm';
const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

const DEFAULT_VOICE_PREFS: VoicePrefs = {
  voiceId: 'af_heart',
  autoSpeak: true,
  kokoroDownloadedBefore: false,
};

export function readVoicePrefs(): VoicePrefs {
  if (typeof window === 'undefined') return DEFAULT_VOICE_PREFS;
  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return DEFAULT_VOICE_PREFS;
    const parsed = JSON.parse(raw) as Partial<VoicePrefs>;
    const validVoice = KOKORO_VOICES.some((v) => v.id === parsed.voiceId)
      ? String(parsed.voiceId)
      : DEFAULT_VOICE_PREFS.voiceId;
    return {
      voiceId: validVoice,
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : true,
      kokoroDownloadedBefore: Boolean(parsed.kokoroDownloadedBefore),
    };
  } catch {
    return DEFAULT_VOICE_PREFS;
  }
}

export function saveVoicePrefs(prefs: VoicePrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

interface KokoroAudioOutput {
  toBlob: () => Blob;
}

interface KokoroInstance {
  generate: (text: string, opts: { voice: string; speed?: number }) => Promise<KokoroAudioOutput>;
}

interface KokoroProgressEvent {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

let cachedTts: KokoroInstance | null = null;
let loadPromise: Promise<KokoroInstance> | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let speakSessionId = 0;

export function isKokoroLoaded(): boolean {
  return cachedTts !== null;
}

/**
 * Strips markdown symbols, URLs, and code fences so spoken replies sound natural.
 */
export function cleanTextForSpeech(input: string, maxChars = 680): string {
  const cleaned = input
    .replace(/```[\s\S]*?```/g, ' code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxChars) return cleaned;
  const slice = cleaned.slice(0, maxChars);
  const lastPeriod = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  return lastPeriod > maxChars * 0.4 ? slice.slice(0, lastPeriod + 1) : `${slice}...`;
}

/**
 * Checks whether the string contains Ge'ez (Amharic) script, which Kokoro-82M does not natively speak.
 */
function hasNonLatinEthiopicScript(text: string): boolean {
  return /[\u1200-\u137F]/.test(text);
}

/**
 * Dynamically imports kokoro-js from CDN in the browser (never bundled into Next.js server build)
 * and downloads/caches the quantized q8 ONNX model (~90 MB) in browser storage.
 */
export async function downloadKokoroModel(
  onProgress?: (pct: number, label: string) => void
): Promise<KokoroInstance> {
  if (cachedTts) {
    onProgress?.(100, 'ready');
    return cachedTts;
  }
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    try {
      onProgress?.(3, 'Loading voice engine...');
      // Use Function constructor so webpack/Next.js never tries to bundle the remote ESM module
      const dynamicImport = new Function('url', 'return import(url)') as (
        url: string
      ) => Promise<{
        KokoroTTS: {
          from_pretrained: (
            modelId: string,
            opts: {
              dtype: string;
              device: string;
              progress_callback?: (info: KokoroProgressEvent) => void;
            }
          ) => Promise<KokoroInstance>;
        };
      }>;

      const mod = await dynamicImport(KOKORO_CDN_URL);
      if (!mod?.KokoroTTS?.from_pretrained) {
        throw new Error('Could not initialize Kokoro voice module.');
      }

      const fileProgress = new Map<string, number>();

      const instance = await mod.KokoroTTS.from_pretrained(KOKORO_MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info) => {
          const name = info.file || 'model';
          if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
            fileProgress.set(name, Math.max(0, Math.min(100, info.progress)));
          } else if (
            typeof info.loaded === 'number' &&
            typeof info.total === 'number' &&
            info.total > 0
          ) {
            fileProgress.set(name, Math.max(0, Math.min(100, (info.loaded / info.total) * 100)));
          }
          const values = Array.from(fileProgress.values());
          const avg =
            values.length > 0
              ? Math.round(values.reduce((sum, v) => sum + v, 0) / values.length)
              : 8;
          const shortName = name.split('/').pop() || 'voice model';
          onProgress?.(Math.min(99, Math.max(5, avg)), shortName);
        },
      });

      cachedTts = instance;
      onProgress?.(100, 'ready');
      return instance;
    } catch (err) {
      loadPromise = null;
      throw err;
    }
  })();

  return loadPromise;
}

export function stopSpeaking() {
  speakSessionId += 1;
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // Ignore cleanup errors
    }
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl);
    } catch {
      // Ignore
    }
    activeAudioUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

export async function clearKokoroCache(): Promise<void> {
  stopSpeaking();
  cachedTts = null;
  loadPromise = null;
  if (typeof window !== 'undefined' && 'caches' in window) {
    const names = await window.caches.keys();
    await Promise.all(
      names
        .filter((n) => n.toLowerCase().includes('transformers') || n.toLowerCase().includes('kokoro'))
        .map((n) => window.caches.delete(n))
    );
  }
}

export interface SpeakOptions {
  voiceId: string;
  locale: 'en' | 'am' | 'om' | 'so';
  onStart?: () => void;
  onEnd?: () => void;
  onEngineUsed?: (engine: 'kokoro' | 'browser') => void;
}

/**
 * Speaks text using the downloaded local Kokoro neural voice when loaded (for Latin/English text),
 * or falls back cleanly to browser Web Speech synthesis so the assistant can always talk.
 */
export async function speakWithBestVoice(rawText: string, opts: SpeakOptions): Promise<void> {
  stopSpeaking();
  const session = speakSessionId;
  const text = cleanTextForSpeech(rawText);
  if (!text) {
    opts.onEnd?.();
    return;
  }

  const canUseKokoro =
    cachedTts !== null && opts.locale === 'en' && !hasNonLatinEthiopicScript(text);

  if (canUseKokoro && cachedTts) {
    try {
      const output = await cachedTts.generate(text, {
        voice: opts.voiceId || 'af_heart',
        speed: 1.02,
      });
      if (session !== speakSessionId) return;

      const blob = output.toBlob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      activeAudioEl = audio;
      activeAudioUrl = url;

      opts.onEngineUsed?.('kokoro');
      opts.onStart?.();

      await new Promise<void>((resolve) => {
        audio.onended = () => resolve();
        audio.onerror = () => resolve();
        audio.play().catch(() => resolve());
      });

      if (session === speakSessionId) {
        stopSpeaking();
        opts.onEnd?.();
      }
      return;
    } catch {
      // Fall through cleanly to browser speech synthesis
    }
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts.onEnd?.();
    return;
  }

  try {
    const utterance = new SpeechSynthesisUtterance(text);
    const langMap: Record<SpeakOptions['locale'], string> = {
      en: 'en-US',
      am: 'am-ET',
      om: 'om-ET',
      so: 'so-SO',
    };
    utterance.lang = langMap[opts.locale] || 'en-US';
    utterance.rate = 1.02;

    const voices = window.speechSynthesis.getVoices();
    const matched = voices.find((v) =>
      v.lang.toLowerCase().startsWith(utterance.lang.slice(0, 2).toLowerCase())
    );
    if (matched) utterance.voice = matched;

    opts.onEngineUsed?.('browser');
    opts.onStart?.();

    utterance.onend = () => {
      if (session === speakSessionId) opts.onEnd?.();
    };
    utterance.onerror = () => {
      if (session === speakSessionId) opts.onEnd?.();
    };

    window.speechSynthesis.speak(utterance);
  } catch {
    opts.onEnd?.();
  }
}
