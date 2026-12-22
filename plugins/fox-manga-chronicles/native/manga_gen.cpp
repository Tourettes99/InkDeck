// ============================================================================
// InkDeck 1.0 - Native C++17 Procedural Medieval Fox Manga Campaign Generator
// ZERO external APIs, ZERO external assets — 100% self-contained C++17.
//
// Two modes:
//   1) Generate entire new 10-day Medieval Campaign Sequence + JSON script:
//      manga_gen.exe campaign <seedHex> <campaignNum>
//   2) Render a 400x240x4 RGBA procedural manga atmosphere/screentone tensor
//      for a specific chapter beat:
//      manga_gen.exe tone <seedHex> <chapterIdx> <moodId> <outRgbaPath>
//
// Channels in RGBA tensor:
//   R = Atmospheric clouds / sky wash / horizon gradient [0..1]
//   G = Authentic Japanese manga paper fiber grain [0..1]
//   B = Radial speed-line / spotlight aura intensity [0..1]
//   A = Cross-hatch ink density mask [0..1]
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

static constexpr int TW = 400;
static constexpr int TH = 240;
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
        uint64_t x = seed ^ 0xF0C5A719B3D28E41ULL;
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

    int pickIdx(int n) {
        return (n <= 1) ? 0 : static_cast<int>(nextU64() % static_cast<uint64_t>(n));
    }

    template <typename T, size_t N>
    const T& pick(const std::array<T, N>& arr) {
        return arr[pickIdx(static_cast<int>(N))];
    }
};

static uint64_t hashString(const std::string& s) {
    uint64_t h = 0x517cc1b727220a95ULL;
    for (char ch : s) {
        h = (h * 1315423911ULL) ^ static_cast<uint64_t>(static_cast<unsigned char>(ch) + 0x9e3779b9ULL);
        h ^= (h >> 23);
    }
    return h;
}

static std::string jsonEsc(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        if (c == '\\') out += "\\\\";
        else if (c == '"') out += "\\\"";
        else if (c == '\n') out += "\\n";
        else if (c == '\r') continue;
        else out += c;
    }
    return out;
}

static std::string toRoman(int n) {
    static const char* kR[] = {
        "I","II","III","IV","V","VI","VII","VIII","IX","X",
        "XI","XII","XIII","XIV","XV","XVI","XVII","XVIII","XIX","XX"
    };
    if (n >= 1 && n <= 20) return kR[n - 1];
    return std::to_string(n);
}

// Smooth 2D value noise for screentone clouds & paper grain
struct Noise2D {
    std::array<uint8_t, 512> perm;
    explicit Noise2D(Rng& rng) {
        std::array<uint8_t, 256> p;
        for (int i = 0; i < 256; ++i) p[i] = static_cast<uint8_t>(i);
        for (int i = 255; i > 0; --i) {
            int j = rng.pickIdx(i + 1);
            std::swap(p[i], p[j]);
        }
        for (int i = 0; i < 512; ++i) perm[i] = p[i & 255];
    }
    static inline float fade(float t) { return t * t * t * (t * (t * 6.0f - 15.0f) + 10.0f); }
    static inline float lerp(float a, float b, float t) { return a + (b - a) * t; }
    float hashVal(int x, int y) const {
        return static_cast<float>(perm[(perm[x & 255] + (y & 255)) & 255]) / 255.0f;
    }
    float eval(float x, float y) const {
        int xi = static_cast<int>(std::floor(x));
        int yi = static_cast<int>(std::floor(y));
        float xf = fade(x - static_cast<float>(xi));
        float yf = fade(y - static_cast<float>(yi));
        float a = lerp(hashVal(xi, yi), hashVal(xi + 1, yi), xf);
        float b = lerp(hashVal(xi, yi + 1), hashVal(xi + 1, yi + 1), xf);
        return lerp(a, b, yf);
    }
    float fbm(float x, float y, int oct = 3) const {
        float s = 0.0f, a = 0.55f, f = 1.0f, norm = 0.0f;
        for (int i = 0; i < oct; ++i) {
            s += a * eval(x * f, y * f);
            norm += a;
            f *= 2.05f;
            a *= 0.5f;
        }
        return s / std::max(0.001f, norm);
    }
};

// ============================================================================
// MODE 1: Procedural Medieval Fox Campaign Script Generator (10 Chapters!)
// ============================================================================
static int cmdCampaign(const std::string& seedHex, int campaignNum) {
    Rng rng(hashString(seedHex + "#" + std::to_string(campaignNum)));

    const std::array<std::string, 10> heroNames = {
        "Kuro", "Renard", "Haku", "Sora", "Vex", "Kitsune", "Riku", "Torin", "Ash", "Kaede"
    };
    const std::array<std::string, 8> heroTitles = {
        "Red Cloak", "Blade of Dawn", "The Swift", "Hollow Fang",
        "Pine Runner", "Ashborne", "Lone Paw", "Moon Strider"
    };
    const std::array<std::string, 10> kingNames = {
        "Malakor", "Vaelgor", "Draven", "Oswin", "Bramwell",
        "Vorin", "Mordred", "Cinder", "Thornhelm", "Ignis"
    };
    const std::array<std::string, 8> kingTitles = {
        "Iron Tyrant", "Hollow Crown", "Ashen Lord", "Black Boar",
        "Raven King", "Dread Warden", "Bone Sovereign", "Night Hammer"
    };
    const std::array<std::string, 8> realms = {
        "Aldermoor", "Valerest", "Bramleshire", "Kestrel Vale",
        "Grimholt", "Emberfall", "Frostmere", "Thornwatch"
    };
    const std::array<std::string, 8> citadels = {
        "Obsidian Keep", "Iron Spire", "Crow's Bastion", "Cinder Citadel",
        "Dreadhold", "Blackfang Tower", "Ashen Gate", "Ravenrock"
    };
    const std::array<std::string, 8> relics = {
        "Sunfang", "Dawnbreaker", "Galeblade", "Starbrand",
        "Ember Fang", "Silver Edge", "Foxfire Blade", "Oathkeeper"
    };
    const std::array<std::string, 6> companions = {
        "OWL SAGE", "BADGER SMITH", "HOUND SCOUT", "CROW BARD", "STAG MONK", "WOLF KNIGHT"
    };
    const std::array<std::string, 6> compNames = {
        "Bram", "Mirel", "Garrick", "Pell", "Orin", "Sable"
    };
    const std::array<std::string, 6> biomeA = {
        "Whispering Pines", "Amber Heath", "Mossy Hollow", "Birch Ridge", "Misty Fen", "Fern Gorge"
    };
    const std::array<std::string, 6> biomeB = {
        "Sunken Abbey", "Old Stone Bridge", "Crag Pass", "Howling Ford", "Ruined Keep", "Ashen Wood"
    };

    const std::string hero = rng.pick(heroNames);
    const std::string heroTitle = rng.pick(heroTitles);
    const std::string king = rng.pick(kingNames);
    const std::string kingTitle = rng.pick(kingTitles);
    const std::string realm = rng.pick(realms);
    const std::string citadel = rng.pick(citadels);
    const std::string relic = rng.pick(relics);
    const std::string compType = rng.pick(companions);
    const std::string compName = rng.pick(compNames);
    const std::string land1 = rng.pick(biomeA);
    const std::string land2 = rng.pick(biomeB);
    const std::string arcTitle = hero + " of " + realm;

    struct PanelSpec {
        std::string shot;        // WIDE, MEDIUM, CLOSE, CLASH, THRONE
        std::string bg;          // VILLAGE, FOREST, BRIDGE, SHRINE, GATE, BATTLE, THRONE, DAWN
        std::string time;        // DAWN, DAY, DUSK, STORM, NIGHT
        std::string heroPose;    // STAND, STRIDE, LEAP, SLASH, KNEEL, CROWNED, LOOKUP
        std::string foe;         // NONE, GUARD, KNIGHT, KING, GUARDS
        std::string companion;   // NONE or type
        std::string speaker;     // HERO, KING, COMP, NARR
        std::string bubble;      // Short punchy speech bubble (empty if silent)
        std::string caption;     // Short narrator box (empty if none)
        std::string sfx;         // Action sound effect
        bool speedLines;
    };

    struct ChapterSpec {
        int num;
        std::string title;
        std::string layout;      // TRI_ACTION, YONKOMA, WIDE_SPLIT, BOSS_CLASH
        int mood;                // 0 calm, 1 tense, 2 storm, 3 epic, 4 royal
        std::vector<PanelSpec> panels;
    };

    std::vector<ChapterSpec> chapters = {
        {
            1, "THE CRUEL DECREE", "WIDE_SPLIT", 1,
            {
                { "WIDE",   "VILLAGE", "DUSK",  "STAND",  "NONE",  "NONE", "NARR", "", "Darkness fell on " + realm + ".", "", false },
                { "MEDIUM", "GATE",    "NIGHT", "NONE",   "KING",  "NONE", "KING", "Taxes double! Bow to me!", "", "DOOM", false },
                { "CLOSE",  "VILLAGE", "DUSK",  "LOOKUP", "NONE",  "NONE", "HERO", "Not another winter, " + king + ".", "", "", true }
            }
        },
        {
            2, "OATH AT DAWN", "TRI_ACTION", 0,
            {
                { "WIDE",   "FOREST",  "DAWN",  "STRIDE", "NONE",  "NONE", "NARR", "", "Into " + land1 + ".", "", false },
                { "MEDIUM", "FOREST",  "DAY",   "STAND",  "NONE",  "NONE", "HERO", "I will reach " + citadel + ".", "", "STEP", false },
                { "CLOSE",  "FOREST",  "DAY",   "SLASH",  "NONE",  "NONE", "HERO", "Steel remembers justice!", "", "SHING!", true }
            }
        },
        {
            3, "CROSSING " + land2, "YONKOMA", 1,
            {
                { "WIDE",   "BRIDGE",  "DAY",   "STRIDE", "GUARDS","NONE", "NARR", "", land2 + " — barred by spears.", "", false },
                { "MEDIUM", "BRIDGE",  "DAY",   "STAND",  "GUARD", "NONE", "KING", "Halt, stray fox!", "", "", false },
                { "CLASH",  "BRIDGE",  "DAY",   "LEAP",   "GUARD", "NONE", "HERO", "Out of my path!", "", "WHOOSH!", true },
                { "MEDIUM", "BRIDGE",  "DUSK",  "STRIDE", "NONE",  "NONE", "NARR", "", "The river crossing is won.", "", false }
            }
        },
        {
            4, "SWORN ALLY", "WIDE_SPLIT", 0,
            {
                { "WIDE",   "FOREST",  "NIGHT", "STAND",  "NONE",  compType, "NARR", "", "By campfire met " + compName + ".", "", false },
                { "MEDIUM", "FOREST",  "NIGHT", "STAND",  "NONE",  compType, "COMP", "The tyrant fears a free crown.", "", "", false },
                { "CLOSE",  "FOREST",  "DAWN",  "LOOKUP", "NONE",  compType, "HERO", "Then we march together!", "", "SNAP", false }
            }
        },
        {
            5, "BLADE OF " + relic, "BOSS_CLASH", 3,
            {
                { "WIDE",   "SHRINE",  "NIGHT", "KNEEL",  "NONE",  "NONE", "NARR", "", "Deep in the ancient shrine...", "", false },
                { "CLOSE",  "SHRINE",  "NIGHT", "LOOKUP", "NONE",  "NONE", "HERO", relic + " answers!", "", "HUMMM", true },
                { "MEDIUM", "SHRINE",  "DAWN",  "SLASH",  "NONE",  "NONE", "NARR", "", "Forged in starlight.", "SHING!", true }
            }
        },
        {
            6, "SHADOWS OF THE KEEP", "TRI_ACTION", 2,
            {
                { "WIDE",   "GATE",    "STORM", "STRIDE", "GUARDS", compType, "NARR", "", citadel + " looms ahead.", "", false },
                { "MEDIUM", "GATE",    "STORM", "STAND",  "NONE",   compType, "COMP", "Thunder hides our climb.", "", "RUMBLE", false },
                { "CLOSE",  "GATE",    "STORM", "LOOKUP", "NONE",   "NONE",   "HERO", "Tonight ends your reign.", "", "CRACK!", true }
            }
        },
        {
            7, "THE IRON WARDEN", "BOSS_CLASH", 2,
            {
                { "WIDE",   "BATTLE",  "STORM", "STAND",  "KNIGHT","NONE", "NARR", "", "The gate's brutal champion!", "", false },
                { "CLASH",  "BATTLE",  "STORM", "SLASH",  "KNIGHT","NONE", "HERO", "Steel against tyranny!", "", "CLANG!", true },
                { "MEDIUM", "BATTLE",  "STORM", "LEAP",   "KNIGHT","NONE", "NARR", "", "One final arc breaks the shield.", "KRAK!", true }
            }
        },
        {
            8, "BREACHING THE WALL", "YONKOMA", 2,
            {
                { "WIDE",   "GATE",    "STORM", "LEAP",   "GUARDS","NONE", "NARR", "", "Arrows rain from the towers!", "", true },
                { "MEDIUM", "BATTLE",  "STORM", "SLASH",  "GUARD", compType, "COMP", "Push through to the hall!", "", "WHOOSH!", true },
                { "CLOSE",  "GATE",    "NIGHT", "STAND",  "NONE",  "NONE", "HERO", "The throne lies ahead.", "", "", false },
                { "WIDE",   "THRONE",  "NIGHT", "STRIDE", "KING",  "NONE", "KING", "So the little fox arrived...", "", "CREAK", false }
            }
        },
        {
            9, "DUEL FOR THE CROWN", "BOSS_CLASH", 3,
            {
                { "WIDE",   "THRONE",  "STORM", "STAND",  "KING",  "NONE", "KING", "A beast dares claim a throne?", "", "MENACE", false },
                { "CLASH",  "THRONE",  "STORM", "SLASH",  "KING",  "NONE", "HERO", "For " + realm + " — FALL!", "", "KRAKOOM!", true },
                { "CLOSE",  "THRONE",  "DAWN",  "STAND",  "KING",  "NONE", "NARR", "", "The Iron Crown shatters loose.", "CLANG!", true }
            }
        },
        {
            10, "THE FOX KING", "WIDE_SPLIT", 4,
            {
                { "WIDE",   "THRONE",  "DAWN",  "KNEEL",  "NONE",  compType, "NARR", "", "Silence washed over " + citadel + ".", "", false },
                { "MEDIUM", "THRONE",  "DAWN",  "CROWNED","NONE",  "NONE", "HERO", "No more fear. Dawn belongs to all.", "", "SHINE!", false },
                { "WIDE",   "DAWN",    "DAWN",  "CROWNED","NONE",  compType, "NARR", "", "Hail King " + hero + "! Next saga awaits...", "", true }
            }
        }
    };

    // Slight procedural flair variation across campaigns so even Chapter titles evolve
    if (campaignNum > 1 && rng.next01() < 0.65f) {
        chapters[0].title = "ASHES OF " + realm;
        chapters[8].title = "WRATH OF " + king;
        chapters[9].title = "KING " + hero + " " + toRoman(campaignNum);
    }

    std::cout << "{"
        << "\"campaignNumber\":" << campaignNum
        << ",\"campaignRoman\":\"" << toRoman(campaignNum) << "\""
        << ",\"seed\":\"" << jsonEsc(seedHex) << "\""
        << ",\"arcTitle\":\"" << jsonEsc(arcTitle) << "\""
        << ",\"heroName\":\"" << jsonEsc(hero) << "\""
        << ",\"heroTitle\":\"" << jsonEsc(heroTitle) << "\""
        << ",\"kingName\":\"" << jsonEsc(king) << "\""
        << ",\"kingTitle\":\"" << jsonEsc(kingTitle) << "\""
        << ",\"realm\":\"" << jsonEsc(realm) << "\""
        << ",\"citadel\":\"" << jsonEsc(citadel) << "\""
        << ",\"relic\":\"" << jsonEsc(relic) << "\""
        << ",\"companionName\":\"" << jsonEsc(compName) << "\""
        << ",\"companionType\":\"" << jsonEsc(compType) << "\""
        << ",\"totalChapters\":" << chapters.size()
        << ",\"chapters\":[";

    for (size_t ci = 0; ci < chapters.size(); ++ci) {
        const auto& ch = chapters[ci];
        if (ci > 0) std::cout << ",";
        std::cout << "{"
            << "\"num\":" << ch.num
            << ",\"title\":\"" << jsonEsc(ch.title) << "\""
            << ",\"layout\":\"" << ch.layout << "\""
            << ",\"mood\":" << ch.mood
            << ",\"panels\":[";
        for (size_t pi = 0; pi < ch.panels.size(); ++pi) {
            const auto& p = ch.panels[pi];
            if (pi > 0) std::cout << ",";
            std::cout << "{"
                << "\"shot\":\"" << p.shot << "\""
                << ",\"bg\":\"" << p.bg << "\""
                << ",\"time\":\"" << p.time << "\""
                << ",\"heroPose\":\"" << p.heroPose << "\""
                << ",\"foe\":\"" << p.foe << "\""
                << ",\"companion\":\"" << p.companion << "\""
                << ",\"speaker\":\"" << p.speaker << "\""
                << ",\"bubble\":\"" << jsonEsc(p.bubble) << "\""
                << ",\"caption\":\"" << jsonEsc(p.caption) << "\""
                << ",\"sfx\":\"" << jsonEsc(p.sfx) << "\""
                << ",\"speedLines\":" << (p.speedLines ? "true" : "false")
                << "}";
        }
        std::cout << "]}";
    }
    std::cout << "]}\n";
    return 0;
}

// ============================================================================
// MODE 2: Procedural 400x240x4 RGBA Manga Screentone & Paper Field Generator
// ============================================================================
static int cmdTone(const std::string& seedHex, int chapterIdx, int mood, const std::string& outPath) {
    Rng rng(hashString(seedHex + ":tone:" + std::to_string(chapterIdx)));
    Noise2D nCloud(rng);
    Noise2D nPaper(rng);
    Noise2D nHatch(rng);

    const float ox = rng.next01() * 50.0f;
    const float oy = rng.next01() * 50.0f;
    const float focusX = 0.35f + rng.next01() * 0.30f;
    const float focusY = 0.30f + rng.next01() * 0.35f;

    std::vector<uint8_t> rgba(TW * TH * 4);
    for (int y = 0; y < TH; ++y) {
        float v = static_cast<float>(y) / static_cast<float>(TH - 1);
        for (int x = 0; x < TW; ++x) {
            float u = static_cast<float>(x) / static_cast<float>(TW - 1);
            int idx = (y * TW + x) * 4;

            // R: Manga atmospheric clouds & sky gradient tone
            float cloud = nCloud.fbm(u * 4.5f + ox, v * 2.8f + oy, 3);
            float moodBase = (mood == 2) ? 0.62f : (mood == 3 ? 0.50f : (mood == 4 ? 0.24f : 0.34f));
            float atm = std::clamp(cloud * 0.72f + moodBase * (1.0f - v * 0.45f), 0.0f, 1.0f);

            // G: Authentic textured Japanese manga paper fiber grain
            float fiberA = nPaper.eval(u * 95.0f + ox, v * 16.0f + oy);
            float fiberB = nPaper.eval(u * 18.0f + oy, v * 90.0f + ox);
            float fineSpeck = rng.next01();
            float paper = std::clamp(0.45f + 0.28f * (fiberA - 0.5f) + 0.22f * (fiberB - 0.5f) + 0.14f * (fineSpeck - 0.5f), 0.0f, 1.0f);

            // B: Dramatic radial focus aura / manga spotlight
            float dx = (u - focusX) * (static_cast<float>(TW) / static_cast<float>(TH));
            float dy = v - focusY;
            float r = std::sqrt(dx * dx + dy * dy);
            float ang = std::atan2(dy, dx);
            float rays = std::pow(std::max(0.0f, 0.5f + 0.5f * std::sin(ang * 26.0f + cloud * 3.0f)), 4.0f);
            float burst = std::clamp(rays * std::clamp((r - 0.22f) * 2.1f, 0.0f, 1.0f), 0.0f, 1.0f);

            // A: Subtle ink-wash crosshatch modulation
            float wash = std::clamp(nHatch.fbm(u * 8.0f + oy, v * 8.0f + ox, 2), 0.0f, 1.0f);

            rgba[idx + 0] = static_cast<uint8_t>(std::round(atm * 255.0f));
            rgba[idx + 1] = static_cast<uint8_t>(std::round(paper * 255.0f));
            rgba[idx + 2] = static_cast<uint8_t>(std::round(burst * 255.0f));
            rgba[idx + 3] = static_cast<uint8_t>(std::round(wash * 255.0f));
        }
    }

    std::ofstream ofs(outPath, std::ios::binary | std::ios::trunc);
    if (!ofs) {
        std::cerr << "Failed to write tone field: " << outPath << "\n";
        return 1;
    }
    ofs.write(reinterpret_cast<const char*>(rgba.data()), static_cast<std::streamsize>(rgba.size()));
    ofs.close();

    std::cout << "{\"ok\":true,\"width\":" << TW << ",\"height\":" << TH << "}\n";
    return 0;
}

int main(int argc, char** argv) {
    if (argc < 3) {
        std::cerr << "Usage: manga_gen.exe <campaign|tone> ...\n";
        return 1;
    }
    std::string mode = argv[1];
    if (mode == "campaign") {
        std::string seedHex = argv[2];
        int num = (argc > 3) ? std::max(1, std::atoi(argv[3])) : 1;
        return cmdCampaign(seedHex, num);
    }
    if (mode == "tone") {
        std::string seedHex = argv[2];
        int chIdx = (argc > 3) ? std::atoi(argv[3]) : 0;
        int mood = (argc > 4) ? std::atoi(argv[4]) : 0;
        std::string outPath = (argc > 5) ? argv[5] : "manga_tone.rgba";
        return cmdTone(seedHex, chIdx, mood, outPath);
    }
    std::cerr << "Unknown mode: " << mode << "\n";
    return 1;
}
