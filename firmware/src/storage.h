#pragma once

#include <Arduino.h>
#include <stdint.h>

struct DeviceConfig {
  String wifiSsid;
  String wifiPass;
  String serverUrl;
  String deviceToken;
  String deviceName;
  bool   flip180;
  uint8_t panelVariant; // 0 = OG Gen1 (default), 1 = Gen2, 2 = Dark-Gray V2
};

// Persisted in RTC slow memory across deep sleep (fast, zero flash wear)
struct RtcRuntimeState {
  uint32_t magic;
  uint32_t bootCount;
  uint32_t totalRefreshes;
  uint32_t fastRefreshStreak;
  uint32_t consecutiveErrors;
  uint32_t secondsSinceFull;
  uint32_t secondsSinceClean;
  uint32_t lastSleepSeconds;
  uint32_t lastRenderMs;
  uint8_t  lastBpp;            // 0 = unknown, 1 = 1bit, 2 = 2bit
  uint8_t  lastRefreshType;    // 0=none, 1=fast, 2=full, 3=clean
  uint8_t  showingOfflineScreen; // 1 = displaying "Din computer er slukket" standby graphic
  char     lastFrameHash[65];  // SHA-256 hex or server hash
  char     lastError[48];
};

extern RtcRuntimeState g_rtc;

void storageInit();
DeviceConfig storageLoadConfig();
void storageSaveConfig(const DeviceConfig& cfg);
// Trim, prepend http:// when no scheme is given, and strip trailing slashes.
String storageNormalizeServerUrl(const String& rawUrl);
void storageResetWifiAndServer();
bool storageIsConfigured(const DeviceConfig& cfg);

void storageRecordRefresh(uint8_t bpp, uint8_t refreshType, const char* frameHash, uint32_t renderMs);
void storageAdvanceSleepClock(uint32_t sleptSec);
void storageSetLastError(const char* err);
void storageClearErrors();
