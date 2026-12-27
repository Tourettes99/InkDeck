package com.example.inkdeckremote.data

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

object RemoteClient {
  const val DEFAULT_SERVER_URL = "http://192.168.1.100:8787"

  private fun normalizeBase(raw: String): String {
    var s = raw.trim().trimEnd('/')
    if (s.isEmpty()) return DEFAULT_SERVER_URL
    if (!s.startsWith("http://") && !s.startsWith("https://")) {
      s = "http://$s"
    }
    return s
  }

  private fun requestJson(baseUrl: String, method: String, endpoint: String, bodyJson: String? = null): JSONObject {
    val cleanBase = normalizeBase(baseUrl)
    val url = URL("$cleanBase$endpoint")
    val conn = (url.openConnection() as HttpURLConnection).apply {
      requestMethod = method
      connectTimeout = 5000
      readTimeout = 10000
      setRequestProperty("Accept", "application/json")
      if (bodyJson != null && method != "GET" && method != "DELETE") {
        doOutput = true
        setRequestProperty("Content-Type", "application/json; charset=utf-8")
      }
    }
    try {
      if (bodyJson != null && method != "GET" && method != "DELETE") {
        OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(bodyJson) }
      }
      val code = conn.responseCode
      val stream = if (code in 200..299) conn.inputStream else conn.errorStream
      val text = stream?.let { BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { r -> r.readText() } } ?: "{}"
      val json = runCatching { JSONObject(text) }.getOrElse { JSONObject().put("ok", code in 200..299) }
      if (code !in 200..299 || !json.optBoolean("ok", true)) {
        val errMsg = json.optString("error", "HTTP $code")
        throw IllegalStateException(errMsg)
      }
      return json
    } finally {
      conn.disconnect()
    }
  }

  suspend fun fetchManifest(baseUrl: String): Result<RemoteManifest> = withContext(Dispatchers.IO) {
    runCatching {
      val root = requestJson(baseUrl, "GET", "/api/remote/manifest")
      parseManifest(root)
    }
  }

  suspend fun fetchPreviewBitmap(baseUrl: String, relativeUrl: String?): Bitmap? = withContext(Dispatchers.IO) {
    if (relativeUrl.isNullOrBlank()) return@withContext null
    runCatching {
      val sep = if (relativeUrl.contains('?')) '&' else '?'
      val url = URL("${normalizeBase(baseUrl)}$relativeUrl${sep}cb=${System.currentTimeMillis()}")
      val conn = (url.openConnection() as HttpURLConnection).apply {
        connectTimeout = 5000
        readTimeout = 8000
      }
      try {
        if (conn.responseCode in 200..299) {
          conn.inputStream.use { BitmapFactory.decodeStream(it) }
        } else null
      } finally {
        conn.disconnect()
      }
    }.getOrNull()
  }

  suspend fun execute(baseUrl: String, method: String, endpoint: String, bodyJson: String? = "{}"): Result<JSONObject> =
    withContext(Dispatchers.IO) {
      runCatching { requestJson(baseUrl, method, endpoint, bodyJson) }
    }

  suspend fun stepPlaylist(baseUrl: String, direction: Int): Result<JSONObject> =
    execute(baseUrl, "POST", "/api/playlist/step", JSONObject().put("direction", direction).toString())

  suspend fun selectPlaylist(baseUrl: String, playlistId: String): Result<JSONObject> =
    execute(baseUrl, "POST", "/api/playlists/$playlistId/select", JSONObject().put("activateFirst", true).toString())

  suspend fun activatePlugin(baseUrl: String, pluginId: String): Result<JSONObject> =
    execute(
      baseUrl,
      "POST",
      "/api/plugins/$pluginId/activate",
      JSONObject().put("refreshMode", "full").put("render", true).toString()
    )

  suspend fun peekPlugin(baseUrl: String, pluginId: String): Result<JSONObject> =
    execute(
      baseUrl,
      "POST",
      "/api/plugins/$pluginId/peek",
      JSONObject().put("durationSeconds", 60).put("stepSeconds", 20).put("render", true).toString()
    )

  suspend fun switchProfile(baseUrl: String, profileId: String, pin: String = ""): Result<JSONObject> =
    execute(
      baseUrl,
      "POST",
      "/api/profiles/switch",
      JSONObject().put("id", profileId).put("pin", pin).toString()
    )

  private fun parseManifest(root: JSONObject): RemoteManifest {
    val srv = root.optJSONObject("server") ?: JSONObject()
    val ap = root.optJSONObject("activeProfile")?.let { parseProfile(it) }
    val profiles = root.optJSONArray("profiles").mapObjects { parseProfile(it) }
    val dev = root.optJSONObject("device")?.let {
      RemoteDevice(
        deviceName = it.optString("deviceName", "InkDeck-OG"),
        firmware = it.optString("firmware", ""),
        batteryPct = if (it.isNull("batteryPct")) null else it.optInt("batteryPct"),
        rssi = if (it.isNull("rssi")) null else it.optInt("rssi"),
        displayedPluginId = it.optString("displayedPluginId", "").ifBlank { null },
        displayedPluginName = it.optString("displayedPluginName", "").ifBlank { null },
        sleepingUntilWindow = it.optBoolean("sleepingUntilWindow", false),
        nextSyncAt = it.optString("nextSyncAt", "").ifBlank { null },
      )
    }
    val npObj = root.optJSONObject("nowPlaying") ?: JSONObject()
    val fdObj = npObj.optJSONObject("fairDeck")
    val bookingObj = npObj.optJSONObject("activeBooking")
    val nowPlaying = RemoteNowPlaying(
      pluginId = npObj.optString("pluginId", "").ifBlank { null },
      pluginName = npObj.optString("pluginName", "No plugin"),
      playlistId = npObj.optString("playlistId", "").ifBlank { null },
      playlistName = npObj.optString("playlistName", "Standard"),
      previewUrl = npObj.optString("previewUrl", "").ifBlank { null },
      pendingActivation = npObj.optBoolean("pendingActivation", false),
      hasActivePeek = npObj.optJSONObject("activePeek") != null,
      rotationMode = npObj.optString("rotationMode", "fair-deck"),
      bookingLabel = bookingObj?.let { "${it.optString("playlistName")} · ${it.optString("summary")}" },
      fairDeck = fdObj?.let {
        RemoteFairDeck(
          cycle = it.optInt("cycle", 1),
          seenCount = it.optInt("seenCount", 0),
          total = it.optInt("total", 0),
          fairnessPct = it.optInt("fairnessPct", 100),
        )
      },
    )
    val playlists = root.optJSONArray("playlists").mapObjects {
      RemotePlaylist(
        id = it.optString("id"),
        name = it.optString("name"),
        count = it.optInt("count", 0),
        isActive = it.optBoolean("isActive", false),
        cycle = it.optInt("cycle", 1),
        seenCount = it.optInt("seenCount", 0),
        fairnessPct = it.optInt("fairnessPct", 100),
      )
    }
    val plugins = root.optJSONArray("plugins").mapObjects {
      RemotePlugin(
        channel = it.optInt("channel", 0),
        id = it.optString("id"),
        name = it.optString("name"),
        description = it.optString("description", ""),
        mode = it.optString("mode", "1bit"),
        isActive = it.optBoolean("isActive", false),
        isOnScreen = it.optBoolean("isOnScreen", false),
        inActivePlaylist = it.optBoolean("inActivePlaylist", false),
        seenCount = if (it.isNull("seenCount")) null else it.optInt("seenCount"),
        isNextInDeck = it.optBoolean("isNextInDeck", false),
        previewUrl = it.optString("previewUrl", "").ifBlank { null },
      )
    }
    val actions = root.optJSONArray("remoteActions").mapObjects {
      RemoteAction(
        id = it.optString("id"),
        label = it.optString("label"),
        subtitle = it.optString("subtitle", ""),
        slot = it.optString("slot", "extra"),
        method = it.optString("method", "POST"),
        endpoint = it.optString("endpoint"),
        bodyJson = if (it.isNull("body")) null else it.optJSONObject("body")?.toString() ?: "{}",
        active = it.optBoolean("active", false),
        enabled = it.optBoolean("enabled", true),
      )
    }
    val quickLinks = root.optJSONArray("quickLinks").mapObjects {
      RemoteQuickLink(
        id = it.optString("id"),
        title = it.optString("title"),
        path = it.optString("path"),
        icon = it.optString("icon", "🔗"),
      )
    }
    return RemoteManifest(
      serverName = srv.optString("name", "InkDeck 2.0"),
      serverVersion = srv.optString("version", "2.0.0"),
      activeProfile = ap,
      profiles = profiles,
      device = dev,
      nowPlaying = nowPlaying,
      playlists = playlists,
      plugins = plugins,
      actions = actions,
      quickLinks = quickLinks,
    )
  }

  private fun parseProfile(o: JSONObject) = RemoteProfile(
    id = o.optString("id"),
    name = o.optString("name"),
    avatar = o.optString("avatar", "🏠"),
    color = o.optString("color", "#2563eb"),
    hasPin = o.optBoolean("hasPin", false),
    isActive = o.optBoolean("isActive", false),
    pluginsCount = o.optInt("pluginsCount", o.optJSONObject("stats")?.optInt("pluginsCount", 0) ?: 0),
  )

  private fun <T> JSONArray?.mapObjects(fn: (JSONObject) -> T): List<T> {
    if (this == null) return emptyList()
    val out = ArrayList<T>(length())
    for (i in 0 until length()) {
      optJSONObject(i)?.let { out.add(fn(it)) }
    }
    return out
  }
}
