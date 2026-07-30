# Project notes for Claude

## Workflow

- **No pull requests.** This is a solo project (single developer). Do not open
  PRs. When work on a branch is complete and approved, merge it directly into
  `main` and push.

## Backend

- Supabase Postgres. Config (URL + publishable key) is in `lib/supabase.js`.
- The database schema is version-controlled in `supabase/schema.sql`; see
  `supabase/README.md` for regenerating it and for disaster recovery.
- The app reads with the anonymous publishable key, relying on the
  `"Enable read access for all users"` RLS policies on `regions` and the
  per-city location tables.

## Checks

- `npm run validate` runs lint + typecheck + tests. Run it before merging.
- `jest.config.js` maps every image to one stub that exports `1`, so any test
  asserting "this component got the right asset" is vacuous by default — both
  sides of the comparison are `1`. The two home-map pin PNGs therefore have
  their own stubs with distinct values, listed *above* the blanket entry
  (`moduleNameMapper` is first-match-wins). Keep that ordering: without it,
  transposing the active and concept pins renders every live city grey and the
  suite still passes.

## Splash screen

The launch splash is the full-bleed `splash-icon-sportinkaart.png` (asphalt +
NL map + "SPORT IN KAART" logo). Getting it screen-filling took a
platform-specific fix on each side; **do not "simplify" either back to the
defaults** or it regresses to a tiny centred logo.

- **iOS — native, full-bleed.** `app.json`'s `expo-splash-screen` plugin config
  needs `"enableFullScreenImage_legacy": true` alongside `"resizeMode": "cover"`.
  The *plugin* config path defaults that flag to `undefined` (unlike the legacy
  `ios.splash` path, which forces it `true`), and without it the generated
  `SplashScreen.storyboard` pins the image to `centerX/centerY` at 100pt — a
  small centred logo. With it, the imageView is pinned to all four edges
  (414×736, full-res asset) and fills the screen. `resizeMode: "cover"` alone is
  *not* enough — it only sets `scaleAspectFill` on that 100pt box.
  `__tests__/unit/config/splashScreen.test.ts` locks the flag in, since `ios/`
  is not committed and is regenerated from `app.json` at build time.
- **Android — JS overlay, because the OS won't do full-bleed.** Android 12+'s
  SplashScreen API can only show a *centred icon* on a solid colour; a full-bleed
  system splash is impossible. So `components/SplashScreenOverlay.tsx` renders the
  same image full-screen *inside* the app during the load window (mounted by
  `app/_layout.tsx`), giving both platforms the same look. The brief native
  Android splash (small centred logo on `#1a1a1a`) still shows first while the JS
  bundle loads — long in a dev build (~5s, Metro download), &lt;1s in a release
  build (bundle embedded).
- **The overlay image must be sized by a `flex: 1` container, not
  `StyleSheet.absoluteFill`.** An absolutely-positioned `Image` with
  `resizeMode="cover"` centres correctly on iOS but renders **over-zoomed and
  top-anchored on Android** — same code, near-identical screen aspect ratios,
  different result. A `flex: 1` child sized by its parent fixes it. This passed
  all unit tests while looking wrong on-device, so **verify splash changes on a
  real Android emulator**, not just in Jest. The over-zoom regression is guarded
  by a test in `__tests__/unit/components/SplashScreenOverlay.test.tsx`.
- The `_layout` keeps the app mounted behind the overlay and fades the overlay
  out after a ~1s minimum hold. Mapbox's native Android `SurfaceView` draws over
  JS siblings and covers the overlay once the map initialises (~2s), but that is
  after the overlay is already gone at the real hold, so it is a non-issue —
  don't raise the hold above ~2s or the map will punch through.

## Building & releasing

- **Always build with `npm run build:ios` / `npm run build:android`, never
  `eas build` directly.** These run `scripts/preflight-build.js` first, which
  aborts the build unless you are on `main`, your tree is clean, your local
  `main` matches `origin/main`, and `lib/supabase.js` points at a live Supabase
  project. EAS builds from committed git state, so a stale or dirty local clone
  otherwise ships the wrong code silently — this guard exists because that once
  reached the App Store.
- If the guard blocks you, it prints the exact fix (usually `git pull origin
  main`). Fix it and re-run — don't bypass it.

## Local development builds (simulator / emulator)

- **Android needs `ANDROID_HOME` and it is not set by installing Android
  Studio.** Studio puts the SDK in `~/Library/Android/sdk` but exports nothing,
  so `expo run:android` fails with "Failed to resolve the Android SDK path"
  even though everything is installed. The exports live in **`~/.zshenv`**, not
  `~/.zshrc`: zsh sources `.zshrc` only for *interactive* shells, so a Gradle or
  Metro process spawned by an editor or script would not inherit them.

      export ANDROID_HOME="$HOME/Library/Android/sdk"
      export ANDROID_SDK_ROOT="$ANDROID_HOME"
      export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"

- **A stale `android/` breaks the Mapbox dependency resolution.** The build
  fails with:

      Could not find com.mapbox.maps:android-ndk27:<version>
      Could not find com.mapbox.mapboxsdk:mapbox-sdk-turf:<version>

  This looks like an auth problem but is not — those artifacts are served
  publicly (verified: HTTP 200 unauthenticated). The cause is that
  `android/build.gradle` is missing the Mapbox Maven repository. The
  `@rnmapbox/maps` Expo plugin appends that repo at prebuild time, so an
  `android/` generated before the current plugin version simply never got it.
  Fix by regenerating: `npx expo prebuild --platform android`. Check the
  failure's "Searched in the following locations" list — if
  `api.mapbox.com/downloads/v2/releases/maven` is absent, this is the cause.
  CI never hits this because it always prebuilds with `--clean`.
- `expo run:android --device` takes the **AVD name** (`Medium_Phone_API_36.1`),
  not the adb serial (`emulator-5554`), which fails with "Could not find device
  with name". With one emulator running, omit the flag.
- The system image must match the Mac's CPU: `x86_64` on Intel, `arm64-v8a` on
  Apple Silicon. The wrong one falls back to full CPU emulation and is unusably
  slow. Check with `uname -m`.
- The first Android build auto-downloads the NDK, CMake and Build-Tools (~4 GB)
  and takes ~10 minutes; later builds reuse them.
- For iOS, `xcode-select -p` can report the right path via *fallback* while no
  explicit selection exists (`/var/db/xcode_select_link` absent). Tools that
  check for the selection record rather than the fallback then report Xcode as
  "not selected". Fix with
  `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`.
- Both platforms build debug variants that need Metro running (`npx expo
  start`); without it the app launches to a red screen rather than crashing.

## Driving & inspecting the running app (Argent)

- **[Argent](https://github.com/software-mansion/argent) is installed globally on
  this machine** (`argent` on PATH via `~/.npm-global/bin`; telemetry disabled).
  It is Software Mansion's agentic toolkit for driving and inspecting a *running*
  app on iOS Simulators, Android emulators, physical devices and Electron/web
  targets — 73 tools covering taps/swipes/typing/gestures, screenshots and
  screenshot-diffing, `list-devices`, native UIKit/React-fiber tree walks,
  native + JS network capture, Hermes/React and native (Instruments/Perfetto)
  profiling, and record/replay of interaction flows.
- **Use it whenever a task involves the live app, not just the source** —
  reproducing a bug by hand, checking a screen actually renders correctly,
  profiling a slow interaction, inspecting native/network state, or any
  "does this look/work right on the device?" question. Prefer it (or the
  built-in simulator tooling) over asking the user to check by hand.
- It drives the **already-running** app, so the same rule as the debug builds
  above applies: Metro (`npx expo start`) and a booted simulator/emulator must be
  up first, or there is nothing for it to attach to.
- CLI: `argent tools` lists everything, `argent tools describe <name>` explains
  one, `argent run <tool> [flags]` invokes it, `argent flow` replays a saved
  flow. Argent is also wired in as an MCP server, so an assistant can call these
  tools directly without shelling out.
- **Known limitation on this dev machine (Intel `x86_64` + iOS 26.2 simulator):
  Argent's screen *capture* crashes, but *input* works.** `list-devices` and
  gestures (`gesture-tap` etc.) drive the running app fine, but `screenshot` (and
  anything needing frames) kills Argent's `simulator-server`: it registers a
  frame callback, the iOS 26.2 simulator never delivers a frame ("no image has
  been received"), and the native process dies (`Process exited with code null`
  — a signal, i.e. a native crash). Symptom seen by the caller is `connection to
  simulator-server was reset ... ECONNRESET`; `stop-simulator-server` + retry
  does **not** help because the next spawn hits the same wall. This is a host
  incompatibility, not licensing or config. **So on this machine, use the
  built-in simulator tooling for screenshots / visual checks; Argent is still
  useful for scripted input and `list-devices`.** Re-test after an Argent upgrade
  or on an Apple-Silicon machine before assuming capture is still broken.
- This is dev/QA tooling only — it is **not** part of the app bundle, the build
  pipeline, or CI. Nothing about it ships to users.

## E2E (Detox)

- The suite is `__tests__/e2e/smoke.test.ts` and it is deliberately narrow: the
  always-on-screen chrome, language switching, the suggestion form, and the
  favorites empty state. It avoids anything that depends on Supabase data or on
  Mapbox finishing a tile/marker render, so it can stay green in CI.
- `ios/` and `android/` are **not** committed (managed Expo project), so a
  native project has to be generated before any Detox build:

      DETOX_BUILD=1 npx expo prebuild --platform ios
      DETOX_BUILD=1 npx expo prebuild --platform android

  `DETOX_BUILD=1` makes `app.config.js` apply `plugins/withDetox.js`, which adds
  the native Detox wiring prebuild doesn't generate (instrumentation runner,
  `DetoxTest.java`, the Detox maven repo, cleartext traffic to the emulator
  host, proguard rules). It is gated on the env var so none of that lands in a
  build that ships to users.
- **A plain prebuild silently un-wires Detox.** Running `npx expo run:ios` /
  `run:android`, or any prebuild without `DETOX_BUILD=1`, regenerates the native
  project *without* the Detox wiring — no `DetoxTest.java`, no `androidTest/`.
  The next `detox build` then fails in a way that looks unrelated to the
  prebuild that caused it. After any local dev-build run, re-prebuild with
  `DETOX_BUILD=1` before building the E2E suite.
- `plugins/withDetox.js` is a vendored equivalent of `@config-plugins/detox`,
  which can't be depended on directly: it declares `peer expo@^53` and this
  project is on Expo 54, so `npm ci` fails with ERESOLVE.
- CI runs against the newest simulator the runner's Xcode ships (picked at
  runtime into `DETOX_IOS_DEVICE`) and, on Android, against whatever emulator
  `reactivecircus/android-emulator-runner` has booted — hence the
  `android.att.release` (attached device) configuration rather than
  `android.emu.*`, which would need the AVD's name.
- A Mapbox download token is **not** needed: `@rnmapbox/maps` v10.2.x reads
  `RNMAPBOX_MAPS_DOWNLOAD_TOKEN` from the environment only when set, and Mapbox
  has dropped the download-token requirement. The `RNMapboxMapsDownloadToken`
  plugin prop is deprecated and bakes the secret into the Podfile — don't use it.
  Re-verified: the Android artifacts fetch with HTTP 200 and no credentials. On
  Android what actually matters is that the Mapbox Maven *repository* is
  declared in `android/build.gradle`; the `--clean` prebuilds above always
  regenerate it, which is why CI passes where a stale local `android/` fails
  (see Local development builds).
- `EXPO_PUBLIC_*` vars are inlined into the JS bundle at build time, so they
  must be present during `detox build`, not `detox test`.
