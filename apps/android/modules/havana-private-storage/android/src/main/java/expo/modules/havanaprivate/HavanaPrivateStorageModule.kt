package expo.modules.havanaprivate

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// The key is generated inside AndroidKeyStore; it never crosses the JS bridge.
// AES-GCM binds each record to its existing SQLite key, preventing swaps.
class HavanaPrivateStorageModule : Module() {
  private val alias = "havananice.v2.private-storage.v1"
  private val allowed = setOf("havana-v2-chat-local-v1", "havana-v2-chat-confirmed-history-v1",
    "havana-v2-member-catalogs-v1", "havana-v2-family-directory-v1", "havana-v2-member-activity-v1")
  private val maxBytes = 4 * 1024 * 1024
  @Synchronized private fun key(create: Boolean): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val existing = store.getKey(alias, null) as? SecretKey
    if (existing != null) return existing
    check(create) { "Private storage key unavailable" }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setRandomizedEncryptionRequired(true).build())
    return generator.generateKey()
  }
  private fun seal(record: String, clear: String): String {
    require(record in allowed)
    val bytes = clear.toByteArray(Charsets.UTF_8)
    require(bytes.size <= maxBytes)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key(true))
    cipher.updateAAD(record.toByteArray(Charsets.UTF_8))
    check(cipher.iv.size == 12)
    return Base64.encodeToString(cipher.iv + cipher.doFinal(bytes), Base64.NO_WRAP)
  }
  private fun open(record: String, sealed: String): String {
    require(record in allowed && sealed.length <= (maxBytes + 28) * 2)
    val bytes = Base64.decode(sealed, Base64.NO_WRAP)
    require(bytes.size in 28..(maxBytes + 28))
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
    cipher.updateAAD(record.toByteArray(Charsets.UTF_8))
    return String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
  }
  override fun definition() = ModuleDefinition {
    Name("HavanaPrivateStorage")
    AsyncFunction("seal") { record: String, clear: String -> seal(record, clear) }
    AsyncFunction("open") { record: String, sealed: String -> open(record, sealed) }
  }
}
