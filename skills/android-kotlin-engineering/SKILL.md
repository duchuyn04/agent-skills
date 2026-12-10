---
name: android-kotlin-engineering
description: Builds production Android apps in Kotlin with Jetpack Compose, Coroutines, StateFlow, and ViewModel. Use when building Android screens, Compose UI components, Material 3 layouts, Room or DataStore persistence, Hilt or Koin dependency injection, Android lifecycle and process-death state handling, TalkBack accessibility, or Gradle and R8 release configuration. Also covers legacy XML ViewBinding and Kotlin Multiplatform (KMP) shared module boundaries.
---

# Android Kotlin Engineering

## Overview

Build reliable Android apps in Kotlin using Jetpack Compose as the default UI layer. Android apps face lifecycle events, configuration changes, process death, and strict main-thread budgets that static code can hide. This workflow enforces safe state handling, structured concurrency, Material 3 UI structure, and release hygiene before you ship.

## When to Use

- Building or updating Jetpack Compose screens, Material 3 components, or Navigation Compose flows
- Implementing `ViewModel` state holders, Kotlin Coroutines, `StateFlow`, or `SharedFlow`
- Adding Room databases, DataStore preferences, WorkManager jobs, or Hilt/Koin injection
- Maintaining legacy XML ViewBinding screens or defining Kotlin Multiplatform (KMP) shared module boundaries
- Preparing Gradle build variants, R8/ProGuard keep rules, or Android App Bundle (AAB) releases

When NOT to use: Web interfaces (use the `frontend-ui-engineering` skill), live emulator or device log inspection (use the `android-device-verification` skill), or pure backend Kotlin services (use the `api-and-interface-design` skill).

## Verify With What the Project Has

Run the repository's own Gradle tasks before claiming a change works. Inspect `build.gradle.kts`, `libs.versions.toml`, and `gradle.properties` first to match the project's Kotlin, Compose BOM, AGP, and DI versions. Check official Android Developers documentation through the `source-driven-development` skill when an AndroidX or Compose API version is uncertain.

## Architecture and Lifecycle Rules

Follow Unidirectional Data Flow (UDF) across every screen: state flows down from a `ViewModel` to the UI, and user events flow up as callbacks or intent methods.

1. Keep UI state in one immutable `data class` exposed as `StateFlow<UiState>`.
2. Collect flows in Compose with `collectAsStateWithLifecycle()` so backgrounded screens stop active collectors.
3. Preserve user input and screen arguments across process death with `SavedStateHandle` or `rememberSaveable`.
4. Inject dispatchers and repositories into `ViewModel` constructors instead of hardcoding `Dispatchers.IO` or singletons.
5. Keep `Context`, `Activity`, and `View` references out of `ViewModel` and repository classes to prevent memory leaks.

```kotlin
// ViewModel exposes immutable state and accepts an injected dispatcher.
class ProfileViewModel(
    private val userRepository: UserRepository,
    private val savedStateHandle: SavedStateHandle,
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) : ViewModel() {

    private val _uiState = MutableStateFlow<ProfileUiState>(ProfileUiState.Loading)
    val uiState: StateFlow<ProfileUiState> = _uiState.asStateFlow()

    fun refresh(userId: String) {
        viewModelScope.launch {
            _uiState.value = ProfileUiState.Loading
            runCatching {
                withContext(ioDispatcher) { userRepository.loadProfile(userId) }
            }.onSuccess { profile ->
                _uiState.value = ProfileUiState.Ready(profile)
            }.onFailure { error ->
                if (error is CancellationException) throw error
                _uiState.value = ProfileUiState.Error(error.message ?: "Unable to load profile")
            }
        }
    }
}
```

### Coroutines and Concurrency

1. Launch UI-scoped work in `viewModelScope` or `lifecycleScope`, never in `GlobalScope`.
2. Move disk, database, and network calls off `Dispatchers.Main` onto `Dispatchers.IO` or `Dispatchers.Default`.
3. Rethrow `CancellationException` inside every `catch` or `runCatching` block so structured cancellation still works.
4. Expose one-shot events (navigation, snackbars) as state fields with a consumed callback, or a buffered `Channel`, rather than `MutableSharedFlow` with zero replay when the collector may pause.

## Jetpack Compose and Material 3 UI

Split every screen into a stateful route composable (connected to `ViewModel`) and a stateless content composable (accepting state and lambdas). Stateless composables render in `@Preview` and run fast in unit and UI tests.

1. Hoist state to the lowest common ancestor that reads or writes it.
2. Provide stable `key` parameters on every `LazyColumn`, `LazyRow`, and `LazyVerticalGrid` `items()` call.
3. Derive computed values with `remember` or `derivedStateOf` to avoid running heavy work on every recomposition.
4. Never trigger network calls, navigation, or `ViewModel` mutations directly inside a composable body; place them in callbacks or `LaunchedEffect` with explicit keys.
5. Support edge-to-edge system bars with `Scaffold` `innerPadding` or `WindowInsets` helpers so content stays clear of status and navigation bars.
6. Design for dynamic font scaling (`sp`), dark and light themes via `MaterialTheme.colorScheme`, and responsive widths (`WindowSizeClass`) for phones and tablets.

### Android Accessibility (TalkBack)

1. Provide a localized `contentDescription` for every meaningful `Icon` and `Image`, and pass `null` for decorative visuals.
2. Keep every interactive touch target at least `48.dp` by `48.dp`.
3. Merge related label and value nodes with `Modifier.semantics(mergeDescendants = true)` so TalkBack reads a row as one announcement.
4. Set `Role` semantics on custom clickable containers, or use native Material 3 buttons, checkboxes, and switches.
5. Maintain sufficient contrast between text and surface tokens across both light and dark color schemes.

## Data Persistence and Networking

1. Use Room with Kotlin `suspend` functions or `Flow` queries for structured local data, and add explicit Room `Migration` classes with schema export enabled for every version bump.
2. Use Jetpack DataStore (Preferences or Proto) instead of `SharedPreferences` for async, crash-safe key-value storage.
3. Store tokens and secrets in Android Keystore-backed encryption, never in plain DataStore, logs, or `BuildConfig` fields committed to git.
4. Schedule deferrable background sync with `WorkManager` and network constraints instead of background services.

## Legacy XML Views and KMP Notes

Apply these rules only when the repository already uses XML Views or Kotlin Multiplatform:

- **Legacy XML Views:** Use `ViewBinding` instead of `findViewById` or deprecated Kotlin synthetics. Null out the binding reference inside `Fragment.onDestroyView()` to avoid leaking the view hierarchy. Collect `StateFlow` inside `viewLifecycleOwner.lifecycleScope` with `repeatOnLifecycle(Lifecycle.State.STARTED)`.
- **Kotlin Multiplatform (KMP):** Place domain models, use cases, repository interfaces, and shared ViewModels in `commonMain`. Restrict `expect`/`actual` declarations to thin platform boundaries (storage drivers, crypto, permissions, clocks) in `androidMain` and `iosMain`. Keep `android.*` imports out of `commonMain`.

## Performance, Build, and Release Hygiene

1. Keep `MainActivity.onCreate()` and `Application.onCreate()` lightweight; defer non-critical SDK setup off the cold-start path.
2. Enable `isMinifyEnabled = true` and `isShrinkResources = true` on release builds, and add targeted ProGuard/R8 keep rules for reflection-based serializers (`Gson`, `Moshi`, `Retrofit`) or use compile-time codegen (`kotlinx.serialization`, KSP).
3. Request only minimal runtime permissions in `AndroidManifest.xml`, explain why before prompting, and handle permanent denial gracefully.
4. Verify local builds and static checks before handing off:

```bash
./gradlew testDebugUnitTest
./gradlew lintDebug
./gradlew assembleDebug
```

Run `./gradlew ktlintCheck` or `./gradlew detekt` too when configured in the project. For runtime verification on an emulator or physical device, follow the `android-device-verification` skill.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "`collectAsState()` works fine in Compose" | `collectAsState()` keeps collecting while the app is in the background, wasting battery and triggering callbacks on stopped screens. Use `collectAsStateWithLifecycle()`. |
| "`runCatching` catches everything safely" | `runCatching` also catches `CancellationException`, which breaks coroutine cancellation and leaks work. Always rethrow `CancellationException`. |
| "I can test rotation and process death later" | Keeping mutable UI state only in `remember` or skipping `SavedStateHandle` drops user input on configuration change and background kill. Design state persistence up front. |
| "ProGuard rules can wait until release day" | Release-only crashes from stripped DTO fields or missing keep rules happen because debug builds skip R8. Test a minified build early. |
| "I will add `contentDescription` after UI polish" | Missing labels and small touch targets fail TalkBack and Play Store pre-launch accessibility checks. Add them when writing the composable. |
| "Holding `Context` in `ViewModel` is convenient" | Passing an `Activity` context into a `ViewModel` leaks the entire activity on rotation. Pass application-scoped dependencies or string resource IDs instead. |

## Red Flags

- Using `GlobalScope.launch` or blocking I/O on `Dispatchers.Main`
- Catching `Exception` or `Throwable` inside a coroutine without rethrowing `CancellationException`
- Storing `Activity`, `Fragment`, or `View` references inside a `ViewModel`
- Calling `collectAsState()` instead of `collectAsStateWithLifecycle()` for `ViewModel` flows
- Rendering `LazyColumn` or `LazyRow` lists without stable `key` values
- Mutating state or launching network calls directly inside a `@Composable` function body
- Passing `contentDescription = null` on icon-only interactive buttons
- Hardcoding secrets in `BuildConfig` or logging tokens in `Log.d`
- Skipping `./gradlew testDebugUnitTest` or `./gradlew lintDebug` before reporting done

## Verification

Before marking Android Kotlin work complete, confirm:

- [ ] `./gradlew testDebugUnitTest` passed with zero failures
- [ ] `./gradlew lintDebug` (and `ktlintCheck`/`detekt` if configured) passed with no new errors
- [ ] `./gradlew assembleDebug` succeeded
- [ ] Every `ViewModel` flow is collected with `collectAsStateWithLifecycle()` (or `repeatOnLifecycle` in XML)
- [ ] No blocking I/O runs on `Dispatchers.Main`, and every coroutine `catch`/`runCatching` rethrows `CancellationException`
- [ ] Interactive Compose icons have localized `contentDescription` and at least `48.dp` touch targets
- [ ] Screen state survives configuration changes and process death via `ViewModel` plus `SavedStateHandle` or `rememberSaveable`
- [ ] Runtime behavior on an emulator or device was verified via the `android-device-verification` skill when UI or lifecycle behavior changed
