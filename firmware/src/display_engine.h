#pragma once

#include <Arduino.h>
#include <stdint.h>
#include "inkd_protocol.h"

enum EffectiveRefreshMode : uint8_t {
  EFF_REFRESH_NONE  = 0,
  EFF_REFRESH_FAST  = 1,
  EFF_REFRESH_FULL  = 2,
  EFF_REFRESH_CLEAN = 3,
};

struct DisplayRenderResult {
  bool                 ok;
  EffectiveRefreshMode actualMode;
  uint32_t             durationMs;
  const char*          errorMsg;
};

// Decide the safest anti-burn-in refresh mode given server hint, bpp, and RTC counters
EffectiveRefreshMode displayChooseRefreshMode(uint8_t serverHint,
                                              uint8_t bpp,
                                              uint8_t maxFastStreak,
                                              bool forceClean);

// Render a verified .inkd payload buffer (48000 bytes for 1bpp, 96000 bytes for 2bpp)
// Guarantees panel power-down (DEEP_SLEEP) on exit even if an error occurs.
DisplayRenderResult displayRenderFrame(const InkdHeader& hdr,
                                       const uint8_t* payload,
                                       EffectiveRefreshMode mode,
                                       uint8_t panelVariant,
                                       bool flip180);

// Execute a dedicated anti-burn-in full black/white clearing cycle and leave panel white & asleep
bool displayRunCleanCycle(uint8_t panelVariant);

// Render crisp built-in diagnostic / setup screens (no external image needed)
void displayShowSetupScreen(const char* apName, const char* apIp, const char* deviceId,
                            int batteryPct, uint8_t panelVariant, bool flip180);

void displayShowStatusScreen(const char* title, const char* line1, const char* line2,
                             const char* line3, const char* footer,
                             uint8_t panelVariant, bool flip180);

// Render embedded minimalist 45-degree 1-bit splash screens (zero-copy PackBits RLE)
void displayShowPcOfflineScreen(uint8_t panelVariant, bool flip180);
void displayShowBootWelcomeScreen(uint8_t panelVariant, bool flip180, bool fastRefresh = false);
