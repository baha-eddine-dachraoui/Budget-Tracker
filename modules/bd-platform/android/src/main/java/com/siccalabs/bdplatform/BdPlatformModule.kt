package com.siccalabs.bdplatform

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.net.Uri
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileInputStream
import java.security.KeyStore
import java.security.MessageDigest
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

private data class SynthNote(
  val startHz: Double,
  val endHz: Double,
  val delaySec: Double,
  val durSec: Double,
  val gain: Double,
)

private object AndroidTactileSynth {
  private const val SAMPLE_RATE = 44_100
  private val executor = Executors.newCachedThreadPool()
  private val cache = HashMap<String, ShortArray>()

  private val presets: Map<String, List<SynthNote>> = mapOf(
    "tap" to listOf(SynthNote(920.0, 520.0, 0.0, 0.022, 0.28)),
    "select" to listOf(SynthNote(760.0, 880.0, 0.0, 0.018, 0.22)),
    "confirm" to listOf(
      SynthNote(1046.5, 1046.5, 0.0, 0.095, 0.34),
      SynthNote(1567.98, 1567.98, 0.055, 0.145, 0.30),
    ),
    "transfer" to listOf(
      SynthNote(659.25, 659.25, 0.0, 0.085, 0.30),
      SynthNote(987.77, 987.77, 0.050, 0.135, 0.32),
    ),
    "undo" to listOf(
      SynthNote(392.0, 392.0, 0.0, 0.060, 0.26),
      SynthNote(293.66, 293.66, 0.045, 0.095, 0.24),
    ),
    "warning" to listOf(
      SynthNote(310.0, 260.0, 0.0, 0.065, 0.28),
      SynthNote(250.0, 210.0, 0.085, 0.085, 0.26),
    ),
    "error" to listOf(
      SynthNote(310.0, 260.0, 0.0, 0.065, 0.28),
      SynthNote(250.0, 210.0, 0.085, 0.085, 0.26),
    ),
    "intro" to listOf(
      SynthNote(293.66, 293.66, 0.00, 0.78, 0.24),
      SynthNote(440.00, 440.00, 0.24, 0.70, 0.22),
      SynthNote(587.33, 587.33, 1.12, 0.62, 0.30),
      SynthNote(739.99, 739.99, 1.24, 0.68, 0.30),
      SynthNote(880.00, 880.00, 1.92, 0.76, 0.28),
      SynthNote(1174.66, 1174.66, 2.04, 0.80, 0.20),
    ),
  )

  private fun synthesize(notes: List<SynthNote>): ShortArray {
    val totalSec = notes.maxOfOrNull { it.delaySec + it.durSec } ?: 0.05
    val totalFrames = ceil(totalSec * SAMPLE_RATE).toInt().coerceAtLeast(1)
    val mix = DoubleArray(totalFrames)
    for (note in notes) {
      val startIdx = (note.delaySec * SAMPLE_RATE).toInt()
      val count = (note.durSec * SAMPLE_RATE).toInt().coerceAtLeast(1)
      var phase = 0.0
      for (i in 0 until count) {
        val idx = startIdx + i
        if (idx >= totalFrames) break
        val t = i.toDouble() / count.toDouble()
        val freq = note.startHz + (note.endHz - note.startHz) * t
        phase += 2.0 * PI * freq / SAMPLE_RATE
        val attack = min(1.0, i.toDouble() / (0.004 * SAMPLE_RATE))
        val decay = exp(-5.2 * t)
        val sample = (sin(phase) * 0.82 + sin(phase * 2.0) * 0.18) * attack * decay * note.gain
        mix[idx] += sample
      }
    }
    val out = ShortArray(totalFrames)
    for (i in 0 until totalFrames) {
      val clamped = max(-1.0, min(1.0, mix[i] * 0.45))
      out[i] = (clamped * Short.MAX_VALUE).toInt().toShort()
    }
    return out
  }

  fun play(effect: String) {
    executor.execute {
      try {
        val notes = presets[effect] ?: presets["tap"]!!
        val pcm = synchronized(cache) {
          cache.getOrPut(effect) { synthesize(notes) }
        }
        val byteLen = pcm.size * 2
        val track = AudioTrack.Builder()
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
              .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
              .build()
          )
          .setAudioFormat(
            AudioFormat.Builder()
              .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
              .setSampleRate(SAMPLE_RATE)
              .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
              .build()
          )
          .setBufferSizeInBytes(byteLen.coerceAtLeast(4096))
          .setTransferMode(AudioTrack.MODE_STATIC)
          .build()
        track.write(pcm, 0, pcm.size)
        track.play()
        val durMs = (pcm.size * 1000L) / SAMPLE_RATE + 120L
        Thread.sleep(durMs)
        track.stop()
        track.release()
      } catch (_: Throwable) {
        // Non-fatal on restricted audio devices
      }
    }
  }
}

class BdPlatformModule : Module() {
  private val prefsName = "bd_tracker_secure_prefs"
  private val keystoreAlias = "bd_tracker_secrets_aes256_gcm"

  override fun definition() = ModuleDefinition {
    Name("BdPlatform")

    AsyncFunction("sha256File") { filePath: String ->
      val file = resolveFile(filePath)
      val digest = MessageDigest.getInstance("SHA-256")
      val buffer = ByteArray(65_536)
      FileInputStream(file).use { input ->
        while (true) {
          val read = input.read(buffer)
          if (read <= 0) break
          digest.update(buffer, 0, read)
        }
      }
      digest.digest().joinToString("") { "%02x".format(it) }
    }

    AsyncFunction("excludeFromCloudBackup") { _: String ->
      // Handled via android:allowBackup="false" and dataExtractionRules on Android.
    }

    AsyncFunction("canScheduleExactAlarms") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        alarmManager.canScheduleExactAlarms()
      } else {
        true
      }
    }

    AsyncFunction("reloadApp") {
      val context = appContext.reactContext ?: return@AsyncFunction Unit
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
        ?: return@AsyncFunction Unit
      launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
      context.startActivity(launchIntent)
      Runtime.getRuntime().exit(0)
    }

    Function("playSound") { effect: String ->
      AndroidTactileSynth.play(effect)
    }

    AsyncFunction("setSecureItem") { key: String, value: String ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("React context unavailable")
      val secretKey = getOrCreateKeystoreKey()
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, secretKey)
      val iv = cipher.iv
      val ciphertext = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
      val payload = Base64.encodeToString(iv, Base64.NO_WRAP) + ":" +
        Base64.encodeToString(ciphertext, Base64.NO_WRAP)
      context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        .edit()
        .putString(key, payload)
        .apply()
    }

    AsyncFunction("getSecureItem") { key: String ->
      val context = appContext.reactContext ?: return@AsyncFunction null
      val encoded = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        .getString(key, null) ?: return@AsyncFunction null
      val parts = encoded.split(":")
      if (parts.size != 2) return@AsyncFunction null
      val iv = Base64.decode(parts[0], Base64.NO_WRAP)
      val ciphertext = Base64.decode(parts[1], Base64.NO_WRAP)
      val secretKey = getOrCreateKeystoreKey()
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
      String(cipher.doFinal(ciphertext), Charsets.UTF_8)
    }

    AsyncFunction("deleteSecureItem") { key: String ->
      val context = appContext.reactContext ?: return@AsyncFunction Unit
      context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
        .edit()
        .remove(key)
        .apply()
    }

    AsyncFunction("pbkdf2Sha256") { secret: String, saltHex: String, iterations: Int ->
      val rounds = iterations.coerceIn(10_000, 500_000)
      val spec = PBEKeySpec(secret.toCharArray(), saltHex.toByteArray(Charsets.UTF_8), rounds, 256)
      val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
      val derived = factory.generateSecret(spec).encoded
      derived.joinToString("") { "%02x".format(it) }
    }

    AsyncFunction("hmacSha256") { key: String, message: String ->
      val mac = Mac.getInstance("HmacSHA256")
      mac.init(SecretKeySpec(key.toByteArray(Charsets.UTF_8), "HmacSHA256"))
      mac.doFinal(message.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    }
  }

  private fun getOrCreateKeystoreKey(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    val existing = ks.getKey(keystoreAlias, null)
    if (existing is SecretKey) return existing
    val keyGen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    val spec = KeyGenParameterSpec.Builder(
      keystoreAlias,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    keyGen.init(spec)
    return keyGen.generateKey()
  }

  private fun resolveFile(rawPath: String): File {
    return if (rawPath.startsWith("file://")) {
      File(Uri.parse(rawPath).path ?: rawPath.removePrefix("file://"))
    } else {
      File(rawPath)
    }
  }
}
