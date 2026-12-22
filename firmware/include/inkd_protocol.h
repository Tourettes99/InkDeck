#pragma once

#include <stdint.h>
#include <stddef.h>

// ============================================================================
// InkDeck Binary Frame Protocol (.inkd v1)
// Lossless 1-bit or 2-bit raw e-paper framebuffer with CRC32 integrity check.
// ============================================================================

static constexpr uint8_t  INKD_MAGIC[4]   = {'I', 'N', 'K', 'D'};
static constexpr uint8_t  INKD_VERSION    = 1;
static constexpr size_t   INKD_HEADER_LEN = 24;

enum InkdRefreshHint : uint8_t {
  INKD_REFRESH_AUTO  = 0,
  INKD_REFRESH_FAST  = 1,
  INKD_REFRESH_FULL  = 2,
  INKD_REFRESH_CLEAN = 3,
};

enum InkdFlags : uint8_t {
  INKD_FLAG_FLIP180        = 1 << 0,
  INKD_FLAG_DARK_GRAY_LUT  = 1 << 1,
};

struct InkdHeader {
  uint8_t  version;
  uint8_t  bpp;          // 1 or 2
  uint8_t  refreshHint;  // InkdRefreshHint
  uint8_t  flags;        // InkdFlags
  uint16_t width;
  uint16_t height;
  uint32_t payloadSize;
  uint32_t crc32;
  uint32_t frameId;
};

inline uint16_t readU16LE(const uint8_t* p) {
  return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

inline uint32_t readU32LE(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) |
         (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16) |
         (static_cast<uint32_t>(p[3]) << 24);
}

inline bool parseInkdHeader(const uint8_t* buf, size_t len, InkdHeader& out) {
  if (!buf || len < INKD_HEADER_LEN) return false;
  if (buf[0] != INKD_MAGIC[0] || buf[1] != INKD_MAGIC[1] ||
      buf[2] != INKD_MAGIC[2] || buf[3] != INKD_MAGIC[3]) {
    return false;
  }
  out.version     = buf[4];
  out.bpp         = buf[5];
  out.refreshHint = buf[6];
  out.flags       = buf[7];
  out.width       = readU16LE(buf + 8);
  out.height      = readU16LE(buf + 10);
  out.payloadSize = readU32LE(buf + 12);
  out.crc32       = readU32LE(buf + 16);
  out.frameId     = readU32LE(buf + 20);

  if (out.version != INKD_VERSION) return false;
  if (out.width != 800 || out.height != 480) return false;
  if (out.bpp == 1 && out.payloadSize != 48000) return false;
  if (out.bpp == 2 && out.payloadSize != 96000) return false;
  if (out.bpp != 1 && out.bpp != 2) return false;
  return true;
}

inline uint32_t computeCrc32(const uint8_t* data, size_t len) {
  uint32_t crc = 0xFFFFFFFFu;
  for (size_t i = 0; i < len; ++i) {
    crc ^= data[i];
    for (int b = 0; b < 8; ++b) {
      uint32_t mask = -(crc & 1u);
      crc = (crc >> 1) ^ (0xEDB88320u & mask);
    }
  }
  return ~crc;
}
