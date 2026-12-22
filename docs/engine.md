# How InkDeck fits an image into four shades

[Home](../README.md) · [Build the encoder](setup.md) · [Design a plugin](../MASTER_PROMPT.md) · [Panel behavior](firmware.md) · [Frame format](api.md#inkd-version-1)

A single hard cutoff keeps small letters readable. Apply it to a fire and the smoke disappears into the brickwork. InkDeck measures each finished screenshot, chooses one of **six profiles** and packs either one or two bits per pixel. The PC does the image processing. The ESP32-C3 checks the frame and drives the panel.

## Compare the same 384,000 pixels

Open the images at 100% and look at the stocking patterns, smoke above the fire and reflections on the floor. All three conversions use the exact same capture. Re-rendering this scene would change the flame.

| Browser capture | 1-bit threshold at 148 |
| --- | --- |
| [![Source with continuous shading](hearth-source.png)](hearth-source.png) | [![Hard black and white cutoff](hearth-threshold.png)](hearth-threshold.png) |
| **Four levels without diffusion** | **Adaptive four levels with diffusion** |
| [![Four flat bands](hearth-quantize.png)](hearth-quantize.png) | [![Dots mix shades across the stone and smoke](christmas-hearth-shaders.png)](christmas-hearth-shaders.png) |

| Encoder | Black | Dark gray | Light gray | White | Frame bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| JS threshold | 62.20% | — | — | 37.80% | 48,024 |
| JS quantize | 26.05% | 33.00% | 14.78% | 26.17% | 96,024 |
| JS Atkinson | 23.10% | 34.44% | 18.11% | 24.34% | 96,024 |
| Native automatic | 33.04% | 26.37% | 14.73% | 25.87% | 96,024 |

These are pixel counts rounded independently. Studio's **Ink** percentage counts only level zero. It cannot tell you which picture looks better or how much energy a refresh used. The previews simulate paper colors. Lighting, temperature, panel variant and previous frames affect a physical display.

### Repeat the experiment

From the repository root after [installation](setup.md), with or without a running server, run either command.

```powershell
node scripts/compare-frames.mjs docs/hearth-source.png
node scripts/compare-frames.mjs data/frames/voxel-forest-weather/raw.png
```

The [comparison script](../scripts/compare-frames.mjs) saves four preview PNGs and `report.json` under a fresh `data/comparison-*` directory. It checks the header, payload size and CRC of each result. It leaves the active frame and playlist alone. The three JS controls use unit contrast and gamma. If native processing is unavailable, `auto` uses the standalone JS defaults and prints a warning. A Studio render can use different plugin defaults.

For a live plugin, use **Render again**, then toggle **Raw browser image**. For numeric results use PowerShell on the default local installation. This request re-renders the plugin and updates its cache.

```powershell
$r = Invoke-RestMethod -Method Post http://127.0.0.1:8787/api/plugins/voxel-forest-weather/render
$r.stats
$r.stats.adaptive | ConvertTo-Json -Depth 4
$r.consoleErrors
```

`durationMs` covers the render. `adaptive.elapsedMs` times the native process's internal work. A missing `stats.adaptive` means the JS path ran. Check for `server/native/adaptive_epaper.exe`, a writable data directory and `[ADAPTIVE]` errors. The process has a 10-second timeout.

## From HTML to a grayscale buffer

1. The [browser renderer](../server/src/renderer/browserRenderer.js) loads the plugin in a fresh context, injects `window.INKDECK` and captures an 800 × 480 PNG. With `crispText` enabled it fixes the viewport, suppresses CSS transitions and animations and requests different font smoothing for the two modes. Browser support varies.
2. It waits for fonts. With `waitForReady` it waits for `INKDECK.ready()` up to the smaller of `timeoutMs` and 10 seconds. Otherwise it waits two animation frames. A missed ready signal can produce a partial capture. A temporary preview badge is part of the screenshot, so it can also change the classification.
3. The [encoder](../server/src/renderer/epaperEncoder.js) flattens transparency onto white, fills the target size with nearest-neighbor sampling and uses Sharp to produce 384,000 grayscale bytes. Supply the correct aspect ratio. Filling a different shape stretches it.
4. The [C++17 executable](../server/native/adaptive_epaper.cpp) reads the gray bytes and returns one level byte per pixel plus JSON statistics on stdout. Node packs the levels into `latest.inkd` and writes `raw.png` and `preview.png` under `data/frames/<id>/`. Temporary native buffers are removed after the attempt.

## What the classifier measures

This is a fixed decision tree over the whole frame. The labels describe image statistics. There is no face detection, OCR, trained model or QR decoder. One plugin can receive different profiles as its content changes.

| Report field | Measurement |
| --- | --- |
| `entropy` | Shannon entropy in bits over the 256-bin histogram. A uniform gray has zero. An even spread across all bins approaches eight. |
| `uniqueTones` | Number of bins containing at least 0.1% of the frame, or 384 pixels each. Rare tones still contribute to entropy. |
| `bimodal`, `midtones` | Percent of pixels at 0–24 or 231–255, and at 36–219 respectively. The gaps mean these percentages need not sum to 100. |
| `hardEdges`, `softGrads` | Sobel magnitude divided by four, sampled every second interior pixel in both directions. Hard exceeds 42. Soft exceeds 2.2 and is at most 26. |
| `flatPatches` | Share of the 6,000 non-overlapping 8 × 8 blocks with standard deviation below 4. |
| `busyMicro` | Share of blocks with at least ten horizontal neighbor jumps greater than 140. This catches many printed dot patterns. |
| `richTonePatches` | Share with at least 18 pixels in 28–227, at least six occupied 8-value bins and fewer than five such jumps. This helps keep an embedded picture on a mostly white card. |

### First matching rule wins

The native code compares unrounded fractions. Percentages in the report are rounded to one decimal place. **Confidence** is a bounded formula based on one feature of the chosen branch. It is a heuristic score, with no measured probability of correctness.

| Order and profile | All conditions in the row must hold | Example from a local run |
| --- | --- | --- |
| 1 · `MANGA_INK` | bimodal >72%, midtones <24%, busyMicro >22%, richTonePatches <8% | [Fox Manga](fox-manga-chronicles.png) had 56.7% busy blocks. It also satisfies the next rule. |
| 2 · `TEXT_QR_UI` | bimodal >76%, midtones <24%, richTonePatches <6% | Empty Completed Tasks had 97.1% extremes and 0% rich blocks. |
| 3 · `HYBRID_UI_MEDIA` | bimodal ≥62%, richTonePatches ≥6% | Generative Ornaments had 79.8% extremes and 20.3% rich blocks. |
| 4 · `PHOTO_PORTRAIT` | midtones ≥62%, hardEdges <17%, entropy ≥6.8, uniqueTones ≥180 | A synthetic horizontal ramp with `floor(x × 256 / 800)` had 71.9% midtones, zero hard edges and 256 tones. |
| 5 · `GENERATIVE_SHADER` | uniqueTones ≥190, entropy ≥6.6, softGrads ≥34% | The hearth above has 247 tones, 7.55 bits and 37.1% soft gradients. Its 27.3% hard edges rule out the photo branch. |
| 6 · `GRAPHIC_VECTOR` | Remaining frames | [Voxel Forest](voxel-forest-weather.png) had 79.2% midtones but only 117 frequent tones. |

The two photo templates with placeholder images took the vector branch in this run. Testing with a real photo can change the result. The ramp demonstrates the photo path without publishing anyone's pictures.

## How each profile treats the pixels

**One bit.** Text and QR screens use a cutoff of 148. Manga uses 142 to preserve existing dot patterns. A value at or above the cutoff becomes white. Nothing spills into the next pixel. A gray hairline can disappear entirely, so give critical marks strong contrast.

**Two bits.** The following values come from the calls in `adaptive_epaper.cpp`. Stages run left to right. A lock margin of 14 protects processed luminance ≤14 or ≥241. These pixels go directly to black or white and neither receive nor send diffusion error. This protects solid lettering and paper. It does not isolate every antialiased edge.

| Profile | Local contrast mix | Sharpen amount | Contrast / gamma | Lock margin | Error retained | R2 amplitude |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| Hybrid | — | — | 1 / 1 | 14 | 0.96 | 0.016 |
| Vector | — | — | 1.05 / 1 | 10 | 0.94 | 0.012 |
| Shader | 0.10 | 0.14 | 1.03 / 1 | off | 1 | 0.028 |
| Photo | 0.28 | 0.28 | 1.04 / 1.02 | 8 | 1 | 0.018 |

1. **Local contrast.** The CLAHE-style pass uses a 10 × 6 grid of **80 × 80** tiles. The smaller 8 × 8 blocks above are for classification. Each tile histogram clips counts at 50 per bin, redistributes whole equal shares of excess and builds a cumulative mapping. Bilinear interpolation blends neighboring mappings. The photo profile mixes 28% of this result into the original to bring out detail in shadows.
2. **Detail.** A horizontal then vertical `[1, 2, 1] / 4` blur provides a local baseline. When the difference exceeds two gray units in magnitude, the engine adds a fraction of that difference back. Low-amplitude noise gets no extra sharpening.
3. **Tone curve.** For normalized brightness `v`, apply `v^(1/gamma)`, scale around 0.5 by the contrast factor, then clamp. This is separate from the power law used during diffusion.
4. **Level selection.** The model uses nominal panel values `18, 96, 174, 244`. It transforms both image and palette with `(v / 255)^1.85`, then compares against midpoints in that domain. A small deterministic position-based R2 offset, between −½ and +½ times the amplitude, breaks up even bands. The quantization error uses the unjittered sample.
5. **Dot placement.** Jarvis–Judice–Ninke (JJN) distributes the retained error to up to twelve future pixels. Divide the following weights by 48. Mirror the pattern on odd rows. Locked or out-of-bounds neighbors get nothing and the remaining weights stay unchanged.

```text
scan →      ·   ·   X   7   5
next row    3   5   7   5   3
row + 2     1   3   5   3   1
```

A patch can look intermediate from normal viewing distance because the eye blends dots. The reported `perceivedShades` values of 12, 14 or 16 are labels assigned by the profiles. **There are four physical levels in every 2-bit frame.** A browser zoom filter can hide or exaggerate the pattern.

## Which settings actually have an effect?

| Control | Effect in this build |
| --- | --- |
| `mode` and `dither` | Available in plugin metadata. Mode also selects browser CSS. With a fixed PNG, the native classifier chooses the output depth and algorithm independently. Both settings guide the JS fallback. |
| `contrast`, `gamma`, `threshold` | JS tone controls. Defaults are 1.05, 1.0 and 148. Threshold affects 1-bit only. The native profiles have their own constants. |
| `sharpen` | Passed through by the renderer. Neither encoder reads this option. Only the native photo and shader profiles apply their built-in sharpening. |
| `profileHint` | Direct encoder API or third native CLI argument. Pass an exact uppercase profile name or `auto`. Studio does not forward a profile override. |
| `adaptive: false` or `forceMode: '1bit'` | Direct encoder options. The first selects JS, the second also forces one bit. These are not plugin config fields. |
| `darkGrayLut` | Sets a header flag for the firmware's four-gray waveform selection. It leaves the preview pixels untouched. |
| `refreshMode`, `maxFastRefreshes` | Affect panel updates via the device plan. They do not change the screenshot. |

For the hearth and ramp, changing mode, dither, threshold, gamma, contrast and sharpen together at the native encoder boundary left each payload hash identical. Changing the HTML, CSS or plugin data earlier can still change the pixels.

### JavaScript fallback

If the executable is missing, disabled or fails, JS still creates the frame. A plugin that depends on a separate native art generator still needs that generator. The JS path applies its tone curve, then selects the requested conversion.

| Method | One bit | Two bits |
| --- | --- | --- |
| Direct | `threshold` or `none` | `quantize`, `threshold` or `none` split at 52, 132 and 212 |
| Ordered | `bayer` uses a 4 × 4 matrix with bias scale 160 | Same matrix with scale 64 |
| Floyd–Steinberg | `floyd-steinberg`, four weights 7, 3, 5, 1 over 16 | `floyd-4gray` or `floyd-steinberg` |
| Atkinson | `atkinson`, six neighbors each receive ⅛ | `atkinson-4gray`, same pattern |

Unmatched conversion names fall through to Atkinson for the selected depth. JS four-gray diffusion uses 0, 85, 170 and 255 as targets. Its preview palette differs slightly from the native palette.

## From preview to glass

The preview uses logical levels from black to white. The 2-bit packer maps them to **0, 2, 1, 3** on the wire for the OG driver. For example, four ascending shades pack as `00 10 01 11`, or `0x27`. Swapping the two middle codes again in a custom driver can invert gray detail. See the [display engine](../firmware/src/display_engine.cpp).

The frame hash covers depth and packed pixels. A header flag alone does not change it. After changing panel settings, request **Clean display** and wake the device. Two-bit frames use a full update. A one-bit frame can use a fast update under the [firmware rules](firmware.md#refresh-policy).

| What you see | First check |
| --- | --- |
| Missing text in the raw image | Inspect layout, font loading, readiness and `consoleErrors` before tuning the encoder. |
| Gray labels vanish only in preview | Inspect the chosen profile. Make small text black on white and use thicker strokes. |
| QR scans poorly | Keep its quiet zone free, use integer module sizes and pure black and white. Test the actual panel with a phone. |
| A smooth sky has broad bands | Compare `quantize.png` and `auto.png` at 100%. Check the source still contains gradients and the native executable ran. |
| Studio looks right, panel has trails or reversed grays | Check firmware, panel variant, middle-level mapping and a clean cycle. Avoid compensating in the source artwork until you have isolated the cause. |
