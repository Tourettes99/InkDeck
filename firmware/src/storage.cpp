#include "storage.h"
#include "inkdeck_config.h"
#include "display_engine.h"
#include <Preferences.h>
#include <string.h>

static constexpr uint32_t RTC_STATE_MAGIC = 0x494E4B32u; // "INK2"
static const char* NVS_NAMESPACE = "inkdeck";

RTC_DATA_ATTR RtcRuntimeState g_rtc;

void storageInit() {
  if (g_rtc.magic != RTC_STATE_MAGIC) {
    memset(&g_rtc, 0, sizeof(g_rtc));
    g_rtc.magic = RTC_STATE_MAGIC;
    g_rtc.lastSleepSeconds = DEFAULT_SLEEP_SECONDS;
    // Restore cumulative totalRefreshes from NVS on cold power-on
    Preferences prefs;
    if (prefs.begin(NVS_NAMESPACE, true)) {
      g_rtc.totalRefreshes = prefs.getUInt("tot_ref", 0);
      prefs.end();
    }
  }
  g_rtc.bootCount++;
}

DeviceConfig storageLoadConfig() {
  DeviceConfig cfg;
  Preferences prefs;
  if (prefs.begin(NVS_NAMESPACE, true)) {
    cfg.wifiSsid     = prefs.getString("ssid", DEFAULT_WIFI_SSID);
    cfg.wifiPass     = prefs.getString("pass", DEFAULT_WIFI_PASS);
    cfg.serverUrl    = prefs.getString("server", DEFAULT_SERVER_URL);
    cfg.deviceToken  = prefs.getString("token", DEFAULT_DEVICE_TOKEN);
    cfg.deviceName   = prefs.getString("name", DEFAULT_DEVICE_NAME);
    cfg.flip180      = prefs.getBool("flip180", false);
    cfg.panelVariant = prefs.getUChar("panel", 0);
    prefs.end();
  } else {
    cfg.wifiSsid     = DEFAULT_WIFI_SSID;
    cfg.wifiPass     = DEFAULT_WIFI_PASS;
    cfg.serverUrl    = DEFAULT_SERVER_URL;
    cfg.deviceToken  = DEFAULT_DEVICE_TOKEN;
    cfg.deviceName   = DEFAULT_DEVICE_NAME;
    cfg.flip180      = false;
    cfg.panelVariant = 0;
  }

  // Fallback to compile-time defaults if NVS values are empty
  if (cfg.wifiSsid.isEmpty() && strlen(DEFAULT_WIFI_SSID) > 0) {
    cfg.wifiSsid = DEFAULT_WIFI_SSID;
    cfg.wifiPass = DEFAULT_WIFI_PASS;
  }
  if (cfg.serverUrl.isEmpty() && strlen(DEFAULT_SERVER_URL) > 0) {
    cfg.serverUrl = DEFAULT_SERVER_URL;
  }
  if (cfg.deviceName.isEmpty()) {
    cfg.deviceName = DEFAULT_DEVICE_NAME;
  }

  // Normalize serverUrl (scheme + trailing slash) for consistent endpoint building
  cfg.serverUrl = storageNormalizeServerUrl(cfg.serverUrl);
  return cfg;
}

String storageNormalizeServerUrl(const String& rawUrl) {
  String url = rawUrl;
  url.trim();
  if (url.isEmpty()) return url;
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = "http://" + url;
  }
  while (url.endsWith("/")) url.remove(url.length() - 1);
  return url;
}

void storageSaveConfig(const DeviceConfig& cfg) {
  Preferences prefs;
  if (prefs.begin(NVS_NAMESPACE, false)) {
    prefs.putString("ssid", cfg.wifiSsid);
    prefs.putString("pass", cfg.wifiPass);
    prefs.putString("server", storageNormalizeServerUrl(cfg.serverUrl));
    prefs.putString("token", cfg.deviceToken);
    prefs.putString("name", cfg.deviceName.isEmpty() ? String(DEFAULT_DEVICE_NAME) : cfg.deviceName);
    prefs.putBool("flip180", cfg.flip180);
    prefs.putUChar("panel", cfg.panelVariant);
    prefs.end();
  }
}

void storageResetWifiAndServer() {
  Preferences prefs;
  if (prefs.begin(NVS_NAMESPACE, false)) {
    prefs.remove("ssid");
    prefs.remove("pass");
    prefs.remove("server");
    prefs.end();
  }
  g_rtc.lastFrameHash[0] = '\0';
}

bool storageIsConfigured(const DeviceConfig& cfg) {
  return !cfg.wifiSsid.isEmpty() && !cfg.serverUrl.isEmpty();
}

void storageRecordRefresh(uint8_t bpp, uint8_t refreshType, const char* frameHash, uint32_t renderMs) {
  g_rtc.totalRefreshes++;
  g_rtc.lastBpp = bpp;
  g_rtc.lastRefreshType = refreshType;
  g_rtc.lastRenderMs = renderMs;
  if (frameHash) {
    strncpy(g_rtc.lastFrameHash, frameHash, sizeof(g_rtc.lastFrameHash) - 1);
    g_rtc.lastFrameHash[sizeof(g_rtc.lastFrameHash) - 1] = '\0';
  }

  if (refreshType == EFF_REFRESH_FAST) {
    g_rtc.fastRefreshStreak++;
  } else if (refreshType == EFF_REFRESH_FULL) {
    g_rtc.fastRefreshStreak = 0;
    g_rtc.secondsSinceFull = 0;
  } else if (refreshType == EFF_REFRESH_CLEAN) {
    g_rtc.fastRefreshStreak = 0;
    g_rtc.secondsSinceFull = 0;
    g_rtc.secondsSinceClean = 0;
  }

  // Persist lifetime refresh counter every 5 refreshes to minimize flash wear
  if (g_rtc.totalRefreshes % 5 == 0) {
    Preferences prefs;
    if (prefs.begin(NVS_NAMESPACE, false)) {
      prefs.putUInt("tot_ref", g_rtc.totalRefreshes);
      prefs.end();
    }
  }
}

void storageAdvanceSleepClock(uint32_t sleptSec) {
  g_rtc.secondsSinceFull += sleptSec;
  g_rtc.secondsSinceClean += sleptSec;
}

void storageSetLastError(const char* err) {
  g_rtc.consecutiveErrors++;
  if (err) {
    strncpy(g_rtc.lastError, err, sizeof(g_rtc.lastError) - 1);
    g_rtc.lastError[sizeof(g_rtc.lastError) - 1] = '\0';
  }
}

void storageClearErrors() {
  g_rtc.consecutiveErrors = 0;
  g_rtc.lastError[0] = '\0';
}
