#include "serial_config.h"
#include "inkdeck_config.h"
#include "display_engine.h"
#include <ArduinoJson.h>
#include <esp_task_wdt.h>

static String s_lineBuf;

static void sendInfoJson(const DeviceConfig& cfg, const String& deviceId, int batteryMv, int batteryPct) {
  JsonDocument doc;
  doc["ok"]             = true;
  doc["event"]          = "info";
  doc["version"]        = INKDECK_VERSION;
  doc["deviceId"]       = deviceId;
  doc["deviceName"]     = cfg.deviceName;
  doc["wifiSsid"]       = cfg.wifiSsid;
  doc["serverUrl"]      = cfg.serverUrl;
  doc["configured"]     = storageIsConfigured(cfg);
  doc["flip180"]        = cfg.flip180;
  doc["panelVariant"]   = cfg.panelVariant;
  doc["batteryMv"]      = batteryMv;
  doc["batteryPct"]     = batteryPct;
  doc["bootCount"]      = g_rtc.bootCount;
  doc["totalRefreshes"] = g_rtc.totalRefreshes;
  doc["fastStreak"]     = g_rtc.fastRefreshStreak;
  doc["lastFrameHash"]  = g_rtc.lastFrameHash;
  doc["lastError"]      = g_rtc.lastError;
  doc["freeHeap"]       = ESP.getFreeHeap();
  serializeJson(doc, Serial);
  Serial.println();
}

static bool handleCommandLine(const String& line, DeviceConfig& cfg,
                              const String& deviceId, int batteryMv, int batteryPct) {
  JsonDocument req;
  DeserializationError err = deserializeJson(req, line);
  if (err) {
    Serial.println("{\"ok\":false,\"error\":\"invalid_json\"}");
    return false;
  }

  const char* cmd = req["cmd"] | "";

  if (strcmp(cmd, "ping") == 0) {
    Serial.println("{\"ok\":true,\"pong\":true,\"fw\":\"" INKDECK_VERSION "\"}");
    return false;
  }

  if (strcmp(cmd, "info") == 0) {
    sendInfoJson(cfg, deviceId, batteryMv, batteryPct);
    return false;
  }

  if (strcmp(cmd, "config") == 0) {
    // Validate everything before touching cfg so a bad request cannot partially apply.
    if (!req["panelVariant"].isNull()) {
      int pv = req["panelVariant"].is<int>() ? req["panelVariant"].as<int>() : -1;
      if (pv < 0 || pv > 2) {
        Serial.println("{\"ok\":false,\"error\":\"invalid_panel\"}");
        return false;
      }
    }
    if (!req["flip180"].isNull() && !req["flip180"].is<bool>()) {
      Serial.println("{\"ok\":false,\"error\":\"invalid_flip180\"}");
      return false;
    }
    if (!req["ssid"].isNull() && (!req["ssid"].is<const char*>() || strlen(req["ssid"] | "") == 0)) {
      Serial.println("{\"ok\":false,\"error\":\"invalid_ssid\"}");
      return false;
    }
    if (!req["server"].isNull()) {
      const char* srv = req["server"] | "";
      String normalized = storageNormalizeServerUrl(String(srv));
      if (!req["server"].is<const char*>() || normalized.length() <= 7) {
        Serial.println("{\"ok\":false,\"error\":\"invalid_server\"}");
        return false;
      }
    }

    if (req["ssid"].is<const char*>())         cfg.wifiSsid     = req["ssid"].as<const char*>();
    if (req["pass"].is<const char*>())         cfg.wifiPass     = req["pass"].as<const char*>();
    if (req["server"].is<const char*>())       cfg.serverUrl    = storageNormalizeServerUrl(String(req["server"].as<const char*>()));
    if (req["token"].is<const char*>())        cfg.deviceToken  = req["token"].as<const char*>();
    if (req["name"].is<const char*>())         cfg.deviceName   = req["name"].as<const char*>();
    if (req["flip180"].is<bool>())             cfg.flip180      = req["flip180"].as<bool>();
    if (req["panelVariant"].is<int>())         cfg.panelVariant = static_cast<uint8_t>(req["panelVariant"].as<int>());

    storageSaveConfig(cfg);
    storageClearErrors();
    g_rtc.lastFrameHash[0] = '\0';

    Serial.println("{\"ok\":true,\"event\":\"config_saved\"}");
    Serial.flush();
    return true;
  }

  if (strcmp(cmd, "identify") == 0) {
    // Show a physical ID card on the e-paper so a device can be matched to its
    // serial/portal entry without opening the web UI.
    Serial.println("{\"ok\":true,\"event\":\"identify_started\"}");
    Serial.flush();
    char l1[96], l2[96], ft[96];
    snprintf(l1, sizeof(l1), "Device ID: %s", deviceId.c_str());
    snprintf(l2, sizeof(l2), "Server: %s", cfg.serverUrl.c_str());
    snprintf(ft, sizeof(ft), "v%s | Battery %d%% (%dmV) | %s", INKDECK_VERSION,
             batteryPct, batteryMv, cfg.flip180 ? "Rotated 180" : "Normal");
    displayShowStatusScreen("InkDeck Identify", l1, l2, "", ft,
                            cfg.panelVariant, cfg.flip180);
    g_rtc.lastFrameHash[0] = '\0';
    Serial.println("{\"ok\":true,\"event\":\"identify_done\"}");
    Serial.flush();
    return false;
  }

  if (strcmp(cmd, "clean") == 0) {
    Serial.println("{\"ok\":true,\"event\":\"clean_started\"}");
    Serial.flush();
    displayRunCleanCycle(cfg.panelVariant);
    g_rtc.lastFrameHash[0] = '\0';
    Serial.println("{\"ok\":true,\"event\":\"clean_done\"}");
    Serial.flush();
    return true;
  }

  if (strcmp(cmd, "reset") == 0) {
    storageResetWifiAndServer();
    Serial.println("{\"ok\":true,\"event\":\"reset_done\"}");
    Serial.flush();
    delay(150);
    ESP.restart();
    return true;
  }

  if (strcmp(cmd, "reboot") == 0) {
    Serial.println("{\"ok\":true,\"event\":\"rebooting\"}");
    Serial.flush();
    delay(150);
    ESP.restart();
    return true;
  }

  Serial.println("{\"ok\":false,\"error\":\"unknown_cmd\"}");
  return false;
}

bool serialConfigPollOnce(DeviceConfig& cfg, const String& deviceId, int batteryMv, int batteryPct) {
  bool changed = false;
  while (Serial.available() > 0) {
    char c = static_cast<char>(Serial.read());
    if (c == '\r') continue;
    if (c == '\n') {
      s_lineBuf.trim();
      if (s_lineBuf.length() > 0 && s_lineBuf[0] == '{') {
        if (handleCommandLine(s_lineBuf, cfg, deviceId, batteryMv, batteryPct)) {
          changed = true;
        }
      }
      s_lineBuf = "";
    } else if (s_lineBuf.length() < 1024) {
      s_lineBuf += c;
    }
  }
  return changed;
}

void serialConfigBootWindow(DeviceConfig& cfg, const String& deviceId,
                            int batteryMv, int batteryPct, uint32_t windowMs) {
  uint32_t deadline = millis() + windowMs;
  while (millis() < deadline) {
    if (Serial.available() > 0) {
      // Extend deadline whenever host talks over USB so multi-command provisioning succeeds
      deadline = millis() + 2500;
      if (serialConfigPollOnce(cfg, deviceId, batteryMv, batteryPct)) {
        delay(200);
        return;
      }
    }
    esp_task_wdt_reset();
    delay(10);
  }
}
