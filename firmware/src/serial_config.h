#pragma once

#include <Arduino.h>
#include "storage.h"

// Poll USB Serial for JSON commands during boot window or setup portal.
// Returns true if config changed and device should immediately sync/reboot.
bool serialConfigPollOnce(DeviceConfig& cfg, const String& deviceId, int batteryMv, int batteryPct);

// Wait up to windowMs on boot for USB-C provisioning commands from PC app.
// Extends window automatically while host is actively sending JSON lines.
void serialConfigBootWindow(DeviceConfig& cfg, const String& deviceId,
                            int batteryMv, int batteryPct, uint32_t windowMs);
