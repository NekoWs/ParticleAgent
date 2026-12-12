# Visual Tuning, Material Contrast, and Troubleshooting (v5.2)

Once the command syntax works, use the measurable settings in this guide to fix washed-out white blobs, flat-looking materials, effects that clash with the vanilla style, or lines that flicker at a distance.

---

## 1. Screen-space conversion and microvoxel grid coverage

- **Estimate pixels per block**. At 1080p with a 70° vertical FOV, a block at a distance of `z` blocks covers approximately `ppb ≈ 771 / z` pixels.
- **Close gaps between voxel particles**. When using `draw curve` to build a solid `style square` surface that is `W` blocks wide and sampled across `N_x` columns, the distance between cell-centered samples is `step = W / N_x`. If the first and last points are on opposite edges, use `W / (N_x - 1)` for `N_x > 1`. Set the static `size` to **`1.05 * step ~ 1.18 * step`**. The 5–18% overlap closes background gaps in a column, enchanting table, or blade without obscuring the mottled texture of individual particles.

| Visual role | Typical `size` (viewing distance of 8–14 blocks) | Recommended material combination |
| --- | --- | --- |
| Vanilla smoke columns or steam clouds | `0.22–0.45` (grow to `1.6x` over their lifetime) | `texture particle:minecraft:campfire_cosy_smoke@10` + `glow none` |
| Fine microvoxel parts (book pages, blade edges, ancient swords) | `0.082–0.125` | `style square` + `glow normal` |
| Architectural voxel surfaces (stone pillars, enchanting tables, tiles) | `0.138–0.230` | `style square` + `glow normal` |
| Seamless solid dark or colored ribbons (prism spines, cape hems, ink strokes) | `0.090–0.160` | `render ribbon` + `glow normal` / `glow none` (limited miter joins keep the strip connected) |
| Sharp energy outlines or Gothic arch lines | `0.075–0.130` | `render ribbon` + `glow additive` (`emission 0.8–1.5`) |
| Individual sparks or drifting stardust | `0.060–0.160` (continuous bias toward small sparks with `pow(rand(37 + sample.ordinal), 2.6)` in `compose`) | `style square` or `soft_dot` + `glow additive` |
| Single central light core or singularity | `0.350–0.750` (only 1–3 particles) | `texture particledrawing:builtin/soft_dot_hd` + `glow additive` |

- **Spacing for continuous lines and distinct points**. A spacing of `<= 0.6x` the particle diameter reads as a continuous line, and a spacing of `>= 1.5x` reads as individual sparks. **A spacing of `0.8–1.3x` the diameter tends to look rough and broken**. Switch to `render ribbon` or adjust the spacing toward either range.

---

## 2. Choosing among the three `glow` modes and preventing washout

| Mode | Rendering behavior | Best uses | Tuning notes |
| --- | --- | --- | --- |
| **`glow none`** | Uses local skylight and block light with standard alpha blending | **Vanilla-style effects** such as smoke, dust, vapor, falling leaves, and suspended dust in dark places | Matches day, night, and cave lighting without adding glow |
| **`glow normal`** | Full-bright particles are visible at night. Uses ordinary alpha blending by default. Opaque texels can cover the background, while partial alpha and soft textures let it show through | **Solid objects and solid-color ribbons** such as obsidian, prism spines, Gothic pillars, dark steel blade spines, grimoire leather, and ink ribbons | Start near `alpha 1` for solid surfaces. Check overlapping translucent layers from several viewing angles |
| **`glow additive`** | Adds RGB contributions, pushing overlaps toward white | Energy ribbons, shockwaves, bright stroke tips, pulsing runes, and flying sparks | If overlap loses hue, lower alpha, reduce overlap or reserve emission for the focal layer. Check the result with the target Bloom and exposure settings |

- **Separate light, blending, and scene effects.** In `look`, an explicit `additive true/false` overrides the blend implied by `glow`. `emission` (0–8) adds Bloom independently of `glow`, while `light` (0–15) requests outward lighting in game. `depth_fade` (0–16) softens intersections with scene depth. `distortion` (0–32 pixels) refracts the background and can use `dispersion` and `refraction_tint` (0–1 each). Check scene-dependent effects in the intended game and preview paths.
- **Tune point count and material cost separately.** Dense sampling adds work even when particles overlap behind the silhouette. In `compose`, ordinary-blended ribbons and batches using scene materials such as refraction or emission use the standard path even when the command specifies `burst instanced`. Compare representative frames at the intended distance and resolution.
- **White core, colored edge, and thin halo for prominent light ribbons**. A single thick light ribbon can look like plastic. Along the same path, stack a narrow white core (`1x` width, high brightness, low saturation) and a main color strip (`2.2x` width, saturated main color, `alpha 0.55–0.75`).

---

## 3. Palettes for common themes (main hue, accent, and dark solid base)

For a solid focal object, start with a dominant hue, a smaller accent, and a dark `glow normal` base. Tune their relative area to the subject and background.

| Theme | Dark solid base with `glow normal` (RGB) | Main energy or core color (RGB) | Accent or highlight (RGB) |
| --- | --- | --- | --- |
| **Starforged enchantment / arcane altar** | Obsidian `rgb(0.06, 0.04, 0.11)..rgb(0.16, 0.10, 0.25)` | Starlight cyan `rgb(0.20, 0.92, 0.96)` | Gilded gold `rgb(1.00, 0.78, 0.30)` + crimson velvet `rgb(0.72, 0.14, 0.20)` |
| **Fire / lava forging** | Charred stone or dark smoke `rgb(0.12, 0.10, 0.09)` | Molten orange `rgb(1.00, 0.52, 0.12)` | White-hot core `rgb(1.00, 0.96, 0.84)` + dark red embers `rgb(0.55, 0.12, 0.04)` |
| **Divinity / golden law** | Antique bronze or dark brown stone `rgb(0.16, 0.12, 0.07)` | Radiant gold `rgb(1.00, 0.84, 0.42)` | Ivory `rgb(1.00, 0.99, 0.92)` |
| **Ice / aurora frost crystals** | Deep-ocean ice `rgb(0.07, 0.12, 0.22)` | Ice crystal blue `rgb(0.58, 0.90, 1.00)` | Cold white edge `rgb(0.96, 0.99, 1.00)` |
| **Void / abyssal shadow** | Void-black core `rgb(0.05, 0.02, 0.09)` | Violet electric arcs `rgb(0.52, 0.18, 0.88)` | Rift magenta `rgb(0.92, 0.45, 1.00)` (coverage <= 8%) |

> Color interpolation tip. Applying `mix` directly to complementary colors, such as cyan and deep red, creates a muddy gray midpoint. Interpolate through a bright warm white or gold, or make the transition band narrower. Use `hsv(h, s, v)` for an intentional saturated hue sweep. Hue wraps every turn (red at 0, green at 1/3, blue at 2/3), and saturation and value clamp to 0–1.

---

## 4. Troubleshooting by symptom

| Symptom | Root cause | Fix |
| --- | --- | --- |
| **The object looks like a glow stick and the sword, book, or pillar is unrecognizable** | Every particle uses `glow additive`, and the silhouette lacks changes in width | Use `style square; glow normal;` with a dark mottled base. Give the silhouette strong landmarks such as a flared crossguard or wider column capital. See [Microvoxel sculpting](aesthetic-and-micro-sculpting.md) |
| **A vanilla-style effect looks like a sci-fi laser** | Saturated `additive` geometry ribbons dominate the scene | Use `texture particle:minecraft:...` + `glow none` with a block-form `emitter` and subtle thermal drift |
| **Unexpected large opaque white squares appear** | The `render points` command omits `style soft_dot` or a `texture` | Specify `style soft_dot` or `texture particledrawing:builtin/soft_dot_hd` explicitly |
| **Parts float out of position or the book intersects the tabletop** | Heights were calculated and hard-coded separately in each layer | Define `let ped_y1 = 0.78; let book_y = ped_y1 + 0.58;` in the root scope and reference those values in every child layer |
| **The exit brakes in midair or disappears abruptly at the end** | The curve visibly brakes before the fade, or the particle expires while still visible | Use `pow(q, 2.2)` to accelerate the exit, fade to zero in motion over `q = 0.35..0.96`, and check that the last visible motion and residual fade finish inside the tick lifetime |
