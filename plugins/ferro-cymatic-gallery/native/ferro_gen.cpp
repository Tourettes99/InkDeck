// ============================================================================
// InkDeck 1.0 - Native C++17 Ferro-Cymatic Kintsugi Multi-Physics Solver
// Experimental art generator fusing THREE physical regimes into one field:
//   1) Non-Newtonian Acrylic Pour Advection (multi-pass RK2 divergence-free
//      curl flow + differential viscosity fingering + diagonal canvas tilt)
//   2) Acoustic Chladni Cymatic Resonance (standing-wave eigenmodes trapping
//      flowing pigment along vibrating brass-plate harmonic nodal lines)
//   3) Magnetic Ferrofluid Dipoles & Voronoi Tectonic Kintsugi Fractures
//      (dipolar radial pull spines + razor-thin stress-fracture veins filled
//       with luminous liquid metal)
//   + Dedicated Structure-Tensor Tangent-Aligned Anti-Noise Smoothing Pass
//
// Resolution: 400 x 240 x 4 RGBA physics tensor (96,000 simulated fluid cells)
//   R = Advected acrylic pour strata [0..1]
//   G = Cymatic acoustic standing-wave resonance & nodal ridges [0..1]
//   B = Luminous Kintsugi fracture veins + ferro-dipole ridge mask [0..1]
//   A = Sculpted wet-lacquer 3D heightfield [0..1]
//
// CLI Usage:
//   ferro_gen.exe <seedHex> <outRgbaPath> [familyOverride]
// ============================================================================

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <string>
#include <vector>

static constexpr int W = 400;
static constexpr int H = 240;
static constexpr float PI = 3.14159265358979323846f;
static constexpr float TAU = 6.28318530717958647692f;

struct Rng {
    uint64_t s[4];

    static uint64_t splitmix(uint64_t& x) {
        uint64_t z = (x += 0x9e3779b97f4a7c15ULL);
        z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
        z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
        return z ^ (z >> 31);
    }

    explicit Rng(uint64_t seed) {
        uint64_t x = seed ^ 0x91D3C4E87A2B6051ULL;
        for (int i = 0; i < 4; ++i) s[i] = splitmix(x);
    }

    static inline uint64_t rotl(uint64_t x, int k) {
        return (x << k) | (x >> (64 - k));
    }

    uint64_t nextU64() {
        const uint64_t result = rotl(s[1] * 5, 7) * 9;
        const uint64_t t = s[1] << 17;
        s[2] ^= s[0];
        s[3] ^= s[1];
        s[1] ^= s[2];
        s[0] ^= s[3];
        s[2] ^= t;
        s[3] = rotl(s[3], 45);
        return result;
    }

    float next01() {
        return static_cast<float>((nextU64() >> 40) & 0xFFFFFFULL) / 16777216.0f;
    }

    float range(float a, float b) {
        return a + (b - a) * next01();
    }

    int rangeInt(int lo, int hiInclusive) {
        if (hiInclusive <= lo) return lo;
        return lo + static_cast<int>(nextU64() % static_cast<uint64_t>(hiInclusive - lo + 1));
    }
};

static inline float clampf(float v, float lo, float hi) {
    return std::max(lo, std::min(hi, v));
}

static inline float lerpf(float a, float b, float t) {
    return a + (b - a) * t;
}

static inline float smoothstep(float e0, float e1, float x) {
    float t = clampf((x - e0) / (e1 - e0), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

struct Noise2D {
    std::array<uint8_t, 512> perm;

    explicit Noise2D(Rng& rng) {
        std::array<uint8_t, 256> p;
        for (int i = 0; i < 256; ++i) p[i] = static_cast<uint8_t>(i);
        for (int i = 255; i > 0; --i) {
            int j = rng.rangeInt(0, i);
            std::swap(p[i], p[j]);
        }
        for (int i = 0; i < 512; ++i) perm[i] = p[i & 255];
    }

    static inline float fade(float t) {
        return t * t * t * (t * (t * 6.0f - 15.0f) + 10.0f);
    }

    static inline float grad(uint8_t hash, float x, float y) {
        static constexpr float gx[16] = {
            1.0f, 0.92388f, 0.70711f, 0.38268f,
            0.0f, -0.38268f, -0.70711f, -0.92388f,
            -1.0f, -0.92388f, -0.70711f, -0.38268f,
            0.0f, 0.38268f, 0.70711f, 0.92388f
        };
        static constexpr float gy[16] = {
            0.0f, 0.38268f, 0.70711f, 0.92388f,
            1.0f, 0.92388f, 0.70711f, 0.38268f,
            0.0f, -0.38268f, -0.70711f, -0.92388f,
            -1.0f, -0.92388f, -0.70711f, -0.38268f
        };
        int idx = hash & 15;
        return gx[idx] * x + gy[idx] * y;
    }

    float eval(float x, float y) const {
        int xi = static_cast<int>(std::floor(x));
        int yi = static_cast<int>(std::floor(y));
        float xf = x - static_cast<float>(xi);
        float yf = y - static_cast<float>(yi);
        int X = xi & 255;
        int Y = yi & 255;

        float u = fade(xf);
        float v = fade(yf);

        uint8_t aa = perm[perm[X] + Y];
        uint8_t ab = perm[perm[X] + Y + 1];
        uint8_t ba = perm[perm[X + 1] + Y];
        uint8_t bb = perm[perm[X + 1] + Y + 1];

        float x1 = lerpf(grad(aa, xf, yf), grad(ba, xf - 1.0f, yf), u);
        float x2 = lerpf(grad(ab, xf, yf - 1.0f), grad(bb, xf - 1.0f, yf - 1.0f), u);
        return lerpf(x1, x2, v);
    }

    float fbm(float x, float y, int octaves, float lacunarity = 2.0f, float gain = 0.48f) const {
        float sum = 0.0f;
        float amp = 0.55f;
        float freq = 1.0f;
        float norm = 0.0f;
        for (int i = 0; i < octaves; ++i) {
            sum += amp * eval(x * freq, y * freq);
            norm += amp;
            freq *= lacunarity;
            amp *= gain;
        }
        return sum / std::max(0.001f, norm);
    }
};

struct Dipole {
    float x, y;
    float charge;   // +1 attractor, -1 repulsor
    float radius;
    float swirl;
};

struct FractureSeed {
    float x, y;
    float weight;
};

static inline float sampleBilinear(const std::vector<float>& grid, float x, float y) {
    float cx = clampf(x, 0.0f, static_cast<float>(W - 1));
    float cy = clampf(y, 0.0f, static_cast<float>(H - 1));
    int x0 = static_cast<int>(std::floor(cx));
    int y0 = static_cast<int>(std::floor(cy));
    int x1 = std::min(W - 1, x0 + 1);
    int y1 = std::min(H - 1, y0 + 1);
    float fx = cx - static_cast<float>(x0);
    float fy = cy - static_cast<float>(y0);

    float v00 = grid[y0 * W + x0];
    float v10 = grid[y0 * W + x1];
    float v01 = grid[y1 * W + x0];
    float v11 = grid[y1 * W + x1];
    return lerpf(lerpf(v00, v10, fx), lerpf(v01, v11, fx), fy);
}

int main(int argc, char** argv) {
    std::string seedHex = (argc > 1 && argv[1][0]) ? argv[1] : "c7f19a38b04d2e11";
    std::string outPath = (argc > 2 && argv[2][0]) ? argv[2] : "ferro_out.rgba";
    std::string familyArg = (argc > 3 && argv[3][0]) ? argv[3] : "random";

    uint64_t seed64 = 0x9e3779b97f4a7c15ULL;
    for (char ch : seedHex) {
        seed64 = (seed64 * 1315423911ULL) ^ static_cast<uint64_t>(static_cast<unsigned char>(ch) + 0x517cc1b7ULL);
        seed64 ^= (seed64 >> 27);
    }

    Rng rng(seed64);
    Noise2D nFlowA(rng);
    Noise2D nFlowB(rng);
    Noise2D nQuake(rng);
    Noise2D nResonance(rng);

    static const char* kFamilyIds[5] = {
        "chladni-monolith",
        "dipole-abyss",
        "tectonic-kintsugi",
        "cymatic-helix",
        "liquid-brutalism"
    };
    static const char* kFamilyNames[5] = {
        "Chladni Monolith",
        "Dipole Abyss",
        "Tectonic Kintsugi",
        "Cymatic Helix",
        "Liquid Brutalism"
    };
    static const char* kTitlesPrefix[5][4] = {
        { "Resonant Strata",    "Harmonic Vessel",   "Brass Echo",         "Nodal Sanctuary" },
        { "Magnetic Meridian",  "Ferro Aperture",    "Orbital Obsidian",   "Lensing Study"   },
        { "Porcelain Fault",    "Silver Seismograph","Fractured Marble",   "Kintsugi Atlas"  },
        { "Acoustic Spiral",    "Vortex Cantata",    "Liquid Harmonics",   "Phi Resonance"   },
        { "Monolith Pour",      "Diagonal Cleave",   "Obsidian Relief",    "Shear Architecture" }
    };
    static const char* kRomans[12] = { "I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII" };

    int family = rng.rangeInt(0, 4);
    for (int i = 0; i < 5; ++i) {
        if (familyArg == kFamilyIds[i]) {
            family = i;
            break;
        }
    }

    // Harmonic Chladni eigenmodes (n != m for rich standing-wave interference!)
    int modeN = rng.rangeInt(2, 5);
    int modeM = rng.rangeInt(3, 7);
    if (modeM == modeN) modeM += 2;
    float modeMix = rng.range(0.45f, 1.0f);
    float modeRot = rng.range(-0.55f, 0.55f);

    // Magnetic Ferrofluid Dipoles (carefully spaced across the golden-ratio composition)
    const int numDipoles = (family == 1) ? rng.rangeInt(3, 4) : rng.rangeInt(2, 3);
    std::vector<Dipole> dipoles;
    for (int i = 0; i < numDipoles; ++i) {
        float px = rng.range(0.16f, 0.84f);
        float py = rng.range(0.18f, 0.82f);
        // Keep poles aesthetically separated
        bool ok = true;
        for (const auto& prev : dipoles) {
            float dx = px - prev.x;
            float dy = py - prev.y;
            if (dx * dx + dy * dy < 0.045f) { ok = false; break; }
        }
        if (!ok && i > 0) {
            px = clampf(1.0f - dipoles[0].x + rng.range(-0.14f, 0.14f), 0.14f, 0.86f);
            py = clampf(1.0f - dipoles[0].y + rng.range(-0.14f, 0.14f), 0.18f, 0.82f);
        }
        dipoles.push_back({
            px,
            py,
            (i % 2 == 0) ? 1.0f : -1.0f,
            rng.range(0.16f, 0.34f),
            rng.range(0.55f, 1.45f) * (rng.next01() < 0.5f ? 1.0f : -1.0f)
        });
    }

    // Primary focal vortex (slightly off-center using Rule-of-Thirds / Golden Section!)
    const float focalX = rng.next01() < 0.5f ? rng.range(0.32f, 0.44f) : rng.range(0.56f, 0.68f);
    const float focalY = rng.range(0.36f, 0.64f);

    // Tectonic Voronoi fracture plates (for luminous Kintsugi crack veins!)
    const int numPlates = (family == 2) ? rng.rangeInt(11, 15) : rng.rangeInt(6, 10);
    std::vector<FractureSeed> plates;
    for (int i = 0; i < numPlates; ++i) {
        plates.push_back({
            rng.range(0.05f, 0.95f),
            rng.range(0.06f, 0.94f),
            rng.range(0.85f, 1.18f)
        });
    }

    const float aspect = static_cast<float>(W) / static_cast<float>(H);
    const float tiltAngle = rng.range(0.0f, TAU);
    const float cosTilt = std::cos(tiltAngle);
    const float sinTilt = std::sin(tiltAngle);
    const float flowScale = rng.range(0.85f, 1.45f);
    const float flowAmp = (family == 4) ? rng.range(0.11f, 0.19f) : rng.range(0.16f, 0.28f);
    const float offX1 = rng.range(-50.0f, 50.0f);
    const float offY1 = rng.range(-50.0f, 50.0f);
    const float offX2 = rng.range(-50.0f, 50.0f);
    const float offY2 = rng.range(-50.0f, 50.0f);
    const float bandDensity = rng.range(2.1f, 3.6f);
    const float shearAngle = rng.range(-0.95f, 0.95f);
    const float cosSh = std::cos(shearAngle);
    const float sinSh = std::sin(shearAngle);
    const float cosMR = std::cos(modeRot);
    const float sinMR = std::sin(modeRot);

    // Velocity field: combines divergence-free curl flow + magnetic dipole orbital swirl
    auto evalVelocity = [&](float u, float v, float scale, float& vx, float& vy) {
        const float eps = 0.005f;
        float sx = u * scale * aspect + offX1;
        float sy = v * scale + offY1;
        float pPy = nFlowA.fbm(sx, sy + eps * scale, 2, 1.85f, 0.42f) + 0.30f * nFlowB.eval(u * scale * 1.45f * aspect + offX2, (v + eps) * scale * 1.45f + offY2);
        float pMy = nFlowA.fbm(sx, sy - eps * scale, 2, 1.85f, 0.42f) + 0.30f * nFlowB.eval(u * scale * 1.45f * aspect + offX2, (v - eps) * scale * 1.45f + offY2);
        float pPx = nFlowA.fbm(sx + eps * scale, sy, 2, 1.85f, 0.42f) + 0.30f * nFlowB.eval((u + eps) * scale * 1.45f * aspect + offX2, v * scale * 1.45f + offY2);
        float pMx = nFlowA.fbm(sx - eps * scale, sy, 2, 1.85f, 0.42f) + 0.30f * nFlowB.eval((u - eps) * scale * 1.45f * aspect + offX2, v * scale * 1.45f + offY2);

        vx = (pPy - pMy) / (2.0f * eps * scale * aspect);
        vy = -(pPx - pMx) / (2.0f * eps * scale);

        // Couple magnetic dipole vortex lensing into the flowing acrylic paint
        for (const auto& dp : dipoles) {
            float dx = (u - dp.x) * aspect;
            float dy = (v - dp.y);
            float r2 = dx * dx + dy * dy + 0.003f;
            float fall = std::exp(-r2 / (dp.radius * dp.radius));
            float swirlAmp = dp.swirl * (family == 1 ? 1.25f : 0.72f);
            float radialPull = (family == 1 ? 0.24f : 0.11f) * dp.charge;
            vx += (-dy * swirlAmp + dx * radialPull) * fall;
            vy += ( dx * swirlAmp + dy * radialPull) * fall;
        }
    };

    const int N = W * H;
    std::vector<float> strata(N, 0.0f);     // R: acrylic pour strata
    std::vector<float> cymatic(N, 0.0f);    // G: Chladni acoustic standing waves
    std::vector<float> veins(N, 0.0f);      // B: Kintsugi fractures + magnetic spines
    std::vector<float> height(N, 0.5f);     // A: sculpted 3D wet-lacquer relief

    float minStr = 1e9f, maxStr = -1e9f;
    float minCym = 1e9f, maxCym = -1e9f;
    int fractureHits = 0;

    for (int y = 0; y < H; ++y) {
        float v0 = static_cast<float>(y) / static_cast<float>(H - 1);
        for (int x = 0; x < W; ++x) {
            float u0 = static_cast<float>(x) / static_cast<float>(W - 1);
            int idx = y * W + x;

            // --- 1. Non-Newtonian Acrylic Pour Advection (3-pass RK2 + Tilt) ---
            float u = u0 - cosTilt * 0.045f * (u0 - 0.5f);
            float v = v0 - sinTilt * 0.045f * (v0 - 0.5f);

            const float stepScales[3] = { flowScale * 0.65f, flowScale * 1.15f, flowScale * 1.72f };
            const float stepAmps[3]   = { flowAmp * 0.58f,   flowAmp * 0.36f,   flowAmp * 0.18f   };

            float accumShear = 0.0f;
            for (int step = 0; step < 3; ++step) {
                float vx1, vy1;
                evalVelocity(u, v, stepScales[step], vx1, vy1);
                float dt = stepAmps[step];
                float vx2, vy2;
                evalVelocity(u - 0.5f * dt * vx1, v - 0.5f * dt * vy1, stepScales[step], vx2, vy2);
                u -= dt * vx2;
                v -= dt * vy2;
                accumShear += std::sqrt(vx2 * vx2 + vy2 * vy2) * dt;
            }

            // --- 2. Tectonic Kintsugi Voronoi Fracture Field (warped by fluid shear!) ---
            float qu = u0 + 0.065f * nQuake.fbm(u0 * 3.1f * aspect + offX2, v0 * 3.1f + offY2, 3) + 0.025f * (u - u0);
            float qv = v0 + 0.065f * nQuake.fbm(u0 * 3.1f * aspect + offY1, v0 * 3.1f + offX1, 3) + 0.025f * (v - v0);

            float d1 = 1e9f, d2 = 1e9f;
            int closestPlate = 0;
            for (int k = 0; k < numPlates; ++k) {
                float dx = (qu - plates[k].x) * aspect;
                float dy = (qv - plates[k].y);
                float d = std::sqrt(dx * dx + dy * dy) * plates[k].weight;
                if (d < d1) {
                    d2 = d1;
                    d1 = d;
                    closestPlate = k;
                } else if (d < d2) {
                    d2 = d;
                }
            }
            float edgeDist = d2 - d1;
            // Subtle tectonic slab jump so acrylic ribbons *break and slip* slightly across Kintsugi cracks!
            float slabShift = (static_cast<float>(closestPlate % 5) - 2.0f) * (family == 2 ? 0.055f : 0.022f);
            float su = u + slabShift * cosSh;
            float sv = v + slabShift * sinSh;

            // --- 3. Acoustic Chladni Standing-Wave Eigenmode Field ---
            float cu = ((su - 0.5f) * cosMR - (sv - 0.5f) * sinMR) + 0.5f;
            float cv = ((su - 0.5f) * sinMR + (sv - 0.5f) * cosMR) + 0.5f;
            float chladni =
                std::cos(static_cast<float>(modeN) * PI * cu) * std::cos(static_cast<float>(modeM) * PI * cv) -
                modeMix * std::cos(static_cast<float>(modeM) * PI * cu) * std::cos(static_cast<float>(modeN) * PI * cv);
            float nodalLine = std::exp(-std::abs(chladni) * 5.8f); // peaks sharply on vibrating nodal curves!

            // Distance & angle to golden focal vortex
            float fx = (su - focalX) * aspect;
            float fy = (sv - focalY);
            float fr = std::sqrt(fx * fx + fy * fy + 1e-5f);
            float fang = std::atan2(fy, fx);

            // Magnetic Dipole field strength & ferrofluid radial spike modulation
            float dipolePotential = 0.0f;
            float ferroSpines = 0.0f;
            for (const auto& dp : dipoles) {
                float dx = (su - dp.x) * aspect;
                float dy = (sv - dp.y);
                float r = std::sqrt(dx * dx + dy * dy + 1e-5f);
                float a = std::atan2(dy, dx);
                float env = std::exp(-(r * r) / (dp.radius * dp.radius * 0.92f));
                dipolePotential += dp.charge * env * 1.15f;
                // Sculpted radial ferrofluid spikes curving along local phase
                float spikes = 0.5f + 0.5f * std::cos(a * (7.0f + std::round(dp.swirl * 3.0f)) + r * 14.0f + chladni * 1.8f);
                ferroSpines += std::pow(spikes, 3.0f) * env * smoothstep(0.015f, 0.14f, r);
            }
            ferroSpines = clampf(ferroSpines, 0.0f, 1.0f);

            // --- 4. Compose the Experimental Family's Primary Strata Potential ---
            float rawStrata = 0.0f;
            switch (family) {
                case 0: // Chladni Monolith: harmonic standing-wave cathedrals sculpting liquid paint
                    rawStrata = chladni * 1.65f + fr * bandDensity * 0.85f + 0.35f * dipolePotential + 0.25f * nResonance.eval(su * 2.4f, sv * 2.4f);
                    break;
                case 1: // Dipole Abyss: sweeping magnetic lensing arcs & ferro-spined horizons
                    rawStrata = fr * bandDensity * 0.95f + dipolePotential * 1.55f + 0.55f * chladni + 0.42f * std::sin(fang * 2.0f + fr * 5.0f);
                    break;
                case 2: // Tectonic Kintsugi: fractured porcelain & obsidian marble slabs
                    rawStrata = ((su - 0.5f) * cosSh + (sv - 0.5f) * sinSh) * bandDensity * 1.45f + 0.72f * chladni + 0.40f * nResonance.fbm(su * 2.1f, sv * 2.1f, 2);
                    break;
                case 3: // Cymatic Helix: off-center spiral acoustic interference vortex
                    rawStrata = fr * bandDensity * 1.15f + (fang / TAU) * 2.0f + 0.65f * chladni + 0.35f * dipolePotential;
                    break;
                default: // 4: Liquid Brutalism: bold diagonal architectural shear + concentric sound waves
                    float diag = (su - 0.5f) * cosSh + (sv - 0.5f) * sinSh;
                    float rip = std::sin(fr * 14.0f + chladni * 1.4f) * std::exp(-fr * 0.85f);
                    rawStrata = diag * bandDensity * 1.65f + 0.42f * rip + 0.52f * dipolePotential;
                    break;
            }

            // Organic non-linear ribbon folding (broad sculptural pools + thin chrome veins!)
            float folded = rawStrata + 0.28f * std::sin(rawStrata * 1.55f + 0.4f);

            // Razor-thin luminous Kintsugi crack mask (bright vein centered strictly on Voronoi fault!)
            float crackWidth = (family == 2) ? 0.0155f : 0.0105f;
            float kintsugiCrack = std::exp(-std::pow(edgeDist / crackWidth, 2.0f));
            if (kintsugiCrack > 0.6f) fractureHits++;

            // Combine luminous fracture veins + acoustic nodal shimmer + ferro-spike highlights
            float combinedVeins = clampf(
                kintsugiCrack * (family == 2 ? 1.0f : 0.88f) +
                nodalLine * (family == 0 ? 0.58f : 0.28f) +
                ferroSpines * (family == 1 ? 0.55f : 0.22f),
                0.0f,
                1.0f
            );

            // Wet-lacquer 3D heightfield combining thick acrylic ridges, nodal crests & carved fault valleys
            float h = 0.50f
                    + 0.26f * std::sin(folded * 2.0f)
                    + 0.16f * chladni
                    + 0.18f * ferroSpines
                    - 0.22f * kintsugiCrack
                    + 0.06f * clampf(accumShear, 0.0f, 1.5f);

            strata[idx] = folded;
            cymatic[idx] = 0.5f + 0.5f * chladni;
            veins[idx] = combinedVeins;
            height[idx] = clampf(h, 0.02f, 0.98f);

            if (folded < minStr) minStr = folded;
            if (folded > maxStr) maxStr = folded;
            if (cymatic[idx] < minCym) minCym = cymatic[idx];
            if (cymatic[idx] > maxCym) maxCym = cymatic[idx];
        }
    }

    // Normalize strata & cymatic cleanly into [0.02 .. 0.98]
    const float invStr = 1.0f / std::max(0.001f, maxStr - minStr);
    const float invCym = 1.0f / std::max(0.001f, maxCym - minCym);
    for (int i = 0; i < N; ++i) {
        strata[i] = 0.02f + 0.96f * (strata[i] - minStr) * invStr;
        cymatic[i] = 0.02f + 0.96f * (cymatic[i] - minCym) * invCym;
    }

    // --- 5. Dedicated Structure-Tensor Tangent-Aligned Anti-Noise Smoothing Pass ---
    // Melts any micro-speckles strictly along fluid ribbon tangents while keeping
    // strata edges AND razor-thin Kintsugi fracture veins completely crisp!
    std::vector<float> tmpS(N), tmpH(N);
    for (int pass = 0; pass < 2; ++pass) {
        tmpS = strata;
        tmpH = height;
        for (int y = 1; y < H - 1; ++y) {
            for (int x = 1; x < W - 1; ++x) {
                int idx = y * W + x;
                float gx = (strata[idx + 1] - strata[idx - 1]);
                float gy = (strata[idx + W] - strata[idx - W]);
                float mag = std::sqrt(gx * gx + gy * gy) + 1e-6f;
                float tx = -gy / mag;
                float ty =  gx / mag;
                float sF = sampleBilinear(strata, static_cast<float>(x) + tx * 1.15f, static_cast<float>(y) + ty * 1.15f);
                float sB = sampleBilinear(strata, static_cast<float>(x) - tx * 1.15f, static_cast<float>(y) - ty * 1.15f);
                tmpS[idx] = 0.48f * strata[idx] + 0.26f * (sF + sB);

                // Wet-resin self-leveling on heightfield
                tmpH[idx] = (
                    height[idx] * 4.0f +
                    height[idx - 1] * 2.0f + height[idx + 1] * 2.0f +
                    height[idx - W] * 2.0f + height[idx + W] * 2.0f +
                    height[idx - W - 1] + height[idx - W + 1] +
                    height[idx + W - 1] + height[idx + W + 1]
                ) / 16.0f;
            }
        }
        strata.swap(tmpS);
        height.swap(tmpH);
    }

    // Write packed 400 x 240 x 4 RGBA physics tensor
    std::vector<uint8_t> rgba(N * 4);
    for (int i = 0; i < N; ++i) {
        rgba[i * 4 + 0] = static_cast<uint8_t>(std::round(clampf(strata[i], 0.0f, 1.0f) * 255.0f));
        rgba[i * 4 + 1] = static_cast<uint8_t>(std::round(clampf(cymatic[i], 0.0f, 1.0f) * 255.0f));
        rgba[i * 4 + 2] = static_cast<uint8_t>(std::round(clampf(veins[i], 0.0f, 1.0f) * 255.0f));
        rgba[i * 4 + 3] = static_cast<uint8_t>(std::round(clampf(height[i], 0.0f, 1.0f) * 255.0f));
    }

    std::ofstream ofs(outPath, std::ios::binary | std::ios::trunc);
    if (!ofs) {
        std::cerr << "Failed to write RGBA tensor: " << outPath << "\n";
        return 1;
    }
    ofs.write(reinterpret_cast<const char*>(rgba.data()), static_cast<std::streamsize>(rgba.size()));
    ofs.close();

    // Pick poetic exhibition title & metadata
    const char* titleBase = kTitlesPrefix[family][rng.rangeInt(0, 3)];
    const char* roman = kRomans[rng.rangeInt(0, 11)];
    const float lightAzimuth = rng.range(0.45f, 2.65f);
    const float bandsCount = (family == 4) ? rng.range(2.4f, 3.8f) : rng.range(2.2f, 3.6f);
    const float phaseOffset = rng.range(0.0f, 1.0f);
    const float polarityInvert = (rng.next01() < 0.35f) ? 1.0f : 0.0f; // Occasional dramatic darkroom obsidian edition!

    std::cout << "{"
        << "\"width\":" << W
        << ",\"height\":" << H
        << ",\"seed\":\"" << seedHex << "\""
        << ",\"familyId\":\"" << kFamilyIds[family] << "\""
        << ",\"familyName\":\"" << kFamilyNames[family] << "\""
        << ",\"title\":\"" << titleBase << " " << roman << "\""
        << ",\"modeN\":" << modeN
        << ",\"modeM\":" << modeM
        << ",\"plates\":" << numPlates
        << ",\"fracturePixels\":" << fractureHits
        << ",\"focalX\":" << std::round(focalX * 1000.0f) / 1000.0f
        << ",\"focalY\":" << std::round(focalY * 1000.0f) / 1000.0f
        << ",\"lightAzimuth\":" << std::round(lightAzimuth * 100.0f) / 100.0f
        << ",\"bandsCount\":" << std::round(bandsCount * 100.0f) / 100.0f
        << ",\"phaseOffset\":" << std::round(phaseOffset * 1000.0f) / 1000.0f
        << ",\"polarityInvert\":" << polarityInvert
        << ",\"dipoles\":[";
    for (size_t i = 0; i < dipoles.size(); ++i) {
        if (i > 0) std::cout << ",";
        std::cout << "{\"x\":" << std::round(dipoles[i].x * 1000.0f) / 1000.0f
                  << ",\"y\":" << std::round(dipoles[i].y * 1000.0f) / 1000.0f
                  << ",\"r\":" << std::round(dipoles[i].radius * 1000.0f) / 1000.0f
                  << ",\"q\":" << dipoles[i].charge << "}";
    }
    std::cout << "]}\n";
    return 0;
}
