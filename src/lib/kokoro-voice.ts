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
  autoSpeak: false,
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
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : false,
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

/**
 * Self-contained ES module Web Worker source so Kokoro-82M download, ONNX/WASM compilation,
 * and neural audio synthesis ALWAYS run off the browser's main UI thread.
 */
const KOKORO_WORKER_SOURCE = `
let tts = null;
let loading = false;

self.addEventListener('message', async (event) => {
  const msg = event.data || {};
  const { type, id } = msg;

  if (type === 'load') {
    if (tts) {
      self.postMessage({ type: 'ready', id });
      return;
    }
    if (loading) return;
    loading = true;
    try {
      self.postMessage({ type: 'progress', pct: 3, label: 'Loading voice engine...' });
      const mod = await import(${JSON.stringify(KOKORO_CDN_URL)});
      if (!mod || !mod.KokoroTTS || typeof mod.KokoroTTS.from_pretrained !== 'function') {
        throw new Error('Could not initialize Kokoro voice module.');
      }
      const fileProgress = new Map();
      tts = await mod.KokoroTTS.from_pretrained(${JSON.stringify(KOKORO_MODEL_ID)}, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info) => {
          const name = (info && info.file) || 'model';
          if (info && typeof info.progress === 'number' && Number.isFinite(info.progress)) {
            fileProgress.set(name, Math.max(0, Math.min(100, info.progress)));
          } else if (
            info &&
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
          const shortName = String(name).split('/').pop() || 'voice model';
          self.postMessage({
            type: 'progress',
            pct: Math.min(99, Math.max(5, avg)),
            label: shortName,
          });
        },
      });
      loading = false;
      self.postMessage({ type: 'progress', pct: 100, label: 'ready' });
      self.postMessage({ type: 'ready', id });
    } catch (err) {
      loading = false;
      self.postMessage({
        type: 'load-error',
        id,
        error: (err && err.message) || 'Failed to download Kokoro voice model.',
      });
    }
    return;
  }

  if (type === 'generate') {
    if (!tts) {
      self.postMessage({ type: 'generate-error', id, error: 'Model not loaded.' });
      return;
    }
    try {
      const output = await tts.generate(msg.text, {
        voice: msg.voice || 'af_heart',
        speed: msg.speed || 1.02,
      });
      const blob = output.toBlob();
      const buffer = await blob.arrayBuffer();
      self.postMessage(
        { type: 'audio', id, buffer, mime: blob.type || 'audio/wav' },
        [buffer]
      );
    } catch (err) {
      self.postMessage({
        type: 'generate-error',
        id,
        error: (err && err.message) || 'Audio generation failed.',
      });
    }
  }
});
`;

interface WorkerPendingRequest {
  resolve: (value: ArrayBuffer | void) => void;
  reject: (reason: Error) => void;
  timeoutId: ReturnType<typeof setTimeout>;
}

let worker: Worker | null = null;
let workerBlobUrl: string | null = null;
let workerReady = false;
let loadPromise: Promise<void> | null = null;
let loadProgressListener: ((pct: number, label: string) => void) | null = null;
let requestCounter = 0;
const pendingRequests = new Map<number, WorkerPendingRequest>();

let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let speakSessionId = 0;

export function isKokoroLoaded(): boolean {
  return workerReady && worker !== null;
}

function rejectAllPending(reason: string) {
  pendingRequests.forEach((req) => {
    clearTimeout(req.timeoutId);
    req.reject(new Error(reason));
  });
  pendingRequests.clear();
}

function terminateWorker(reason = 'Cancelled') {
  workerReady = false;
  loadPromise = null;
  loadProgressListener = null;
  rejectAllPending(reason);
  if (worker) {
    try {
      worker.terminate();
    } catch {
      // Ignore
    }
    worker = null;
  }
  if (workerBlobUrl) {
    try {
      URL.revokeObjectURL(workerBlobUrl);
    } catch {
      // Ignore
    }
    workerBlobUrl = null;
  }
}

function ensureWorker(): Worker {
  if (worker) return worker;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    throw new Error('Web Workers are not supported in this browser.');
  }

  const blob = new Blob([KOKORO_WORKER_SOURCE], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  let instance: Worker;
  try {
    instance = new Worker(blobUrl, { type: 'module' });
  } catch {
    URL.revokeObjectURL(blobUrl);
    throw new Error('Background voice worker could not be started in this browser.');
  }

  workerBlobUrl = blobUrl;
  worker = instance;

  instance.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as {
      type?: string;
      id?: number;
      pct?: number;
      label?: string;
      buffer?: ArrayBuffer;
      mime?: string;
      error?: string;
    };
    if (!data?.type) return;

    if (data.type === 'progress') {
      loadProgressListener?.(Number(data.pct) || 0, data.label || 'voice model');
      return;
    }

    if (data.type === 'ready' && typeof data.id === 'number') {
      workerReady = true;
      const pending = pendingRequests.get(data.id);
      if (pending) {
        clearTimeout(pending.timeoutId);
        pendingRequests.delete(data.id);
        pending.resolve();
      }
      return;
    }

    if (data.type === 'load-error' && typeof data.id === 'number') {
      workerReady = false;
      const pending = pendingRequests.get(data.id);
      if (pending) {
        clearTimeout(pending.timeoutId);
        pendingRequests.delete(data.id);
        pending.reject(new Error(data.error || 'Failed to load Kokoro voice engine.'));
      }
      return;
    }

    if (data.type === 'audio' && typeof data.id === 'number' && data.buffer) {
      const pending = pendingRequests.get(data.id);
      if (pending) {
        clearTimeout(pending.timeoutId);
        pendingRequests.delete(data.id);
        pending.resolve(data.buffer);
      }
      return;
    }

    if (data.type === 'generate-error' && typeof data.id === 'number') {
      const pending = pendingRequests.get(data.id);
      if (pending) {
        clearTimeout(pending.timeoutId);
        pendingRequests.delete(data.id);
        pending.reject(new Error(data.error || 'Voice generation failed.'));
      }
    }
  });

  instance.addEventListener('error', () => {
    terminateWorker('Background voice worker crashed or was blocked.');
  });

  return instance;
}

/**
 * Strips markdown symbols, URLs, and code fences so spoken replies sound natural.
 */
export function cleanTextForSpeech(input: string, maxChars = 420): string {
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
 * Downloads and initializes Kokoro-82M (q8 ONNX) inside a background Web Worker
 * so the page never freezes while downloading or compiling WASM.
 */
export async function downloadKokoroModel(
  onProgress?: (pct: number, label: string) => void
): Promise<void> {
  if (workerReady && worker) {
    onProgress?.(100, 'ready');
    return;
  }
  loadProgressListener = onProgress || null;
  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = new Promise<void>((resolve, reject) => {
    let instance: Worker;
    try {
      instance = ensureWorker();
    } catch (err) {
      loadPromise = null;
      reject(err instanceof Error ? err : new Error('Could not start voice worker.'));
      return;
    }

    const id = ++requestCounter;
    const timeoutId = setTimeout(() => {
      pendingRequests.delete(id);
      terminateWorker('Voice download timed out. Please try again on a faster connection.');
    }, 180_000);

    pendingRequests.set(id, {
      resolve: () => {
        loadProgressListener = null;
        resolve();
      },
      reject: (err) => {
        loadPromise = null;
        loadProgressListener = null;
        reject(err);
      },
      timeoutId,
    });

    instance.postMessage({ type: 'load', id });
  });

  return loadPromise;
}

export function cancelKokoroDownload() {
  if (!workerReady) {
    terminateWorker('Download cancelled.');
  }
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
  terminateWorker('Cleared voice cache.');
  if (typeof window !== 'undefined' && 'caches' in window) {
    const names = await window.caches.keys();
    await Promise.all(
      names
        .filter((n) => n.toLowerCase().includes('transformers') || n.toLowerCase().includes('kokoro'))
        .map((n) => window.caches.delete(n))
    );
  }
}

async function generateKokoroAudioBuffer(text: string, voiceId: string): Promise<ArrayBuffer> {
  if (!workerReady || !worker) {
    throw new Error('Kokoro voice worker is not ready.');
  }
  const instance = worker;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const id = ++requestCounter;
    const timeoutId = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error('Voice generation timed out.'));
    }, 30_000);

    pendingRequests.set(id, {
      resolve: (val) => {
        if (val instanceof ArrayBuffer) {
          resolve(val);
        } else {
          reject(new Error('Empty audio buffer received.'));
        }
      },
      reject,
      timeoutId,
    });

    instance.postMessage({
      type: 'generate',
      id,
      text,
      voice: voiceId || 'af_heart',
      speed: 1.02,
    });
  });
}

export interface SpeakOptions {
  voiceId: string;
  locale: 'en' | 'am' | 'om' | 'so';
  onStart?: () => void;
  onEnd?: () => void;
  onEngineUsed?: (engine: 'kokoro' | 'browser') => void;
}

/**
 * Speaks text using the background-worker Kokoro neural voice when loaded (for Latin/English text),
 * or falls back instantaneously to browser Web Speech synthesis so the UI never blocks.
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
    workerReady && worker !== null && opts.locale === 'en' && !hasNonLatinEthiopicScript(text);

  if (canUseKokoro) {
    try {
      const buffer = await generateKokoroAudioBuffer(text, opts.voiceId);
      if (session !== speakSessionId) return;

      const blob = new Blob([buffer], { type: 'audio/wav' });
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
      if (session !== speakSessionId) return;
      // Fall through cleanly to instant browser speech synthesis
    }
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts.onEnd?.();
    return;
  }

  try {
    // Chrome/Edge silently drop utterances spoken in the exact same tick as speechSynthesis.cancel()
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (session !== speakSessionId) return;

    const utterance = new SpeechSynthesisUtterance(text);
    const langMap: Record<SpeakOptions['locale'], string> = {
      en: 'en-US',
      am: 'am-ET',
      om: 'om-ET',
      so: 'so-SO',
    };
    const desiredLang = langMap[opts.locale] || 'en-US';
    const voices = window.speechSynthesis.getVoices();
    const matched =
      voices.find((v) => v.lang.toLowerCase().startsWith(desiredLang.slice(0, 2).toLowerCase())) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      voices.find((v) => v.default);

    utterance.lang = matched ? matched.lang : 'en-US';
    if (matched) utterance.voice = matched;
    utterance.rate = 1.02;

    opts.onEngineUsed?.('browser');
    opts.onStart?.();

    utterance.onend = () => {
      if (session === speakSessionId) opts.onEnd?.();
    };
    utterance.onerror = () => {
      if (session === speakSessionId) opts.onEnd?.();
    };

    try {
      window.speechSynthesis.resume();
    } catch {
      // Ignore resume errors on browsers without paused state
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    opts.onEnd?.();
  }
}
