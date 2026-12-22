#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <chrono>
#include <iostream>
#include <random>
#include <sstream>
#include <string>
#include <vector>

// ============================================================================
// InkDeck Generative Christmas Bauble Engine (C++17)
// Computes:
//   1. High-entropy SplitMix64 / Xoroshiro128++ ornament shader DNA for 2 baubles
//   2. Real 128x128x4 RGBA multi-channel procedural field texture:
//        R = seamless tileable fBM turbulence
//        G = seamless tileable Worley Voronoi F1 (crystal cells)
//        B = seamless tileable Voronoi edge distance (F2 - F1)
//        A = domain-warped curl / harmonic phase field
// Output: Compact JSON on stdout consumed by data.js -> WebGL GLSL sampler2D
// ============================================================================

namespace {

constexpr double PI = 3.14159265358979323846;
constexpr int TEX_SIZE = 128;

struct SplitMix64 {
  uint64_t state;
  explicit SplitMix64(uint64_t seed) : state(seed) {}

  uint64_t nextU64() {
    uint64_t z = (state += 0x9e3779b97f4a7c15ULL);
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
  }

  double next01() {
    return static_cast<double>(nextU64() >> 11) * (1.0 / 9007199254740992.0);
  }

  double range(double lo, double hi) {
    return lo + (hi - lo) * next01();
  }

  int rangeInt(int lo, int hiInclusive) {
    return lo + static_cast<int>(nextU64() % static_cast<uint64_t>(hiInclusive - lo + 1));
  }
};

inline uint32_t hash2i(int x, int y, uint32_t seed) {
  uint32_t h = static_cast<uint32_t>(x) * 374761393u +
               static_cast<uint32_t>(y) * 668265263u +
               seed * 1442695041u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}

inline double hash2f(int x, int y, uint32_t seed) {
  return static_cast<double>(hash2i(x, y, seed) & 0x00FFFFFFu) / 16777216.0;
}

inline double smoothstep(double t) {
  return t * t * (3.0 - 2.0 * t);
}

inline double lerp(double a, double b, double t) {
  return a + (b - a) * t;
}

inline int wrapMod(int v, int period) {
  int r = v % period;
  return r < 0 ? r + period : r;
}

// Seamless periodic 2D value noise
double tileValueNoise(double u, double v, int period, uint32_t seed) {
  double fx = u * period;
  double fy = v * period;
  int x0 = static_cast<int>(std::floor(fx));
  int y0 = static_cast<int>(std::floor(fy));
  double tx = smoothstep(fx - x0);
  double ty = smoothstep(fy - y0);

  int ix0 = wrapMod(x0, period);
  int iy0 = wrapMod(y0, period);
  int ix1 = wrapMod(x0 + 1, period);
  int iy1 = wrapMod(y0 + 1, period);

  double c00 = hash2f(ix0, iy0, seed);
  double c10 = hash2f(ix1, iy0, seed);
  double c01 = hash2f(ix0, iy1, seed);
  double c11 = hash2f(ix1, iy1, seed);

  return lerp(lerp(c00, c10, tx), lerp(c01, c11, tx), ty);
}

// Seamless multi-octave fBM turbulence
double tileFbm(double u, double v, int basePeriod, int octaves, uint32_t seed) {
  double sum = 0.0;
  double amp = 0.5;
  double norm = 0.0;
  int period = basePeriod;
  for (int o = 0; o < octaves; ++o) {
    sum += amp * tileValueNoise(u, v, period, seed + static_cast<uint32_t>(o * 97));
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

// Seamless periodic Worley Voronoi (returns F1 and F2 - F1 crystal ridges)
void tileVoronoi(double u, double v, int cells, uint32_t seed, double& outF1, double& outEdge) {
  double fx = u * cells;
  double fy = v * cells;
  int cx = static_cast<int>(std::floor(fx));
  int cy = static_cast<int>(std::floor(fy));

  double d1 = 1e9;
  double d2 = 1e9;

  for (int dy = -1; dy <= 1; ++dy) {
    for (int dx = -1; dx <= 1; ++dx) {
      int gx = cx + dx;
      int gy = cy + dy;
      int wx = wrapMod(gx, cells);
      int wy = wrapMod(gy, cells);

      double px = gx + 0.15 + 0.70 * hash2f(wx, wy, seed + 17u);
      double py = gy + 0.15 + 0.70 * hash2f(wx, wy, seed + 53u);
      double dist = std::hypot(fx - px, fy - py);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  outF1 = std::min(1.0, d1 / 1.15);
  outEdge = std::min(1.0, (d2 - d1) * 1.45);
}

std::string base64Encode(const std::vector<uint8_t>& data) {
  static constexpr char kTable[] =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  std::string out;
  out.reserve(((data.size() + 2) / 3) * 4);
  size_t i = 0;
  while (i + 2 < data.size()) {
    uint32_t n = (static_cast<uint32_t>(data[i]) << 16) |
                 (static_cast<uint32_t>(data[i + 1]) << 8) |
                 static_cast<uint32_t>(data[i + 2]);
    out.push_back(kTable[(n >> 18) & 63]);
    out.push_back(kTable[(n >> 12) & 63]);
    out.push_back(kTable[(n >> 6) & 63]);
    out.push_back(kTable[n & 63]);
    i += 3;
  }
  if (i < data.size()) {
    uint32_t n = static_cast<uint32_t>(data[i]) << 16;
    if (i + 1 < data.size()) n |= static_cast<uint32_t>(data[i + 1]) << 8;
    out.push_back(kTable[(n >> 18) & 63]);
    out.push_back(kTable[(n >> 12) & 63]);
    out.push_back((i + 1 < data.size()) ? kTable[(n >> 6) & 63] : '=');
    out.push_back('=');
  }
  return out;
}

struct PatternInfo {
  int id;
  const char* key;
  const char* daName;
  const char* category;
};

static constexpr PatternInfo kPatterns[] = {
    {0, "voronoi_frost",   "Voronoi Ice",   "organic"},
    {1, "nordic_fairisle", "Nordic Knit & Snow", "nordic"},
    {2, "truchet_filigree","Truchet Filigree",    "geometric"},
    {3, "domain_marble",   "Warped Porcelain",     "organic"},
    {4, "fluted_glass",    "Fluted Glass", "geometric"},
    {5, "artdeco_sunburst","Art Deco Sunburst",  "geometric"},
    {6, "star_constell",   "Constellation","nordic"},
    {7, "peppermint_helix","Peppermint Spiral",   "nordic"},
    {8, "braided_ribbons", "Braided Ribbons",  "organic"},
    {9, "crystal_mandala", "Crystal Kaleidoscope", "geometric"},
};

struct BaubleDna {
  int patternId;
  std::string key;
  std::string daName;
  double freq;
  double freq2;
  double warp;
  double symmetry;
  double tilt;
  double twist;
  double phase;
  double contrast;
  double invert;
  double bandMix;
  double gloss;
};

BaubleDna generateBauble(SplitMix64& rng, const std::string& styleBias, int avoidPatternId) {
  std::vector<int> candidates;
  for (const auto& p : kPatterns) {
    if (p.id == avoidPatternId) continue;
    if (styleBias == "random" || styleBias.empty() || styleBias == p.category) {
      candidates.push_back(p.id);
    }
  }
  if (candidates.empty()) {
    for (const auto& p : kPatterns) {
      if (p.id != avoidPatternId) candidates.push_back(p.id);
    }
  }

  int chosenId = candidates[rng.rangeInt(0, static_cast<int>(candidates.size()) - 1)];
  const auto& info = kPatterns[chosenId];

  BaubleDna b{};
  b.patternId = info.id;
  b.key       = info.key;
  b.daName    = info.daName;
  b.freq      = rng.range(4.0, 10.5);
  b.freq2     = rng.range(2.0, 7.0);
  b.warp      = rng.range(0.18, 0.95);
  b.symmetry  = static_cast<double>(rng.rangeInt(5, 12));
  b.tilt      = rng.range(-0.38, 0.38);
  b.twist     = rng.range(-1.6, 1.6);
  b.phase     = rng.range(0.0, 2.0 * PI);
  b.contrast  = rng.range(1.05, 1.38);
  b.invert    = (rng.next01() > 0.58) ? 1.0 : 0.0;
  b.bandMix   = rng.range(0.25, 0.85);
  b.gloss     = rng.range(0.55, 1.0);
  return b;
}

uint64_t parseSeedArg(const std::string& s) {
  if (s.empty()) return 0;
  // Hash arbitrary user seed string via FNV-1a 64-bit
  uint64_t h = 14695981039346656037ULL;
  for (unsigned char c : s) {
    h ^= c;
    h *= 1099511628211ULL;
  }
  return h == 0 ? 1ULL : h;
}

std::string toHexSeed(uint64_t s) {
  static constexpr char kHex[] = "0123456789ABCDEF";
  std::string out(8, '0');
  uint32_t v = static_cast<uint32_t>(s ^ (s >> 32));
  for (int i = 7; i >= 0; --i) {
    out[i] = kHex[v & 0xF];
    v >>= 4;
  }
  return out;
}

void writeBaubleJson(std::ostringstream& oss, const BaubleDna& b) {
  oss << "{"
      << "\"patternId\":" << b.patternId << ","
      << "\"key\":\"" << b.key << "\","
      << "\"name\":\"" << b.daName << "\","
      << "\"freq\":" << b.freq << ","
      << "\"freq2\":" << b.freq2 << ","
      << "\"warp\":" << b.warp << ","
      << "\"symmetry\":" << b.symmetry << ","
      << "\"tilt\":" << b.tilt << ","
      << "\"twist\":" << b.twist << ","
      << "\"phase\":" << b.phase << ","
      << "\"contrast\":" << b.contrast << ","
      << "\"invert\":" << b.invert << ","
      << "\"bandMix\":" << b.bandMix << ","
      << "\"gloss\":" << b.gloss
      << "}";
}

}  // namespace

int main(int argc, char** argv) {
  auto t0 = std::chrono::steady_clock::now();

  std::string seedStr;
  std::string styleBias = "random";
  if (argc >= 2 && argv[1]) seedStr = argv[1];
  if (argc >= 3 && argv[2]) styleBias = argv[2];

  uint64_t seed = parseSeedArg(seedStr);
  if (seed == 0) {
    std::random_device rd;
    auto nowNs = static_cast<uint64_t>(
        std::chrono::high_resolution_clock::now().time_since_epoch().count());
    seed = (static_cast<uint64_t>(rd()) << 32) ^ static_cast<uint64_t>(rd()) ^ nowNs;
    if (seed == 0) seed = 0xC0FFEE123456789ULL;
  }

  SplitMix64 rng(seed);
  BaubleDna leftBauble  = generateBauble(rng, styleBias, -1);
  BaubleDna rightBauble = generateBauble(rng, styleBias, leftBauble.patternId);

  // Compute seamless 128x128x4 RGBA procedural texture field in native C++!
  uint32_t texSeed = static_cast<uint32_t>(rng.nextU64() & 0xFFFFFFFFu);
  int voronoiCells = rng.rangeInt(5, 9);
  int fbmPeriod    = rng.rangeInt(4, 7);

  std::vector<uint8_t> rgba(TEX_SIZE * TEX_SIZE * 4);
  for (int y = 0; y < TEX_SIZE; ++y) {
    double v = static_cast<double>(y) / TEX_SIZE;
    for (int x = 0; x < TEX_SIZE; ++x) {
      double u = static_cast<double>(x) / TEX_SIZE;

      double fbm = tileFbm(u, v, fbmPeriod, 4, texSeed);
      double f1 = 0.0, edge = 0.0;
      tileVoronoi(u, v, voronoiCells, texSeed + 401u, f1, edge);

      // Domain-warped harmonic curl channel
      double wu = u + 0.14 * (fbm - 0.5);
      double wv = v + 0.14 * (f1 - 0.5);
      double curl = tileFbm(wu, wv, fbmPeriod + 1, 3, texSeed + 997u);

      size_t idx = static_cast<size_t>((y * TEX_SIZE + x) * 4);
      rgba[idx + 0] = static_cast<uint8_t>(std::clamp(fbm * 255.0, 0.0, 255.0));
      rgba[idx + 1] = static_cast<uint8_t>(std::clamp(f1 * 255.0, 0.0, 255.0));
      rgba[idx + 2] = static_cast<uint8_t>(std::clamp(edge * 255.0, 0.0, 255.0));
      rgba[idx + 3] = static_cast<uint8_t>(std::clamp(curl * 255.0, 0.0, 255.0));
    }
  }

  std::string fieldB64 = base64Encode(rgba);
  auto t1 = std::chrono::steady_clock::now();
  double elapsedMs = std::chrono::duration<double, std::milli>(t1 - t0).count();

  // Optional festive backdrop parameters
  double snowDensity = rng.range(0.35, 0.85);
  double lightAngle  = rng.range(-0.45, 0.45);

  std::ostringstream oss;
  oss.precision(4);
  oss << std::fixed;
  oss << "{"
      << "\"engine\":\"C++17 Native\","
      << "\"seedHex\":\"" << toHexSeed(seed) << "\","
      << "\"computeMs\":" << elapsedMs << ","
      << "\"texSize\":" << TEX_SIZE << ","
      << "\"snowDensity\":" << snowDensity << ","
      << "\"lightAngle\":" << lightAngle << ","
      << "\"left\":";
  writeBaubleJson(oss, leftBauble);
  oss << ",\"right\":";
  writeBaubleJson(oss, rightBauble);
  oss << ",\"fieldRgbaBase64\":\"" << fieldB64 << "\""
      << "}\n";

  std::cout << oss.str();
  return 0;
}
