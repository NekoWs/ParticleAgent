# Five particle VFX recipes, from subtle vanilla effects to dramatic reality marbles

Match the recipe to the request. Use **Recipe 0** for understated vanilla effects and **Recipes 1–4** for spells or staged effects. Choose a shape and movement that fit the subject rather than defaulting to flat spinning rings.

---

## Recipe 0. Vanilla materials and subtle ambient effects (`texture particle:minecraft:*` + `glow none`)

- **When to use it.** The user asks for a vanilla aesthetic, subtle motion, no glow or Bloom, or an ambient effect such as a campfire, cauldron, anvil sparks, enchanting bookshelf glyphs, cherry blossoms, or dust kicked up by a sword.
- **Recommended starting point.** Block `pdraw particle emitter` for per-particle randomized drift and lifetime fades, or a minimal flat `emitter` or `bind`.
- **Three techniques.**
  1. **Match world lighting.** Use `glow none` for smoke, dust, steam, and falling leaves so they respond to nearby torchlight and skylight, going dark at night and warm by a fire. For flames or end rod sparks that need full brightness without washing out their color, use `glow normal` with a vanilla texture.
  2. **Use vanilla animated particle textures.** `texture particle:minecraft:campfire_cosy_smoke@10` for slowly rolling thick smoke, `particle:minecraft:flame` for flame, `particle:minecraft:soul_fire_flame` for soul fire, `particle:minecraft:enchant` for glyphs, `particle:minecraft:end_rod@8` for stardust, and `particle:minecraft:cherry_leaves@6` for falling cherry blossoms.
  3. **Add a slight thermal or wind disturbance.** In `tick`, add `0.0012 * sin(1.8 * time.s + py * 2.2)` to horizontal velocity so the smoke curls outward with height. Let `scale` grow from `0.7x` to `1.6x` as `particle.progress` advances, and fade `color.a` with `1 - smoothstep(0.48, 0.96, particle.progress)`. Keep the visible fade inside the particle lifetime.
- **Example.** `examples/materials/vanilla-campfire-cauldron.mcfunction`.

---

## Recipe 1. 3D microvoxel objects, sanctuaries, and reality marbles

- **When to use it.** The user asks for a dramatic altar, a summoned greatsword, a spellbook, a reality marble, or a three-dimensional sealing mechanism.
- **Recommended starting point.** Coordinate one or more `pdraw particle compose` commands. Add a self-terminating block `emitter` with `emit burst` if the whole area needs rising stardust or sparks.
- **Four layers.**
  1. **Start with a dominant dark mottled structure using `glow normal`.** Use `draw curve` with a pixel grid indexed by `sample.index` and `style square; glow normal;` to sculpt pillars, an enchanting table, a spellbook with turning pages, or a double-sided greatsword with a fine ridge. See [Aesthetics and micro-sculpting](aesthetic-and-micro-sculpting.md).
  2. **Carve a three-dimensional crown, crystal cage, or engraved paving with `draw grid + where`.** Use an implicit geometry equation (SDF) on a static grid to carve an octagram crown, hollow spherical opening, or compass slab by filtering rejected points. Keep the candidate grid coarse enough to fit the sampling budget before filtering. Wrap it in `repeat 1 as grp { transform rotate_y(...); draw grid ... }` to rotate it in 3D.
  3. **Use color spill and traveling energy.** Blend the light from the waking core and the impact flash into the inner pillar faces and the altar center by distance. Send periodic Gaussian pulses through channels or along energy cords.
  4. **Connect the climax and the staggered exit.** Drive the greatsword or core through the air with `1 - pow(1 - p, 4)`, add a damped rebound with `exp(-8*s)*sin(18*s)`, and finish the sudden stop with a ground shock ring. Stagger the exit by `0.15s` across space. Tilt the pillars outward as they break apart, close the spellbook, and send the swords skyward with `pow(q, 2.4)`, fading them at speed.
- **Examples.** `examples/showcases/astral-enchant-sanctuary.mcfunction`, `examples/showcases/reality-marble-sanctuary.mcfunction`, and `examples/sampling/grid-where-carving.mcfunction`.

---

## Recipe 2. Geometric sigils, rune paving, and mechanical ritual arrays

- **Recommended starting point.** One `pdraw particle compose` command.
- **Core layers.**
  1. **Trace the main structure stroke by stroke with `render ribbon`.** For polygons, starbursts, or segmented arcs, stagger the stroke starts using `1 - pow(1 - p, 3)` and `sample.u`. Place a moving bright `nib` at the tip of each stroke.
  2. **Add counter-rotating secondary rings and ticks.** Rotate adjacent layers in opposite directions at a speed ratio of `1.3–2.0x`. Leave dark gaps between rings and add a subtle breathing radius with `0.06 * sin(2.6 * sec)`.
  3. **Trigger a completion flash and release segments in sequence.** Flash a short central ring as soon as the outer ring closes. On exit, release segments one by one and accelerate them tangentially with `pow(q, 2.1)`. Fade them during the fastest part of the motion.
- **Examples.** `examples/formation/sequential-strokes.mcfunction`, `examples/motion/energy-conduit-pulse.mcfunction`, `examples/exit/tangential-fling.mcfunction`, and `examples/showcases/amber-seal.mcfunction`.

---

## Recipe 3. Explosions, spell impacts, and meteor strikes

- **Recommended starting point.** Use multiple flat `emitter` commands or combine `compose` with block `emitter`, sharing an impact time `t_boom`.
- **Timing.** Allocate 25% to charging and inward motion, 5–10% to the peak white flash, and 65–70% to the expanding shockwave and parabolic embers.
- **Core layers.**
  1. **Charge inward from an evenly sampled Fibonacci sphere.** Use `dy = 1 - 2 * (sample.index + 0.5) / sample.count; ring = sqrt(max(0, 1 - dy*dy)); phi = sample.index * 2.39996323;`. Accelerate the collapse toward the center before the impact and darken the perimeter for strong contrast.
  2. **Make a brief white-gold flash core.** Use 1–3 high-resolution soft points with `particledrawing:builtin/soft_dot_hd`. Peak in 2 ticks and fall off quickly over 0.3s to avoid washing out the screen.
  3. **Use a fast-expanding shock ring, with optional screen refraction.** Expand the radius rapidly using `1 - pow(1 - q, 3)` while narrowing the ring. Try `distortion 12` for the refraction ring. Add `dispersion` for color separation or `refraction_tint` to tint the refracted background, then check the effect against scene detail.
  4. **Layer parabolic sparks of varied size over dark smoke.** In a block emitter’s `init`, use `pow(rand01(4), 2.6)` to bias a continuous size range toward small sparks, or bucket a random value for distinct tiers. Apply damping and gravity in `tick`. Use `glow normal` or `glow none` on a dark gray smoke layer to bring out the heat of the core.
- **Examples.** `examples/motion/braking-expansion.mcfunction`, `examples/emitters/lifespan-curves.mcfunction`, and `examples/showcases/supernova-impact.mcfunction`.

---

## Recipe 4. Flowing light ribbons, energy tendrils, and projectile trails

- **Recommended starting point.** Use `compose` with `draw curve` and `render ribbon` for a flowing ribbon. For an arrow or flying-sword trail, use `pdraw particle bind` or flat `emitter` with `trail` or `trail_profile`.
- **Core formulas.**
  - **Choose a curve that fits the motion.** Use `bezier(p0, p1, p2, p3, sample.u)` for a cubic curve with explicit control points. For uneven point spacing, try `render ribbon max_gap 0.08` and inspect later poses. Adaptive sampling is estimated from the curve at tick zero, so an animated curve can stretch those intervals. Use fixed samples when a formula depends on sample indices.
  - **Hold the tendril's root steady while the tip swings.** Multiply the offset by `sample.u * sample.u * sin(k * sample.u - w * sec)`. This pins the root to its anchor and increases the swing toward the tip.
  - **Send pulses along the line.** Use `exp(-36 * pow(sample.u - (-0.15 + 1.30 * fract(sec / 1.2)), 2))` so the pulse enters and leaves the ends naturally without lingering light.
  - **Dissolve upward in a spiral.** Begin with a slight tremor, then accelerate particles upward and outward along a spiral. See `examples/exit/updraft-dissolve.mcfunction`.
- **Examples.** `examples/motion/anchored-wave.mcfunction`, `examples/exit/updraft-dissolve.mcfunction`, and `examples/emitters/stream-age-fountain.mcfunction`.
