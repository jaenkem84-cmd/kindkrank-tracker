/** How long the mic stays open while nobody has spoken yet. */
export const WAIT_FOR_SPEECH_MS = 8000;
/** Silence after the last interim result before the phrase is saved. */
export const SILENCE_AFTER_SPEECH_MS = 1700;
/** Pause after TTS or a previous recognizer so Android can release the microphone. */
export const RECOGNITION_SETTLE_MS = 400;

export const PREFERRED_RECOGNITION_SERVICES = [
  'com.google.android.googlequicksearchbox',
  'com.google.android.as',
];

const ANDROID_ERROR_NAMES: Record<number, string> = {
  1: 'ERROR_NETWORK_TIMEOUT',
  2: 'ERROR_NETWORK',
  3: 'ERROR_AUDIO',
  4: 'ERROR_SERVER',
  5: 'ERROR_CLIENT',
  6: 'ERROR_SPEECH_TIMEOUT',
  7: 'ERROR_NO_MATCH',
  8: 'ERROR_RECOGNIZER_BUSY',
  9: 'ERROR_INSUFFICIENT_PERMISSIONS',
};

/** Prefer the Google app, then on-device Google. Skip TTS packages; they are not recognizers. */
export function pickRecognitionService(services: string[]): string | null {
  const available = services.filter((item) => item && !item.endsWith('.tts'));
  for (const preferred of PREFERRED_RECOGNITION_SERVICES) {
    if (available.includes(preferred)) return preferred;
  }
  const google = available.find((item) => item.startsWith('com.google.android.'));
  return google ?? available[0] ?? null;
}

export function isSilenceError(code: string | undefined): boolean {
  return code === 'no-speech' || code === 'speech-timeout';
}

export function formatSpeechDebug(error?: string, nativeCode?: number, message?: string): string {
  const parts = [error?.trim() ?? ''];
  if (typeof nativeCode === 'number' && nativeCode >= 0) {
    parts.push(String(nativeCode));
    const name = ANDROID_ERROR_NAMES[nativeCode];
    if (name) parts.push(name);
  }
  if (message?.trim()) parts.push(message.trim());
  return parts.filter(Boolean).join(' · ');
}

/**
 * An immediate no-speech or busy error is retried once without telling the parent.
 * A second instant failure, or any failure after the 8 s window, is shown with its code.
 */
export function decideRecognitionFailure(input: {
  error: string;
  elapsedMs: number;
  heard: boolean;
  instantFails: number;
}): 'retry' | 'report' {
  if (input.heard || input.error === 'aborted') return 'report';
  const recoverable = isSilenceError(input.error) || input.error === 'busy' || input.error === 'client';
  if (!recoverable) return 'report';
  if (input.elapsedMs >= WAIT_FOR_SPEECH_MS || input.instantFails >= 2) return 'report';
  return 'retry';
}
