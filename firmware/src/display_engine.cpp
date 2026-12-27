#include "display_engine.h"
#include "inkdeck_config.h"
#include "storage.h"
#include "splash_screens.h"
#include <bb_epaper.h>
#include <esp_task_wdt.h>

static int selectPanel1Bit(uint8_t panelVariant) {
  switch (panelVariant) {
    case 1:  return EP75_800x480_GEN2;
    default: return EP75_800x480;
  }
}

static int selectPanel2Bit(uint8_t panelVariant, bool darkLut) {
  if (darkLut || panelVariant == 2) return EP75_800x480_4GRAY_V2;
  if (panelVariant == 1)            return EP75_800x480_4GRAY_GEN2;
  return EP75_800x480_4GRAY;
}

static void initHardware(BBEPAPER& epd, int panelType, bool flip180) {
  epd.setPanelType(panelType);
  epd.setFlip180(flip180);
  epd.initIO(PIN_EPD_DC, PIN_EPD_RST, PIN_EPD_BUSY, PIN_EPD_CS,
             PIN_EPD_MOSI, PIN_EPD_SCK, PIN_EPD_SPI_HZ);
}

static void safePanelPowerOff(BBEPAPER& epd) {
  // Always command UC8179 into deep sleep so HV charge pumps shut down completely.
  // Leaving charge pumps active causes permanent display polarization / burn-in.
  epd.sleep(DEEP_SLEEP);
  delay(20);
}

EffectiveRefreshMode displayChooseRefreshMode(uint8_t serverHint,
                                              uint8_t bpp,
                                              uint8_t maxFastStreak,
                                              bool forceClean) {
  uint8_t limit = (maxFastStreak > 0 && maxFastStreak <= 10)
                      ? maxFastStreak
                      : DEFAULT_MAX_FAST_REFRESHES;

  // 1. Explicit clean or 24-hour anti-burn-in schedule always wins
  if (forceClean || serverHint == INKD_REFRESH_CLEAN ||
      g_rtc.secondsSinceClean >= DEFAULT_CLEAN_INTERVAL_SEC) {
    return EFF_REFRESH_CLEAN;
  }

  // 2. 2-bit 4-gray mode on UC8179 ALWAYS requires full grayscale LUT waveform
  if (bpp == 2) {
    return EFF_REFRESH_FULL;
  }

  // 3. Explicit full, first boot, bit-depth change, fast streak exceeded, or 4h full interval
  if (serverHint == INKD_REFRESH_FULL ||
      g_rtc.lastBpp != bpp ||
      g_rtc.fastRefreshStreak >= limit ||
      g_rtc.secondsSinceFull >= DEFAULT_FULL_INTERVAL_SEC) {
    return EFF_REFRESH_FULL;
  }

  // 4. Otherwise allow fast 1-bit update (clean, low-flicker)
  if (serverHint == INKD_REFRESH_FAST || serverHint == INKD_REFRESH_AUTO) {
    return EFF_REFRESH_FAST;
  }

  return EFF_REFRESH_FULL;
}

static void performAntiBurnInFlush(BBEPAPER& epd, uint8_t panelVariant) {
  // Switch to 1-bit panel for crisp full-voltage clearing passes:
  // Solid BLACK -> Solid WHITE clears residual charge and eliminates ghosting.
  initHardware(epd, selectPanel1Bit(panelVariant), false);
  esp_task_wdt_reset();

  epd.fillScreen(BBEP_BLACK);
  epd.refresh(REFRESH_FULL, true);
  esp_task_wdt_reset();
  delay(120);

  epd.fillScreen(BBEP_WHITE);
  epd.refresh(REFRESH_FULL, true);
  esp_task_wdt_reset();
  delay(120);
}

bool displayRunCleanCycle(uint8_t panelVariant) {
  BBEPAPER epd;
  performAntiBurnInFlush(epd, panelVariant);
  safePanelPowerOff(epd);
  g_rtc.fastRefreshStreak = 0;
  g_rtc.secondsSinceFull = 0;
  g_rtc.secondsSinceClean = 0;
  return true;
}

static uint8_t reverseBits(uint8_t b) {
  b = (b & 0xF0) >> 4 | (b & 0x0F) << 4;
  b = (b & 0xCC) >> 2 | (b & 0x33) << 2;
  b = (b & 0xAA) >> 1 | (b & 0x55) << 1;
  return b;
}

static void stream1BitPlane(BBEPAPER& epd, int plane, const uint8_t* payload, bool flip180) {
  constexpr int rowBytes = DISPLAY_WIDTH / 8; // 100 bytes
  uint8_t rowBuf[rowBytes];

  epd.startWrite(plane);
  for (int y = 0; y < DISPLAY_HEIGHT; ++y) {
    int srcY = flip180 ? (DISPLAY_HEIGHT - 1 - y) : y;
    const uint8_t* srcRow = payload + (srcY * rowBytes);
    if (!flip180) {
      memcpy(rowBuf, srcRow, rowBytes);
    } else {
      for (int bx = 0; bx < rowBytes; ++bx) {
        rowBuf[bx] = reverseBits(srcRow[rowBytes - 1 - bx]);
      }
    }
    epd.writeData(rowBuf, rowBytes);
    if ((y & 63) == 0) esp_task_wdt_reset();
  }
}

static void stream2BitPlane(BBEPAPER& epd, int plane, const uint8_t* payload, bool flip180) {
  // Protocol 2-bit pixel: 0=Black, 1=Dark Gray, 2=Light Gray, 3=White
  // Matches bb_epaper u8Colors_4gray for UC8179 EP75_800x480_4GRAY:
  //   0 -> GRAY3 (3: p0=1, p1=1), 1 -> GRAY1 (1: p0=1, p1=0),
  //   2 -> GRAY2 (2: p0=0, p1=1), 3 -> GRAY0 (0: p0=0, p1=0)
  static constexpr uint8_t kU8Gray[4] = {3, 1, 2, 0};
  const uint8_t planeBit = (plane == PLANE_0) ? 1 : 2;

  constexpr int outRowBytes = DISPLAY_WIDTH / 8; // 100 bytes per bitplane row
  constexpr int inRowBytes  = DISPLAY_WIDTH / 4; // 200 bytes per 2bpp row
  uint8_t rowBuf[outRowBytes];

  epd.startWrite(plane);
  for (int y = 0; y < DISPLAY_HEIGHT; ++y) {
    int srcY = flip180 ? (DISPLAY_HEIGHT - 1 - y) : y;
    const uint8_t* srcRow = payload + (srcY * inRowBytes);

    for (int bx = 0; bx < outRowBytes; ++bx) {
      uint8_t outByte = 0;
      if (!flip180) {
        uint8_t a = srcRow[bx * 2];
        uint8_t b = srcRow[bx * 2 + 1];
        if (kU8Gray[(a >> 6) & 3] & planeBit) outByte |= 0x80;
        if (kU8Gray[(a >> 4) & 3] & planeBit) outByte |= 0x40;
        if (kU8Gray[(a >> 2) & 3] & planeBit) outByte |= 0x20;
        if (kU8Gray[a & 3]        & planeBit) outByte |= 0x10;
        if (kU8Gray[(b >> 6) & 3] & planeBit) outByte |= 0x08;
        if (kU8Gray[(b >> 4) & 3] & planeBit) outByte |= 0x04;
        if (kU8Gray[(b >> 2) & 3] & planeBit) outByte |= 0x02;
        if (kU8Gray[b & 3]        & planeBit) outByte |= 0x01;
      } else {
        int srcPair = outRowBytes - 1 - bx;
        uint8_t a = srcRow[srcPair * 2 + 1];
        uint8_t b = srcRow[srcPair * 2];
        if (kU8Gray[a & 3]        & planeBit) outByte |= 0x80;
        if (kU8Gray[(a >> 2) & 3] & planeBit) outByte |= 0x40;
        if (kU8Gray[(a >> 4) & 3] & planeBit) outByte |= 0x20;
        if (kU8Gray[(a >> 6) & 3] & planeBit) outByte |= 0x10;
        if (kU8Gray[b & 3]        & planeBit) outByte |= 0x08;
        if (kU8Gray[(b >> 2) & 3] & planeBit) outByte |= 0x04;
        if (kU8Gray[(b >> 4) & 3] & planeBit) outByte |= 0x02;
        if (kU8Gray[(b >> 6) & 3] & planeBit) outByte |= 0x01;
      }
      rowBuf[bx] = outByte;
    }

    epd.writeData(rowBuf, outRowBytes);
    if ((y & 63) == 0) esp_task_wdt_reset();
  }
}

DisplayRenderResult displayRenderFrame(const InkdHeader& hdr,
                                       const uint8_t* payload,
                                       EffectiveRefreshMode mode,
                                       uint8_t panelVariant,
                                       bool flip180) {
  DisplayRenderResult res = {false, mode, 0, nullptr};
  if (!payload) {
    res.errorMsg = "null_payload";
    return res;
  }

  uint32_t t0 = millis();
  BBEPAPER epd;

  bool effectiveFlip = flip180 ^ ((hdr.flags & INKD_FLAG_FLIP180) != 0);
  bool darkGrayLut   = (hdr.flags & INKD_FLAG_DARK_GRAY_LUT) != 0;

  // Step 1: Optional deep anti-burn-in clearing flush before drawing new frame
  if (mode == EFF_REFRESH_CLEAN) {
    performAntiBurnInFlush(epd, panelVariant);
  }

  // Step 2: Initialize display for exact target bit-depth (1bpp or 2bpp 4-gray)
  // Note: Zero-copy streaming uses only 100 bytes on the stack (no 96KB heap alloc!)
  int panelType = (hdr.bpp == 2)
                      ? selectPanel2Bit(panelVariant, darkGrayLut)
                      : selectPanel1Bit(panelVariant);

  initHardware(epd, panelType, false);
  esp_task_wdt_reset();

  // Step 3: Decide waveform refresh mode
  int bbRefresh = REFRESH_FULL;
  if (hdr.bpp == 1 && mode == EFF_REFRESH_FAST && epd.hasFastRefresh()) {
    bbRefresh = REFRESH_FAST;
  } else {
    bbRefresh = REFRESH_FULL;
    if (mode == EFF_REFRESH_FAST) {
      res.actualMode = EFF_REFRESH_FULL;
    }
  }

  // Step 4: Stream bitplanes directly to UC8179 SRAM (zero extra RAM allocation!)
  if (hdr.bpp == 1) {
    stream1BitPlane(epd, PLANE_0, payload, effectiveFlip);
    stream1BitPlane(epd, PLANE_1, payload, effectiveFlip);
  } else {
    stream2BitPlane(epd, PLANE_0, payload, effectiveFlip);
    stream2BitPlane(epd, PLANE_1, payload, effectiveFlip);
  }

  esp_task_wdt_reset();

  // Step 5: Execute hardware LUT waveform refresh
  epd.refresh(bbRefresh, true);
  esp_task_wdt_reset();

  // Step 6: Power off panel boost converter cleanly (prevents burn-in / polarization)
  safePanelPowerOff(epd);

  res.ok = true;
  res.durationMs = millis() - t0;
  return res;
}

void displayShowStatusScreen(const char* title, const char* line1, const char* line2,
                             const char* line3, const char* footer,
                             uint8_t panelVariant, bool flip180) {
  BBEPAPER epd;
  initHardware(epd, selectPanel1Bit(panelVariant), flip180);
  if (epd.allocBuffer(false) != BBEP_SUCCESS) {
    safePanelPowerOff(epd);
    return;
  }

  epd.fillScreen(BBEP_WHITE);
  // Crisp editorial border frame
  epd.drawRect(24, 24, 752, 432, BBEP_BLACK);
  epd.drawRect(26, 26, 748, 428, BBEP_BLACK);

  // Header bar
  epd.fillRect(24, 24, 752, 72, BBEP_BLACK);
  epd.setTextColor(BBEP_WHITE, BBEP_BLACK);
  epd.setFont(FONT_12x16);
  epd.setCursor(48, 52);
  epd.print("INKDECK OS v");
  epd.print(INKDECK_VERSION);

  // Main body
  epd.setTextColor(BBEP_BLACK, BBEP_WHITE);
  epd.setFont(FONT_16x16);
  epd.setCursor(52, 136);
  epd.print(title ? title : "Status");

  epd.drawLine(52, 168, 748, 168, BBEP_BLACK);

  epd.setFont(FONT_12x16);
  if (line1 && line1[0]) {
    epd.setCursor(52, 204);
    epd.print(line1);
  }
  if (line2 && line2[0]) {
    epd.setCursor(52, 244);
    epd.print(line2);
  }
  if (line3 && line3[0]) {
    epd.setCursor(52, 284);
    epd.print(line3);
  }

  // Footer
  epd.drawLine(52, 392, 748, 392, BBEP_BLACK);
  epd.setFont(FONT_8x8);
  epd.setCursor(52, 416);
  epd.print(footer ? footer : "Press button briefly to retry | Hold 7s for Wi-Fi setup");

  // writePlane() only fills the panel SRAM (it does not run a waveform), so a
  // separate refresh() is required. PLANE_DUPLICATE writes the same buffer into
  // both UC8179 planes; on 1-bit panels PLANE_BOTH leaves the old-image plane
  // untouched (flags have no BBEP_HAS_SECOND_PLANE), causing stale-pixel ghosting.
  epd.writePlane(PLANE_DUPLICATE, false, REFRESH_FULL);
  epd.refresh(REFRESH_FULL, true);
  safePanelPowerOff(epd);
  epd.freeBuffer();
}

void displayShowSetupScreen(const char* apName, const char* apIp, const char* deviceId,
                            int batteryPct, uint8_t panelVariant, bool flip180) {
  char l1[96], l2[96], l3[96], ft[96];
  snprintf(l1, sizeof(l1), "1. Connect to Wi-Fi: %s", apName);
  snprintf(l2, sizeof(l2), "2. Open browser: http://%s", apIp);
  snprintf(l3, sizeof(l3), "3. Or configure via USB-C using InkDeck PC App");
  snprintf(ft, sizeof(ft), "Device ID: %s  |  Battery: %d%%  |  100%% Local Setup", deviceId, batteryPct);
  displayShowStatusScreen("InkDeck Wi-Fi & Server Setup", l1, l2, l3, ft, panelVariant, flip180);
}

// Stream PackBits-RLE compressed 800x480 1-bit bitmap directly to UC8179 SRAM (only 100 bytes stack!)
static void stream1BitPlaneRle(BBEPAPER& epd, int plane, const uint8_t* rleData, size_t rleLen) {
  constexpr int rowBytes = DISPLAY_WIDTH / 8; // 100 bytes
  uint8_t rowBuf[rowBytes];
  int rowPos = 0;
  int rowsWritten = 0;
  size_t inPos = 0;

  epd.startWrite(plane);
  while (inPos < rleLen && rowsWritten < DISPLAY_HEIGHT) {
    uint8_t hdr = pgm_read_byte(rleData + inPos++);
    if (hdr <= 127) {
      int count = hdr + 1;
      for (int k = 0; k < count && inPos < rleLen && rowsWritten < DISPLAY_HEIGHT; ++k) {
        rowBuf[rowPos++] = pgm_read_byte(rleData + inPos++);
        if (rowPos == rowBytes) {
          epd.writeData(rowBuf, rowBytes);
          rowPos = 0;
          rowsWritten++;
          if ((rowsWritten & 63) == 0) esp_task_wdt_reset();
        }
      }
    } else {
      int count = 257 - hdr;
      if (inPos >= rleLen) break;
      uint8_t val = pgm_read_byte(rleData + inPos++);
      for (int k = 0; k < count && rowsWritten < DISPLAY_HEIGHT; ++k) {
        rowBuf[rowPos++] = val;
        if (rowPos == rowBytes) {
          epd.writeData(rowBuf, rowBytes);
          rowPos = 0;
          rowsWritten++;
          if ((rowsWritten & 63) == 0) esp_task_wdt_reset();
        }
      }
    }
  }
}

static void renderSplashRle(const uint8_t* rleData, size_t rleLen,
                            uint8_t panelVariant, bool flip180, bool fastRefresh) {
  BBEPAPER epd;
  initHardware(epd, selectPanel1Bit(panelVariant), false);
  esp_task_wdt_reset();

  if (!flip180) {
    stream1BitPlaneRle(epd, PLANE_0, rleData, rleLen);
    stream1BitPlaneRle(epd, PLANE_1, rleData, rleLen);
  } else {
    // Decode once into temporary 48KB buffer if 180-degree rotation is configured
    uint8_t* raw = static_cast<uint8_t*>(malloc(FRAME_1BIT_SIZE));
    if (raw) {
      size_t inPos = 0, outPos = 0;
      while (inPos < rleLen && outPos < FRAME_1BIT_SIZE) {
        uint8_t hdr = pgm_read_byte(rleData + inPos++);
        if (hdr <= 127) {
          int count = hdr + 1;
          for (int k = 0; k < count && inPos < rleLen && outPos < FRAME_1BIT_SIZE; ++k) {
            raw[outPos++] = pgm_read_byte(rleData + inPos++);
          }
        } else {
          int count = 257 - hdr;
          if (inPos >= rleLen) break;
          uint8_t val = pgm_read_byte(rleData + inPos++);
          for (int k = 0; k < count && outPos < FRAME_1BIT_SIZE; ++k) {
            raw[outPos++] = val;
          }
        }
      }
      stream1BitPlane(epd, PLANE_0, raw, true);
      stream1BitPlane(epd, PLANE_1, raw, true);
      free(raw);
    } else {
      stream1BitPlaneRle(epd, PLANE_0, rleData, rleLen);
      stream1BitPlaneRle(epd, PLANE_1, rleData, rleLen);
    }
  }

  esp_task_wdt_reset();
  int bbRefresh = (fastRefresh && epd.hasFastRefresh()) ? REFRESH_FAST : REFRESH_FULL;
  epd.refresh(bbRefresh, true);
  esp_task_wdt_reset();
  safePanelPowerOff(epd);
}

void displayShowPcOfflineScreen(uint8_t panelVariant, bool flip180) {
  renderSplashRle(SPLASH_PC_OFFLINE_RLE, SPLASH_PC_OFFLINE_RLE_LEN, panelVariant, flip180, false);
}

void displayShowBootWelcomeScreen(uint8_t panelVariant, bool flip180, bool fastRefresh) {
  renderSplashRle(SPLASH_BOOT_WELCOME_RLE, SPLASH_BOOT_WELCOME_RLE_LEN, panelVariant, flip180, fastRefresh);
}
