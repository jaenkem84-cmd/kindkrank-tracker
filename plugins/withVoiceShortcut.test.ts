import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const shortcut = require('./withVoiceShortcut.js') as {
  buildShortcutsXml: (packageName: string) => string;
  buildFeatureSynonymsXml: () => string;
};
const sprachbefehl = require('./withSprachbefehl.js') as {
  addInstaller: (manifest: { manifest: { 'uses-permission'?: Array<{ $: Record<string, string> }> } }) => void;
  INSTALLER_SOURCE: string;
  gradleHook: () => string;
};
const { SWIFT } = require('./withVoiceIntent.js') as { SWIFT: string };
const { buildShortcutsXml, buildFeatureSynonymsXml } = shortcut;

describe('Android-Sprachverknüpfung', () => {
  it('öffnet kindkrank://voice und nennt die Funktion Spracheingabe', () => {
    const xml = buildShortcutsXml('de.kindkrank.tracker');
    assert.match(xml, /actions\.intent\.OPEN_APP_FEATURE/);
    assert.match(xml, /kindkrank:\/\/voice/);
    assert.match(xml, /de\.kindkrank\.tracker\.MainActivity/);
    assert.match(xml, /voice_feature_synonyms/);
    const synonyms = buildFeatureSynonymsXml();
    assert.match(synonyms, /<item>Spracheingabe<\/item>/);
    assert.match(synonyms, /<item>voice input<\/item>/);
  });

  it('installiert FamCare Sprachbefehl als eigene App und öffnet kindkrank://voice', () => {
    const manifest = fsRead('companion/sprachbefehl/src/main/AndroidManifest.xml');
    const activity = fsRead('companion/sprachbefehl/src/main/java/de/kindkrank/sprachbefehl/OpenVoiceActivity.java');
    assert.match(manifest, /android:label="FamCare Sprachbefehl"/);
    assert.match(manifest, /android.intent.category.LAUNCHER/);
    assert.match(activity, /kindkrank:\/\/voice/);
    assert.match(activity, /de\.kindkrank\.tracker/);
    assert.match(sprachbefehl.INSTALLER_SOURCE, /famcare_sprachbefehl.apk/);
    assert.match(sprachbefehl.gradleHook(), /assembleRelease/);
    const mod = {
      manifest: {
        'uses-permission': [] as Array<{ $: Record<string, string> }>,
        application: [{ $: { 'android:name': '.MainApplication' }, activity: [] as unknown[] }],
      },
    };
    sprachbefehl.addInstaller(mod);
    const application = mod.manifest.application[0] as { activity: Array<{ $: Record<string, string> }> };
    assert.equal(application.activity[0].$['android:name'], '.InstallSprachbefehlActivity');
    assert.ok(mod.manifest['uses-permission'].some((item) => item.$['android:name'] === 'android.permission.REQUEST_INSTALL_PACKAGES'));
  });

  it('nennt den Siri-Kurzbefehl FamCare Sprachbefehl', () => {
    assert.match(SWIFT, /FamCare Sprachbefehl/);
    assert.match(SWIFT, /kindkrank:\/\/voice/);
    assert.match(SWIFT, /applicationName/);
  });
});

function fsRead(relative: string): string {
  const { readFileSync } = require('node:fs') as typeof import('node:fs');
  const { join } = require('node:path') as typeof import('node:path');
  return readFileSync(join(__dirname, '..', relative), 'utf8');
}
