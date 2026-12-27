#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Update.h>
#include <ArduinoJson.h>
#include <esp_sleep.h>
#include <esp_task_wdt.h>
#include <driver/gpio.h>

#include "inkdeck_config.h"
#include "inkd_protocol.h"
#include "storage.h"
#include "display_engine.h"
#include "serial_config.h"
#include "captive_portal.h"

// ============================================================================
// InkDeck 1.0 - Custom Standalone Firmware for TRMNL OG (ESP32-C3)
// ============================================================================

struct SyncPlan {
  bool    ok;
  bool    unchanged;
  bool    forceClean;
  uint8_t refreshHint;
  uint8_t maxFastStreak;
  uint32_t sleepSeconds;
  String  frameUrl;
  String  frameHash;
  String  otaUrl;
  String  errorMsg;
};

static String getDeviceId() {
  uint8_t mac[6];
  WiFi.macAddress(mac);
  char buf[18];
  snprintf(buf, sizeof(buf), "%02X%02X%02X%02X%02X%02X",
           mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  return String(buf);
}

static int readBatteryMillivolts() {
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_BATTERY_ADC, ADC_11db);
  uint32_t sumMv = 0;
  for (int i = 0; i < BATTERY_SAMPLES; ++i) {
    sumMv += analogReadMilliVolts(PIN_BATTERY_ADC);
    delay(2);
  }
  float avgMv = static_cast<float>(sumMv) / static_cast<float>(BATTERY_SAMPLES);
  int battMv = static_cast<int>(avgMv * BATTERY_DIVIDER_RATIO + 0.5f);
  return battMv;
}

static int batteryMillivoltsToPercent(int mv) {
  if (mv <= BATTERY_MIN_MV) return 0;
  if (mv >= BATTERY_MAX_MV) return 100;
  return ((mv - BATTERY_MIN_MV) * 100) / (BATTERY_MAX_MV - BATTERY_MIN_MV);
}

static uint32_t clampSleepSeconds(uint32_t sec) {
  if (sec < MIN_SLEEP_SECONDS) return MIN_SLEEP_SECONDS;
  if (sec > MAX_SLEEP_SECONDS) return MAX_SLEEP_SECONDS;
  return sec;
}

static void enterDeepSleep(uint32_t sleepSeconds) {
  uint32_t sec = clampSleepSeconds(sleepSeconds);
  g_rtc.lastSleepSeconds = sec;

  Serial.printf("[SLEEP] Entering deep sleep for %lu s (button GPIO %d wake enabled)\n",
                static_cast<unsigned long>(sec), PIN_BUTTON);
  Serial.flush();

  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);

  // Configure GPIO 2 (back button, active LOW) as deep sleep wakeup source on ESP32-C3
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  esp_deep_sleep_enable_gpio_wakeup(1ULL << PIN_BUTTON, ESP_GPIO_WAKEUP_GPIO_LOW);
  esp_sleep_enable_timer_wakeup(static_cast<uint64_t>(sec) * 1000000ULL);

  delay(20);
  esp_deep_sleep_start();
}

enum ButtonGesture {
  GESTURE_NONE = 0,
  GESTURE_SHORT_PRESS,
  GESTURE_MEDIUM_HOLD_CLEAN,
  GESTURE_LONG_HOLD_PORTAL,
};

static ButtonGesture detectButtonGesture(esp_sleep_wakeup_cause_t wakeCause) {
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  delay(15);

  bool pressed = (digitalRead(PIN_BUTTON) == LOW);
  if (!pressed) {
    return (wakeCause == ESP_SLEEP_WAKEUP_GPIO) ? GESTURE_SHORT_PRESS : GESTURE_NONE;
  }

  uint32_t t0 = millis();
  while (digitalRead(PIN_BUTTON) == LOW) {
    uint32_t held = millis() - t0;
    if (held >= BTN_PORTAL_HOLD_MS) {
      return GESTURE_LONG_HOLD_PORTAL;
    }
    esp_task_wdt_reset();
    delay(25);
  }

  uint32_t held = millis() - t0;
  if (held >= BTN_CLEAN_HOLD_MS) {
    return GESTURE_MEDIUM_HOLD_CLEAN;
  }
  return GESTURE_SHORT_PRESS;
}

static bool connectWiFi(const DeviceConfig& cfg) {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);
  WiFi.setHostname(cfg.deviceName.c_str());
  WiFi.begin(cfg.wifiSsid.c_str(), cfg.wifiPass.c_str());

  uint32_t start = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - start) < WIFI_CONNECT_TIMEOUT_MS) {
    esp_task_wdt_reset();
    delay(100);
  }
  return WiFi.status() == WL_CONNECTED;
}

static uint8_t parseRefreshModeStr(const char* mode) {
  if (!mode) return INKD_REFRESH_AUTO;
  if (strcmp(mode, "clean") == 0) return INKD_REFRESH_CLEAN;
  if (strcmp(mode, "full") == 0)  return INKD_REFRESH_FULL;
  if (strcmp(mode, "fast") == 0)  return INKD_REFRESH_FAST;
  return INKD_REFRESH_AUTO;
}

static String buildAbsoluteUrl(const String& serverUrl, const String& pathOrUrl) {
  if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) {
    return pathOrUrl;
  }
  if (pathOrUrl.startsWith("/")) {
    return serverUrl + pathOrUrl;
  }
  return serverUrl + "/" + pathOrUrl;
}

static void attachTelemetryHeaders(HTTPClient& http, const DeviceConfig& cfg,
                                   const String& deviceId, int battMv, int battPct, int rssi) {
  http.addHeader("X-InkDeck-Device-Id", deviceId);
  http.addHeader("X-InkDeck-Device-Name", cfg.deviceName);
  http.addHeader("X-InkDeck-Firmware", INKDECK_VERSION);
  http.addHeader("X-InkDeck-Battery-Mv", String(battMv));
  http.addHeader("X-InkDeck-Battery-Pct", String(battPct));
  http.addHeader("X-InkDeck-Rssi", String(rssi));
  http.addHeader("X-InkDeck-Boot-Count", String(g_rtc.bootCount));
  http.addHeader("X-InkDeck-Total-Refreshes", String(g_rtc.totalRefreshes));
  http.addHeader("X-InkDeck-Fast-Streak", String(g_rtc.fastRefreshStreak));
  http.addHeader("X-InkDeck-Last-Render-Ms", String(g_rtc.lastRenderMs));
  http.addHeader("X-InkDeck-Last-Hash", g_rtc.lastFrameHash);
  if (g_rtc.lastError[0] != '\0') {
    http.addHeader("X-InkDeck-Last-Error", g_rtc.lastError);
  }
  if (!cfg.deviceToken.isEmpty()) {
    http.addHeader("Authorization", "Bearer " + cfg.deviceToken);
  }
}

static SyncPlan fetchSyncPlan(const DeviceConfig& cfg, const String& deviceId,
                              const char* action, int battMv, int battPct, int rssi) {
  SyncPlan plan = {};
  plan.sleepSeconds = DEFAULT_SLEEP_SECONDS;
  plan.maxFastStreak = DEFAULT_MAX_FAST_REFRESHES;

  HTTPClient http;
  String url = cfg.serverUrl + "/api/device/next";
  if (action && action[0]) {
    url += "?action=";
    url += action;
  }

  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(url)) {
    plan.errorMsg = "http_begin_failed";
    return plan;
  }

  attachTelemetryHeaders(http, cfg, deviceId, battMv, battPct, rssi);
  int code = http.GET();
  esp_task_wdt_reset();

  if (code != HTTP_CODE_OK) {
    char buf[32];
    snprintf(buf, sizeof(buf), "sync_http_%d", code);
    plan.errorMsg = buf;
    http.end();
    return plan;
  }

  String body = http.getString();
  http.end();

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, body);
  if (err) {
    plan.errorMsg = "sync_json_invalid";
    return plan;
  }

  plan.ok            = true;
  plan.unchanged     = doc["unchanged"] | false;
  plan.forceClean    = doc["forceClean"] | false;
  plan.refreshHint   = parseRefreshModeStr(doc["refreshMode"] | "auto");
  plan.maxFastStreak = doc["maxFastRefreshes"] | DEFAULT_MAX_FAST_REFRESHES;
  plan.sleepSeconds  = clampSleepSeconds(doc["sleepSeconds"] | DEFAULT_SLEEP_SECONDS);
  plan.frameUrl      = doc["frameUrl"] | "";
  plan.frameHash     = doc["frameHash"] | "";
  plan.otaUrl        = doc["otaUrl"] | "";
  return plan;
}

static bool performOtaIfRequested(const DeviceConfig& cfg, const String& otaUrl) {
  if (otaUrl.isEmpty()) return false;
  String fullUrl = buildAbsoluteUrl(cfg.serverUrl, otaUrl);
  Serial.printf("[OTA] Downloading firmware update from %s\n", fullUrl.c_str());

  HTTPClient http;
  http.setTimeout(30000);
  if (!http.begin(fullUrl)) return false;
  if (!cfg.deviceToken.isEmpty()) {
    http.addHeader("Authorization", "Bearer " + cfg.deviceToken);
  }

  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    http.end();
    return false;
  }

  int contentLen = http.getSize();
  if (contentLen <= 0 || !Update.begin(contentLen)) {
    http.end();
    return false;
  }

  WiFiClient* stream = http.getStreamPtr();
  size_t written = Update.writeStream(*stream);
  esp_task_wdt_reset();
  http.end();

  if (written == static_cast<size_t>(contentLen) && Update.end(true)) {
    Serial.println("[OTA] Success! Rebooting into new firmware...");
    Serial.flush();
    delay(250);
    ESP.restart();
    return true;
  }

  Update.abort();
  return false;
}

static bool downloadAndVerifyFrame(const DeviceConfig& cfg, const String& frameUrl,
                                   InkdHeader& outHdr, uint8_t*& outPayload, String& outErr) {
  outPayload = nullptr;
  String fullUrl = buildAbsoluteUrl(cfg.serverUrl, frameUrl);

  HTTPClient http;
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(fullUrl)) {
    outErr = "frame_http_begin";
    return false;
  }
  if (!cfg.deviceToken.isEmpty()) {
    http.addHeader("Authorization", "Bearer " + cfg.deviceToken);
  }

  int code = http.GET();
  if (code != HTTP_CODE_OK) {
    char buf[32];
    snprintf(buf, sizeof(buf), "frame_http_%d", code);
    outErr = buf;
    http.end();
    return false;
  }

  int totalLen = http.getSize();
  if (totalLen > 0 && totalLen < static_cast<int>(INKD_HEADER_LEN + FRAME_1BIT_SIZE)) {
    outErr = "frame_too_small";
    http.end();
    return false;
  }
  if (totalLen > static_cast<int>(INKD_HEADER_LEN + FRAME_2BIT_SIZE)) {
    outErr = "frame_too_large";
    http.end();
    return false;
  }

  WiFiClient* stream = http.getStreamPtr();
  uint8_t headerBuf[INKD_HEADER_LEN];
  size_t got = 0;
  uint32_t lastActivity = millis();

  while (got < INKD_HEADER_LEN && (millis() - lastActivity) < HTTP_TIMEOUT_MS) {
    int avail = stream->available();
    if (avail > 0) {
      int n = stream->readBytes(headerBuf + got, min(static_cast<size_t>(avail), INKD_HEADER_LEN - got));
      if (n > 0) {
        got += n;
        lastActivity = millis();
      }
    } else if (!http.connected()) {
      break;
    } else {
      delay(2);
    }
    esp_task_wdt_reset();
  }

  if (got != INKD_HEADER_LEN || !parseInkdHeader(headerBuf, INKD_HEADER_LEN, outHdr)) {
    outErr = "frame_bad_header";
    http.end();
    return false;
  }

  uint8_t* buf = static_cast<uint8_t*>(malloc(outHdr.payloadSize));
  if (!buf) {
    outErr = "frame_oom";
    http.end();
    return false;
  }

  size_t readTotal = 0;
  lastActivity = millis();
  while (readTotal < outHdr.payloadSize && (millis() - lastActivity) < HTTP_TIMEOUT_MS) {
    int avail = stream->available();
    if (avail > 0) {
      size_t remaining = static_cast<size_t>(outHdr.payloadSize) - readTotal;
      size_t want = min<size_t>(static_cast<size_t>(avail), remaining);
      int n = stream->readBytes(buf + readTotal, want);
      if (n > 0) {
        readTotal += n;
        lastActivity = millis();
      }
    } else if (!http.connected()) {
      break;
    } else {
      delay(2);
    }
    esp_task_wdt_reset();
  }

  http.end();

  if (readTotal != outHdr.payloadSize) {
    free(buf);
    outErr = "frame_truncated";
    return false;
  }

  uint32_t actualCrc = computeCrc32(buf, outHdr.payloadSize);
  if (actualCrc != outHdr.crc32) {
    free(buf);
    outErr = "frame_crc_mismatch";
    return false;
  }

  outPayload = buf;
  return true;
}

void setup() {
  // Initialize hardware task watchdog so firmware can never hang and drain battery
  esp_task_wdt_init(WDT_TIMEOUT_SECONDS, true);
  esp_task_wdt_add(NULL);

  Serial.begin(115200);
  delay(80);

  storageInit();
  esp_sleep_wakeup_cause_t wakeCause = esp_sleep_get_wakeup_cause();
  if (wakeCause == ESP_SLEEP_WAKEUP_TIMER) {
    storageAdvanceSleepClock(g_rtc.lastSleepSeconds);
  }

  DeviceConfig cfg = storageLoadConfig();
  int battMv  = readBatteryMillivolts();
  int battPct = batteryMillivoltsToPercent(battMv);

  // Brief Wi-Fi STA init just to read factory MAC address for stable device ID
  WiFi.mode(WIFI_STA);
  String deviceId = getDeviceId();
  WiFi.mode(WIFI_OFF);

  Serial.printf("\n=== InkDeck OS v%s | ID=%s | Boot=%lu | Batt=%dmV (%d%%) ===\n",
                INKDECK_VERSION, deviceId.c_str(),
                static_cast<unsigned long>(g_rtc.bootCount), battMv, battPct);

  // Allow USB-C provisioning from InkDeck PC app on cold/USB boot
  if (wakeCause == ESP_SLEEP_WAKEUP_UNDEFINED) {
    serialConfigBootWindow(cfg, deviceId, battMv, battPct, SERIAL_PROVISION_WINDOW_MS);
    cfg = storageLoadConfig();
  }

  // Detect physical button gesture
  ButtonGesture gesture = detectButtonGesture(wakeCause);
  if (gesture == GESTURE_LONG_HOLD_PORTAL || !storageIsConfigured(cfg)) {
    Serial.println("[BOOT] Entering Wi-Fi & Server setup portal");
    runCaptiveSetupPortal(cfg, deviceId, battMv, battPct);
    enterDeepSleep(DEFAULT_SLEEP_SECONDS);
    return;
  }

  // On cold power-on / reset: show minimalist "Welcome back to InkDeck" boot screen first!
  bool isColdBoot = (wakeCause == ESP_SLEEP_WAKEUP_UNDEFINED);
  if (isColdBoot) {
    Serial.println("[BOOT] Showing minimalist InkDeck boot welcome screen");
    displayShowBootWelcomeScreen(cfg.panelVariant, cfg.flip180, false);
    g_rtc.lastFrameHash[0] = '\0';
    g_rtc.showingOfflineScreen = 0;
  }

  bool forceClean = (gesture == GESTURE_MEDIUM_HOLD_CLEAN);
  const char* action = "timer";
  if (gesture == GESTURE_SHORT_PRESS) {
    action = "next";
  } else if (gesture == GESTURE_MEDIUM_HOLD_CLEAN) {
    action = "clean";
  }

  // Connect to local Wi-Fi
  Serial.printf("[WIFI] Connecting to %s...\n", cfg.wifiSsid.c_str());
  if (!connectWiFi(cfg)) {
    Serial.println("[WIFI] Connection failed");
    storageSetLastError("wifi_connect_failed");
    if (g_rtc.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS_SILENT) {
      char l1[96], l2[96], ft[96];
      snprintf(l1, sizeof(l1), "Could not join Wi-Fi: %s", cfg.wifiSsid.c_str());
      snprintf(l2, sizeof(l2), "Server: %s", cfg.serverUrl.c_str());
      snprintf(ft, sizeof(ft), "Battery: %d%% (%dmV) | Hold button 7s to change Wi-Fi", battPct, battMv);
      // Radio must be off before the HV refresh (brownout protection)
      WiFi.disconnect(true);
      WiFi.mode(WIFI_OFF);
      displayShowStatusScreen("Wi-Fi Offline", l1, l2, "Retrying automatically...", ft,
                              cfg.panelVariant, cfg.flip180);
    }
    uint32_t backoff = min<uint32_t>(DEFAULT_SLEEP_SECONDS * g_rtc.consecutiveErrors, 1800);
    enterDeepSleep(backoff);
    return;
  }

  int rssi = WiFi.RSSI();
  Serial.printf("[WIFI] Connected! IP=%s RSSI=%ddBm\n", WiFi.localIP().toString().c_str(), rssi);

  // Query PC server for next frame plan
  SyncPlan plan = fetchSyncPlan(cfg, deviceId, action, battMv, battPct, rssi);
  if (!plan.ok) {
    Serial.printf("[SYNC] PC Server unreachable: %s (attempt %lu)\n",
                  plan.errorMsg.c_str(), static_cast<unsigned long>(g_rtc.consecutiveErrors + 1));
    storageSetLastError(plan.errorMsg.c_str());
    WiFi.disconnect(true);
    WiFi.mode(WIFI_OFF);

    // Show minimalist "Computer offline" ONCE
    // (after 2 failed attempts or immediately on cold boot / manual button press)
    bool shouldDrawOffline =
        !g_rtc.showingOfflineScreen &&
        (g_rtc.consecutiveErrors >= 2 || isColdBoot || gesture == GESTURE_SHORT_PRESS);

    if (shouldDrawOffline) {
      Serial.println("[EPD] Rendering minimalist PC-Offline standby screen");
      displayShowPcOfflineScreen(cfg.panelVariant, cfg.flip180);
      g_rtc.showingOfflineScreen = 1;
      g_rtc.lastFrameHash[0] = '\0'; // Force fresh frame render once PC comes back online
    }

    // Battery-friendly standby polling: 2m -> 10m -> 20m -> 30m max while PC is turned off
    uint32_t backoff = 120;
    if (g_rtc.consecutiveErrors == 2)      backoff = 600;   // 10 min
    else if (g_rtc.consecutiveErrors == 3) backoff = 1200;  // 20 min
    else if (g_rtc.consecutiveErrors >= 4) backoff = 1800;  // 30 min max
    enterDeepSleep(backoff);
    return;
  }

  // Check optional OTA update before rendering
  if (!plan.otaUrl.isEmpty()) {
    performOtaIfRequested(cfg, plan.otaUrl);
  }

  bool wakingFromPcOffline = (g_rtc.showingOfflineScreen != 0);
  bool needClean = forceClean || plan.forceClean ||
                   (g_rtc.secondsSinceClean >= DEFAULT_CLEAN_INTERVAL_SEC);

  // Skip identical frame completely to prevent unnecessary e-paper wear & save battery
  bool hashMatches = (!plan.frameHash.isEmpty() &&
                      strcmp(g_rtc.lastFrameHash, plan.frameHash.c_str()) == 0);
  if ((plan.unchanged || hashMatches) && !needClean && !wakingFromPcOffline && !isColdBoot && gesture != GESTURE_SHORT_PRESS) {
    Serial.println("[SYNC] Frame unchanged - skipping e-paper refresh to protect display");
    storageClearErrors();
    enterDeepSleep(plan.sleepSeconds);
    return;
  }

  // Download lossless .inkd frame and validate CRC32 BEFORE waking display
  InkdHeader hdr = {};
  uint8_t* payload = nullptr;
  String dlErr;
  if (!downloadAndVerifyFrame(cfg, plan.frameUrl, hdr, payload, dlErr)) {
    Serial.printf("[FRAME] Download/verify failed: %s\n", dlErr.c_str());
    storageSetLastError(dlErr.c_str());
    enterDeepSleep(min<uint32_t>(plan.sleepSeconds, 120));
    return;
  }

  // CRITICAL 1.0 DESIGN: Shut down Wi-Fi radio BEFORE driving HV charge pump.
  // Eliminates battery brownout spikes and frees RAM!
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);

  // Welcome-back boot sequence when PC comes back online after being turned off!
  if (wakingFromPcOffline) {
    Serial.println("[BOOT] PC is back online! Showing minimalist welcome-back sequence...");
    displayShowBootWelcomeScreen(cfg.panelVariant, cfg.flip180, true);
    esp_task_wdt_reset();
    delay(1200);
    esp_task_wdt_reset();
    g_rtc.showingOfflineScreen = 0;
  }

  uint8_t combinedHint = (plan.refreshHint != INKD_REFRESH_AUTO) ? plan.refreshHint : hdr.refreshHint;
  EffectiveRefreshMode effMode = wakingFromPcOffline
                                     ? EFF_REFRESH_FULL
                                     : displayChooseRefreshMode(combinedHint, hdr.bpp,
                                                                plan.maxFastStreak, needClean);

  Serial.printf("[EPD] Rendering %dx%d %dbpp mode=%d (heap=%lu)\n",
                hdr.width, hdr.height, hdr.bpp, static_cast<int>(effMode),
                static_cast<unsigned long>(ESP.getFreeHeap()));

  DisplayRenderResult r = displayRenderFrame(hdr, payload, effMode, cfg.panelVariant, cfg.flip180);
  free(payload);

  if (r.ok) {
    Serial.printf("[EPD] Render OK in %lu ms\n", static_cast<unsigned long>(r.durationMs));
    storageClearErrors();
    storageRecordRefresh(hdr.bpp, static_cast<uint8_t>(r.actualMode),
                         plan.frameHash.c_str(), r.durationMs);
  } else {
    Serial.printf("[EPD] Render FAILED: %s\n", r.errorMsg ? r.errorMsg : "unknown");
    storageSetLastError(r.errorMsg ? r.errorMsg : "epd_error");
  }

  enterDeepSleep(plan.sleepSeconds);
}

void loop() {
  // Never reached; device operates in clean single-shot wake -> sync -> render -> deep sleep cycles.
}
