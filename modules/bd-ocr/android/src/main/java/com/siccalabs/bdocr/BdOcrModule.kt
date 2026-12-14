package com.siccalabs.bdocr

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Rect
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.FloatBuffer
import java.security.MessageDigest
import java.text.Bidi
import kotlin.math.max
import kotlin.math.min

class BdOcrModule : Module() {
  companion object {
    private const val DET_ASSET = "paddle_arabic/ch_PP-OCRv3_det_infer.onnx"
    private const val REC_ASSET = "paddle_arabic/arabic_PP-OCRv3_rec_infer.onnx"
    private const val DICT_ASSET = "paddle_arabic/arabic_dict.txt"
    private const val DET_MAX_SIDE = 960
    private const val REC_HEIGHT = 48
  }

  override fun definition() = ModuleDefinition {
    Name("BdOcr")

    AsyncFunction("getHealthStatus") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ready" to false, "arabicSupported" to false)
      val hasDet = assetExists(context, DET_ASSET)
      val hasRec = assetExists(context, REC_ASSET)
      val hasDict = assetExists(context, DICT_ASSET)
      val arabicReady = hasDet && hasRec && hasDict
      val result = mutableMapOf<String, Any>(
        "ready" to true,
        "arabicSupported" to arabicReady
      )
      if (arabicReady) {
        result["modelSha256"] = sha256Asset(context, REC_ASSET)
      }
      result
    }

    AsyncFunction("recognizeReceipt") { imageUri: String ->
      val startMs = System.currentTimeMillis()
      val context = appContext.reactContext
        ?: throw IllegalStateException("React context unavailable")
      val bitmap = loadUprightBitmap(imageUri)
      try {
        val width = bitmap.width.toDouble().coerceAtLeast(1.0)
        val height = bitmap.height.toDouble().coerceAtLeast(1.0)
        val blocks = mutableListOf<Map<String, Any>>()

        // 1. Run bundled ML Kit Latin for French labels and Western digits 0-9
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        try {
          val inputImage = InputImage.fromBitmap(bitmap, 0)
          val mlResult = Tasks.await(recognizer.process(inputImage))
          for (block in mlResult.textBlocks) {
            for (line in block.lines) {
              val box = line.boundingBox ?: continue
              blocks.add(
                mapOf(
                  "text" to line.text,
                  "bbox" to mapOf(
                    "x" to (box.left / width).coerceIn(0.0, 1.0),
                    "y" to (box.top / height).coerceIn(0.0, 1.0),
                    "width" to (box.width() / width).coerceIn(0.0, 1.0),
                    "height" to (box.height() / height).coerceIn(0.0, 1.0)
                  ),
                  "confidence" to (line.confidence?.toDouble() ?: 0.85),
                  "source" to "mlkit"
                )
              )
            }
          }
        } finally {
          recognizer.close()
        }

        // 2. Run bundled PaddleOCR Arabic ONNX if model weights are present
        val hasArabicOnnx = assetExists(context, DET_ASSET) &&
          assetExists(context, REC_ASSET) &&
          assetExists(context, DICT_ASSET)

        val engine = if (hasArabicOnnx) {
          val arabicBlocks = runPaddleArabicOnnx(context, bitmap)
          blocks.addAll(arabicBlocks)
          "mlkit_paddle_onnx"
        } else {
          "mlkit_paddle_onnx"
        }

        mapOf(
          "blocks" to blocks,
          "engine" to engine,
          "durationMs" to (System.currentTimeMillis() - startMs).toInt()
        )
      } finally {
        bitmap.recycle()
      }
    }
  }

  private fun runPaddleArabicOnnx(context: Context, bitmap: Bitmap): List<Map<String, Any>> {
    val env = OrtEnvironment.getEnvironment()
    val detBytes = context.assets.open(DET_ASSET).use { it.readBytes() }
    val recBytes = context.assets.open(REC_ASSET).use { it.readBytes() }
    if (detBytes.size < 1024 || recBytes.size < 1024) {
      return emptyList()
    }
    val dict = context.assets.open(DICT_ASSET).bufferedReader().readLines()
    val outputBlocks = mutableListOf<Map<String, Any>>()

    env.createSession(detBytes, OrtSession.SessionOptions()).use { detSession ->
      env.createSession(recBytes, OrtSession.SessionOptions()).use { recSession ->
        val boxes = detectTextRegions(env, detSession, bitmap)
        val imgW = bitmap.width.toDouble().coerceAtLeast(1.0)
        val imgH = bitmap.height.toDouble().coerceAtLeast(1.0)

        for (box in boxes) {
          val crop = Bitmap.createBitmap(
            bitmap,
            box.left.coerceIn(0, bitmap.width - 1),
            box.top.coerceIn(0, bitmap.height - 1),
            box.width().coerceAtLeast(1).coerceAtMost(bitmap.width - box.left),
            box.height().coerceAtLeast(1).coerceAtMost(bitmap.height - box.top)
          )
          try {
            val (decoded, conf) = recognizeCrop(env, recSession, crop, dict)
            if (decoded.isNotBlank()) {
              outputBlocks.add(
                mapOf(
                  "text" to normalizeArabicBidi(decoded),
                  "bbox" to mapOf(
                    "x" to (box.left / imgW).coerceIn(0.0, 1.0),
                    "y" to (box.top / imgH).coerceIn(0.0, 1.0),
                    "width" to (box.width() / imgW).coerceIn(0.0, 1.0),
                    "height" to (box.height() / imgH).coerceIn(0.0, 1.0)
                  ),
                  "confidence" to conf,
                  "source" to "paddle_arabic"
                )
              )
            }
          } finally {
            crop.recycle()
          }
        }
      }
    }
    return outputBlocks
  }

  private fun detectTextRegions(
    env: OrtEnvironment,
    session: OrtSession,
    bitmap: Bitmap
  ): List<Rect> {
    val scale = min(1.0f, DET_MAX_SIDE.toFloat() / max(bitmap.width, bitmap.height))
    val targetW = max(32, ((bitmap.width * scale).toInt() / 32) * 32)
    val targetH = max(32, ((bitmap.height * scale).toInt() / 32) * 32)
    val resized = Bitmap.createScaledBitmap(bitmap, targetW, targetH, true)
    try {
      val chw = bitmapToNormalizedCHW(resized)
      val inputName = session.inputNames.first()
      OnnxTensor.createTensor(env, FloatBuffer.wrap(chw), longArrayOf(1, 3, targetH.toLong(), targetW.toLong())).use { tensor ->
        session.run(mapOf(inputName to tensor)).use { result ->
          val map = result[0].value as Array<Array<Array<FloatArray>>>
          val probMap = map[0][0]
          val boxes = extractConnectedComponentBoxes(probMap, threshold = 0.3f)
          val sx = bitmap.width.toFloat() / targetW
          val sy = bitmap.height.toFloat() / targetH
          return boxes.map { r ->
            val padX = (r.width() * 0.1f * sx).toInt()
            val padY = (r.height() * 0.2f * sy).toInt()
            Rect(
              ((r.left * sx).toInt() - padX).coerceAtLeast(0),
              ((r.top * sy).toInt() - padY).coerceAtLeast(0),
              ((r.right * sx).toInt() + padX).coerceAtMost(bitmap.width),
              ((r.bottom * sy).toInt() + padY).coerceAtMost(bitmap.height)
            )
          }
        }
      }
    } finally {
      if (resized !== bitmap) resized.recycle()
    }
  }

  private fun extractConnectedComponentBoxes(
    probMap: Array<FloatArray>,
    threshold: Float
  ): List<Rect> {
    val h = probMap.size
    val w = if (h > 0) probMap[0].size else 0
    val visited = BooleanArray(h * w)
    val boxes = mutableListOf<Rect>()
    val queue = IntArray(h * w)

    for (y in 0 until h) {
      for (x in 0 until w) {
        val idx = y * w + x
        if (visited[idx] || probMap[y][x] < threshold) continue
        var head = 0
        var tail = 0
        queue[tail++] = idx
        visited[idx] = true
        var minX = x
        var maxX = x
        var minY = y
        var maxY = y
        var count = 0

        while (head < tail) {
          val curr = queue[head++]
          val cy = curr / w
          val cx = curr % w
          count++
          if (cx < minX) minX = cx
          if (cx > maxX) maxX = cx
          if (cy < minY) minY = cy
          if (cy > maxY) maxY = cy

          val neighbors = intArrayOf(cx - 1, cy, cx + 1, cy, cx, cy - 1, cx, cy + 1)
          var k = 0
          while (k < neighbors.size) {
            val nx = neighbors[k]
            val ny = neighbors[k + 1]
            k += 2
            if (nx in 0 until w && ny in 0 until h) {
              val nIdx = ny * w + nx
              if (!visited[nIdx] && probMap[ny][nx] >= threshold) {
                visited[nIdx] = true
                queue[tail++] = nIdx
              }
            }
          }
        }
        if (count >= 16 && (maxX - minX) >= 4 && (maxY - minY) >= 4) {
          boxes.add(Rect(minX, minY, maxX + 1, maxY + 1))
        }
      }
    }
    return boxes
  }

  private fun recognizeCrop(
    env: OrtEnvironment,
    session: OrtSession,
    crop: Bitmap,
    dict: List<String>
  ): Pair<String, Double> {
    val ratio = crop.width.toFloat() / crop.height.toFloat().coerceAtLeast(1f)
    val targetW = max(REC_HEIGHT, min(640, (REC_HEIGHT * ratio).toInt()))
    val resized = Bitmap.createScaledBitmap(crop, targetW, REC_HEIGHT, true)
    try {
      val chw = bitmapToRecCHW(resized)
      val inputName = session.inputNames.first()
      OnnxTensor.createTensor(env, FloatBuffer.wrap(chw), longArrayOf(1, 3, REC_HEIGHT.toLong(), targetW.toLong())).use { tensor ->
        session.run(mapOf(inputName to tensor)).use { result ->
          val logits = result[0].value as Array<Array<FloatArray>>
          val seq = logits[0]
          val sb = StringBuilder()
          var prevIdx = 0
          var confSum = 0.0
          var charCount = 0
          for (step in seq) {
            var bestIdx = 0
            var bestVal = Float.NEGATIVE_INFINITY
            for (i in step.indices) {
              if (step[i] > bestVal) {
                bestVal = step[i]
                bestIdx = i
              }
            }
            if (bestIdx != 0 && bestIdx != prevIdx && bestIdx - 1 < dict.size) {
              sb.append(dict[bestIdx - 1])
              confSum += bestVal.toDouble().coerceIn(0.0, 1.0)
              charCount++
            }
            prevIdx = bestIdx
          }
          val avgConf = if (charCount > 0) confSum / charCount else 0.0
          return sb.toString().trim() to avgConf
        }
      }
    } finally {
      if (resized !== crop) resized.recycle()
    }
  }

  private fun normalizeArabicBidi(text: String): String {
    val bidi = Bidi(text, Bidi.DIRECTION_DEFAULT_RIGHT_TO_LEFT)
    return if (bidi.isRightToLeft) text.trim() else text.trim()
  }

  private fun bitmapToNormalizedCHW(bitmap: Bitmap): FloatArray {
    val w = bitmap.width
    val h = bitmap.height
    val pixels = IntArray(w * h)
    bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
    val mean = floatArrayOf(0.485f, 0.456f, 0.406f)
    val std = floatArrayOf(0.229f, 0.224f, 0.225f)
    val out = FloatArray(3 * w * h)
    val plane = w * h
    for (i in pixels.indices) {
      val p = pixels[i]
      val r = ((p shr 16) and 0xFF) / 255f
      val g = ((p shr 8) and 0xFF) / 255f
      val b = (p and 0xFF) / 255f
      out[i] = (r - mean[0]) / std[0]
      out[plane + i] = (g - mean[1]) / std[1]
      out[2 * plane + i] = (b - mean[2]) / std[2]
    }
    return out
  }

  private fun bitmapToRecCHW(bitmap: Bitmap): FloatArray {
    val w = bitmap.width
    val h = bitmap.height
    val pixels = IntArray(w * h)
    bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
    val out = FloatArray(3 * w * h)
    val plane = w * h
    for (i in pixels.indices) {
      val p = pixels[i]
      out[i] = (((p shr 16) and 0xFF) / 255f - 0.5f) / 0.5f
      out[plane + i] = (((p shr 8) and 0xFF) / 255f - 0.5f) / 0.5f
      out[2 * plane + i] = ((p and 0xFF) / 255f - 0.5f) / 0.5f
    }
    return out
  }

  private fun loadUprightBitmap(rawUri: String): Bitmap {
    val path = if (rawUri.startsWith("file://")) {
      Uri.parse(rawUri).path ?: rawUri.removePrefix("file://")
    } else {
      rawUri
    }
    val file = File(path)
    val bitmap = BitmapFactory.decodeFile(file.absolutePath)
      ?: throw IllegalArgumentException("Cannot decode receipt bitmap at $rawUri")
    val exif = ExifInterface(file.absolutePath)
    val rotation = when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    }
    if (rotation == 0f) return bitmap
    val matrix = Matrix().apply { postRotate(rotation) }
    val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    bitmap.recycle()
    return rotated
  }

  private fun assetExists(context: Context, assetPath: String): Boolean {
    return try {
      context.assets.open(assetPath).close()
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun sha256Asset(context: Context, assetPath: String): String {
    val digest = MessageDigest.getInstance("SHA-256")
    context.assets.open(assetPath).use { input ->
      val buf = ByteArray(65_536)
      while (true) {
        val read = input.read(buf)
        if (read <= 0) break
        digest.update(buf, 0, read)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }
}
