package expo.modules.havanaupdate

import android.content.Intent
import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class HavanaUpdateProvider : FileProvider()

class HavanaAppUpdateModule : Module() {
  private val worker = Executors.newSingleThreadExecutor()
  private val running = AtomicBoolean(false)
  private val cancelled = AtomicBoolean(false)
  private val percent = AtomicInteger(0)
  @Volatile private var verifiedIdentity: String? = null
  @Volatile private var activeConnection: HttpURLConnection? = null
  private val source = "https://github.com/Abnernoa97/havana-nice-v2/releases/download/v2-android-current/HAVANA-NICE-V2-LATEST.apk"
  private val allowedHosts = setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com")
  private fun context(): Context = requireNotNull(appContext.reactContext)
  private fun directory(context: Context) = File(context.cacheDir, "havana-update").apply { mkdirs() }
  private fun apk(context: Context) = File(directory(context), "HAVANA-NICE-V2.apk")
  private fun checkArguments(sha: String, size: Double, versionCode: Int): Long {
    require(sha.matches(Regex("[a-f0-9]{64}")))
    require(size.isFinite() && size >= 1024 && size <= 512.0 * 1024 * 1024 && size == size.toLong().toDouble())
    require(versionCode > 0)
    return size.toLong()
  }
  private fun checkCancelled() { if (cancelled.get()) throw IOException("Cancelled") }
  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }
  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo): Set<String> {
    val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
    return signatures?.map { hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }?.toSet() ?: emptySet()
  }
  @Suppress("DEPRECATION")
  private fun verify(context: Context, file: File, sha: String, size: Long, versionCode: Int) {
    require(file.isFile && file.length() == size)
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(128 * 1024)
      while (true) {
        checkCancelled()
        val n = input.read(buffer)
        if (n < 0) break
        digest.update(buffer, 0, n)
      }
    }
    require(hex(digest.digest()) == sha)
    val pm = context.packageManager
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val archive = requireNotNull(pm.getPackageArchiveInfo(file.absolutePath, flags))
    val installed = pm.getPackageInfo(context.packageName, flags)
    require(archive.packageName == context.packageName)
    if (Build.VERSION.SDK_INT >= 28) {
      require(archive.longVersionCode == versionCode.toLong() && archive.longVersionCode > installed.longVersionCode)
    } else {
      require(archive.versionCode == versionCode && archive.versionCode > installed.versionCode)
    }
    require(signers(archive).isNotEmpty() && signers(archive) == signers(installed))
  }
  private fun download(context: Context, sha: String, size: Long, versionCode: Int) {
    val file = apk(context)
    if (file.exists()) {
      try { verify(context, file, sha, size, versionCode); percent.set(100); return }
      catch (_: Exception) { file.delete(); checkCancelled() }
    }
    val part = File(directory(context), "download.part.apk")
    part.delete()
    require(directory(context).usableSpace >= size + 128L * 1024 * 1024)
    var url = URL(source)
    try {
      for (attempt in 0..5) {
        checkCancelled()
        require(url.protocol == "https" && url.host in allowedHosts && url.userInfo == null && (url.port == -1 || url.port == 443))
        val connection = url.openConnection() as HttpURLConnection
        activeConnection = connection
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 15000
        connection.readTimeout = 30000
        connection.setRequestProperty("Accept-Encoding", "identity")
        connection.setRequestProperty("User-Agent", "HAVANA-NICE-V2")
        try {
          val status = connection.responseCode
          if (status in 300..399) {
            url = URL(url, requireNotNull(connection.getHeaderField("Location")))
            continue
          }
          require(status == 200)
          val length = connection.contentLengthLong
          require(length == -1L || length == size)
          var total = 0L
          connection.inputStream.use { input ->
            part.outputStream().use { output ->
              val buffer = ByteArray(128 * 1024)
              while (true) {
                checkCancelled()
                val n = input.read(buffer)
                if (n < 0) break
                total += n
                require(total <= size)
                output.write(buffer, 0, n)
                percent.set((total * 99 / size).toInt())
              }
              output.fd.sync()
            }
          }
          require(total == size)
          verify(context, part, sha, size, versionCode)
          checkCancelled()
          require(part.renameTo(file))
          percent.set(100)
          return
        } finally {
          activeConnection = null
          connection.disconnect()
        }
      }
      throw IOException("Too many redirects")
    } finally { part.delete() }
  }
  private fun cancel() {
    cancelled.set(true)
    activeConnection?.disconnect()
  }
  override fun definition() = ModuleDefinition {
    Name("HavanaAppUpdate")
    Function("progress") { percent.get() }
    Function("cancel") { cancel() }
    AsyncFunction("download") { sha: String, size: Double, versionCode: Int, promise: Promise ->
      if (!running.compareAndSet(false, true)) {
        promise.reject("E_UPDATE_BUSY", "Actualización en curso", null)
        return@AsyncFunction
      }
      cancelled.set(false); percent.set(0); verifiedIdentity = null
      worker.execute {
        try {
          download(context(), sha, checkArguments(sha, size, versionCode), versionCode)
          verifiedIdentity = "$sha:$size:$versionCode"
          running.set(false)
          promise.resolve(null)
        } catch (_: Exception) {
          running.set(false)
          promise.reject("E_UPDATE_DOWNLOAD", "No se pudo verificar la actualización", null)
        }
      }
    }
    AsyncFunction("install") { sha: String, size: Double, versionCode: Int ->
      require(!running.get())
      val context = context()
      val file = apk(context)
      // Only the file promoted after digest, package, version and signer verification.
      // The Android package installer independently checks the signed APK again.
      require(verifiedIdentity == "$sha:$size:$versionCode")
      require(file.isFile && file.length() == checkArguments(sha, size, versionCode))
      val activity = requireNotNull(appContext.currentActivity)
      if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
        activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName)))
        "permission"
      } else {
        val uri = FileProvider.getUriForFile(context, context.packageName + ".havana.update", file)
        val intent = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(intent)
        "installer"
      }
    }.runOnQueue(Queues.MAIN)
    OnDestroy { cancel(); worker.shutdownNow() }
  }
}
