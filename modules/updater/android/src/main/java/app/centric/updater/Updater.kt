package app.centric.updater

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/**
 * Finds new versions on the project's GitHub releases and installs them.
 * Android itself refuses any file that is not signed with the same key as the app already on the phone.
 */
internal object Updater {
  const val TAG = "CentricUpdate"
  private const val REPO = "rickbesada-netizen/Centric"
  private const val JOB = 712345
  private const val EVERY = 6 * 60 * 60 * 1000L
  private const val MAX_BYTES = 300_000_000L

  @Volatile var visible = false
  @Volatile var listener: ((String) -> Unit)? = null

  fun prefs(c: Context): SharedPreferences = c.getSharedPreferences("centric_updater", Context.MODE_PRIVATE)
  fun tell(state: String) { listener?.invoke(state) }

  fun current(c: Context): Int {
    val info = c.packageManager.getPackageInfo(c.packageName, 0)
    @Suppress("DEPRECATION")
    return if (Build.VERSION.SDK_INT >= 28) info.longVersionCode.toInt() else info.versionCode
  }

  /** Newest version seen, or 0 when this one is current. */
  fun available(c: Context): Int = prefs(c).getInt("newVersion", 0).let { if (it > current(c)) it else 0 }

  fun allowed(c: Context): Boolean = Build.VERSION.SDK_INT < 26 || c.packageManager.canRequestPackageInstalls()

  /** Android 12+ lets an app that installed its own last update do the next one without asking. */
  fun silent(c: Context): Boolean {
    if (Build.VERSION.SDK_INT < 31 || !allowed(c)) return false
    return try {
      c.packageManager.getInstallSourceInfo(c.packageName).installingPackageName == c.packageName
    } catch (e: PackageManager.NameNotFoundException) {
      false
    }
  }

  fun schedule(c: Context) {
    // Update checks are a convenience: a problem here must never stop the app opening.
    try {
      val s = c.getSystemService(JobScheduler::class.java) ?: return
      if (s.allPendingJobs.any { it.id == JOB }) return
      s.schedule(
        JobInfo.Builder(JOB, ComponentName(c, UpdateJob::class.java))
          .setPeriodic(EVERY).setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED).setPersisted(true).build()
      )
    } catch (e: RuntimeException) {
      Log.e(TAG, "Could not schedule update checks", e)
    }
  }

  fun check(c: Context): Int {
    val body = open("https://api.github.com/repos/$REPO/releases/latest").let { h ->
      try { h.inputStream.bufferedReader().use { it.readText() } } finally { h.disconnect() }
    }
    val release = JSONObject(body)
    val tag = release.getString("tag_name")
    if (!tag.matches(Regex("v\\d{1,8}"))) return available(c)
    val files = release.getJSONArray("assets")
    for (i in 0 until files.length()) {
      val url = files.getJSONObject(i).getString("browser_download_url")
      if (url.endsWith(".apk") && url.startsWith("https://github.com/$REPO/", ignoreCase = true)) {
        prefs(c).edit().putInt("newVersion", tag.substring(1).toInt()).putString("newUrl", url).apply()
        break
      }
    }
    return available(c)
  }

  @Synchronized
  fun install(c: Context) {
    val url = prefs(c).getString("newUrl", null) ?: return
    if (available(c) == 0) return
    val installer = c.packageManager.packageInstaller
    for (old in installer.mySessions) {
      try { installer.abandonSession(old.sessionId) } catch (e: RuntimeException) { Log.i(TAG, "Old session already closed") }
    }
    val p = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
    p.setAppPackageName(c.packageName)
    if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    val id = installer.createSession(p)
    try {
      installer.openSession(id).use { s ->
        val h = open(url)
        try {
          val size = h.contentLengthLong
          if (size > MAX_BYTES) throw IOException("Update is too large")
          var total = 0L
          s.openWrite("centric.apk", 0, size).use { out ->
            h.inputStream.use { input ->
              val b = ByteArray(65536)
              while (true) {
                val n = input.read(b)
                if (n < 0) break
                total += n
                if (total > MAX_BYTES) throw IOException("Update is too large")
                out.write(b, 0, n)
              }
            }
            s.fsync(out)
          }
          if (size >= 0 && total != size) throw IOException("Download was cut short")
        } finally {
          h.disconnect()
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
        s.commit(PendingIntent.getBroadcast(c, 2, Intent(c, InstallResult::class.java), flags).intentSender)
      }
    } catch (e: Exception) {
      try { installer.abandonSession(id) } catch (x: RuntimeException) { Log.i(TAG, "Session already closed") }
      throw e
    }
  }

  private fun open(url: String): HttpURLConnection {
    val h = URL(url).openConnection() as HttpURLConnection
    h.connectTimeout = 15000
    h.readTimeout = 30000
    h.setRequestProperty("User-Agent", "centric-app")
    if (h.responseCode != 200) {
      val code = h.responseCode
      h.disconnect()
      throw IOException("HTTP $code")
    }
    return h
  }

  fun notify(c: Context, id: Int, title: String, text: String) {
    if (Build.VERSION.SDK_INT < 26) return
    try {
      val m = c.getSystemService(NotificationManager::class.java) ?: return
      m.createNotificationChannel(NotificationChannel("app", "App updates and problems", NotificationManager.IMPORTANCE_DEFAULT))
      val icon = c.resources.getIdentifier("notification_icon", "drawable", c.packageName).takeIf { it != 0 } ?: c.applicationInfo.icon
      val tap = c.packageManager.getLaunchIntentForPackage(c.packageName)?.let { PendingIntent.getActivity(c, id, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE) }
      m.notify(id, Notification.Builder(c, "app").setSmallIcon(icon).setContentTitle(title).setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(tap).setAutoCancel(true).build())
    } catch (e: RuntimeException) {
      Log.w(TAG, "Could not show a notification", e)
    }
  }

  /**
   * After an update or a restart, the location library waits for the app to be opened before it goes back to
   * full tracking. This starts its service straight away, or asks the person to open the app if Android refuses.
   */
  fun resumeSharing(c: Context) {
    val p = prefs(c)
    if (!p.getBoolean("sharing", false)) return
    val ok = Build.VERSION.SDK_INT < 29 || c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
    try {
      if (!ok) throw SecurityException("No background location")
      val options = Bundle()
      options.putString("notificationTitle", p.getString("title", "Centric is on"))
      options.putString("notificationBody", p.getString("body", ""))
      options.putString("notificationColor", "#0B7A75")
      val extras = Bundle()
      extras.putString("appId", c.packageName)
      extras.putString("taskName", "centric-location")
      extras.putBoolean("killService", false)
      extras.putBundle("serviceOptions", options)
      val i = Intent().setComponent(ComponentName(c, "expo.modules.location.services.LocationTaskService")).putExtras(extras)
      if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i)
      Log.i(TAG, "Sharing resumed")
    } catch (e: RuntimeException) {
      Log.w(TAG, "Sharing could not resume by itself", e)
      notify(c, 7123, "Open Centric to keep sharing", "Your phone restarted or Centric updated, so your location may be out of date until you open the app.")
    }
  }
}

/** Runs a few times a day on Wi-Fi, while the app is closed. */
class UpdateJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      var retry = false
      try {
        val v = Updater.check(this)
        val p = Updater.prefs(this)
        if (v > 0 && !Updater.visible && !p.getBoolean("busy", false)) {
          if (p.getBoolean("auto", true) && Updater.silent(this)) {
            Updater.install(this)
          } else if (p.getInt("toldVersion", 0) < v) {
            Updater.notify(this, 7124, "Centric update ready", "Open the app and tap Update now.")
            p.edit().putInt("toldVersion", v).apply()
          }
        }
      } catch (e: Exception) {
        Log.w(Updater.TAG, "Update check failed", e)
        retry = true
      }
      jobFinished(params, retry)
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

/** Hears back from Android's installer. */
class InstallResult : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    when (val status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        @Suppress("DEPRECATION")
        val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        if (ask != null && Updater.visible) {
          c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          Updater.tell("asking")
        } else {
          Updater.notify(c, 7124, "Centric update ready", "Open the app and tap Update now.")
        }
      }
      PackageInstaller.STATUS_SUCCESS -> Unit
      PackageInstaller.STATUS_FAILURE_ABORTED -> Updater.tell("cancelled")
      else -> {
        Log.w(Updater.TAG, "Install failed: $status ${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        Updater.tell(if (status == PackageInstaller.STATUS_FAILURE_CONFLICT || status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE) "reinstall" else "failed")
      }
    }
  }
}

/** After an update or a phone restart. */
class Restarted : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    if (i.action != Intent.ACTION_MY_PACKAGE_REPLACED && i.action != Intent.ACTION_BOOT_COMPLETED) return
    Updater.schedule(c)
    Updater.resumeSharing(c)
  }
}
