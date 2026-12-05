package dev.privategl.privategl

import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.IOException

class MainActivity : FlutterActivity() {
    companion object {
        private const val MEDIA_SAVE_CHANNEL = "dev.privategl.mobile/media_save"
        private const val APP_INFO_CHANNEL = "dev.privategl.mobile/app_info"
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            APP_INFO_CHANNEL
        ).setMethodCallHandler { call, result ->
            when (call.method) {
                "getAppVersion" -> {
                    try {
                        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            packageManager.getPackageInfo(
                                packageName,
                                PackageManager.PackageInfoFlags.of(0)
                            )
                        } else {
                            @Suppress("DEPRECATION")
                            packageManager.getPackageInfo(packageName, 0)
                        }
                        val buildCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            info.longVersionCode
                        } else {
                            @Suppress("DEPRECATION")
                            info.versionCode.toLong()
                        }
                        result.success(
                            mapOf(
                                "version" to (info.versionName ?: ""),
                                "buildNumber" to buildCode.toString()
                            )
                        )
                    } catch (_: Exception) {
                        result.success(null)
                    }
                }
                "openExternalUrl" -> {
                    val rawUrl = call.argument<String>("url")?.trim()
                    if (rawUrl.isNullOrEmpty() ||
                        (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))
                    ) {
                        result.success(false)
                        return@setMethodCallHandler
                    }
                    try {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(rawUrl)).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                        result.success(true)
                    } catch (_: Exception) {
                        result.success(false)
                    }
                }
                else -> result.notImplemented()
            }
        }

        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            MEDIA_SAVE_CHANNEL
        ).setMethodCallHandler { call, result ->
            if (call.method != "saveToPublicGallery") {
                result.notImplemented()
                return@setMethodCallHandler
            }

            val filePath = call.argument<String>("filePath")
            val fileName = call.argument<String>("fileName")
            val mimeType = call.argument<String>("mimeType") ?: "application/octet-stream"

            if (filePath.isNullOrBlank() || fileName.isNullOrBlank()) {
                result.error("INVALID_ARGS", "filePath and fileName are required", null)
                return@setMethodCallHandler
            }

            val mainHandler = Handler(Looper.getMainLooper())
            Thread {
                try {
                    val savedLocation = saveFileToPublicDirectory(
                        sourceFile = File(filePath),
                        fileName = fileName,
                        mimeType = mimeType
                    )
                    mainHandler.post { result.success(savedLocation) }
                } catch (e: Exception) {
                    mainHandler.post {
                        result.error(
                            "SAVE_FAILED",
                            e.message ?: "Failed to save file",
                            null
                        )
                    }
                }
            }.start()
        }
    }

    private fun saveFileToPublicDirectory(
        sourceFile: File,
        fileName: String,
        mimeType: String
    ): String {
        if (!sourceFile.exists()) {
            throw IOException("Downloaded temp file not found")
        }

        val isVideo = mimeType.startsWith("video/", ignoreCase = true)
        val isImage = mimeType.startsWith("image/", ignoreCase = true)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = applicationContext.contentResolver
            val (collectionUri, relativeDir) = when {
                isVideo -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI to "${Environment.DIRECTORY_MOVIES}/PrivateGL"
                isImage -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI to "${Environment.DIRECTORY_PICTURES}/PrivateGL"
                else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI to "${Environment.DIRECTORY_DOWNLOADS}/PrivateGL"
            }

            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                put(MediaStore.MediaColumns.RELATIVE_PATH, relativeDir)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            var itemUri = try {
                resolver.insert(collectionUri, values)
            } catch (_: IllegalArgumentException) {
                null
            }

            var targetDir = relativeDir
            if (itemUri == null && collectionUri != MediaStore.Downloads.EXTERNAL_CONTENT_URI) {
                targetDir = "${Environment.DIRECTORY_DOWNLOADS}/PrivateGL"
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, targetDir)
                itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            }

            val uri = itemUri ?: throw IOException("Failed to create MediaStore entry")

            try {
                resolver.openOutputStream(uri)?.use { output ->
                    sourceFile.inputStream().use { input ->
                        input.copyTo(output)
                    }
                } ?: throw IOException("Failed to open MediaStore output stream")

                val doneValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                resolver.update(uri, doneValues, null, null)
                return "$targetDir/$fileName"
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
        }

        @Suppress("DEPRECATION")
        val baseDir = Environment.getExternalStoragePublicDirectory(
            when {
                isVideo -> Environment.DIRECTORY_MOVIES
                isImage -> Environment.DIRECTORY_PICTURES
                else -> Environment.DIRECTORY_DOWNLOADS
            }
        )
        val outDir = File(baseDir, "PrivateGL").apply { mkdirs() }
        val targetFile = resolveUniqueFile(outDir, fileName)
        sourceFile.inputStream().use { input ->
            targetFile.outputStream().use { output ->
                input.copyTo(output)
            }
        }
        MediaScannerConnection.scanFile(
            applicationContext,
            arrayOf(targetFile.absolutePath),
            arrayOf(mimeType),
            null
        )
        return targetFile.absolutePath
    }

    private fun resolveUniqueFile(dir: File, fileName: String): File {
        var candidate = File(dir, fileName)
        if (!candidate.exists()) return candidate
        val dotIdx = fileName.lastIndexOf('.')
        val stem = if (dotIdx > 0) fileName.substring(0, dotIdx) else fileName
        val ext = if (dotIdx > 0) fileName.substring(dotIdx) else ""
        var counter = 1
        while (candidate.exists()) {
            candidate = File(dir, "$stem ($counter)$ext")
            counter++
        }
        return candidate
    }
}
