'use client';

export type KokoroStatus = 'idle' | 'downloading' | 'ready' | 'error';

export interface KokoroVoiceOption {
  id: string;
  label: string;
  accent: 'US' | 'UK';
  gender: 'female' | 'male';
}

/**
 * All 28 English voices included in kokoro-js@1.2.1 (onnx-community/Kokoro-82M-v1.0-ONNX).
 * Voice embeddings are fetched on demand (~500 KB each) and cached by the browser.
 */
export const KOKORO_VOICES: KokoroVoiceOption[] = [
  // US Female (11)
  { id: 'af_heart', label: 'Heart', accent: 'US', gender: 'female' },
  { id: 'af_bella', label: 'Bella', accent: 'US', gender: 'female' },
  { id: 'af_nova', label: 'Nova', accent: 'US', gender: 'female' },
  { id: 'af_sky', label: 'Sky', accent: 'US', gender: 'female' },
  { id: 'af_sarah', label: 'Sarah', accent: 'US', gender: 'female' },
  { id: 'af_nicole', label: 'Nicole', accent: 'US', gender: 'female' },
  { id: 'af_aoede', label: 'Aoede', accent: 'US', gender: 'female' },
  { id: 'af_alloy', label: 'Alloy', accent: 'US', gender: 'female' },
  { id: 'af_jessica', label: 'Jessica', accent: 'US', gender: 'female' },
  { id: 'af_kore', label: 'Kore', accent: 'US', gender: 'female' },
  { id: 'af_river', label: 'River', accent: 'US', gender: 'female' },
  // US Male (9)
  { id: 'am_adam', label: 'Adam', accent: 'US', gender: 'male' },
  { id: 'am_michael', label: 'Michael', accent: 'US', gender: 'male' },
  { id: 'am_echo', label: 'Echo', accent: 'US', gender: 'male' },
  { id: 'am_eric', label: 'Eric', accent: 'US', gender: 'male' },
  { id: 'am_fenrir', label: 'Fenrir', accent: 'US', gender: 'male' },
  { id: 'am_liam', label: 'Liam', accent: 'US', gender: 'male' },
  { id: 'am_onyx', label: 'Onyx', accent: 'US', gender: 'male' },
  { id: 'am_puck', label: 'Puck', accent: 'US', gender: 'male' },
  { id: 'am_santa', label: 'Santa', accent: 'US', gender: 'male' },
  // UK Female (4)
  { id: 'bf_emma', label: 'Emma', accent: 'UK', gender: 'female' },
  { id: 'bf_alice', label: 'Alice', accent: 'UK', gender: 'female' },
  { id: 'bf_isabella', label: 'Isabella', accent: 'UK', gender: 'female' },
  { id: 'bf_lily', label: 'Lily', accent: 'UK', gender: 'female' },
  // UK Male (4)
  { id: 'bm_george', label: 'George', accent: 'UK', gender: 'male' },
  { id: 'bm_daniel', label: 'Daniel', accent: 'UK', gender: 'male' },
  { id: 'bm_fable', label: 'Fable', accent: 'UK', gender: 'male' },
  { id: 'bm_lewis', label: 'Lewis', accent: 'UK', gender: 'male' },
];

export const KOKORO_SPEED_OPTIONS = [
  { value: 0.95, label: '0.95x' },
  { value: 1.05, label: '1.05x' },
  { value: 1.15, label: '1.15x' },
  { value: 1.25, label: '1.25x' },
] as const;

export interface VoicePrefs {
  voiceId: string;
  autoSpeak: boolean;
  speed: number;
  kokoroDownloadedBefore: boolean;
}

const VOICE_PREFS_KEY = 'fayda-kokoro-voice-v1';
const KOKORO_CDN_URL = 'https://cdn.jsdelivr.net/npm/kokoro-js@1/+esm';
const KOKORO_MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const MAX_AUDIO_CACHE_ENTRIES = 28;
const MAX_FIRST_CHUNK_CHARS = 115;
const MAX_CHUNK_CHARS = 180;

const DEFAULT_VOICE_PREFS: VoicePrefs = {
  voiceId: 'af_heart',
  autoSpeak: false,
  speed: 1.05,
  kokoroDownloadedBefore: false,
};

function clampSpeed(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_VOICE_PREFS.speed;
  return Math.max(0.75, Math.min(1.5, num));
}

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
      speed: clampSpeed(parsed.speed),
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
 * voice preloading, warm-up, and streaming sentence synthesis run off the main UI thread.
 * Tracks latestSession so obsolete queued chunks are skipped instantly when interrupted.
 */
const KOKORO_WORKER_SOURCE = `
let tts = null;
let loading = false;
let latestSession = 0;

self.addEventListener('message', async (event) => {
  const msg = event.data || {};
  const { type, id } = msg;

  if (type === 'cancel-session') {
    if (typeof msg.session === 'number' && msg.session > latestSession) {
      latestSession = msg.session;
    }
    return;
  }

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

      // Enable multi-threaded WASM when the page is cross-origin isolated
      try {
        if (
          self.crossOriginIsolated &&
          mod.env &&
          mod.env.backends &&
          mod.env.backends.onnx &&
          mod.env.backends.onnx.wasm
        ) {
          const threads = Math.min(4, Math.max(2, (self.navigator && self.navigator.hardwareConcurrency) || 2));
          mod.env.backends.onnx.wasm.numThreads = threads;
        }
      } catch {
        // Keep single-threaded default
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
            pct: Math.min(97, Math.max(5, avg)),
            label: shortName,
          });
        },
      });

      // Warm up ONNX graph with a tiny utterance so the first real reply responds quickly
      try {
        self.postMessage({ type: 'progress', pct: 98, label: 'Warming up voice...' });
        const warmVoice = msg.voice || 'af_heart';
        await tts.generate('Hi.', { voice: warmVoice, speed: 1.05 });
      } catch {
        // Warm-up failure should not block model readiness
      }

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

  if (type === 'preload-voice') {
    if (!tts || !msg.voice) return;
    try {
      if (typeof tts.get_voice_style === 'function') {
        await tts.get_voice_style(msg.voice);
      } else {
        await tts.generate('Hi.', { voice: msg.voice, speed: 1.05 });
      }
      self.postMessage({ type: 'voice-preloaded', voice: msg.voice });
    } catch {
      // Ignore preload errors; actual generation will surface or fallback cleanly
    }
    return;
  }

  if (type === 'generate') {
    if (!tts) {
      self.postMessage({ type: 'generate-error', id, error: 'Model not loaded.' });
      return;
    }
    if (typeof msg.session === 'number' && msg.session < latestSession) {
      self.postMessage({ type: 'generate-error', id, error: 'Superseded.' });
      return;
    }
    try {
      const output = await tts.generate(msg.text, {
        voice: msg.voice || 'af_heart',
        speed: msg.speed || 1.05,
      });
      if (typeof msg.session === 'number' && msg.session < latestSession) {
        self.postMessage({ type: 'generate-error', id, error: 'Superseded.' });
        return;
      }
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
const audioCache = new Map<string, ArrayBuffer>();

let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let speakSessionId = 0;

export function isKokoroLoaded(): boolean {
  return workerReady && worker !== null;
}

function getCachedAudio(key: string): ArrayBuffer | null {
  const hit = audioCache.get(key);
  if (!hit) return null;
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit;
}

function setCachedAudio(key: string, buffer: ArrayBuffer) {
  if (buffer.byteLength > 2_500_000) return;
  if (audioCache.has(key)) audioCache.delete(key);
  audioCache.set(key, buffer);
  if (audioCache.size > MAX_AUDIO_CACHE_ENTRIES) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) audioCache.delete(oldestKey);
  }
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
 * Splits text into short natural chunks so Kokoro starts playing the first sentence fast
 * while synthesizing subsequent sentences in the background.
 */
function splitTextForStreaming(text: string): string[] {
  const rawSentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences) {
    const limit = chunks.length === 0 ? MAX_FIRST_CHUNK_CHARS : MAX_CHUNK_CHARS;
    if (sentence.length <= limit) {
      chunks.push(sentence);
      continue;
    }

    const clauses = sentence
      .split(/(?<=[,;:])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);
    let current = '';
    for (const clause of clauses) {
      const targetLimit = chunks.length === 0 && !current ? MAX_FIRST_CHUNK_CHARS : MAX_CHUNK_CHARS;
      if (!current) {
        current = clause;
      } else if (`${current} ${clause}`.length <= targetLimit) {
        current = `${current} ${clause}`;
      } else {
        chunks.push(current);
        current = clause;
      }
    }
    if (current) {
      if (current.length <= MAX_CHUNK_CHARS) {
        chunks.push(current);
      } else {
        const words = current.split(/\s+/);
        let line = '';
        for (const word of words) {
          const cap = chunks.length === 0 ? MAX_FIRST_CHUNK_CHARS : MAX_CHUNK_CHARS;
          if (`${line} ${word}`.trim().length <= cap) {
            line = `${line} ${word}`.trim();
          } else {
            if (line) chunks.push(line);
            line = word;
          }
        }
        if (line) chunks.push(line);
      }
    }
  }

  return chunks.length > 0 ? chunks : [text];
}

/**
 * Checks whether the string contains Ge'ez (Amharic) script, which Kokoro-82M does not natively speak.
 */
function hasNonLatinEthiopicScript(text: string): boolean {
  return /[\u1200-\u137F]/.test(text);
}

/**
 * Downloads and initializes Kokoro-82M (q8 ONNX, ~88 MB) inside a background Web Worker,
 * warming up the selected voice immediately so replies start speaking faster.
 */
export async function downloadKokoroModel(
  onProgress?: (pct: number, label: string) => void,
  initialVoiceId = 'af_heart'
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

    instance.postMessage({ type: 'load', id, voice: initialVoiceId });
  });

  return loadPromise;
}

/**
 * Fetches a Kokoro voice embedding in the background when the user switches voices in the dropdown.
 */
export function preloadKokoroVoice(voiceId: string) {
  if (!workerReady || !worker || !voiceId) return;
  try {
    worker.postMessage({ type: 'preload-voice', voice: voiceId });
  } catch {
    // Ignore preload failures
  }
}

export function cancelKokoroDownload() {
  if (!workerReady) {
    terminateWorker('Download cancelled.');
  }
}

export function stopSpeaking() {
  speakSessionId += 1;
  if (worker) {
    try {
      worker.postMessage({ type: 'cancel-session', session: speakSessionId });
    } catch {
      // Ignore
    }
  }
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
  audioCache.clear();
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

async function generateKokoroChunk(
  text: string,
  voiceId: string,
  speed: number,
  session: number
): Promise<ArrayBuffer> {
  const safeVoice = voiceId || 'af_heart';
  const safeSpeed = clampSpeed(speed);
  const cacheKey = `${safeVoice}|${safeSpeed.toFixed(2)}|${text}`;
  const cached = getCachedAudio(cacheKey);
  if (cached) return cached;

  if (!workerReady || !worker) {
    throw new Error('Kokoro voice worker is not ready.');
  }
  const instance = worker;
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const id = ++requestCounter;
    const timeoutId = setTimeout(() => {
      pendingRequests.delete(id);
      reject(new Error('Voice generation timed out.'));
    }, 20_000);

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
      session,
      text,
      voice: safeVoice,
      speed: safeSpeed,
    });
  });

  setCachedAudio(cacheKey, buffer);
  return buffer;
}

function playWavBuffer(buffer: ArrayBuffer, session: number): Promise<void> {
  return new Promise<void>((resolve) => {
    if (session !== speakSessionId) {
      resolve();
      return;
    }
    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeAudioEl = audio;
    activeAudioUrl = url;

    const cleanup = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      if (activeAudioUrl === url) activeAudioUrl = null;
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
      resolve();
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;
    audio.play().catch(cleanup);
  });
}

async function getBrowserVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const immediate = window.speechSynthesis.getVoices();
  if (immediate.length > 0) return immediate;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener('voiceschanged', finish);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener('voiceschanged', finish);
    setTimeout(finish, 180);
  });
}

const FEMALE_VOICE_HINTS =
  /female|zira|aria|jenny|samantha|victoria|karen|tessa|moira|sonia|libby|hazel|kate|serena|susan|eva|catherine|allison|ava|melina|sara|emma|bella|sky|heart|alloy|nova|nicole|aoede|alice|isabella|lily/i;
const MALE_VOICE_HINTS =
  /male|david|mark|guy|ryan|daniel|oliver|george|alex|fred|tom|aaron|nathan|arthur|gordon|lee|eric|adam|michael|echo|liam|onyx|puck|fable|lewis|fenrir/i;

function pickBrowserVoice(
  voices: SpeechSynthesisVoice[],
  locale: SpeakOptions['locale'],
  selectedVoiceId: string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  if (locale === 'am') {
    return (
      voices.find((v) => v.lang.toLowerCase().startsWith('am')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      voices[0]
    );
  }

  const meta = KOKORO_VOICES.find((v) => v.id === selectedVoiceId);
  const targetLangPrefix = meta?.accent === 'UK' ? 'en-gb' : 'en-us';
  const wantFemale = meta ? meta.gender === 'female' : true;

  const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = enVoices.length > 0 ? enVoices : voices;
  const accentPool = pool.filter((v) => v.lang.toLowerCase().startsWith(targetLangPrefix));
  const searchPool = accentPool.length > 0 ? accentPool : pool;

  const genderHint = wantFemale ? FEMALE_VOICE_HINTS : MALE_VOICE_HINTS;
  const otherHint = wantFemale ? MALE_VOICE_HINTS : FEMALE_VOICE_HINTS;

  const genderMatches = searchPool.filter(
    (v) => genderHint.test(v.name) && !(otherHint.test(v.name) && !wantFemale)
  );
  if (genderMatches.length > 0) {
    const idx = Math.max(0, KOKORO_VOICES.findIndex((v) => v.id === selectedVoiceId));
    return genderMatches[idx % genderMatches.length];
  }

  const fallbackAccent = accentPool.length > 0 ? accentPool : pool;
  return fallbackAccent.find((v) => v.default) || fallbackAccent[0];
}

export interface SpeakOptions {
  voiceId: string;
  locale: 'en' | 'am' | 'om' | 'so';
  speed?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onEngineUsed?: (engine: 'kokoro' | 'browser') => void;
}

/**
 * Speaks text using sentence-streamed Kokoro neural synthesis off the main thread when loaded
 * (for Latin/English replies), prefetching the next sentence while the current one plays.
 * Falls back immediately to browser speech synthesis matching the chosen accent & gender.
 */
export async function speakWithBestVoice(rawText: string, opts: SpeakOptions): Promise<void> {
  stopSpeaking();
  const session = speakSessionId;
  const text = cleanTextForSpeech(rawText);
  if (!text) {
    opts.onEnd?.();
    return;
  }

  const speed = clampSpeed(opts.speed);
  const canUseKokoro =
    workerReady && worker !== null && !hasNonLatinEthiopicScript(text);

  if (canUseKokoro) {
    const chunks = splitTextForStreaming(text);
    let started = false;
    try {
      let currentPromise = generateKokoroChunk(chunks[0], opts.voiceId, speed, session);

      for (let i = 0; i < chunks.length; i += 1) {
        const buffer = await currentPromise;
        if (session !== speakSessionId) return;

        const nextPromise =
          i + 1 < chunks.length
            ? generateKokoroChunk(chunks[i + 1], opts.voiceId, speed, session).catch(() => null)
            : null;

        if (!started) {
          started = true;
          opts.onEngineUsed?.('kokoro');
          opts.onStart?.();
        }

        await playWavBuffer(buffer, session);
        if (session !== speakSessionId) return;

        if (nextPromise) {
          const prefetched = await nextPromise;
          if (!prefetched) break;
          currentPromise = Promise.resolve(prefetched);
        }
      }

      if (session === speakSessionId) {
        stopSpeaking();
        opts.onEnd?.();
      }
      return;
    } catch {
      if (session !== speakSessionId) return;
      if (started) {
        stopSpeaking();
        opts.onEnd?.();
        return;
      }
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

    const voices = await getBrowserVoices();
    if (session !== speakSessionId) return;

    const utterance = new SpeechSynthesisUtterance(text);
    const matched = pickBrowserVoice(voices, opts.locale, opts.voiceId);
    const meta = KOKORO_VOICES.find((v) => v.id === opts.voiceId);

    utterance.lang = matched ? matched.lang : meta?.accent === 'UK' ? 'en-GB' : 'en-US';
    if (matched) utterance.voice = matched;
    utterance.rate = speed;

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
