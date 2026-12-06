const fs = require('fs');
const path = require('path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

const INSTALL_ACTIVITY = '.InstallSprachbefehlActivity';
const MARKER = 'kindkrank-sprachbefehl';

const INSTALLER_SOURCE = `package de.kindkrank.tracker;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

/** Copies the embedded companion APK and opens the system installer. */
public class InstallSprachbefehlActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            File out = new File(getCacheDir(), "famcare_sprachbefehl.apk");
            try (InputStream input = getAssets().open("famcare_sprachbefehl.apk");
                 FileOutputStream output = new FileOutputStream(out)) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    output.write(buffer, 0, read);
                }
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".sprachbefehl", out);
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(uri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(install);
        } catch (Exception error) {
            Toast.makeText(this, "FamCare Sprachbefehl konnte nicht geöffnet werden.", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
`;

function addInstaller(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const activities = application.activity ?? [];
  if (!activities.some((item) => item.$?.['android:name'] === INSTALL_ACTIVITY)) {
    activities.push({
      $: {
        'android:name': INSTALL_ACTIVITY,
        'android:exported': 'true',
        'android:excludeFromRecents': 'true',
        'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
      },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
          category: [
            { $: { 'android:name': 'android.intent.category.DEFAULT' } },
            { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
          ],
          data: [{ $: { 'android:scheme': 'kindkrankinstall', 'android:host': 'sprachbefehl' } }],
        },
      ],
    });
    application.activity = activities;
  }
  const providers = application.provider ?? [];
  if (!providers.some((item) => item.$?.['android:authorities'] === '${applicationId}.sprachbefehl')) {
    providers.push({
      $: {
        'android:name': 'androidx.core.content.FileProvider',
        'android:authorities': '${applicationId}.sprachbefehl',
        'android:exported': 'false',
        'android:grantUriPermissions': 'true',
      },
      'meta-data': [
        {
          $: {
            'android:name': 'android.support.FILE_PROVIDER_PATHS',
            'android:resource': '@xml/sprachbefehl_paths',
          },
        },
      ],
    });
    application.provider = providers;
  }
  const permissions = manifest.manifest['uses-permission'] ?? [];
  if (!permissions.some((item) => item.$?.['android:name'] === 'android.permission.REQUEST_INSTALL_PACKAGES')) {
    permissions.push({ $: { 'android:name': 'android.permission.REQUEST_INSTALL_PACKAGES' } });
    manifest.manifest['uses-permission'] = permissions;
  }
  return manifest;
}

function gradleHook() {
  return `
// ${MARKER}-gradle
def sprachbefehlAssets = layout.buildDirectory.dir("generated/sprachbefehlAssets")
android.sourceSets.main.assets.srcDir(sprachbefehlAssets)
def copySprachbefehlApk = tasks.register("copySprachbefehlApk", Copy) {
    dependsOn ":sprachbefehl:assembleRelease"
    from("\${rootProject.projectDir}/sprachbefehl/build/outputs/apk/release")
    include "*.apk"
    into(sprachbefehlAssets)
    rename { "famcare_sprachbefehl.apk" }
}
tasks.configureEach { task ->
    if (task.name.startsWith("merge") && task.name.endsWith("Assets")) {
        task.dependsOn(copySprachbefehlApk)
    }
}
`;
}

function withSprachbefehl(config) {
  config = withAndroidManifest(config, (mod) => {
    addInstaller(mod.modResults);
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const androidRoot = mod.modRequest.platformProjectRoot;
      const projectRoot = mod.modRequest.projectRoot;
      const source = path.join(projectRoot, 'companion/sprachbefehl');
      const target = path.join(androidRoot, 'sprachbefehl');
      fs.cpSync(source, target, { recursive: true });
      const javaDir = path.join(androidRoot, 'app/src/main/java/de/kindkrank/tracker');
      fs.mkdirSync(javaDir, { recursive: true });
      fs.writeFileSync(path.join(javaDir, 'InstallSprachbefehlActivity.java'), INSTALLER_SOURCE);
      const xmlDir = path.join(androidRoot, 'app/src/main/res/xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(xmlDir, 'sprachbefehl_paths.xml'),
        `<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="sprachbefehl" path="." />
</paths>
`,
      );
      const settingsPath = path.join(androidRoot, 'settings.gradle');
      if (fs.existsSync(settingsPath)) {
        const settings = fs.readFileSync(settingsPath, 'utf8');
        if (!settings.includes(MARKER)) {
          fs.appendFileSync(settingsPath, `\n// ${MARKER}-include\ninclude ':sprachbefehl'\nproject(':sprachbefehl').projectDir = new File(rootProject.projectDir, 'sprachbefehl')\n`);
        }
      }
      const appGradle = path.join(androidRoot, 'app/build.gradle');
      if (fs.existsSync(appGradle)) {
        const gradle = fs.readFileSync(appGradle, 'utf8');
        if (!gradle.includes(`${MARKER}-gradle`)) fs.appendFileSync(appGradle, gradleHook());
      }
      return mod;
    },
  ]);

  return config;
}

module.exports = withSprachbefehl;
module.exports.addInstaller = addInstaller;
module.exports.INSTALLER_SOURCE = INSTALLER_SOURCE;
module.exports.gradleHook = gradleHook;
