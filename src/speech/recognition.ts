import { logSpeech } from './diagnostics';
import {
  RECOGNITION_SETTLE_MS,
  SILENCE_AFTER_SPEECH_MS,
  WAIT_FOR_SPEECH_MS,
  decideRecognitionFailure,
  formatSpeechDebug,
  pickRecognitionService,
} from './recognitionPlan';
import { stopSpeaking } from './speak';

export type SpeechSupport = 'web' | 'native' | 'none';

export type SpeechCallbacks = {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string, code?: string, debug?: string) => void;
  onEnd: () => void;
};

export type SpeechSession = { stop: () => void };

export type SpeechStartOptions = { hints?: string[] };

type WebResult = { isFinal: boolean; 0?: { transcript?: string } };

type WebRecognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((event: { resultIndex: number; results: ArrayLike<WebResult> }) => void) | null;
  onerror: ((event: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
};

type NativeResult = {
  isFinal?: boolean;
  results?: Array<{ transcript?: string }>;
  error?: string;
  message?: string;
  code?: number;
};

type NativeModule = {
  isRecognitionAvailable?: () => boolean;
  getSpeechRecognitionServices?: () => string[];
  getDefaultRecognitionService?: () => { packageName?: string } | string;
  getPermissionsAsync?: () => Promise<{ granted?: boolean; status?: string }>;
  requestPermissionsAsync?: () => Promise<{ granted?: boolean; status?: string }>;
  start: (options: Record<string, unknown>) => void;
  stop: () => void;
  abort?: () => void;
  addListener?: (event: string, listener: (payload: NativeResult) => void) => { remove: () => void };
};

function webConstructor(): (new () => WebRecognition) | null {
  const host = globalThis as typeof globalThis & {
    SpeechRecognition?: new () => WebRecognition;
    webkitSpeechRecognition?: new () => WebRecognition;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

function loadNativeModule(): NativeModule | null {
  try {
    const loaded = require('expo-speech-recognition') as { ExpoSpeechRecognitionModule?: NativeModule };
    const candidate = loaded.ExpoSpeechRecognitionModule ?? null;
    if (!candidate || typeof candidate.start !== 'function') return null;
    return candidate;
  } catch {
    return null;
  }
}

export function speechSupport(): SpeechSupport {
  if (webConstructor()) return 'web';
  if (loadNativeModule()) return 'native';
  return 'none';
}

function germanSpeechError(code: string | undefined): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Das Mikrofon ist nicht freigegeben.';
    case 'no-speech':
    case 'speech-timeout':
      return 'Ich habe nichts gehört.';
    case 'network':
      return 'Die Spracherkennung braucht gerade eine Verbindung.';
    case 'audio-capture':
      return 'Kein Mikrofon gefunden.';
    case 'busy':
      return 'Die Erkennung war noch belegt.';
    case 'client':
      return 'Die Erkennung hat abgebrochen.';
    default:
      return 'Spracherkennung gerade nicht möglich.';
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultServiceName(native: NativeModule): string {
  try {
    const value = native.getDefaultRecognitionService?.();
    if (!value) return '';
    if (typeof value === 'string') return value;
    return value.packageName ?? '';
  } catch {
    return '';
  }
}

export async function readSpeechDiagnostics(): Promise<{
  services: string[];
  defaultService: string;
  chosen: string | null;
  permission: string;
  available: boolean;
}> {
  const native = loadNativeModule();
  if (!native) return { services: [], defaultService: '', chosen: null, permission: 'kein Modul', available: false };
  let services: string[] = [];
  try {
    services = native.getSpeechRecognitionServices?.() ?? [];
  } catch (error) {
    services = [`Fehler: ${error instanceof Error ? error.message : 'Dienste'}`];
  }
  let permission = 'unbekannt';
  try {
    const status = await native.getPermissionsAsync?.();
    permission = status?.granted ? 'erteilt' : (status?.status ?? 'nicht erteilt');
  } catch {
    permission = 'Abfrage fehlgeschlagen';
  }
  let available = true;
  try {
    if (native.isRecognitionAvailable) available = native.isRecognitionAvailable();
  } catch {
    available = false;
  }
  return { services, defaultService: defaultServiceName(native), chosen: pickRecognitionService(services), permission, available };
}

function startWeb(callbacks: SpeechCallbacks, hints: string[]): SpeechSession | null {
  const Ctor = webConstructor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = 'de-DE';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  const withHints = recognition as WebRecognition & { contextualStrings?: string[] };
  if (hints.length > 0) withHints.contextualStrings = hints;
  recognition.onresult = (event) => {
    let text = '';
    let isFinal = false;
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      text += result?.[0]?.transcript ?? '';
      if (result?.isFinal) isFinal = true;
    }
    const spoken = text.trim();
    if (!spoken) return;
    if (isFinal) callbacks.onFinal(spoken);
    else callbacks.onPartial(spoken);
  };
  recognition.onerror = (event) => {
    const debug = formatSpeechDebug(event.error, undefined, event.message);
    logSpeech('error', debug);
    callbacks.onError(germanSpeechError(event.error), event.error, debug);
  };
  recognition.onend = () => callbacks.onEnd();
  try {
    recognition.start();
  } catch {
    callbacks.onError(germanSpeechError(undefined), 'client', 'client');
    callbacks.onEnd();
    return null;
  }
  return {
    stop: () => {
      try {
        recognition.abort?.();
        recognition.stop();
      } catch {
        // The recognizer may already be stopped.
      }
    },
  };
}

function nativeOptions(hints: string[], service: string | null): Record<string, unknown> {
  return {
    lang: 'de-DE',
    interimResults: true,
    continuous: true,
    maxAlternatives: 1,
    addsPunctuation: false,
    contextualStrings: hints,
    ...(service ? { androidRecognitionServicePackage: service } : {}),
    androidIntentOptions: {
      EXTRA_LANGUAGE_MODEL: 'free_form',
      EXTRA_LANGUAGE: 'de-DE',
      EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 1800,
      EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: SILENCE_AFTER_SPEECH_MS,
      EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS: WAIT_FOR_SPEECH_MS,
    },
  };
}

async function startNative(callbacks: SpeechCallbacks, hints: string[]): Promise<SpeechSession | null> {
  const native = loadNativeModule();
  if (!native) return null;
  const speech = native;
  stopSpeaking();
  try {
    const existing = await native.getPermissionsAsync?.();
    if (existing?.granted === false && native.requestPermissionsAsync) {
      const permission = await native.requestPermissionsAsync();
      logSpeech('permission', permission.granted ? 'erteilt' : (permission.status ?? 'abgelehnt'));
      if (permission.granted === false) {
        const debug = formatSpeechDebug('not-allowed', 9, permission.status);
        callbacks.onError(germanSpeechError('not-allowed'), 'not-allowed', debug);
        callbacks.onEnd();
        return null;
      }
    }
  } catch (error) {
    logSpeech('permission', error instanceof Error ? error.message : 'Fehler');
  }

  const services = native.getSpeechRecognitionServices?.() ?? [];
  const service = pickRecognitionService(services);
  logSpeech('start', service || defaultServiceName(native) || 'Standarddienst');
  try {
    speech.abort?.();
  } catch {
    // Nothing was listening.
  }
  await wait(RECOGNITION_SETTLE_MS);

  const options = nativeOptions(hints, service);
  let delivered = false;
  let stopRequested = false;
  let heard = '';
  let instantFails = 0;
  const openedAt = Date.now();
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  const subscriptions = ['result', 'error', 'end'].map((eventName) => {
    if (!native.addListener) return null;
    return native.addListener(eventName, (payload) => {
      if (eventName === 'error' || eventName === 'nomatch') {
        onNativeError(payload);
        return;
      }
      if (eventName === 'end') {
        if (stopRequested || delivered) return;
        if (heard.trim()) finish(heard.trim());
        return;
      }
      const transcript = payload.results?.[0]?.transcript?.trim() ?? '';
      if (!transcript) return;
      if (payload.isFinal) {
        heard = transcript;
        logSpeech('final', transcript);
        finish(transcript);
        return;
      }
      if (transcript === heard) return;
      heard = transcript;
      logSpeech('partial', transcript);
      callbacks.onPartial(transcript);
      armSilence();
    });
  });

  const waitTimer = setTimeout(() => {
    if (!delivered && !heard.trim()) {
      fail('no-speech', undefined, 'keine Sprache in 8 s');
    }
  }, WAIT_FOR_SPEECH_MS);

  function clearSilence() {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = null;
  }

  function armSilence() {
    clearSilence();
    silenceTimer = setTimeout(() => {
      if (heard.trim()) finish(heard.trim());
    }, SILENCE_AFTER_SPEECH_MS);
  }

  function finish(text: string) {
    if (delivered) return;
    delivered = true;
    stopRequested = true;
    clearSilence();
    clearTimeout(waitTimer);
    if (restartTimer) clearTimeout(restartTimer);
    try {
      speech.abort?.();
    } catch {
      // Already stopped.
    }
    callbacks.onFinal(text);
  }

  function fail(code: string | undefined, nativeCode: number | undefined, message?: string) {
    if (delivered) return;
    delivered = true;
    stopRequested = true;
    clearSilence();
    clearTimeout(waitTimer);
    if (restartTimer) clearTimeout(restartTimer);
    const debug = formatSpeechDebug(code, nativeCode, message);
    logSpeech('error', debug);
    try {
      speech.abort?.();
    } catch {
      // Already stopped.
    }
    callbacks.onError(germanSpeechError(code), code, debug);
    callbacks.onEnd();
  }

  function onNativeError(payload: NativeResult) {
    const code = payload.error || (payload.message ? 'unknown' : 'no-speech');
    if (code === 'aborted' || stopRequested || delivered) return;
    const elapsed = Date.now() - openedAt;
    const nextInstant = elapsed < 800 ? instantFails + 1 : instantFails;
    const decision = decideRecognitionFailure({ error: code, elapsedMs: elapsed, heard: Boolean(heard.trim()), instantFails: nextInstant });
    instantFails = nextInstant;
    logSpeech('event', formatSpeechDebug(code, payload.code, payload.message));
    if (decision === 'retry') {
      restart();
      return;
    }
    fail(code, payload.code, payload.message);
  }

  function restart() {
    if (restartTimer || delivered || stopRequested) return;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (delivered || stopRequested) return;
      logSpeech('retry', service || 'Standarddienst');
      try {
        speech.abort?.();
      } catch {
        // The previous session already ended.
      }
      setTimeout(() => {
        if (delivered || stopRequested) return;
        try {
          speech.start(options);
        } catch (error) {
          fail('client', 5, error instanceof Error ? error.message : 'start');
        }
      }, RECOGNITION_SETTLE_MS);
    }, 50);
  }

  try {
    speech.start(options);
  } catch (error) {
    fail('client', 5, error instanceof Error ? error.message : 'start');
    for (const subscription of subscriptions) subscription?.remove();
    return null;
  }

  return {
    stop: () => {
      stopRequested = true;
      delivered = true;
      clearSilence();
      clearTimeout(waitTimer);
      if (restartTimer) clearTimeout(restartTimer);
      for (const subscription of subscriptions) subscription?.remove();
      try {
        speech.abort?.();
      } catch {
        // Already stopped.
      }
    },
  };
}

export async function startSpeech(callbacks: SpeechCallbacks, options: SpeechStartOptions = {}): Promise<SpeechSession | null> {
  const hints = options.hints ?? [];
  const web = startWeb(callbacks, hints);
  if (web) return web;
  return startNative(callbacks, hints);
}
