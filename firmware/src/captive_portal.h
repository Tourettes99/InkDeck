#pragma once

#include <Arduino.h>
#include "storage.h"

// Runs a standalone local Wi-Fi AP + Captive Portal (plus USB serial listener)
// until the user submits Wi-Fi + Server URL or the portal times out (10 minutes).
void runCaptiveSetupPortal(DeviceConfig& cfg, const String& deviceId, int batteryMv, int batteryPct);
