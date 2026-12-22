// ============================================================================
// InkDeck 1.0 - Native C++17 Textured Thick-Stripe 2D Vector Art Generator
// Museum-grade Op-Art / Risograph / Japanese Textile & Bauhaus stripe art:
//   - Bold, thick sculptural stripes (6-10 commanding bands filling 800x480)
//   - 12 procedural crisp 2D vector SVG textures randomly assigned per stripe
//     (herringbone, halftone Ben-Day dots, woodgrain ripples, Seigaiha arches,
//      diagonal etching, diamond lattice, architectural pin-lines, terrazzo,
//      running-bond brick, rhythmic fluting, solid obsidian & paper white)
//   - Guaranteed contrast rhythm + razor-sharp seam lines + zero pixelation
//
// CLI Usage:
//   stripe_gen.exe <seedHex> <outSvgPath> [familyOverride]
// ============================================================================

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

static constexpr int W = 800;
static constexpr int H = 480;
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
        uint64_t x = seed ^ 0xD1B54A32D192ED03ULL;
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

static inline std::string f1(float v) {
    char b[32];
    std::snprintf(b, sizeof(b), "%.1f", v);
    return std::string(b);
}

static inline std::string f2(float v) {
    char b[32];
    std::snprintf(b, sizeof(b), "%.2f", v);
    return std::string(b);
}

// ============================================================================
// 12 Crisp 2D Vector Texture Pattern Builder (each stripe gets a unique one!)
// ============================================================================
struct TextureSpec {
    std::string id;
    std::string fillRef;   // either "url(#pat_k)" or solid hex
    int toneClass;         // 0 = dark anchor, 1 = mid textured, 2 = light airy
    int kind;
};

static TextureSpec emitRandomTexturePattern(std::ostringstream& defs, Rng& rng, int idx, int desiredTone) {
    // 4-tone gallery inks calibrated for ultra-crisp 2-bit floyd-4gray e-paper!
    const char* inkDark = "#0d0d10";
    const char* inkMid  = "#525258";
    const char* inkLite = "#c2c2c8";
    const char* paper   = "#f7f7f4";

    // Pick base bg & fg honoring desiredTone for rhythmic stripe contrast!
    const char* bg = paper;
    const char* fg = inkDark;
    if (desiredTone == 0) {
        // Dark anchor stripe (dark bg with crisp white/silver texture, or solid obsidian)
        bg = (rng.next01() < 0.72f) ? inkDark : "#222228";
        fg = (rng.next01() < 0.78f) ? paper : inkLite;
    } else if (desiredTone == 2) {
        // Light airy stripe (paper bg with delicate ink texture, or solid paper)
        bg = paper;
        fg = (rng.next01() < 0.72f) ? inkDark : inkMid;
    } else {
        // Rich mid-tone graphic stripe
        if (rng.next01() < 0.5f) {
            bg = (rng.next01() < 0.55f) ? inkLite : paper;
            fg = inkDark;
        } else {
            bg = inkMid;
            fg = (rng.next01() < 0.65f) ? paper : inkDark;
        }
    }

    // Choose texture kind (weighted so every artwork shows rich variety, occasional clean solid rest stripe!)
    int kind = (rng.next01() < 0.16f) ? 0 : rng.rangeInt(1, 11);
    static int gPatCounter = 0;
    (void)idx;
    std::string id = "t" + std::to_string(++gPatCounter);

    if (kind == 0) {
        // Pure velvety solid anchor band (balances textured neighbors beautifully!)
        return { id, std::string(bg), desiredTone, 0 };
    }

    float rot = 0.0f;
    std::ostringstream p;

    switch (kind) {
        case 1: { // Crisp Diagonal Etching / Parallel Slashes
            float sp = rng.range(7.0f, 13.0f);
            float sw = rng.range(1.6f, 3.6f);
            rot = rng.next01() < 0.5f ? rng.range(28.0f, 52.0f) : rng.range(-52.0f, -28.0f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(sp) << "\" height=\"" << f1(sp)
              << "\" patternUnits=\"userSpaceOnUse\" patternTransform=\"rotate(" << f1(rot) << ")\">";
            p << "<rect width=\"" << f1(sp) << "\" height=\"" << f1(sp) << "\" fill=\"" << bg << "\"/>";
            p << "<line x1=\"0\" y1=\"0\" x2=\"0\" y2=\"" << f1(sp) << "\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            if (rng.next01() < 0.32f) {
                // Occasional double-etched pinstripe!
                p << "<line x1=\"" << f1(sp * 0.45f) << "\" y1=\"0\" x2=\"" << f1(sp * 0.45f) << "\" y2=\"" << f1(sp)
                  << "\" stroke=\"" << fg << "\" stroke-width=\"" << f2(sw * 0.42f) << "\"/>";
            }
            p << "</pattern>";
            break;
        }
        case 2: { // Risograph Ben-Day Staggered Halftone Dots
            float sp = rng.range(11.0f, 20.0f);
            float r = sp * rng.range(0.20f, 0.33f);
            rot = rng.range(-25.0f, 25.0f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(sp) << "\" height=\"" << f1(sp)
              << "\" patternUnits=\"userSpaceOnUse\" patternTransform=\"rotate(" << f1(rot) << ")\">";
            p << "<rect width=\"" << f1(sp) << "\" height=\"" << f1(sp) << "\" fill=\"" << bg << "\"/>";
            p << "<circle cx=\"" << f1(sp * 0.25f) << "\" cy=\"" << f1(sp * 0.25f) << "\" r=\"" << f2(r) << "\" fill=\"" << fg << "\"/>";
            p << "<circle cx=\"" << f1(sp * 0.75f) << "\" cy=\"" << f1(sp * 0.75f) << "\" r=\"" << f2(r) << "\" fill=\"" << fg << "\"/>";
            p << "</pattern>";
            break;
        }
        case 3: { // Tailored Mid-Century Herringbone / Chevron Weave
            float w = rng.range(18.0f, 30.0f);
            float h = rng.range(10.0f, 16.0f);
            float sw = rng.range(1.6f, 3.0f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(w) << "\" height=\"" << f1(h)
              << "\" patternUnits=\"userSpaceOnUse\">";
            p << "<rect width=\"" << f1(w) << "\" height=\"" << f1(h) << "\" fill=\"" << bg << "\"/>";
            p << "<path d=\"M0," << f1(h * 0.7f) << " L" << f1(w * 0.5f) << "," << f1(h * 0.18f)
              << " L" << f1(w) << "," << f1(h * 0.7f) << "\" fill=\"none\" stroke=\"" << fg
              << "\" stroke-width=\"" << f1(sw) << "\" stroke-linejoin=\"miter\"/>";
            p << "</pattern>";
            break;
        }
        case 4: { // Diagonal Diamond Crosshatch / Lattice
            float sp = rng.range(14.0f, 24.0f);
            float sw = rng.range(1.3f, 2.5f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(sp) << "\" height=\"" << f1(sp)
              << "\" patternUnits=\"userSpaceOnUse\">";
            p << "<rect width=\"" << f1(sp) << "\" height=\"" << f1(sp) << "\" fill=\"" << bg << "\"/>";
            p << "<path d=\"M0,0 L" << f1(sp) << "," << f1(sp) << " M" << f1(sp) << ",0 L0," << f1(sp)
              << "\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            if (rng.next01() < 0.45f) {
                p << "<circle cx=\"" << f1(sp * 0.5f) << "\" cy=\"" << f1(sp * 0.5f) << "\" r=\"" << f2(sw * 0.95f) << "\" fill=\"" << fg << "\"/>";
            }
            p << "</pattern>";
            break;
        }
        case 5: { // Topographic Sine Ripple / Woodgrain Lines
            float w = rng.range(28.0f, 46.0f);
            float h = rng.range(11.0f, 18.0f);
            float sw = rng.range(1.5f, 2.8f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(w) << "\" height=\"" << f1(h)
              << "\" patternUnits=\"userSpaceOnUse\">";
            p << "<rect width=\"" << f1(w) << "\" height=\"" << f1(h) << "\" fill=\"" << bg << "\"/>";
            p << "<path d=\"M0," << f1(h * 0.5f)
              << " C" << f1(w * 0.25f) << "," << f1(h * 0.05f)
              << " " << f1(w * 0.25f) << "," << f1(h * 0.05f)
              << " " << f1(w * 0.5f) << "," << f1(h * 0.5f)
              << " S" << f1(w * 0.75f) << "," << f1(h * 0.95f)
              << " " << f1(w) << "," << f1(h * 0.5f)
              << "\" fill=\"none\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            p << "</pattern>";
            break;
        }
        case 6: { // Japanese Seigaiha Concentric Scalloped Arches
            float s = rng.range(24.0f, 36.0f);
            float r1 = s * 0.5f, r2 = s * 0.34f, r3 = s * 0.18f;
            float sw = rng.range(1.3f, 2.2f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(s) << "\" height=\"" << f1(s * 0.5f)
              << "\" patternUnits=\"userSpaceOnUse\">";
            p << "<rect width=\"" << f1(s) << "\" height=\"" << f1(s * 0.5f) << "\" fill=\"" << bg << "\"/>";
            for (float cx : { 0.0f, s * 0.5f, s }) {
                float cy = (cx == s * 0.5f) ? s * 0.5f : s * 0.5f;
                p << "<circle cx=\"" << f1(cx) << "\" cy=\"" << f1(cy) << "\" r=\"" << f1(r1) << "\" fill=\"" << bg << "\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
                p << "<circle cx=\"" << f1(cx) << "\" cy=\"" << f1(cy) << "\" r=\"" << f1(r2) << "\" fill=\"none\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
                p << "<circle cx=\"" << f1(cx) << "\" cy=\"" << f1(cy) << "\" r=\"" << f1(r3) << "\" fill=\"none\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            }
            p << "</pattern>";
            break;
        }
        case 7: { // Architectural Rhythmic Variable-Weight Vertical Fluting
            float w = rng.range(22.0f, 34.0f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(w) << "\" height=\"20\" patternUnits=\"userSpaceOnUse\" patternTransform=\"rotate("
              << f1(rng.range(-12.0f, 12.0f)) << ")\">";
            p << "<rect width=\"" << f1(w) << "\" height=\"20\" fill=\"" << bg << "\"/>";
            float x = 0.0f;
            for (int k = 0; k < 4; ++k) {
                float bw = w * ((k == 0) ? 0.24f : (k == 2 ? 0.14f : 0.07f));
                p << "<rect x=\"" << f1(x) << "\" y=\"0\" width=\"" << f1(bw) << "\" height=\"20\" fill=\"" << fg << "\"/>";
                x += bw + w * rng.range(0.08f, 0.16f);
                if (x >= w - 1.0f) break;
            }
            p << "</pattern>";
            break;
        }
        case 8: { // Bauhaus Staggered Running-Bond Blocks
            float w = rng.range(26.0f, 40.0f);
            float h = rng.range(16.0f, 24.0f);
            float sw = rng.range(1.4f, 2.2f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(w) << "\" height=\"" << f1(h)
              << "\" patternUnits=\"userSpaceOnUse\">";
            p << "<rect width=\"" << f1(w) << "\" height=\"" << f1(h) << "\" fill=\"" << bg << "\"/>";
            p << "<line x1=\"0\" y1=\"" << f1(h * 0.5f) << "\" x2=\"" << f1(w) << "\" y2=\"" << f1(h * 0.5f) << "\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            p << "<line x1=\"0\" y1=\"0\" x2=\"" << f1(w) << "\" y2=\"0\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            p << "<line x1=\"" << f1(w * 0.25f) << "\" y1=\"0\" x2=\"" << f1(w * 0.25f) << "\" y2=\"" << f1(h * 0.5f) << "\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            p << "<line x1=\"" << f1(w * 0.75f) << "\" y1=\"" << f1(h * 0.5f) << "\" x2=\"" << f1(w * 0.75f) << "\" y2=\"" << f1(h) << "\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            p << "</pattern>";
            break;
        }
        case 9: { // Terrazzo / Geometric Shard Chips
            float s = rng.range(42.0f, 60.0f);
            p << "<pattern id=\"" << id << "\" width=\"" << f1(s) << "\" height=\"" << f1(s)
              << "\" patternUnits=\"userSpaceOnUse\">";
            p << "<rect width=\"" << f1(s) << "\" height=\"" << f1(s) << "\" fill=\"" << bg << "\"/>";
            int chips = rng.rangeInt(7, 11);
            for (int c = 0; c < chips; ++c) {
                float cx = rng.range(4.0f, s - 4.0f);
                float cy = rng.range(4.0f, s - 4.0f);
                float r1 = rng.range(2.6f, 6.4f);
                float a0 = rng.range(0.0f, TAU);
                const char* cCol = (c % 3 == 0 && desiredTone != 0) ? inkMid : fg;
                p << "<polygon fill=\"" << cCol << "\" points=\"";
                for (int v = 0; v < 4; ++v) {
                    float ang = a0 + v * (TAU / 4.0f) + rng.range(-0.35f, 0.35f);
                    float rr = r1 * rng.range(0.65f, 1.35f);
                    p << (v ? " " : "") << f1(cx + std::cos(ang) * rr) << "," << f1(cy + std::sin(ang) * rr);
                }
                p << "\"/>";
            }
            p << "</pattern>";
            break;
        }
        case 10: { // Bold Geometric Check / Optical Micro-Checkerboard
            float s = rng.range(16.0f, 26.0f);
            float hs = s * 0.5f;
            rot = rng.next01() < 0.5f ? 45.0f : 0.0f;
            p << "<pattern id=\"" << id << "\" width=\"" << f1(s) << "\" height=\"" << f1(s)
              << "\" patternUnits=\"userSpaceOnUse\" patternTransform=\"rotate(" << f1(rot) << ")\">";
            p << "<rect width=\"" << f1(s) << "\" height=\"" << f1(s) << "\" fill=\"" << bg << "\"/>";
            p << "<rect x=\"0\" y=\"0\" width=\"" << f1(hs) << "\" height=\"" << f1(hs) << "\" fill=\"" << fg << "\"/>";
            p << "<rect x=\"" << f1(hs) << "\" y=\"" << f1(hs) << "\" width=\"" << f1(hs) << "\" height=\"" << f1(hs) << "\" fill=\"" << fg << "\"/>";
            p << "</pattern>";
            break;
        }
        default: { // 11: Crisp Plus-Grid / Swiss Architectural Crosses
            float s = rng.range(20.0f, 30.0f);
            float arm = s * 0.24f;
            float sw = rng.range(1.6f, 2.8f);
            float mid = s * 0.5f;
            p << "<pattern id=\"" << id << "\" width=\"" << f1(s) << "\" height=\"" << f1(s)
              << "\" patternUnits=\"userSpaceOnUse\">";
            p << "<rect width=\"" << f1(s) << "\" height=\"" << f1(s) << "\" fill=\"" << bg << "\"/>";
            p << "<path d=\"M" << f1(mid - arm) << "," << f1(mid) << " L" << f1(mid + arm) << "," << f1(mid)
              << " M" << f1(mid) << "," << f1(mid - arm) << " L" << f1(mid) << "," << f1(mid + arm)
              << "\" stroke=\"" << fg << "\" stroke-width=\"" << f1(sw) << "\"/>";
            p << "</pattern>";
            break;
        }
    }

    defs << p.str() << "\n";
    return { id, "url(#" + id + ")", desiredTone, kind };
}

// Build a balanced rhythmic palette of N distinct textured stripes (no duplicate neighbors!)
static std::vector<TextureSpec> buildStripeTextures(std::ostringstream& defs, Rng& rng, int count) {
    std::vector<TextureSpec> specs;
    // Rhythmic tonal pattern alternating Dark(0), Light(2), Mid(1) so stripes pop unmistakably!
    const int rhythm[6] = { 0, 2, 1, 2, 0, 1 };
    int startShift = rng.rangeInt(0, 5);
    int prevKind = -1;
    for (int i = 0; i < count; ++i) {
        int tone = rhythm[(i + startShift) % 6];
        TextureSpec sp = emitRandomTexturePattern(defs, rng, i, tone);
        // Retry once if identical pattern kind as previous neighbor
        if (sp.kind == prevKind && sp.kind != 0) {
            sp = emitRandomTexturePattern(defs, rng, i + 100, tone);
        }
        prevKind = sp.kind;
        specs.push_back(sp);
    }
    return specs;
}

// Helper: emit crisp edge-to-edge touching thick stripe band polygon
static void emitBandPath(std::ostringstream& svg, const std::vector<float>& xs, const std::vector<float>& yTop, const std::vector<float>& yBot, const std::string& fillRef, float seamW) {
    svg << "<path fill=\"" << fillRef << "\" stroke=\"#0a0a0c\" stroke-width=\"" << f1(seamW) << "\" stroke-linejoin=\"round\" d=\"M";
    for (size_t k = 0; k < xs.size(); ++k) {
        svg << (k ? "L" : "") << f1(xs[k]) << "," << f1(yTop[k]);
    }
    for (int k = static_cast<int>(xs.size()) - 1; k >= 0; --k) {
        svg << "L" << f1(xs[k]) << "," << f1(yBot[k]);
    }
    svg << "Z\"/>\n";
}

// ============================================================================
// FAMILY 0: Sculpted Wave Bands (bold thick S-curve textured ribbons)
// ============================================================================
static void genWaveBands(std::ostringstream& svg, std::ostringstream& defs, Rng& rng) {
    const int n = rng.rangeInt(6, 9);
    auto tex = buildStripeTextures(defs, rng, n + 2);
    const float freq = rng.range(0.85f, 1.55f) * TAU / static_cast<float>(W);
    const float amp = rng.range(24.0f, 52.0f);
    const float p0 = rng.range(0.0f, TAU);
    const float pStep = rng.range(0.18f, 0.42f);

    // Variable organic stripe heights summing across the entire 480px canvas + bleed!
    std::vector<float> weights(n);
    float sumW = 0.0f;
    for (int i = 0; i < n; ++i) {
        weights[i] = rng.range(0.68f, 1.48f);
        sumW += weights[i];
    }
    std::vector<float> yEdges(n + 1);
    yEdges[0] = -70.0f;
    for (int i = 0; i < n; ++i) {
        yEdges[i + 1] = yEdges[i] + (weights[i] / sumW) * static_cast<float>(H + 140);
    }

    const int steps = 80;
    std::vector<float> xs(steps + 1);
    for (int k = 0; k <= steps; ++k) {
        xs[k] = -30.0f + static_cast<float>(W + 60) * (static_cast<float>(k) / static_cast<float>(steps));
    }

    auto waveAt = [&](float x, int edgeIdx) {
        float w1 = std::sin(x * freq + p0 + edgeIdx * pStep) * amp;
        float w2 = std::cos(x * freq * 0.5f - p0 * 0.7f + edgeIdx * 0.25f) * amp * 0.28f;
        return yEdges[edgeIdx] + w1 + w2;
    };

    for (int i = 0; i < n; ++i) {
        std::vector<float> yTop(steps + 1), yBot(steps + 1);
        for (int k = 0; k <= steps; ++k) {
            yTop[k] = waveAt(xs[k], i);
            yBot[k] = waveAt(xs[k], i + 1);
        }
        emitBandPath(svg, xs, yTop, yBot, tex[i].fillRef, 2.2f);
    }
}

// ============================================================================
// FAMILY 1: Textured Pleat / Origami Ribbon (wide tactile chevron panels)
// ============================================================================
static void genTexturedPleat(std::ostringstream& svg, std::ostringstream& defs, Rng& rng) {
    const int n = rng.rangeInt(6, 9);
    const int folds = rng.rangeInt(3, 5);
    auto tex = buildStripeTextures(defs, rng, n + 2);
    const float foldW = static_cast<float>(W + 40) / static_cast<float>(folds);
    const float foldH = rng.range(42.0f, 82.0f);
    const float tilt = rng.range(-16.0f, 16.0f);

    std::vector<float> weights(n);
    float sumW = 0.0f;
    for (int i = 0; i < n; ++i) {
        weights[i] = rng.range(0.75f, 1.38f);
        sumW += weights[i];
    }
    std::vector<float> yEdges(n + 1);
    yEdges[0] = -100.0f;
    for (int i = 0; i < n; ++i) {
        yEdges[i + 1] = yEdges[i] + (weights[i] / sumW) * static_cast<float>(H + 200);
    }

    std::vector<float> xs(folds + 1);
    for (int f = 0; f <= folds; ++f) xs[f] = -20.0f + static_cast<float>(f) * foldW;

    for (int i = 0; i < n; ++i) {
        std::vector<float> yTop(folds + 1), yBot(folds + 1);
        for (int f = 0; f <= folds; ++f) {
            float off = ((f % 2 == 0) ? -foldH * 0.5f : foldH * 0.5f) + (static_cast<float>(f) - folds * 0.5f) * tilt;
            yTop[f] = yEdges[i] + off;
            yBot[f] = yEdges[i + 1] + off;
        }
        emitBandPath(svg, xs, yTop, yBot, tex[i].fillRef, 2.4f);
    }
}

// ============================================================================
// FAMILY 2: Diagonal Quilt (bold wide angled textured bands + Bauhaus disc!)
// ============================================================================
static void genDiagonalQuilt(std::ostringstream& svg, std::ostringstream& defs, Rng& rng) {
    const int n = rng.rangeInt(7, 10);
    auto texA = buildStripeTextures(defs, rng, n);
    const float angle = rng.next01() < 0.5f ? rng.range(24.0f, 44.0f) : rng.range(-44.0f, -24.0f);

    std::vector<float> weights(n);
    float sumW = 0.0f;
    for (int i = 0; i < n; ++i) {
        weights[i] = rng.range(0.70f, 1.45f);
        sumW += weights[i];
    }

    svg << "<g transform=\"rotate(" << f1(angle) << " 400 240)\">\n";
    float curX = -180.0f;
    float totalW = 1160.0f;
    for (int i = 0; i < n; ++i) {
        float bw = (weights[i] / sumW) * totalW;
        svg << "<rect x=\"" << f1(curX) << "\" y=\"-400\" width=\"" << f1(bw) << "\" height=\"1300\" fill=\""
            << texA[i].fillRef << "\" stroke=\"#0a0a0c\" stroke-width=\"2.2\"/>\n";
        curX += bw;
    }
    svg << "</g>\n";

    // Bold Bauhaus circular or split-band portal showcasing orthogonal textured stripes!
    if (rng.next01() < 0.78f) {
        float cx = rng.range(310.0f, 490.0f);
        float cy = rng.range(195.0f, 285.0f);
        float r = rng.range(128.0f, 168.0f);
        auto texB = buildStripeTextures(defs, rng, 6);
        defs << "<clipPath id=\"portalDisc\"><circle cx=\"" << f1(cx) << "\" cy=\"" << f1(cy) << "\" r=\"" << f1(r) << "\"/></clipPath>\n";

        svg << "<g clip-path=\"url(#portalDisc)\">\n";
        svg << "<g transform=\"rotate(" << f1(-angle) << " " << f1(cx) << " " << f1(cy) << ")\">\n";
        float barH = (r * 2.4f) / 5.0f;
        float startY = cy - r * 1.2f;
        for (int j = 0; j < 5; ++j) {
            svg << "<rect x=\"" << f1(cx - r * 1.6f) << "\" y=\"" << f1(startY + j * barH)
                << "\" width=\"" << f1(r * 3.2f) << "\" height=\"" << f1(barH)
                << "\" fill=\"" << texB[j].fillRef << "\" stroke=\"#0a0a0c\" stroke-width=\"2.2\"/>\n";
        }
        svg << "</g>\n</g>\n";
        svg << "<circle cx=\"" << f1(cx) << "\" cy=\"" << f1(cy) << "\" r=\"" << f1(r)
            << "\" fill=\"none\" stroke=\"#0a0a0c\" stroke-width=\"3.2\"/>\n";
    }
}

// ============================================================================
// FAMILY 3: Horizon Echo (monumental textured concentric sun arches + bands)
// ============================================================================
static void genHorizonEcho(std::ostringstream& svg, std::ostringstream& defs, Rng& rng) {
    const float horizonY = rng.range(265.0f, 330.0f);
    const float cx = rng.range(280.0f, 520.0f);
    const int skyBands = rng.rangeInt(4, 5);
    const int archRings = rng.rangeInt(5, 7);
    const int groundBands = 4;

    auto texSky = buildStripeTextures(defs, rng, skyBands);
    auto texArch = buildStripeTextures(defs, rng, archRings);
    auto texGnd = buildStripeTextures(defs, rng, groundBands);

    // 1. Thick textured sky stripes
    float skyH = horizonY / static_cast<float>(skyBands);
    for (int i = 0; i < skyBands; ++i) {
        svg << "<rect x=\"0\" y=\"" << f1(i * skyH) << "\" width=\"800\" height=\"" << f1(skyH + 1.0f)
            << "\" fill=\"" << texSky[i].fillRef << "\" stroke=\"#0a0a0c\" stroke-width=\"2.2\"/>\n";
    }

    // 2. Monumental rising concentric textured arches above horizon
    const float maxR = rng.range(235.0f, 295.0f);
    defs << "<clipPath id=\"skyHorizon\"><rect x=\"0\" y=\"0\" width=\"800\" height=\"" << f1(horizonY) << "\"/></clipPath>\n";
    svg << "<g clip-path=\"url(#skyHorizon)\">\n";
    for (int i = archRings; i >= 1; --i) {
        float r = maxR * (static_cast<float>(i) / static_cast<float>(archRings));
        svg << "<circle cx=\"" << f1(cx) << "\" cy=\"" << f1(horizonY) << "\" r=\"" << f1(r)
            << "\" fill=\"" << texArch[i - 1].fillRef << "\" stroke=\"#0a0a0c\" stroke-width=\"2.4\"/>\n";
    }
    svg << "</g>\n";

    // 3. Stepped perspective textured ground bands
    float y = horizonY;
    float h = 28.0f;
    for (int g = 0; g < groundBands; ++g) {
        float bandH = (g == groundBands - 1) ? (H - y + 20.0f) : h;
        svg << "<rect x=\"0\" y=\"" << f1(y) << "\" width=\"800\" height=\"" << f1(bandH)
            << "\" fill=\"" << texGnd[g].fillRef << "\" stroke=\"#0a0a0c\" stroke-width=\"2.2\"/>\n";
        y += h;
        h *= 1.38f;
    }
}

// ============================================================================
// FAMILY 4: Orbital Lens (thick sculptural bands bulging over an optical sphere)
// ============================================================================
static void genOrbitalLens(std::ostringstream& svg, std::ostringstream& defs, Rng& rng) {
    const int n = rng.rangeInt(7, 10);
    auto tex = buildStripeTextures(defs, rng, n + 1);
    const float cx = rng.range(310.0f, 490.0f);
    const float cy = rng.range(210.0f, 275.0f);
    const float rad = rng.range(155.0f, 200.0f);
    const float power = rng.range(0.55f, 0.80f);

    std::vector<float> yEdges(n + 1);
    float sumW = 0.0f;
    std::vector<float> weights(n);
    for (int i = 0; i < n; ++i) {
        weights[i] = rng.range(0.78f, 1.32f);
        sumW += weights[i];
    }
    yEdges[0] = -85.0f;
    for (int i = 0; i < n; ++i) {
        yEdges[i + 1] = yEdges[i] + (weights[i] / sumW) * static_cast<float>(H + 170);
    }

    // Silky C2-continuous optical lens bulge (zero sharp pinch at lens edge!)
    auto bulgeY = [&](float x, float y) {
        float dx = x - cx;
        float dy = y - cy;
        float r2 = dx * dx + dy * dy;
        float R2 = rad * rad;
        if (r2 < R2) {
            float t = 1.0f - r2 / R2;
            float smoothBulge = t * t * (3.0f - 2.0f * t);
            return y - dy * smoothBulge * power;
        }
        return y;
    };

    const int steps = 110;
    std::vector<float> xs(steps + 1);
    for (int k = 0; k <= steps; ++k) {
        xs[k] = -20.0f + static_cast<float>(W + 40) * (static_cast<float>(k) / static_cast<float>(steps));
    }

    for (int i = 0; i < n; ++i) {
        std::vector<float> yTop(steps + 1), yBot(steps + 1);
        for (int k = 0; k <= steps; ++k) {
            yTop[k] = bulgeY(xs[k], yEdges[i]);
            yBot[k] = bulgeY(xs[k], yEdges[i + 1]);
        }
        emitBandPath(svg, xs, yTop, yBot, tex[i].fillRef, 2.2f);
    }
}

int main(int argc, char** argv) {
    std::string seedHex = (argc > 1 && argv[1][0]) ? argv[1] : "7b219f0e4a8c3d56";
    std::string outSvgPath = (argc > 2 && argv[2][0]) ? argv[2] : "stripe_out.svg";
    std::string familyArg = (argc > 3 && argv[3][0]) ? argv[3] : "random";

    uint64_t seed64 = 0x9e3779b97f4a7c15ULL;
    for (char ch : seedHex) {
        seed64 = (seed64 * 1315423911ULL) ^ static_cast<uint64_t>(static_cast<unsigned char>(ch) + 0x517cc1b7ULL);
        seed64 ^= (seed64 >> 27);
    }

    Rng rng(seed64);

    static const char* kFamilyIds[5] = {
        "harmonic-wave",
        "folded-ribbon",
        "diagonal-prism",
        "horizon-echo",
        "orbital-lens"
    };
    static const char* kFamilyNames[5] = {
        "Harmonic Wave",
        "Folded Ribbon",
        "Diagonal Prism",
        "Horizon Echo",
        "Orbital Lens"
    };

    int family = rng.rangeInt(0, 4);
    for (int i = 0; i < 5; ++i) {
        if (familyArg == kFamilyIds[i]) {
            family = i;
            break;
        }
    }

    std::ostringstream defs;
    std::ostringstream body;

    switch (family) {
        case 0: genWaveBands(body, defs, rng); break;
        case 1: genTexturedPleat(body, defs, rng); break;
        case 2: genDiagonalQuilt(body, defs, rng); break;
        case 3: genHorizonEcho(body, defs, rng); break;
        default: genOrbitalLens(body, defs, rng); break;
    }

    std::ostringstream svg;
    svg << "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"" << W << "\" height=\"" << H
        << "\" viewBox=\"0 0 " << W << " " << H << "\">\n";
    svg << "<defs>\n" << defs.str() << "</defs>\n";
    svg << "<rect x=\"0\" y=\"0\" width=\"" << W << "\" height=\"" << H << "\" fill=\"#f7f7f4\"/>\n";
    svg << body.str();
    svg << "</svg>\n";

    std::ofstream ofs(outSvgPath, std::ios::binary | std::ios::trunc);
    if (!ofs) {
        std::cerr << "Failed to write SVG: " << outSvgPath << "\n";
        return 1;
    }
    std::string outStr = svg.str();
    ofs.write(outStr.data(), static_cast<std::streamsize>(outStr.size()));
    ofs.close();

    std::cout << "{"
        << "\"width\":" << W
        << ",\"height\":" << H
        << ",\"seed\":\"" << seedHex << "\""
        << ",\"familyId\":\"" << kFamilyIds[family] << "\""
        << ",\"familyName\":\"" << kFamilyNames[family] << "\""
        << ",\"svgBytes\":" << outStr.size()
        << "}\n";

    return 0;
}
