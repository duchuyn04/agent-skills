---
name: android-device-verification
description: Verifies and interactively tests Android apps at runtime on an emulator or physical device using adb, logcat, Mobile MCP, Maestro, and Gradle tasks. Use when you need to install a debug APK, tap, type, or swipe through Android UI flows like Playwright on mobile, inspect crashes or ANRs in logcat, capture emulator screenshots or UI Automator dumps, write Maestro YAML or Compose UI tests, or verify screen rotation, process death, offline behavior, and deep links.
---

# Android Device Verification

## Overview

Verify Android app behavior on a real emulator or connected device instead of stopping at static code review or passing unit tests. Many mobile failures appear only at runtime: crashes on rotation, lost state after process death, ANRs on the main thread, broken deep links, or clipped Compose layouts on small screens. This skill turns `adb`, `logcat`, and Gradle instrumented tests into concrete runtime proof.

## When to Use

- Verifying that a Jetpack Compose or XML screen renders and interacts properly on an Android emulator or device
- Diagnosing runtime crashes, fatal exceptions, ANRs, or StrictMode violations via `adb logcat`
- Testing mobile-specific scenarios: screen rotation, process death, offline mode, runtime permissions, or deep links
- Running instrumented Compose UI tests (`connectedDebugAndroidTest`) or Robolectric tests
- Capturing emulator screenshots or UI hierarchy dumps as evidence before reporting a fix complete

When NOT to use: Web browser verification (use the `browser-testing-with-devtools` skill), pure JVM unit logic with no Android runtime dependency (use the `test-driven-development` skill), or writing Android architecture and Compose code before verification (use the `android-kotlin-engineering` skill).

## Pre-Flight Check

Confirm the Android toolchain and a target device are reachable before running runtime steps.

1. Check connected devices and emulators:
   ```bash
   adb devices -l
   ```
2. If no device is attached, list available AVDs and ask the user whether to start one or use Robolectric and JVM tests as a fallback:
   ```bash
   emulator -list-avds
   ```
3. Identify the debug `applicationId` from `app/build.gradle.kts` (including any `applicationIdSuffix`) so all `adb` commands target the exact package name.

If no emulator or physical device is available, report that limitation clearly and never claim runtime device behavior was verified.

## Runtime Verification Workflow

Run these steps in order for every UI, lifecycle, or bug-fix verification pass:

### 1. Build, Install, and Launch

1. Clear stale logcat entries before launching so captured output belongs only to the current run:
   ```bash
   adb logcat -c
   ```
2. Build and install the debug APK with Gradle:
   ```bash
   ./gradlew installDebug
   ```
3. Launch the app or trigger the target entry activity or deep link:
   ```bash
   adb shell monkey -p <package.name> -c android.intent.category.LAUNCHER 1
   # Or test a specific deep link:
   adb shell am start -W -a android.intent.action.VIEW -d "myapp://profile/42" <package.name>
   ```

### 2. Inspect Logs for Crashes, ANRs, and Main-Thread Blocks

Capture filtered logs immediately after exercising the flow:

```bash
# Check crashes and errors for the app process
adb logcat -d --pid="$(adb shell pidof -s <package.name>)" *:W

# Check AndroidRuntime crash stack traces even if the process already died
adb logcat -d -b crash
```

Look for:
- `FATAL EXCEPTION` or uncaught exceptions in `AndroidRuntime`
- `ANR in <package.name>` or `Skipped <N> frames! The application may be doing too much work on its main thread.`
- `StrictMode` disk or network policy violations on the main thread
- Repeated Compose recomposition or database migration errors

### 3. Inspect Visual Output and UI Hierarchy

Capture evidence of what is actually rendered on screen:

```bash
# Capture a screenshot to a local path
adb exec-out screencap -p > /tmp/android-screen.png

# Dump the live accessibility and UI hierarchy XML
adb shell uiautomator dump /sdcard/window_dump.xml
adb pull /sdcard/window_dump.xml /tmp/window_dump.xml
```

Check the screenshot and hierarchy dump for:
- Clipped text, overlapping controls, or content hidden behind status or navigation bars
- Missing `content-desc` attributes on interactive icon buttons
- Expected state transitions (loading indicator replaced by content or clear error state)

### 4. Interactive UI Flows (Playwright-Style on Android)

Drive the live screen step by step and assert visible results instead of stopping at launch:

1. **When Mobile MCP (`@mobilenext/mobile-mcp`) or Maestro MCP (`maestro mcp`) is configured:**
   - Read the live UI hierarchy first to locate targets by text, `content-desc`, or `resource-id` (`testTag`) before clicking.
   - Perform taps, text input, swipes, and hardware back presses through the MCP server.
   - Re-read the UI hierarchy or take a screenshot after each state transition to confirm the expected screen or error message appeared.
2. **When no mobile MCP server is configured (ADB fallback):**
   - Pull the UI hierarchy with `uiautomator dump` to read each node's `bounds="[x1,y1][x2,y2]"` coordinates.
   - Drive actions via `adb shell input`:
     ```bash
     adb shell input tap <x> <y>
     adb shell input text "demo@example.com"
     adb shell input swipe 500 1400 500 400 300
     adb shell input keyevent KEYCODE_BACK
     ```
   - Take a new screenshot and hierarchy dump after the action to verify the result.
3. **Save repeatable flows as automated E2E tests:**
   - For black-box user journeys across screens, write a Maestro YAML flow (for example `.maestro/login.yaml`) and run `maestro test .maestro/login.yaml`:
     ```yaml
     appId: com.example.shop.debug
     ---
     - launchApp
     - tapOn: "Sign in"
     - inputText: "demo@example.com"
     - tapOn: "Continue"
     - assertVisible: "Dashboard"
     ```
   - For Kotlin-native UI tests inside the Gradle project, add stable `Modifier.testTag("...")` markers in Compose and assert interactions with `createAndroidComposeRule` (`onNodeWithTag(...).performClick()`, `assertIsDisplayed()`).

### 5. Exercise Mobile Edge Cases

Test the failure modes that break Android apps in production:

1. **Screen rotation (configuration change):**
   ```bash
   adb shell settings put system accelerometer_rotation 0
   adb shell settings put system user_rotation 1
   # Verify state and layout, then restore portrait:
   adb shell settings put system user_rotation 0
   ```
2. **Process death (background kill):**
   ```bash
   # Send app to background first
   adb shell input keyevent KEYCODE_HOME
   # Kill the app process while keeping its back stack
   adb shell am kill <package.name>
   # Re-open from recents or launcher and confirm state restores cleanly
   ```
3. **Offline and permission states:**
   - Toggle airplane mode or disable Wi-Fi and mobile data in the emulator (`adb shell svc wifi disable` and `adb shell svc data disable`), verify graceful offline error handling, then re-enable connectivity.
   - Test runtime permission denial and revoke paths with `adb shell pm revoke <package.name> <permission>`.

### 6. Run Automated Android Tests

Execute the project's test suites after manual runtime confirmation:

```bash
./gradlew testDebugUnitTest
./gradlew connectedDebugAndroidTest
```

When fixing a bug, follow the `debugging-and-error-recovery` skill and `test-driven-development` skill to capture the failure in a unit, Robolectric, or Compose UI test so it cannot regress.

## Reporting Runtime Evidence

Every verification report must separate observed runtime facts from hypotheses:

```markdown
## Android Verification Summary
- Target: Pixel_8_API_35 (emulator-5554), debug build `<package.name>`
- Observed logs: 0 FATAL exceptions, 0 ANR entries in `adb logcat -d -b crash`
- Visual check: screenshot and `window_dump.xml` confirmed list loaded and bottom bar clears system insets
- Edge cases tested: portrait -> landscape rotation preserved scroll and form input; process kill restored screen via `SavedStateHandle`
- Automated suites: `./gradlew testDebugUnitTest` (24 passed), `./gradlew connectedDebugAndroidTest` (6 passed)
- Not verified: physical low-end device cold-start timing (not attached)
```

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "`./gradlew assembleDebug` succeeded, so the screen works" | Compilation proves syntax and types, not runtime layout, lifecycle survival, or absence of crashes. Launch and inspect on a device or emulator. |
| "Unit tests pass, so Compose UI and navigation are fine" | Unit tests mock Android framework boundaries and miss `ActivityNotFoundException`, Hilt injection wiring, manifest errors, and inset overlap. |
| "The crash log is probably from an earlier run" | Run `adb logcat -c` before starting the test so every log line is attributable to the current run. |
| "I did not have an emulator running, so I will assume the UI renders" | Never mark runtime UI checks as passed without executing them. Report what ran and explicitly list emulator checks as not run. |
| "Rotation and process death are rare edge cases" | Android kills backgrounded processes routinely and recreates activities on rotation, font scale, and dark-mode changes. Test them before shipping. |
| "Launching the first screen proves the user flow works" | A screen that renders can still break on tap, form submit, or navigation. Step through the real flow with Mobile MCP, Maestro, `adb shell input`, or a Compose UI test. |

## Red Flags

- Reporting an Android UI or lifecycle fix as verified without running `installDebug`, `connectedDebugAndroidTest`, or `logcat` inspection
- Reading `logcat` without clearing old logs first or filtering by package/crash buffer
- Ignoring `Skipped N frames` or `StrictMode` warnings in `logcat`
- Leaving emulator network disabled or rotation locked after testing
- Claiming TalkBack labels work without checking `content-desc` in `uiautomator dump` or Compose semantics tests
- Presenting inferred root causes as observed runtime evidence
- Guessing tap coordinates blindly instead of reading bounds from the UI hierarchy or using semantic locators (`text`, `content-desc`, `testTag`)

## Verification

Before reporting Android device verification complete, confirm:

- [ ] `adb devices -l` confirmed the target emulator or device (or missing device was reported explicitly)
- [ ] `adb logcat -c` was run before launching the flow, and `adb logcat -d -b crash` showed zero crashes or ANRs for the package
- [ ] Debug APK built and installed via `./gradlew installDebug` (or exact failing step was documented)
- [ ] Visual and hierarchy checks (`screencap` / `uiautomator dump`) or Compose UI tests confirmed rendered state and accessibility labels
- [ ] Key user interactions (tap, text input, swipe, navigation) were exercised via Mobile MCP, Maestro, `adb shell input`, or Compose UI tests and verified by post-action screen state
- [ ] Relevant mobile edge cases (rotation, process death, offline, deep link, or permissions) were exercised and device settings were restored
- [ ] Automated test commands (`./gradlew testDebugUnitTest`, `./gradlew connectedDebugAndroidTest`) were executed and results recorded with counts
