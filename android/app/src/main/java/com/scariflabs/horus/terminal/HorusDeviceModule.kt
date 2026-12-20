package com.scariflabs.horus.terminal

import android.app.Activity
import android.app.ActivityManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.os.ext.SdkExtensions
import android.provider.MediaStore
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import java.io.File
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Small, app-private bridge for the launcher skin and local Alpine login. */
@ReactModule(name = HorusDeviceModule.NAME)
class HorusDeviceModule(
  private val appContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(appContext) {

  private val preferences by lazy {
    appContext.getSharedPreferences(PROFILE_PREFERENCES, Context.MODE_PRIVATE)
  }

  private val desktopPreferences by lazy {
    appContext.getSharedPreferences(DESKTOP_PREFERENCES, Context.MODE_PRIVATE)
  }

  private val githubRepositoryCache by lazy {
    appContext.getSharedPreferences(GITHUB_REPOSITORY_CACHE_PREFERENCES, Context.MODE_PRIVATE)
  }

  private val sessionSettings by lazy {
    TerminalSessionSettings(
      File(
        appContext.filesDir,
        "${TerminalRuntimeContract.STORAGE_ROOT_DIR_NAME}/settings/session-settings.json",
      ),
    )
  }

  private val oomDiagnosticStore by lazy {
    OomDiagnosticStore(OomDiagnosticStore.defaultFile(appContext.filesDir))
  }

  private val wallpaperImporter by lazy {
    WallpaperImporter(File(appContext.filesDir, "wallpapers"))
  }
  private val wallpaperExecutor by lazy { Executors.newSingleThreadExecutor() }
  private val wallpaperPickInProgress = AtomicBoolean(false)

  override fun getName(): String = NAME

  @ReactMethod
  fun getDeviceSnapshot(promise: Promise) {
    try {
      val stat = StatFs(appContext.filesDir.absolutePath)
      val memory = ActivityManager.MemoryInfo()
      val activityManager = appContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      activityManager.getMemoryInfo(memory)
      val battery = appContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val level = battery?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
      val scale = battery?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
      val batteryPercent = if (level >= 0 && scale > 0) {
        (level.toDouble() / scale.toDouble() * 100.0).coerceIn(0.0, 100.0)
      } else {
        0.0
      }
      val batteryStatus = battery?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
      val batteryCharging = batteryStatus == BatteryManager.BATTERY_STATUS_CHARGING ||
        batteryStatus == BatteryManager.BATTERY_STATUS_FULL
      val tempTenths = battery?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
      val batteryTempC = if (tempTenths in -200..1200) tempTenths / 10.0 else null
      val cpuCores = Runtime.getRuntime().availableProcessors().coerceAtLeast(1)
      val cpuArch = normalizeCpuArch(Build.SUPPORTED_ABIS?.firstOrNull())
      val kernelVersion = System.getProperty("os.version")?.trim()?.takeIf { it.isNotEmpty() }
      val uptimeSeconds = (SystemClock.elapsedRealtime() / 1000L).coerceAtLeast(0L)
      val deviceModel = Build.MODEL?.trim()?.takeIf { it.isNotEmpty() }
      val androidVersion = Build.VERSION.RELEASE?.trim()?.takeIf { it.isNotEmpty() }
      promise.resolve(
        Arguments.createMap().apply {
          putDouble("freeStorageBytes", stat.availableBytes.toDouble().coerceAtLeast(0.0))
          putDouble("totalStorageBytes", stat.totalBytes.toDouble().coerceAtLeast(0.0))
          putDouble("freeMemoryBytes", memory.availMem.toDouble().coerceAtLeast(0.0))
          putDouble("totalMemoryBytes", memory.totalMem.toDouble().coerceAtLeast(0.0))
          putBoolean("wifiConnected", isWifiConnected())
          putBoolean("online", isOnline())
          putString("networkType", detectNetworkType())
          putDouble("batteryPercent", batteryPercent)
          putBoolean("batteryCharging", batteryCharging)
          if (batteryTempC != null) putDouble("batteryTempC", batteryTempC)
          putInt("cpuCores", cpuCores)
          if (cpuArch != null) putString("cpuArch", cpuArch)
          if (kernelVersion != null) putString("kernelVersion", kernelVersion)
          putDouble("uptimeSeconds", uptimeSeconds.toDouble())
          if (deviceModel != null) putString("deviceModel", deviceModel)
          if (androidVersion != null) putString("androidVersion", androidVersion)
          putDouble("capturedAtMs", System.currentTimeMillis().toDouble())
        },
      )
    } catch (_: Exception) {
      promise.reject("device_snapshot_failed", "device metrics unavailable")
    }
  }

  /** The configured users, at most one per distribution. */
  @ReactMethod
  fun getProfile(promise: Promise) {
    val core = PasswordGate.users(appContext)
    val users = core.users()
    promise.resolve(
      Arguments.createMap().apply {
        putBoolean("configured", users.isNotEmpty())
        putBoolean("accountIntro", core.needsAccountIntro())
        if (users.isNotEmpty()) putBoolean("hasPassword", true)
        putArray(
          "users",
          Arguments.createArray().apply {
            users.forEach { user ->
              pushMap(
                Arguments.createMap().apply {
                  putString("distro", user.distro)
                  putString("username", user.username)
                  putString("avatar", user.avatar)
                },
              )
            }
          },
        )
      },
    )
  }

  /** The upgrade card on Home was opened or closed; never show it again. */
  @ReactMethod
  fun dismissAccountIntro(promise: Promise) {
    runCatching { PasswordGate.users(appContext).dismissAccountIntro() }
    promise.resolve(null)
  }

  /** Adds the user for one distribution. Never replaces an existing user, or its lock could be reset without the password. */
  @ReactMethod
  fun saveProfile(request: ReadableMap, promise: Promise) {
    fun text(key: String) = request.takeIf { it.hasKey(key) }?.getString(key)
    val distro = text("distro")
    val username = text("username")
    val avatar = text("avatar")
    val password = text("password")
    val result = if (distro == null || username == null || avatar == null || password == null) {
      null
    } else {
      PasswordGate.create(appContext, distro, username, avatar, password)
    }
    promise.resolve(
      Arguments.createMap().apply {
        when (result) {
          ProfileUsersCore.CreateResult.CREATED -> putString("status", "success")
          null -> {
            putString("status", "error")
            putString("errorCode", "invalid_request")
          }
          else -> {
            putString("status", "error")
            putString("errorCode", result.name.lowercase())
          }
        }
      },
    )
  }

  /** Renames the signed-in user or changes their avatar; a rename restarts SSH as the new name. */
  @ReactMethod
  fun updateProfile(request: ReadableMap, promise: Promise) {
    fun text(key: String) = request.takeIf { it.hasKey(key) }?.getString(key)
    val distro = text("distro")
    val username = text("username")
    val avatar = text("avatar")
    val before = distro?.let { TerminalGuestIdentity.readStoredUsername(appContext, it) }
    val result = if (distro == null || username == null || avatar == null) null else PasswordGate.update(appContext, distro, username, avatar)
    if (result == ProfileUsersCore.UpdateResult.UPDATED && before != username) {
      RemoteAccessController(appContext).restartIfEnabled()
    }
    promise.resolve(
      Arguments.createMap().apply {
        when (result) {
          ProfileUsersCore.UpdateResult.UPDATED -> putString("status", "success")
          null -> {
            putString("status", "error")
            putString("errorCode", "invalid_request")
          }
          else -> {
            putString("status", "error")
            putString("errorCode", result.name.lowercase())
          }
        }
      },
    )
  }

  /** Checks one user's password against the shared attempt limit. */
  @ReactMethod
  fun verifyPassword(request: ReadableMap, promise: Promise) {
    val distro = request.takeIf { it.hasKey("distro") }?.getString("distro")
    val password = request.takeIf { it.hasKey("password") }?.getString("password")
    val result = Arguments.createMap()
    if (distro == null) {
      result.putString("status", "error")
      promise.resolve(result)
      return
    }
    when (val check = PasswordGate.verify(appContext, distro, password)) {
      ProfileUsersCore.Check.Success -> result.putString("status", "success")
      is ProfileUsersCore.Check.Locked -> {
        result.putString("status", "locked")
        result.putDouble("retryAfterMs", check.retryAfterMs.toDouble())
      }
      ProfileUsersCore.Check.Incorrect, ProfileUsersCore.Check.Unavailable -> result.putString("status", "error")
    }
    promise.resolve(result)
  }

  /** Whether Android will let sessions keep running and tell the user about them. */
  @ReactMethod
  fun getBackgroundPermissions(promise: Promise) {
    val notifications = (appContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
      .areNotificationsEnabled()
    val power = appContext.getSystemService(Context.POWER_SERVICE) as PowerManager
    val batteryUnrestricted = power.isIgnoringBatteryOptimizations(appContext.packageName)
    promise.resolve(
      Arguments.createMap().apply {
        putBoolean("notifications", notifications)
        putBoolean("batteryUnrestricted", batteryUnrestricted)
      },
    )
  }

  /** Shows Android's own "let Horus run in the background" dialog. */
  @ReactMethod
  fun requestBatteryUnrestricted(promise: Promise) {
    promise.resolve(
      openSystemScreen(
        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${appContext.packageName}")),
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
      ),
    )
  }

  /** For when the notification prompt was refused for good. */
  @ReactMethod
  fun openNotificationSettings(promise: Promise) {
    val appNotifications = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, appContext.packageName)
    } else {
      Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${appContext.packageName}"))
    }
    promise.resolve(openSystemScreen(appNotifications, null))
  }

  private fun openSystemScreen(primary: Intent, fallback: Intent?): Boolean {
    val activity = appContext.currentActivity
    val launcher = activity ?: appContext
    for (intent in listOfNotNull(primary, fallback)) {
      if (activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        launcher.startActivity(intent)
        return true
      } catch (_: RuntimeException) {
        // Some vendors remove these screens; try the next one.
      }
    }
    return false
  }

  @ReactMethod
  fun getRemoteAccess(promise: Promise) {
    try {
      promise.resolve(remoteAccessMap(RemoteAccessController(appContext).snapshot()))
    } catch (_: Exception) {
      promise.resolve(Arguments.createMap().apply { putString("status", "error") })
    }
  }

  @ReactMethod
  fun setRemoteAccessEnabled(enabled: Boolean, promise: Promise) {
    try {
      val controller = RemoteAccessController(appContext)
      if (enabled) controller.enable() else controller.disable()
      promise.resolve(remoteAccessMap(controller.snapshot()))
    } catch (_: Exception) {
      promise.resolve(Arguments.createMap().apply { putString("status", "error") })
    }
  }

  @ReactMethod
  fun revokeRemoteComputer(fingerprint: String, promise: Promise) {
    try {
      val controller = RemoteAccessController(appContext)
      controller.store.removeKey(fingerprint)
      promise.resolve(remoteAccessMap(controller.snapshot()))
    } catch (_: Exception) {
      promise.resolve(Arguments.createMap().apply { putString("status", "error") })
    }
  }

  private fun remoteAccessMap(snapshot: RemoteAccessController.Snapshot) = Arguments.createMap().apply {
    putString("status", "success")
    putBoolean("enabled", snapshot.enabled)
    putString("state", snapshot.state)
    putString("detail", snapshot.detail)
    putInt("port", RemoteAccess.PORT)
    putArray(
      "computers",
      Arguments.createArray().apply {
        snapshot.keys.forEach { key ->
          pushMap(
            Arguments.createMap().apply {
              putString("fingerprint", key.fingerprint)
              putString("label", key.label)
              putBoolean("managed", key.managed)
            },
          )
        }
      },
    )
  }

  @ReactMethod
  fun getGithubAccount(promise: Promise) {
    val username = preferences.getString(KEY_GITHUB_USERNAME, null)
    val avatarUrl = preferences.getString(KEY_GITHUB_AVATAR_URL, null)
    promise.resolve(
      Arguments.createMap().apply {
        if (username != null && GITHUB_USERNAME_PATTERN.matches(username)) {
          putString("username", username)
          if (avatarUrl != null && GITHUB_AVATAR_PATH_PATTERN.matches(avatarUrl)) putString("avatarUrl", avatarUrl)
        }
      },
    )
  }

  @ReactMethod
  fun saveGithubAccount(request: ReadableMap, promise: Promise) {
    val username = request.takeIf { it.hasKey("username") }?.getString("username")
    val avatarUrl = request.takeIf { it.hasKey("avatarUrl") }?.getString("avatarUrl")
    if (username == null || !GITHUB_USERNAME_PATTERN.matches(username) ||
      (avatarUrl != null && !GITHUB_AVATAR_PATH_PATTERN.matches(avatarUrl))
    ) {
      promise.resolve(Arguments.createMap().apply { putString("status", "error") })
      return
    }
    preferences.edit().apply {
      putString(KEY_GITHUB_USERNAME, username)
      if (avatarUrl == null) remove(KEY_GITHUB_AVATAR_URL) else putString(KEY_GITHUB_AVATAR_URL, avatarUrl)
    }.apply()
    promise.resolve(Arguments.createMap().apply { putString("status", "success") })
  }

  @ReactMethod
  fun clearGithubAccount(promise: Promise) {
    preferences.edit()
      .remove(KEY_GITHUB_USERNAME)
      .remove(KEY_GITHUB_AVATAR_URL)
      .apply()
    githubRepositoryCache.edit().clear().apply()
    promise.resolve(Arguments.createMap().apply { putString("status", "success") })
  }

  /** The last repository list fetched for this GitHub login, so the picker can open instantly. */
  @ReactMethod
  fun getGithubRepositoryCache(username: String, promise: Promise) {
    if (!GITHUB_USERNAME_PATTERN.matches(username)) {
      promise.resolve(null)
      return
    }
    val repositories = githubRepositoryCache.getString(KEY_GITHUB_REPOSITORY_CACHE_REPOSITORIES, null)
    val fetchedAtMs = githubRepositoryCache.getLong(KEY_GITHUB_REPOSITORY_CACHE_FETCHED_AT, 0L)
    if (githubRepositoryCache.getString(KEY_GITHUB_REPOSITORY_CACHE_USERNAME, null) != username ||
      repositories == null || fetchedAtMs <= 0L
    ) {
      promise.resolve(null)
      return
    }
    promise.resolve(
      Arguments.createMap().apply {
        putString("username", username)
        putDouble("fetchedAtMs", fetchedAtMs.toDouble())
        putString("repositories", repositories)
      },
    )
  }

  /** Keeps one login's non-secret `owner/name` lines; a new login replaces the previous list. */
  @ReactMethod
  fun saveGithubRepositoryCache(request: ReadableMap, promise: Promise) {
    val username = optionalString(request, "username")
    val repositories = optionalString(request, "repositories")
    val fetchedAtMs = request.takeIf { it.hasKey("fetchedAtMs") && it.getType("fetchedAtMs") == ReadableType.Number }
      ?.getDouble("fetchedAtMs")
    if (username == null || !GITHUB_USERNAME_PATTERN.matches(username) || repositories == null ||
      repositories.length > MAX_GITHUB_REPOSITORY_CACHE_CHARS || fetchedAtMs == null ||
      !fetchedAtMs.isFinite() || fetchedAtMs < 1.0
    ) {
      promise.resolve(Arguments.createMap().apply { putString("status", "error") })
      return
    }
    githubRepositoryCache.edit()
      .putString(KEY_GITHUB_REPOSITORY_CACHE_USERNAME, username)
      .putString(KEY_GITHUB_REPOSITORY_CACHE_REPOSITORIES, repositories)
      .putLong(KEY_GITHUB_REPOSITORY_CACHE_FETCHED_AT, fetchedAtMs.toLong())
      .apply()
    promise.resolve(Arguments.createMap().apply { putString("status", "success") })
  }

  /** The project picker's last-opened times, as JSON the JS side validates; null if none. */
  @ReactMethod
  fun getProjectOpenTimes(promise: Promise) {
    promise.resolve(desktopPreferences.getString(KEY_PROJECT_OPEN_TIMES, null))
  }

  /** Keeps folder names and times only, never paths outside the workspace or contents. */
  @ReactMethod
  fun saveProjectOpenTimes(json: String, promise: Promise) {
    if (json.length > MAX_PROJECT_OPEN_TIMES_CHARS) {
      promise.resolve(Arguments.createMap().apply { putString("status", "too_large") })
      return
    }
    desktopPreferences.edit().putString(KEY_PROJECT_OPEN_TIMES, json).apply()
    promise.resolve(Arguments.createMap().apply { putString("status", "success") })
  }

  @ReactMethod
  fun getDesktopPreferences(promise: Promise) {
    try {
      promise.resolve(desktopPreferencesMap())
    } catch (_: Exception) {
      promise.reject("desktop_preferences_failed", "desktop preferences unavailable")
    }
  }

  @ReactMethod
  fun setDesktopPreferences(request: ReadableMap, promise: Promise) {
    try {
      val themeId = optionalString(request, KEY_DESKTOP_THEME_ID)
      val wallpaperMode = optionalString(request, KEY_DESKTOP_WALLPAPER_MODE)
      val editor = desktopPreferences.edit()
      var changed = false
      if (themeId != null && themeId in VALID_DESKTOP_THEMES) {
        editor.putString(KEY_DESKTOP_THEME_ID, themeId)
        changed = true
      }
      // A photo wallpaper can only be chosen once one has been imported.
      if (wallpaperMode != null && wallpaperMode in VALID_WALLPAPER_MODES &&
        (wallpaperMode != WALLPAPER_MODE_CUSTOM || currentCustomWallpaper() != null)
      ) {
        editor.putString(KEY_DESKTOP_WALLPAPER_MODE, wallpaperMode)
        changed = true
      }
      if (changed) editor.apply()
      promise.resolve(desktopPreferencesMap())
    } catch (_: Exception) {
      promise.reject("desktop_preferences_failed", "desktop preferences update failed")
    }
  }

  /**
   * Opens the system photo picker and makes the chosen photo the wallpaper.
   * Resolves the desktop preferences plus `status`: "picked" or "cancelled".
   * Needs no storage permission: the picker grants access to the one photo.
   */
  @ReactMethod
  fun pickWallpaper(promise: Promise) {
    val activity = appContext.currentActivity
    if (activity == null) {
      promise.reject("wallpaper_unavailable", "no activity")
      return
    }
    if (!wallpaperPickInProgress.compareAndSet(false, true)) {
      promise.reject("wallpaper_busy", "a wallpaper is already being picked")
      return
    }
    val listener = object : BaseActivityEventListener() {
      override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != PICK_WALLPAPER_REQUEST_CODE) return
        appContext.removeActivityEventListener(this)
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) {
          wallpaperPickInProgress.set(false)
          promise.resolve(desktopPreferencesMap().apply { putString("status", "cancelled") })
          return
        }
        val metrics = appContext.resources.displayMetrics
        wallpaperExecutor.execute {
          try {
            val id = wallpaperImporter.import(appContext.contentResolver, uri, metrics.widthPixels, metrics.heightPixels)
            desktopPreferences.edit()
              .putString(KEY_CUSTOM_WALLPAPER, id)
              .putString(KEY_DESKTOP_WALLPAPER_MODE, WALLPAPER_MODE_CUSTOM)
              .commit()
            promise.resolve(desktopPreferencesMap().apply { putString("status", "picked") })
          } catch (_: OutOfMemoryError) {
            promise.reject("wallpaper_too_large", "the photo is too large to open")
          } catch (_: Exception) {
            promise.reject("wallpaper_unreadable", "the photo could not be opened")
          } finally {
            wallpaperPickInProgress.set(false)
          }
        }
      }
    }
    appContext.addActivityEventListener(listener)
    try {
      activity.startActivityForResult(photoPickerIntent(), PICK_WALLPAPER_REQUEST_CODE)
    } catch (_: ActivityNotFoundException) {
      try {
        activity.startActivityForResult(getContentImageIntent(), PICK_WALLPAPER_REQUEST_CODE)
      } catch (_: ActivityNotFoundException) {
        appContext.removeActivityEventListener(listener)
        wallpaperPickInProgress.set(false)
        promise.reject("wallpaper_unavailable", "no photo picker")
      }
    }
  }

  /** The system photo picker where it exists (Android 11+ with the SDK extension), else any image chooser. */
  private fun photoPickerIntent(): Intent {
    val hasPhotoPicker = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ||
      (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2)
    return if (hasPhotoPicker) Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*") else getContentImageIntent()
  }

  private fun getContentImageIntent(): Intent =
    Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")

  private fun currentCustomWallpaper(): WallpaperImporter.Imported? =
    wallpaperImporter.current(desktopPreferences.getString(KEY_CUSTOM_WALLPAPER, null))

  /** How often the first-minimize coachmark has been shown to one Horus user. */
  @ReactMethod
  fun getMinimizeCoachmarkCount(userKey: String, promise: Promise) {
    if (!COACHMARK_USER_KEY_PATTERN.matches(userKey)) {
      promise.reject("invalid_user_key", "invalid user key")
      return
    }
    promise.resolve(desktopPreferences.getInt(KEY_MINIMIZE_COACHMARK_PREFIX + userKey, 0))
  }

  @ReactMethod
  fun recordMinimizeCoachmarkShown(userKey: String, promise: Promise) {
    if (!COACHMARK_USER_KEY_PATTERN.matches(userKey)) {
      promise.reject("invalid_user_key", "invalid user key")
      return
    }
    val key = KEY_MINIMIZE_COACHMARK_PREFIX + userKey
    val next = (desktopPreferences.getInt(key, 0) + 1).coerceAtMost(MAX_COACHMARK_COUNT)
    desktopPreferences.edit().putInt(key, next).apply()
    promise.resolve(next)
  }

  @ReactMethod
  fun getMemoryPolicy(promise: Promise) {
    try {
      val mode = sessionSettings.readLowMemoryMode()
      val profile = AdaptiveMemoryProfile.fromContext(appContext, mode)
      promise.resolve(memoryPolicyMap(profile))
    } catch (_: Exception) {
      promise.reject("memory_policy_failed", "memory policy unavailable")
    }
  }

  @ReactMethod
  fun setMemoryPolicy(request: ReadableMap, promise: Promise) {
    try {
      optionalString(request, KEY_LOW_MEMORY_MODE)?.let { rawMode ->
        LowMemoryMode.entries.firstOrNull { it.id == rawMode }?.let { mode ->
          sessionSettings.writeLowMemoryMode(mode)
        }
      }
      if (request.hasKey(KEY_AUTO_HIBERNATE_IDLE) &&
        request.getType(KEY_AUTO_HIBERNATE_IDLE) == ReadableType.Boolean
      ) {
        sessionSettings.writeAutoHibernateIdle(request.getBoolean(KEY_AUTO_HIBERNATE_IDLE))
      }
      val profile = AdaptiveMemoryProfile.fromContext(appContext, sessionSettings.readLowMemoryMode())
      NativeTerminalEngineRegistry.configureScrollbackMaxBytes(profile.scrollbackMaxBytes())
      promise.resolve(memoryPolicyMap(profile))
    } catch (_: Exception) {
      promise.reject("memory_policy_failed", "memory policy update failed")
    }
  }

  @ReactMethod
  fun getLastOomDiagnostic(sessionId: String?, promise: Promise) {
    try {
      val diagnostic = oomDiagnosticStore.readRecent(sessionId)
      if (diagnostic == null) {
        promise.resolve(null)
        return
      }
      promise.resolve(
        Arguments.createMap().apply {
          putString("sessionId", diagnostic.sessionId)
          putString("toolchain", diagnostic.toolchain)
          if (diagnostic.exitCode != null) putInt("exitCode", diagnostic.exitCode) else putNull("exitCode")
          if (diagnostic.signal != null) putString("signal", diagnostic.signal) else putNull("signal")
          putString("reason", diagnostic.reason)
          if (diagnostic.vmHwmBytes != null) {
            putDouble("vmHwmBytes", diagnostic.vmHwmBytes.toDouble())
          } else {
            putNull("vmHwmBytes")
          }
          if (diagnostic.rssAnonBytes != null) {
            putDouble("rssAnonBytes", diagnostic.rssAnonBytes.toDouble())
          } else {
            putNull("rssAnonBytes")
          }
          if (diagnostic.memAvailableBytes != null) {
            putDouble("memAvailableBytes", diagnostic.memAvailableBytes.toDouble())
          } else {
            putNull("memAvailableBytes")
          }
          if (diagnostic.comm != null) putString("comm", diagnostic.comm) else putNull("comm")
          putDouble("recordedAtMs", diagnostic.recordedAtMs.toDouble())
        },
      )
    } catch (_: Exception) {
      promise.resolve(null)
    }
  }

  private fun desktopPreferencesMap(): WritableMap {
    val themeId = desktopPreferences.getString(KEY_DESKTOP_THEME_ID, null)
      ?.takeIf { it in VALID_DESKTOP_THEMES } ?: DEFAULT_DESKTOP_THEME_ID
    val custom = currentCustomWallpaper()
    // A missing photo (cleared storage, failed import) falls back to the theme artwork.
    val wallpaperMode = desktopPreferences.getString(KEY_DESKTOP_WALLPAPER_MODE, null)
      ?.takeIf { it in VALID_WALLPAPER_MODES && (it != WALLPAPER_MODE_CUSTOM || custom != null) }
      ?: DEFAULT_DESKTOP_WALLPAPER_MODE
    return Arguments.createMap().apply {
      putString(KEY_DESKTOP_THEME_ID, themeId)
      putString(KEY_DESKTOP_WALLPAPER_MODE, wallpaperMode)
      if (custom != null) {
        putString("customWallpaperUri", Uri.fromFile(custom.wallpaper).toString())
        putString("customWallpaperBlurUri", Uri.fromFile(custom.blur).toString())
      }
    }
  }

  private fun memoryPolicyMap(profile: AdaptiveMemoryProfile): WritableMap {
    val autoHibernateIdle = sessionSettings.readAutoHibernateIdle(profile.defaultAutoHibernateIdle())
    val maxConcurrentSessions = sessionSettings.readLimit(profile.defaultMaxConcurrentSessions())
    val availableMemoryBytes = AdaptiveMemoryProfile.readDeviceAvailableMemoryBytes(appContext)
    return Arguments.createMap().apply {
      putString(KEY_LOW_MEMORY_MODE, profile.mode.id)
      putBoolean(KEY_AUTO_HIBERNATE_IDLE, autoHibernateIdle)
      putString("effectiveTier", profile.tier.name.lowercase(Locale.US))
      putBoolean("isLowMemoryActive", profile.isLowMemoryActive)
      putDouble("scrollbackMaxBytes", profile.scrollbackMaxBytes().toDouble())
      putDouble("totalMemoryBytes", profile.totalMemoryBytes.toDouble())
      putDouble("availableMemoryBytes", availableMemoryBytes.toDouble())
      putInt("defaultMaxConcurrentSessions", profile.defaultMaxConcurrentSessions())
      putInt("maxConcurrentSessions", maxConcurrentSessions)
    }
  }

  private fun optionalString(request: ReadableMap, key: String): String? =
    request.takeIf { it.hasKey(key) && it.getType(key) == ReadableType.String }?.getString(key)

  private fun isWifiConnected(): Boolean {
    val manager = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
  }

  private fun detectNetworkType(): String {
    val manager = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return "offline"
    val network = manager.activeNetwork ?: return "offline"
    val capabilities = manager.getNetworkCapabilities(network) ?: return "offline"
    return when {
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
      capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) -> "wifi"
      else -> "offline"
    }
  }

  private fun normalizeCpuArch(abi: String?): String? {
    val raw = abi?.trim()?.lowercase(Locale.US) ?: return null
    if (raw.isEmpty()) return null
    return when {
      raw.startsWith("arm64") || raw == "aarch64" -> "arm64"
      raw.startsWith("armeabi-v7") -> "armv7"
      raw.startsWith("armeabi") -> "arm"
      else -> raw
    }
  }

  /** A network Android has validated as reaching the internet. */
  private fun isOnline(): Boolean {
    val manager = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
    val network = manager.activeNetwork ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
      capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
  }

  companion object {
    const val NAME = "HorusDevice"
    private const val PROFILE_PREFERENCES = "horus_profile"
    private const val DESKTOP_PREFERENCES = "horus_desktop_prefs"
    private const val KEY_GITHUB_USERNAME = "github_username"
    private const val KEY_GITHUB_AVATAR_URL = "github_avatar_url"
    private const val GITHUB_REPOSITORY_CACHE_PREFERENCES = "horus_github_repositories"
    private const val KEY_GITHUB_REPOSITORY_CACHE_USERNAME = "username"
    private const val KEY_GITHUB_REPOSITORY_CACHE_REPOSITORIES = "repositories"
    private const val KEY_GITHUB_REPOSITORY_CACHE_FETCHED_AT = "fetchedAtMs"
    // About 40 chars per repository: thousands of repositories, still a small file.
    private const val MAX_GITHUB_REPOSITORY_CACHE_CHARS = 256 * 1024
    private const val KEY_DESKTOP_THEME_ID = "themeId"
    private const val KEY_PROJECT_OPEN_TIMES = "projectOpenTimes"
    private const val MAX_PROJECT_OPEN_TIMES_CHARS = 32 * 1024
    private const val KEY_DESKTOP_WALLPAPER_MODE = "wallpaperMode"
    private const val DEFAULT_DESKTOP_THEME_ID = "horus"
    private const val DEFAULT_DESKTOP_WALLPAPER_MODE = "theme"
    private const val KEY_LOW_MEMORY_MODE = "lowMemoryMode"
    private const val KEY_AUTO_HIBERNATE_IDLE = "autoHibernateIdle"
    private val VALID_DESKTOP_THEMES = setOf("horus", "matte-black", "tokyo-night", "kanagawa")
    private const val WALLPAPER_MODE_CUSTOM = "custom"
    private const val KEY_CUSTOM_WALLPAPER = "customWallpaper"
    private const val PICK_WALLPAPER_REQUEST_CODE = 0x4857
    private val VALID_WALLPAPER_MODES = setOf("theme", "solid", WALLPAPER_MODE_CUSTOM)
    private const val KEY_MINIMIZE_COACHMARK_PREFIX = "minimizeCoachmarkCount:"
    private const val MAX_COACHMARK_COUNT = 100
    private val COACHMARK_USER_KEY_PATTERN = Regex("[A-Za-z0-9._@:-]{1,96}")
    private val GITHUB_USERNAME_PATTERN = Regex("[A-Za-z0-9][A-Za-z0-9-]{0,38}")
    private val GITHUB_AVATAR_PATH_PATTERN = Regex("https://avatars\\.githubusercontent\\.com/[A-Za-z0-9._~!$'()*+,;=:@%/-]{1,256}")
  }
}
