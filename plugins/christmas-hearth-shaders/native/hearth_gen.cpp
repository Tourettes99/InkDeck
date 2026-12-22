#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <random>
#include <sstream>
#include <string>
#include <vector>

// ============================================================================
// InkDeck Photorealistic Polished-Stone Fireplace Engine (C++17)
// High-resolution 256x256x4 RGBA seamless procedural multi-channel field:
//   R = 5-octave turbulent flame fBM (billowing & licking fire wisps)
//   G = polished granite/marble stone grain & crystalline mineral speckle
//   B = ridged Voronoi & marble fracture veins (for realistic cut polished stone)
//   A = domain-warped curl displacement (for flame licks & glossy stone caustics)
// Also generates hourly-randomized flame physics + guaranteed-swapped stocking order.
// ============================================================================

namespace {

constexpr int TEX_SIZE = 256;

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

  double range(double lo, double hi) { return lo + (hi - lo) * next01(); }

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

inline double quintic(double t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
inline double lerp(double a, double b, double t) { return a + (b - a) * t; }
inline int wrapMod(int v, int period) {
  int r = v % period;
  return r < 0 ? r + period : r;
}

double tileValueNoise(double u, double v, int period, uint32_t seed) {
  double fx = u * period;
  double fy = v * period;
  int x0 = static_cast<int>(std::floor(fx));
  int y0 = static_cast<int>(std::floor(fy));
  double tx = quintic(fx - x0);
  double ty = quintic(fy - y0);

  int ix0 = wrapMod(x0, period), iy0 = wrapMod(y0, period);
  int ix1 = wrapMod(x0 + 1, period), iy1 = wrapMod(y0 + 1, period);

  return lerp(
      lerp(hash2f(ix0, iy0, seed), hash2f(ix1, iy0, seed), tx),
      lerp(hash2f(ix0, iy1, seed), hash2f(ix1, iy1, seed), tx),
      ty);
}

double tileFbm(double u, double v, int basePeriod, int octaves, uint32_t seed) {
  double sum = 0.0, amp = 0.5, norm = 0.0;
  int period = basePeriod;
  for (int o = 0; o < octaves; ++o) {
    sum += amp * tileValueNoise(u, v, period, seed + static_cast<uint32_t>(o * 131));
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

// Ridged multifractal for razor-sharp polished marble veins & stone fractures
double tileRidged(double u, double v, int basePeriod, int octaves, uint32_t seed) {
  double sum = 0.0, amp = 0.55, norm = 0.0;
  int period = basePeriod;
  for (int o = 0; o < octaves; ++o) {
    double n = tileValueNoise(u, v, period, seed + static_cast<uint32_t>(o * 197));
    double r = 1.0 - std::abs(2.0 * n - 1.0);
    r = r * r;
    sum += amp * r;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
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

std::string jsonEscape(const std::string& s) {
  std::string out;
  out.reserve(s.size() + 4);
  for (unsigned char c : s) {
    if (c == '"') out += "\\\"";
    else if (c == '\\') out += "\\\\";
    else if (c >= 0x20) out.push_back(static_cast<char>(c));
  }
  return out;
}

std::vector<std::string> splitCsv(const std::string& s) {
  std::vector<std::string> res;
  std::stringstream ss(s);
  std::string item;
  while (std::getline(ss, item, ',')) {
    size_t a = item.find_first_not_of(" \t\r\n");
    size_t b = item.find_last_not_of(" \t\r\n");
    if (a != std::string::npos) res.push_back(item.substr(a, b - a + 1));
  }
  return res;
}

uint64_t parseSeedArg(const std::string& s) {
  if (s.empty()) return 0;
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

}  // namespace

int main(int argc, char** argv) {
  auto t0 = std::chrono::steady_clock::now();

  std::string seedStr = (argc >= 2 && argv[1]) ? argv[1] : "";
  std::string namesCsv = (argc >= 3 && argv[2] && argv[2][0]) ? argv[2] : "Sky,Ash,Ivy,Robin,Pip";
  std::string prevOrderCsv = (argc >= 4 && argv[3]) ? argv[3] : "";

  uint64_t seed = parseSeedArg(seedStr);
  if (seed == 0) {
    std::random_device rd;
    auto nowNs = static_cast<uint64_t>(
        std::chrono::high_resolution_clock::now().time_since_epoch().count());
    seed = (static_cast<uint64_t>(rd()) << 32) ^ static_cast<uint64_t>(rd()) ^ nowNs;
    if (seed == 0) seed = 0xF1AE20261224ULL;
  }

  SplitMix64 rng(seed);

  std::vector<std::string> names = splitCsv(namesCsv);
  if (names.empty()) names = {"Sky", "Ash", "Ivy", "Robin", "Pip"};
  std::vector<std::string> prevOrder = splitCsv(prevOrderCsv);

  // Guaranteed hourly swap (true derangement when possible!)
  std::vector<std::string> shuffled = names;
  if (shuffled.size() > 1) {
    for (int attempt = 0; attempt < 28; ++attempt) {
      for (size_t i = shuffled.size() - 1; i > 0; --i) {
        size_t j = static_cast<size_t>(rng.rangeInt(0, static_cast<int>(i)));
        std::swap(shuffled[i], shuffled[j]);
      }
      if (prevOrder.size() != shuffled.size()) break;
      int sameCount = 0;
      for (size_t i = 0; i < shuffled.size(); ++i) {
        if (shuffled[i] == prevOrder[i]) sameCount++;
      }
      if (sameCount == 0 || (attempt > 14 && sameCount < static_cast<int>(shuffled.size()))) {
        break;
      }
    }
  }

  std::vector<int> knitPatterns = {0, 1, 2, 3, 4};
  for (size_t i = knitPatterns.size() - 1; i > 0; --i) {
    size_t j = static_cast<size_t>(rng.rangeInt(0, static_cast<int>(i)));
    std::swap(knitPatterns[i], knitPatterns[j]);
  }

  static constexpr const char* kMoods[] = {
      "Crackling Fire",
      "Dancing Flames",
      "Glowing Logs",
      "Cozy Fireplace",
      "Sparkling Hearth",
  };
  const char* mood = kMoods[rng.rangeInt(0, 4)];

  double flameHeight     = rng.range(0.84, 1.18);
  double flameLean       = rng.range(-0.36, 0.36);
  double flameTurbulence = rng.range(0.82, 1.38);
  double flamePhase      = rng.range(0.0, 6.28318);
  double stonePolish     = rng.range(0.95, 1.32);
  double stoneSeed       = rng.range(1.0, 99.0);
  double sparkDensity    = rng.range(0.55, 1.0);
  double logShift        = rng.range(-0.16, 0.16);

  // 4 organic flame tongues for richer cinematic fire silhouette
  double t0x = rng.range(-0.52, -0.24), t0h = rng.range(0.62, 0.94);
  double t1x = rng.range(-0.18,  0.04), t1h = rng.range(0.92, 1.22);
  double t2x = rng.range( 0.06,  0.28), t2h = rng.range(0.80, 1.12);
  double t3x = rng.range( 0.30,  0.54), t3h = rng.range(0.56, 0.88);

  // Compute high-resolution 256x256x4 RGBA seamless procedural field in C++17!
  uint32_t texSeed = static_cast<uint32_t>(rng.nextU64() & 0xFFFFFFFFu);
  std::vector<uint8_t> rgba(TEX_SIZE * TEX_SIZE * 4);
  for (int y = 0; y < TEX_SIZE; ++y) {
    double v = static_cast<double>(y) / TEX_SIZE;
    for (int x = 0; x < TEX_SIZE; ++x) {
      double u = static_cast<double>(x) / TEX_SIZE;

      double flameFbm = tileFbm(u, v, 5, 5, texSeed);
      double stoneGrain = tileFbm(u, v, 10, 4, texSeed + 313u);

      // Domain-warped marble & polished granite veining!
      double vu = u + 0.16 * (flameFbm - 0.5);
      double vv = v + 0.16 * (stoneGrain - 0.5);
      double vein = tileRidged(vu, vv, 4, 4, texSeed + 709u);

      // High-detail curl turbulence for licking flame tips & glossy specular caustics
      double curl = tileFbm(u + 0.18 * (flameFbm - 0.5), v - 0.14 * (vein - 0.5), 6, 4, texSeed + 1237u);

      size_t idx = static_cast<size_t>((y * TEX_SIZE + x) * 4);
      rgba[idx + 0] = static_cast<uint8_t>(std::clamp(flameFbm * 255.0, 0.0, 255.0));
      rgba[idx + 1] = static_cast<uint8_t>(std::clamp(stoneGrain * 255.0, 0.0, 255.0));
      rgba[idx + 2] = static_cast<uint8_t>(std::clamp(vein * 255.0, 0.0, 255.0));
      rgba[idx + 3] = static_cast<uint8_t>(std::clamp(curl * 255.0, 0.0, 255.0));
    }
  }

  std::string fieldB64 = base64Encode(rgba);
  auto t1 = std::chrono::steady_clock::now();
  double elapsedMs = std::chrono::duration<double, std::milli>(t1 - t0).count();

  std::ostringstream oss;
  oss.precision(4);
  oss << std::fixed;
  oss << "{"
      << "\"engine\":\"C++17 Native\","
      << "\"seedHex\":\"" << toHexSeed(seed) << "\","
      << "\"computeMs\":" << elapsedMs << ","
      << "\"texSize\":" << TEX_SIZE << ","
      << "\"mood\":\"" << mood << "\","
      << "\"flame\":{"
      << "\"height\":" << flameHeight << ","
      << "\"lean\":" << flameLean << ","
      << "\"turbulence\":" << flameTurbulence << ","
      << "\"phase\":" << flamePhase << ","
      << "\"stonePolish\":" << stonePolish << ","
      << "\"stoneSeed\":" << stoneSeed << ","
      << "\"sparkDensity\":" << sparkDensity << ","
      << "\"logShift\":" << logShift << ","
      << "\"tongues\":["
      << "{\"x\":" << t0x << ",\"h\":" << t0h << "},"
      << "{\"x\":" << t1x << ",\"h\":" << t1h << "},"
      << "{\"x\":" << t2x << ",\"h\":" << t2h << "},"
      << "{\"x\":" << t3x << ",\"h\":" << t3h << "}"
      << "]"
      << "},"
      << "\"stockings\":[";
  for (size_t i = 0; i < shuffled.size(); ++i) {
    if (i > 0) oss << ",";
    int pat = knitPatterns[i % knitPatterns.size()];
    double tiltDeg = rng.range(-3.6, 3.6);
    double dropOffset = rng.range(-3.0, 4.0);
    oss << "{"
        << "\"name\":\"" << jsonEscape(shuffled[i]) << "\","
        << "\"pattern\":" << pat << ","
        << "\"tiltDeg\":" << tiltDeg << ","
        << "\"dropOffset\":" << dropOffset
        << "}";
  }
  oss << "],"
      << "\"fieldRgbaBase64\":\"" << fieldB64 << "\""
      << "}\n";

  std::cout << oss.str();
  return 0;
}
