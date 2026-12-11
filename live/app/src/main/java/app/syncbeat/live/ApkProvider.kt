package app.syncbeat.live

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.File

/**
 * Serves the installed APK as a `content://` stream so the share sheet can hand
 * it to another app (WhatsApp, Nearby Share, a file manager) without needing a
 * FileProvider from AndroidX.
 */
class ApkProvider : ContentProvider() {

    override fun onCreate(): Boolean = true

    override fun getType(uri: Uri): String = APK_MIME

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val context = context ?: throw IllegalStateException("no context")
        val apk = File(context.cacheDir, FILE_NAME)
        return ParcelFileDescriptor.open(apk, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor? = null

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?
    ): Int = 0

    companion object {
        const val APK_MIME = "application/vnd.android.package-archive"
        private const val FILE_NAME = "syncbeat.apk"

        /** Copies the installed package into the cache and returns a shareable URI. */
        fun shareableUri(context: Context): Uri? {
            return try {
                val source = File(context.applicationInfo.sourceDir)
                val target = File(context.cacheDir, FILE_NAME)
                if (!target.exists() || target.length() != source.length()) {
                    source.inputStream().use { input ->
                        target.outputStream().use { output -> input.copyTo(output) }
                    }
                }
                Uri.parse("content://${context.packageName}.apk/$FILE_NAME")
            } catch (error: Throwable) {
                null
            }
        }
    }
}
