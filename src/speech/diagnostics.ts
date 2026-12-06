export type SpeechLogEntry = { at: string; kind: string; detail: string };

const entries: SpeechLogEntry[] = [];

export function logSpeech(kind: string, detail: string): void {
  const at = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  entries.push({ at, kind, detail });
  if (entries.length > 30) entries.shift();
}

export function speechLog(): SpeechLogEntry[] {
  return entries.slice();
}

export function formatSpeechLog(items: SpeechLogEntry[]): string {
  if (items.length === 0) return 'Noch keine Ereignisse.';
  return items.map((item) => `${item.at} ${item.kind} ${item.detail}`).join('\n');
}
