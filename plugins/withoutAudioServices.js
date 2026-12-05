// Custom Expo config plugin that removes expo-audio's two foreground services
// from the final AndroidManifest.
//
// Why: expo-audio's own library manifest declares AudioControlsService
// (foregroundServiceType mediaPlayback, for lock-screen media controls) and
// AudioRecordingService (foregroundServiceType microphone). Android merges
// library manifests into the app at build time, so both end up in Card Night
// even though it only plays short sound effects. Google Play then asks for a
// foreground-service declaration for a feature the app does not have
// (notes/issues/LAUNCH-5.md).
//
// The matching permissions (FOREGROUND_SERVICE, FOREGROUND_SERVICE_MEDIA_PLAYBACK,
// RECORD_AUDIO) are removed through `android.blockedPermissions` in app.json.
// Library entries can only be removed with a tools:node="remove" marker in the
// app manifest, which the manifest merger applies after merging. Deleting lines
// from the app manifest (what withoutMediaPermissions.js does) is not enough,
// because the library's copy is merged back in afterwards.
//
// Safe for this app, as of expo-audio 1.1.1:
//   - AudioControlsService only starts from AudioPlayer.setActiveForLockScreen(true).
//     game/sounds.js never calls it — only createAudioPlayer, setAudioModeAsync,
//     seekTo and play.
//   - AudioRecordingService only starts from AudioRecorder. The app never records.
//   - AudioControlsService.clearSession() does run, but is a no-op when the
//     service was never started.
// RE-CHECK THIS IF expo-audio IS UPGRADED. If a later version starts the
// service for ordinary playback, sounds would crash with this plugin in place.
const { withAndroidManifest } = require("@expo/config-plugins");

const TOOLS_NS = "http://schemas.android.com/tools";

const REMOVED_SERVICES = [
  "expo.modules.audio.service.AudioControlsService",
  "expo.modules.audio.service.AudioRecordingService",
];

// Pure manifest edit, exported for __tests__/withoutAudioServices.test.js.
function removeAudioServices(manifest) {
  manifest.$ = manifest.$ || {};
  if (!manifest.$["xmlns:tools"]) manifest.$["xmlns:tools"] = TOOLS_NS;

  if (!Array.isArray(manifest.application) || manifest.application.length === 0) {
    manifest.application = [{ $: {} }];
  }
  const app = manifest.application[0];
  let services = Array.isArray(app.service) ? app.service : [];

  for (const name of REMOVED_SERVICES) {
    // Drop any existing entry for this service, then add one remove marker,
    // so running the plugin twice never leaves duplicates.
    services = services.filter((s) => s?.$?.["android:name"] !== name);
    services.push({ $: { "android:name": name, "tools:node": "remove" } });
  }
  app.service = services;
  return manifest;
}

module.exports = function withoutAudioServices(config) {
  return withAndroidManifest(config, (cfg) => {
    removeAudioServices(cfg.modResults.manifest);
    return cfg;
  });
};
module.exports.removeAudioServices = removeAudioServices;
module.exports.REMOVED_SERVICES = REMOVED_SERVICES;
