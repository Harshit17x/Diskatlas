package com.diskatlas.app

import android.app.Activity
import android.app.usage.StorageStatsManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.media.ThumbnailUtils
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.os.StatFs
import android.os.storage.StorageManager
import android.os.storage.StorageVolume
import android.provider.DocumentsContract
import android.provider.Settings
import android.util.Base64
import android.util.Size
import android.view.WindowManager
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.concurrent.thread

@InvokeArg
class PathArgs {
  lateinit var path: String
}

@InvokeArg
class ThumbnailArgs {
  lateinit var path: String
  var pixels: Int = 0
}

@InvokeArg
class SwitchArgs {
  var on: Boolean = false
}

/** Called from `src/services/android.rs` only, never from the page. */
@TauriPlugin
class DevicePlugin(private val activity: Activity) : Plugin(activity) {
  private val storage = activity.getSystemService(Context.STORAGE_SERVICE) as StorageManager

  private fun mounted(): List<Pair<StorageVolume, File>> =
    storage.storageVolumes
      .filter { it.state == Environment.MEDIA_MOUNTED || it.state == Environment.MEDIA_MOUNTED_READ_ONLY }
      .mapNotNull { volume -> volume.directory?.let { volume to it } }
      .sortedByDescending { it.first.isPrimary }

  @Command
  fun volumes(invoke: Invoke) {
    val list = JSArray()
    for ((volume, dir) in mounted()) {
      val (total, free) = space(volume, dir)
      list.put(
        JSObject()
          .put("id", if (volume.isPrimary) "internal" else volume.uuid ?: dir.path)
          .put("name", if (volume.isPrimary) "Internal storage" else volume.getDescription(activity))
          .put("path", dir.path)
          .put("isPrimary", volume.isPrimary)
          .put("isRemovable", volume.isRemovable)
          .put("isReadOnly", volume.state == Environment.MEDIA_MOUNTED_READ_ONLY)
          .put("totalBytes", total)
          .put("freeBytes", free)
      )
    }
    invoke.resolve(JSObject().put("volumes", list))
  }

  /** Android's own Settings counts the whole phone, not just the part that holds files. */
  private fun space(volume: StorageVolume, dir: File): Pair<Long, Long> {
    if (volume.isPrimary) {
      try {
        val stats = activity.getSystemService(Context.STORAGE_STATS_SERVICE) as StorageStatsManager
        return stats.getTotalBytes(StorageManager.UUID_DEFAULT) to stats.getFreeBytes(StorageManager.UUID_DEFAULT)
      } catch (_: Exception) {
        // Fall through to the file system's own numbers.
      }
    }
    return try {
      StatFs(dir.path).let { it.totalBytes to it.availableBytes }
    } catch (_: IllegalArgumentException) {
      0L to 0L
    }
  }

  @Command
  fun fileAccess(invoke: Invoke) {
    invoke.resolve(JSObject().put("granted", Environment.isExternalStorageManager()))
  }

  @Command
  fun openFileAccessSettings(invoke: Invoke) {
    val app = Uri.fromParts("package", activity.packageName, null)
    try {
      activity.startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, app))
    } catch (_: ActivityNotFoundException) {
      activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
    }
    invoke.resolve()
  }

  @Command
  fun openFolder(invoke: Invoke) {
    val folder = File(invoke.parseArgs(PathArgs::class.java).path)
    val (volume, root) = mounted().firstOrNull { folder.startsWith(it.second) }
      ?: return invoke.reject("This folder is not in shared storage")
    val volumeId = if (volume.isPrimary) "primary" else volume.uuid
    val document = DocumentsContract.buildDocumentUri(
      "com.android.externalstorage.documents",
      "$volumeId:${folder.relativeTo(root).path}"
    )
    try {
      activity.startActivity(
        Intent(Intent.ACTION_VIEW).setDataAndType(document, DocumentsContract.Document.MIME_TYPE_DIR)
      )
      invoke.resolve()
    } catch (_: ActivityNotFoundException) {
      invoke.reject("No app on this phone can show folders")
    }
  }

  @Command
  fun openFile(invoke: Invoke) {
    val file = File(invoke.parseArgs(PathArgs::class.java).path)
    val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "*/*"
    try {
      val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
      activity.startActivity(
        Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      )
      invoke.resolve()
    } catch (_: ActivityNotFoundException) {
      invoke.reject("No app on this phone can open this file")
    } catch (_: IllegalArgumentException) {
      invoke.reject("This file is not in shared storage")
    }
  }

  @Command
  fun thumbnail(invoke: Invoke) {
    val args = invoke.parseArgs(ThumbnailArgs::class.java)
    // Reading a large video takes a while, and commands run on the main thread.
    thread {
      val jpeg = try {
        picture(File(args.path), args.pixels)?.let { bitmap ->
          val out = ByteArrayOutputStream()
          bitmap.compress(Bitmap.CompressFormat.JPEG, 80, out)
          Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        }
      } catch (_: Exception) {
        null // Damaged, protected or of an unknown kind.
      } catch (_: OutOfMemoryError) {
        null
      }
      invoke.resolve(JSObject().put("jpeg", jpeg))
    }
  }

  private fun picture(file: File, pixels: Int): Bitmap? {
    val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: ""
    return when {
      type.startsWith("image/") -> ThumbnailUtils.createImageThumbnail(file, Size(pixels, pixels), null)
      type.startsWith("video/") -> ThumbnailUtils.createVideoThumbnail(file, Size(pixels, pixels), null)
      type == "application/pdf" -> firstPage(file, pixels)
      else -> null
    }
  }

  private fun firstPage(file: File, pixels: Int): Bitmap =
    PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)).use { pdf ->
      pdf.openPage(0).use { page ->
        val scale = pixels.toFloat() / maxOf(page.width, page.height)
        val width = (page.width * scale).toInt().coerceAtLeast(1)
        val height = (page.height * scale).toInt().coerceAtLeast(1)
        Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).also {
          it.eraseColor(Color.WHITE)
          page.render(it, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
        }
      }
    }

  @Command
  fun keepScreenOn(invoke: Invoke) {
    val on = invoke.parseArgs(SwitchArgs::class.java).on
    activity.runOnUiThread {
      if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
    invoke.resolve()
  }

  @Command
  fun darkBars(invoke: Invoke) {
    val on = invoke.parseArgs(SwitchArgs::class.java).on
    activity.runOnUiThread { (activity as MainActivity).setDarkBars(on) }
    invoke.resolve()
  }

  @Command
  fun leave(invoke: Invoke) {
    activity.runOnUiThread { activity.moveTaskToBack(true) }
    invoke.resolve()
  }
}
