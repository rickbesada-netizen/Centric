package app.centric.updater

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class UpdaterModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private fun info() = mapOf(
    "version" to Updater.current(context),
    "available" to Updater.available(context),
    "allowed" to Updater.allowed(context),
    "silent" to Updater.silent(context),
    "auto" to Updater.prefs(context).getBoolean("auto", true)
  )

  override fun definition() = ModuleDefinition {
    Name("CentricUpdater")
    Events("state")

    OnCreate {
      Updater.listener = { s -> sendEvent("state", mapOf("state" to s)) }
      appContext.reactContext?.applicationContext?.let { Updater.schedule(it) }
    }
    OnDestroy { Updater.listener = null }
    OnActivityEntersForeground { Updater.visible = true }
    OnActivityEntersBackground { Updater.visible = false }

    AsyncFunction("info") { info() }
    AsyncFunction("check") {
      Updater.visible = appContext.currentActivity != null
      Updater.check(context)
      info()
    }
    AsyncFunction("setAuto") { on: Boolean -> Updater.prefs(context).edit().putBoolean("auto", on).apply() }
    AsyncFunction("setBusy") { on: Boolean -> Updater.prefs(context).edit().putBoolean("busy", on).apply() }
    AsyncFunction("setSharing") { on: Boolean, title: String, body: String ->
      Updater.prefs(context).edit().putBoolean("sharing", on).putString("title", title).putString("body", body).apply()
    }
    AsyncFunction("openPermission") {
      appContext.currentActivity?.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName)))
      Unit
    }
    // Comes back when the download is handed to Android's installer. What happens next arrives as a "state" event.
    AsyncFunction("install") {
      val c = context
      try {
        Updater.install(c)
      } catch (e: Exception) {
        Log.w(Updater.TAG, "Update failed", e)
        throw e
      }
    }
  }
}
