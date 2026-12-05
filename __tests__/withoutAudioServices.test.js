// plugins/withoutAudioServices.js — the manifest edit that strips expo-audio's
// foreground services (notes/issues/LAUNCH-5.md).
const {
  removeAudioServices,
  REMOVED_SERVICES,
} = require("../plugins/withoutAudioServices");

const markers = (manifest) =>
  manifest.application[0].service.filter(
    (s) => s.$["tools:node"] === "remove",
  );

describe("withoutAudioServices", () => {
  test("adds a remove marker for both expo-audio services", () => {
    const manifest = { $: {}, application: [{ $: {} }] };
    removeAudioServices(manifest);
    const names = markers(manifest).map((s) => s.$["android:name"]);
    expect(names.sort()).toEqual([...REMOVED_SERVICES].sort());
  });

  test("declares the tools namespace the markers need", () => {
    const manifest = { $: {}, application: [{ $: {} }] };
    removeAudioServices(manifest);
    expect(manifest.$["xmlns:tools"]).toBe("http://schemas.android.com/tools");
  });

  test("keeps the app's other services untouched", () => {
    const other = { $: { "android:name": "com.example.OtherService" } };
    const manifest = { $: {}, application: [{ $: {}, service: [other] }] };
    removeAudioServices(manifest);
    expect(manifest.application[0].service).toContainEqual(other);
  });

  test("running twice does not add duplicate markers", () => {
    const manifest = { $: {}, application: [{ $: {} }] };
    removeAudioServices(manifest);
    removeAudioServices(manifest);
    expect(markers(manifest)).toHaveLength(REMOVED_SERVICES.length);
  });
});
