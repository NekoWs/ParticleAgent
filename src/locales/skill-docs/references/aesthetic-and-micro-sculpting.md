# Visual Design with Few Particles: Microvoxel Sculpting and Motion

Many particle effects end up looking like an overexposed white orb or a few flat rings spinning in a familiar pattern. Ask a model for a sword, a Gothic pillar, an enchanting table, or a grimoire and it may replace the object with a circle or pile up thousands of identical light points until the object looks like a glow stick.

The underlying mistake is **treating resolution (particle count) as if it were recognizability (visual structure)**.

In a pixel and voxel world like Minecraft, the brain can identify objects with very little geometry. A vanilla block texture is only `16×16` pixels and the inventory icon for a diamond sword occupies fewer than **70 pixels**, yet players recognize it at a glance. Its pixels define **structural changes in the silhouette** and **boundaries between materials**.

This guide shows how to capture the **shape, material weight, and lifelike movement of a three-dimensional object with a few dozen to two hundred particles**.

---

## 1. Six fundamentals of shape and motion

### 1. Silhouette Inflections > Uniform Density

If you have 70 particles to draw a sword:

- **Uniform grid**. Put the particles in a glowing cyan rectangle measuring `5 × 14`. From far away it looks like a neon tube. Up close it looks like a glowing door panel.
- **Recognizable silhouette**. Concentrate the particles at **four points where the width changes sharply**:
  1. **Tip taper**. Across the first five rows, taper the width linearly from `100%` to `15%` to make the tip look sharp.
  2. **Crossguard flare**. A blade `0.26` blocks wide suddenly widens to `0.76` blocks at the guard, almost three times its width. Curve the wing tips toward the hilt by `0.14 * pow(abs(u), 1.6)`.
  3. **Grip bottleneck**. Immediately past the guard, narrow the silhouette into a thin cylinder with a radius of only `0.055` blocks to give the shape visual separation.
  4. **Pommel counterweight**. Widen the final four particles into a ball with a radius of `0.11` blocks.

**Result**. The progression from pointed tip to straight blade, flared guard with curved ends, narrow grip, and round pommel remains unmistakable even in an entirely black silhouette.

### 2. 7–2–1 Material Contrast: Albedo Segmentation

Effects often look washed out when **every particle uses `glow additive`**. Additive blending sums RGB in overlapping areas and quickly approaches pure white `(1, 1, 1)`, erasing edges, recesses, and inlays.

Start with a **7–2–1 material ratio** for a solid object, then adjust it to the composition.

- **70% dark solid base (`style square; glow normal;`)**. Use an opaque texture and keep alpha near 1 for strong background coverage. Vary the shade of each square with `mix(c_dark1, c_dark2, rand(seed + 29 * sample.index))` to suggest gritty obsidian, hard meteoric iron, or the grain of tanned leather on an old book cover.
- **20% secondary structural material (trim, fuller, or fabric)**. Examples include the crimson velvet hanging from an enchanting table, the darker fuller at the center of a blade, and gilded edging around a book cover.
- **10% focal highlights (gems, blade edges, or awakened runes)**. Reserve bright cyan-white or gold for the four corner diamonds, the gem in a crossguard, the two sharp edges of a blade, or flowing runes. Add a few separate `glow additive` particles where needed. **The dark, opaque base makes small highlights stand out without increasing their size.**

### 3. Micro-Depth Relief: Raise the surface by ±0.05 blocks

With a small particle budget, filling a volume wastes rendering time on invisible particles. A single plane at `z = 0` also breaks the illusion because it collapses to a thin line from the side.

**Build a two-sided shallow relief**:

- Draw two thin surfaces with `repeat 2 as face` and `fz_sgn = face.index == 0 ? 1 : -1`.
- Vary the normal offset along the horizontal coordinate: `z = fz_sgn * 0.055 * (1 - 0.65 * abs(u_x))`.
- A rise of only `±0.055` blocks at the center and a narrower profile at the edges make the two grids read as the **diamond-shaped ridge of a forged blade** when they rotate.

### 4. Hinge & Flex Micro-Kinematics

Even with the same few hundred particles, animation can look like a sliding texture or a living magical object. Convincing movement follows physical intuition:

- **Rotate rigid parts about real hinges**. A book opens by moving both covers around the same spine axis at `x = 0` through angles of `±b_open`. Scaling from `scale 0` to `scale 1` cannot reproduce that motion. A collapsing column should lean farther outward at the top than at the base, as in `tilt_out = p_fall * v_h * 1.65`, so it feels like stone toppling and breaking instead of disappearing in place.
- **Give flexible parts an arch under load**. Pages, ribbons, and wings bend as they move. Adding `0.11 * sin(PI * uw) * sin(PI * flip_p)` along the normal of a turning page gives a few dozen square particles the spring of paper.

### 5. Fake Bounce Light / Color Spill

Dark stone pillars or an enchanting table should look like they share a space with a glowing grimoire or a sword falling from above. Simulate directional bounce light directly in the dark material's `look` block to avoid the cost of dynamic block lighting:

- The center of the enchanting table top is closest to the grimoire. Mix in 25–45% of the cyan-gold glow with Gaussian falloff `exp(-3.2 * (ux*ux + uz*uz))`.
- On each surrounding pillar, mix the central burst `inward * slam_flash` into only `mface.index == 0`, the face toward the center. Leave the other three faces cool and dark.

Light on inward-facing and nearby surfaces gives the viewer enough cues to infer three-dimensional lighting.

### 6. Purposeful Behavior > Gratuitous Rings

After sculpting a subject, surrounding it with several layers of unrelated petal curves, spinning armillary rings, or screen-filling rays can break up the silhouette and make the action hard to read.

**Before keeping a peripheral layer, ask whether its motion serves a clear physical or narrative purpose.**

- **Keep motion that supports the subject**:
  - **Show where the object comes from**. At the entrance, use discrete construction particles that accelerate from the surroundings toward key points and assemble the framework.
  - **Convey impact weight**. When a clasp snaps shut or a giant sword strikes the ground, dislodge a dozen or so distinct sparks from the seams. Slow them with air resistance and pull them down with slight gravity.
  - **Show the force field responding**. Place sparse rising dust in the negative space around the subject in three size tiers (70% small grains, 22% medium grains, and 8% prominent star points). Tint them with the spill from nearby surfaces. Push them outward as the object charges or comes apart, then make them tremble and draw inward slightly when it locks in place.
- **Remove motion without a clear role**. Floating petal rings, filler magic circles, and continuous ribbons that fly across the screen without fitting the subject's geometry or responding to its forces distract from the effect.

---

## 2. Four worked examples and reusable microvoxel techniques

These four techniques come from complete showcases. The code fragments illustrate parts of the compositions and use values defined by their surrounding blocks. See `examples/showcases/astral-enchant-sanctuary.mcfunction` and `examples/showcases/reality-marble-sanctuary.mcfunction`.

### Example 1: A 68-particle ancient sword angled into the ground (3×18 blade and 14 particles for the guard and hilt)

Use just **68 particles with `style square; glow normal;`** (54 for the blade and 14 for the guard and hilt) to populate a sword graveyard with dozens of solid ancient swords in different poses, each with a raised blade ridge and a bronze guard.

```text
# Blade (3 columns × 18 rows = 54 particles): dark iron spine in the middle, cool bright edges on both sides, and a tapered tip
let b_idx = sample.index; \
let b_ix = mod(b_idx, 3) - 1; \
let b_iy = floor(b_idx / 3); \
let s_len = b_iy * 0.125; \
let b_w = b_ix * 0.085 * clamp(b_iy / 3.0, 0.25, 1.0); \
draw curve vec3(gx + s_len * sin(tilt) * ux + b_w * tx, gy + s_len * cos(tilt), gz + s_len * sin(tilt) * uz + b_w * tz) render points samples 54 { \
  look { \
    let ix = mod(sample.index, 3) - 1; \
    let is_spine = 1 - step(0.5, abs(ix)); \
    let dark_iron = mix(rgb(0.11, 0.13, 0.20), rgb(0.18, 0.22, 0.32), rand(401 + 13 * sample.index)); \
    let edge_metal = rgb(0.38, 0.72, 0.88); \
    color = mix(edge_metal, dark_iron, is_spine); \
    alpha = 0.95; size 0.115; style square; glow normal; \
  } \
} \
# Guard, grip, and pommel (only 14 particles): the first 9 spread out and curl into the guard, while the remaining 5 extend vertically into the grip and cyan-gold pommel
let h_idx = sample.index; \
let is_grip = step(8.5, h_idx); \
let gd_u = is_grip > 0.5 ? 0 : (h_idx - 4) * 0.095; \
let h_len = 2.25 + (is_grip > 0.5 ? (h_idx - 8) * 0.11 : 0); \
draw curve vec3(gx + h_len * sin(tilt) * ux + gd_u * tx, gy + h_len * cos(tilt) + abs(gd_u) * 0.10, gz + h_len * sin(tilt) * uz + gd_u * tz) render points samples 14 { \
  look { \
    let is_pom = step(12.5, sample.index); \
    color = mix(rgb(0.72, 0.52, 0.18), rgb(0.22, 0.90, 0.98), is_pom); \
    alpha = 0.96; size 0.118; style square; glow normal; \
  } \
}
```

- **Scale up for a close-up hero sword (around 500 particles)**. Expand the blade to `7×30` on each face and add a diamond-shaped ridge with `±0.055` depth and a `wave` pulse traveling along the edges. You can even shift the two central columns apart by `slot_open * 0.19` along the middle of the blade to cut an **open slot** with a golden energy spine suspended in it.

### Example 2: A weighty Gothic stone column with 72 particles per face

A column reads as architecture when its profile and lighting vary from top to bottom and from face to face. With three features and only `4×18 = 72` particles per face, you can build a temple colonnade:

1. **Flared, load-bearing capital and base**. With `cap_w = 1 + 0.28 * (step(0.88, v_h) + (1 - step(0.11, v_h)))`, the top and bottom two rows widen by 28% and pick up antique bronze-gold trim.
2. **Energy channel along the center**. Assign the middle two of the four pixel columns (`abs(f_ix - 1.5) < 1`) to `channel` midshaft. Send a Gaussian pulse `exp(-26 * pow(v_h - fract(0.75 * sec), 2))` up the column from the ground toward the pointed vault.
3. **Directional lighting on the inward face**. `inward = step(pface.index, 0.5)` applies the impact flash only to the first face, which faces the temple center. The remaining three faces stay dark and mottled like basalt, giving the column visible depth without extra lighting.

### Example 3: A recognizable Minecraft enchanting table with 144 particles on top and 72 on a side

An imported texture is unnecessary. A `12×12` grid on top and **four semantic masks based on Manhattan distance `manh = abs(ux) + abs(uz)`** establish the blocks and materials:

1. **Mottled obsidian base**. Cover the plinth with dark purple-black noise from `mix(rgb(0.06, 0.04, 0.11), rgb(0.16, 0.10, 0.25), rand(sd))`.
2. **Crimson diamond-shaped cloth**. `is_cloth = 1 - smoothstep(0.42, 0.45, manh)` cuts a 45° crimson diamond into the middle of the tabletop. On the four vertical sides, `step(1.0 - vy, 0.52 * max(0, 1 - abs(ux) / 0.30))` creates downward-pointing triangular folds.
3. **One-pixel gilded trim**. Use `is_gold_trim` to follow the edge of the cloth over `manh ∈ [0.39, 0.50]`.
4. **Pulsing diamonds on the four corners**. Restrict `is_dia` to the corners (`abs(ux) >= 0.28 && abs(uz) >= 0.28 && manh >= 0.66`) and add a soft pulsing cyan-white highlight.

### Example 4: A 270-particle grimoire that floats, opens, turns an arched page, and lights its runes

Five simple point grids form the book. The left and right covers use `63×2`, the two static page blocks use `48×2`, and the turning page uses `48`, for **270 particles** in total.

- **Spine hinge and reading angle**. First calculate the open book's local coordinates `(lx, ly, lz)` around the spine. Tilt the entire book `0.44 rad` around the X axis (about 25° upward) so the viewer can see the open pages. Finally, turn the book slowly around the Y axis with `b_yaw`.
- **Subtle rise in the static pages**. When a real book lies open, its pages curve up on either side of the spine. Give them thickness with `ply = (0.04 + p_uw * 0.44) * cos(pg_ang) + 0.04 * sin(PI * p_uw)`.
- **Recurring page turn with a bend through the air**:
  ```mcfunction
  let flip_p = fract(max(0, sec - 1.65) / 0.88); \
  let flip_ang = (1 - 2 * smoothstep(0.08, 0.92, flip_p)) * max(0.08, b_open - 0.12); \
  let fp_uw = (mod(sample.index, 6) + 0.5) / 6; \
  let fp_vh = (floor(sample.index / 6) + 0.5) / 8 - 0.5; \
  let fp_arch = 0.11 * sin(PI * fp_uw) * sin(PI * flip_p); \
  let flx = (0.03 + fp_uw * 0.43) * sin(flip_ang) * b_scale; \
  let fly = ((0.03 + fp_uw * 0.43) * cos(flip_ang) + fp_arch) * b_scale;
  ```
  Every `0.88` seconds, one page rises gently from the right page block, arches through the air, and settles on the left. During the effect's climax, alternating lines of ink on the stationary parchment (`mod(ih, 2)`) catch flowing cyan-gold light.

---

## 3. Three questions before sculpting a new object

Before drawing a **lantern, hourglass, throne, mechanical wings, potion cauldron, dragon skull, or floating bell tower**, answer these three questions. A few dozen particles can then carry much of the shape and motion:

1. **What are the three strongest changes in width, mass, or negative space?** A lantern has a narrow hanging loop, a projecting octagonal roof, a bright hollow chamber, and a heavy base. An hourglass has wide round wooden end caps, four outer posts, a very narrow glass waist, and a thin stream of falling sand.
2. **What makes up the 70% dark base, 20% structural trim, and 10% focal highlights?** Use deep mottled colors and `glow normal` to give the base solid coverage. Save the brightest color for the candlewick, falling sand, soul fire in an eye socket, or blade edge.
3. **What part has a hinge or flexes as it moves?** A lantern hook can sway like a pendulum, a mechanical wing can flap with a bend that travels from root to tip after a delay, and a cauldron's liquid surface can ripple as bubbles rise and steam curls upward. Animate one such detail convincingly to make the whole object feel alive.
