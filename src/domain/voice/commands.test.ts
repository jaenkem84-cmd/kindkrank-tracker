import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { matchVoiceCommand } from './commands';
import { decideRecognitionFailure, formatSpeechDebug, pickRecognitionService } from '../../speech/recognitionPlan';
import { limitQuestion, speakClock, spokenSavePrompt, temperatureDetail } from './spoken';

describe('Sprachbefehle', () => {
  it('erkennt ja, speichern, nein, abbrechen und rückgängig', () => {
    assert.equal(matchVoiceCommand('Ja'), 'save');
    assert.equal(matchVoiceCommand('speichern'), 'save');
    assert.equal(matchVoiceCommand('nein'), 'cancel');
    assert.equal(matchVoiceCommand('abbrechen'), 'cancel');
    assert.equal(matchVoiceCommand('Rückgängig'), 'undo');
    assert.equal(matchVoiceCommand('trotzdem'), 'anyway');
    assert.equal(matchVoiceCommand('beenden'), 'stop');
  });

  it('lässt Messwerte in Ruhe', () => {
    assert.equal(matchVoiceCommand('Anna 38,5'), null);
    assert.equal(matchVoiceCommand('ja 38,5'), null);
    assert.equal(matchVoiceCommand('Temperatur 37,8'), null);
  });
});

describe('Vorlesen', () => {
  it('spricht die Bestätigung wie vereinbart', () => {
    const detail = temperatureDetail(38.5, 'rektal');
    assert.equal(detail, '38,5 Grad rektal');
    assert.equal(speakClock('01:52'), '1:52 Uhr');
    assert.equal(spokenSavePrompt('Anna', detail, '1:52 Uhr'), 'Anna, 38,5 Grad rektal, 1:52 Uhr. Speichern?');
    assert.equal(
      limitQuestion({ medicationName: 'Ibuprofen', minIntervalHours: 6, nextCount: 4, tooSoon: false, exceedsMax: true }),
      'Ibuprofen wäre die vierte Gabe in 24 Stunden. Trotzdem eintragen?',
    );
    assert.equal(
      limitQuestion({ medicationName: 'Ibuprofen', minIntervalHours: 6, nextCount: 2, tooSoon: true, exceedsMax: false }),
      'Der Mindestabstand von 6 Stunden ist noch nicht erreicht. Trotzdem eintragen?',
    );
  });
});

describe('Spracherkennung auf dem Gerät', () => {
  it('nimmt den Google-Dienst und nicht die Vorlese-App', () => {
    assert.equal(
      pickRecognitionService(['com.google.android.tts', 'com.google.android.as', 'com.google.android.googlequicksearchbox']),
      'com.google.android.googlequicksearchbox',
    );
    assert.equal(pickRecognitionService(['com.samsung.android.bixby.agent']), 'com.samsung.android.bixby.agent');
  });

  it('zeigt den echten Fehlercode und wiederholt nur den ersten Sofortabbruch', () => {
    assert.match(formatSpeechDebug('client', 5, 'busy'), /client · 5 · ERROR_CLIENT/);
    assert.equal(decideRecognitionFailure({ error: 'client', elapsedMs: 200, heard: false, instantFails: 1 }), 'retry');
    assert.equal(decideRecognitionFailure({ error: 'no-speech', elapsedMs: 300, heard: false, instantFails: 2 }), 'report');
    assert.equal(decideRecognitionFailure({ error: 'no-speech', elapsedMs: 8100, heard: false, instantFails: 0 }), 'report');
    assert.equal(decideRecognitionFailure({ error: 'not-allowed', elapsedMs: 100, heard: false, instantFails: 0 }), 'report');
  });
});
