#pragma once

#include <Arduino.h>

// ============================================================================
// InkDeck 1.0 Hardware Configuration - TRMNL OG (ESP32-C3 + 7.5" 800x480)
// ============================================================================

#ifndef INKDECK_VERSION
#define INKDECK_VERSION "1.0.0"
#endif

// Display resolution (native 1:1)
#define DISPLAY_WIDTH   800
#define DISPLAY_HEIGHT  480
#define FRAME_1BIT_SIZE ((DISPLAY_WIDTH * DISPLAY_HEIGHT) / 8)  // 48,000 bytes
#define FRAME_2BIT_SIZE ((DISPLAY_WIDTH * DISPLAY_HEIGHT) / 4)  // 96,000 bytes

// Verified TRMNL OG (ESP32-C3) GPIO pinout
#define PIN_EPD_SCK     7
#define PIN_EPD_MOSI    8
#define PIN_EPD_CS      6
#define PIN_EPD_RST     10
#define PIN_EPD_DC      5
#define PIN_EPD_BUSY    4
#define PIN_EPD_SPI_HZ  8000000

#define PIN_BUTTON      2    // Active LOW push button (RTC-capable wake GPIO)
#define PIN_BATTERY_ADC 3    // Battery voltage divider ADC input
#define PIN_I2C_SDA     21
#define PIN_I2C_SCL     20

// Battery ADC calibration (TRMNL OG uses a 1:2 voltage divider on GPIO 3)
#define BATTERY_DIVIDER_RATIO   2.0f
#define BATTERY_SAMPLES         16
#define BATTERY_MIN_MV          3300
#define BATTERY_MAX_MV          4200
#define BATTERY_CRITICAL_MV     3350

// Button gesture timings (milliseconds)
#define BTN_CLEAN_HOLD_MS       2000
#define BTN_PORTAL_HOLD_MS      6500

// Anti-burn-in & panel protection defaults
#define DEFAULT_MAX_FAST_REFRESHES     4       // Force FULL refresh after 4 fast updates
#define DEFAULT_FULL_INTERVAL_SEC      14400   // Force FULL refresh at least every 4 hours
#define DEFAULT_CLEAN_INTERVAL_SEC     86400   // Force deep black/white flush every 24 hours
#define MIN_SLEEP_SECONDS              15      // Protect panel from excessive rapid cycling
#define MAX_SLEEP_SECONDS              604800  // Max 7 days deep sleep
#define DEFAULT_SLEEP_SECONDS          300     // 5 minutes default

// Network & watchdog timeouts
#define WIFI_CONNECT_TIMEOUT_MS        15000
#define HTTP_TIMEOUT_MS                15000
#define WDT_TIMEOUT_SECONDS            90
#define MAX_CONSECUTIVE_ERRORS_SILENT  3       // Keep current screen for 3 transient errors
#define SERIAL_PROVISION_WINDOW_MS     1800    // Listen for USB serial commands on boot

// Optional compile-time credentials (generated automatically by flash script or edited locally)
#if __has_include("config.local.h")
#include "config.local.h"
#endif

#ifndef DEFAULT_WIFI_SSID
#define DEFAULT_WIFI_SSID ""
#endif

#ifndef DEFAULT_WIFI_PASS
#define DEFAULT_WIFI_PASS ""
#endif

#ifndef DEFAULT_SERVER_URL
#define DEFAULT_SERVER_URL ""
#endif

#ifndef DEFAULT_DEVICE_TOKEN
#define DEFAULT_DEVICE_TOKEN ""
#endif

#ifndef DEFAULT_DEVICE_NAME
#define DEFAULT_DEVICE_NAME "InkDeck-OG"
#endif
