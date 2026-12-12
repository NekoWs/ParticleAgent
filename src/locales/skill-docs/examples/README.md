# Particle VFX Example Library (59 runnable `.mcfunction` files)

This library contains **51 focused examples** covering authentic vanilla `glow none` effects, geometry, sampling and carving, formation, motion, exits, materials, and emitters. It also contains **8 complete multistage showcases**, including **Astral Enchanting Sanctuary, with a luminous tome that turns pages and a greatsword of judgment**, and **Reality Marble: Temple of Falling Stars and Ten Thousand Swords**. All timestamps are in seconds. The command field `life` uses ticks (`20 ticks = 1s`). All built-ins use the current dot namespaces (`sample.*`, `time.*`, `particle.*`).

> **Usage**. Open the minimal example that matches the requested style and the technique you need. Reuse its scope structure and formulas as needed.

## Find an example by effect

| Effect | Directory |
| --- | --- |
| **Micro-voxel altars (enchanting tables, turning tomes, stone columns, greatswords, and reality marbles)**, spatial gateways, armillary spheres, and supernova bursts | [showcases/](showcases/) |
| **Authentic vanilla smoke and sparks (`texture + glow none`)**, ribbons vs. points, white cores with soft halos, bloom levels, depth fade, and refraction | [materials/](materials/) |
| **Adaptive curves, hollow 3D sculpture with `grid + where`**, seams in closed rings, spacing and size, glyph point budgets, and `repeat` vs. `along path` | [sampling/](sampling/) |
| Sequential strokes, luminous tips, staggered groups, closure handoffs, radial assembly, and **hinged unfolding** | [formation/](formation/) |
| **Energy pulses and overshoot-and-rebound locking**, anchored waves, braking expansion, counter-rotating rings, and orbiting trails | [motion/](motion/) |
| **Inward collapse, staggered tangential fling, cascading unravel, reverse strokes, and spiraling updraft**, plus fading before expiry | [exit/](exit/) |
| Randomized orbits, per-tick spring state, continuous fountains, delayed emission windows, lifespan curves, and template arguments | [emitters/](emitters/) |
| Nested gear arrays, tangential cantilevers, local `look` overrides, transform order, and separate guides | [composition/](composition/) |
| Straight segments, arcs, polygons, mirrored curves, and paired helices | [geometry/](geometry/) |

## Showcases (complete sequences and micro-voxel sculpture)

| File | Theme, modeling, and motion | Key times (seconds) | Preview |
| --- | --- | --- | --- |
| [showcases/pdraw-prism-logo-3d.mcfunction](showcases/pdraw-prism-logo-3d.mcfunction) | **Official ParticleDrawing (.pdraw) 3D Prism Logo (one `compose`)**. Seamless spine with native non-additive `render ribbon + glow normal` and limited miter joins, three rails of chamfered block beams, transparent dark crystal windows, a counter-rotating octahedron and hidden red-blue double-helix core, four sets of discrete particles with distinct roles, and a 42-particle `.pdraw` signature. | 0.30 / 1.28 / 2.38 / 4.45 / 5.22 / 8.45 | Official flagship example |
| [showcases/astral-enchant-sanctuary.mcfunction](showcases/astral-enchant-sanctuary.mcfunction) | **Astral Enchanting Sanctuary (2,672 particles in one `compose`)**. A `12×12×6` 3D enchanting table with four materials, four rune obelisks lit from the center, a **270-particle 3D tome with hinged covers, arched turning pages, and glowing ink**, a `grid+where` star crown, and a plunging greatsword of judgment with a double-sided diamond ridge. | 0.75 / 2.10 / 3.35 / 4.80 / 7.15 | Micro-voxel showcase |
| [showcases/reality-marble-sanctuary.mcfunction](showcases/reality-marble-sanctuary.mcfunction) | **Reality Marble: Temple of Falling Stars and Ten Thousand Swords (8,261 particles, 5 coordinated commands, 22×13.5 blocks)**. A `grid+where` compass flagstone floor, eight energy-conducting Gothic columns with flared bases and pointed arches, **16 tilted ancient swords of 68 particles each and 12 suspended blades**, three-axis celestial gears, an 11.5-block-long hollow slotted sword, and a self-terminating stardust `emitter`. | 1.10 / 2.80 / 4.45 / 6.50 / 9.10 | Full-scene reality marble showcase |
| [showcases/gilded-hexagram.mcfunction](showcases/gilded-hexagram.mcfunction) | **Gilded Hexagram**. Sequential strokes form the sigil, the inner and outer rings hand off to a brief peak, and the structure unlocks and contracts. | 0.50 / 2.96 / 5.40 / 9.28 / 10.10 | [Filmstrip](showcases/previews/gilded-hexagram.jpg) |
| [showcases/amber-seal.mcfunction](showcases/amber-seal.mcfunction) | **Amber Seal**. Six seal plates, scale markings, a double-cone core, an impact ring at closure, and an exit along separate paths out of the plane. | 1.20 / 3.75 / 4.16 / 7.80 | [Filmstrip](showcases/previews/amber-seal.jpg) |
| [showcases/prismatic-gate.mcfunction](showcases/prismatic-gate.mcfunction) | **Prismatic Gate**. Three staggered hexagonal frames, connecting ribs, a pulse through the passage, and hinged side panels. | 0.80 / 2.25 / 4.10 / 8.65 | [Filmstrip](showcases/previews/prismatic-gate.jpg) |
| [showcases/armillary-orbits.mcfunction](showcases/armillary-orbits.mcfunction) | **Armillary Orbits**. Six inclined orbital groups moving at different speeds, with three layers of guide ribbons and scale markings. | 0.60 / 2.05 / 4.10 / 6.34 | [Filmstrip](showcases/previews/armillary-orbits.jpg) |
| [showcases/supernova-impact.mcfunction](showcases/supernova-impact.mcfunction) | **Supernova Impact**. Eight components share an ignition point in time: contraction → white flash → expanding shell → directional jets → embers. | 0.80 / 1.10 / 1.45 / 2.25 / 6.40 | [Filmstrip](showcases/previews/supernova-impact.jpg) |

## Materials (including authentic vanilla `glow none` effects)

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [materials/vanilla-campfire-cauldron.mcfunction](materials/vanilla-campfire-cauldron.mcfunction) | **Authentic vanilla smoke**. `campfire_cosy_smoke@10` and **`glow none`** use real world lighting. The smoke meanders upward with thermal drift, expands, and dissipates without bloom. | 0.50 / 1.60 / 3.40 |
| [materials/points-versus-ribbon.mcfunction](materials/points-versus-ribbon.mcfunction) | Compare a row of points with a continuous ribbon at the same sample count. | 1.00 |
| [materials/additive-core-and-halo.mcfunction](materials/additive-core-and-halo.mcfunction) | Use a thin bright core and a wide soft halo to give a ribbon distinct layers. | 1.10 |
| [materials/emission-hierarchy.mcfunction](materials/emission-hierarchy.mcfunction) | Compare three levels of `emission` at equal color and size. | 1.00 |
| [materials/animated-palette.mcfunction](materials/animated-palette.mcfunction) | Shift from cyan blue to orange while controlling fade independently. | 0.55 / 1.48 / 2.35 |
| [materials/world-depth-fade.mcfunction](materials/world-depth-fade.mcfunction) | Depth fade across a wall edge (requires Minecraft). | 1.00 (in Minecraft) |
| [materials/world-refraction.mcfunction](materials/world-refraction.mcfunction) | Refraction, dispersion, and tinting against a textured background (requires Minecraft). | 1.20 (in Minecraft) |

## Sampling and 3D carving with `where`

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [sampling/adaptive-aurora.mcfunction](sampling/adaptive-aurora.mcfunction) | **[Aurora ribbons](sampling/previews/adaptive-aurora.jpg)** use `bezier` and `max_gap` to share a sampling layout across three ribbons. `hsv` colors the strands and `scale` shapes the moving crests. | 0.90 / 2.40 / 3.90 / 5.28 |
| [sampling/grid-where-carving.mcfunction](sampling/grid-where-carving.mcfunction) | **Carve a hollow 3D armillary cage with `draw grid` and `where (sample.pos...)`**. A spherical shell with round openings on six faces uses `glow normal` for normal blending. Two inner rings counter-rotate. 557 particles. | 0.35 / 1.80 / 3.55 |
| [sampling/closed-ring-seam.mcfunction](sampling/closed-ring-seam.mcfunction) | See how matching the appearance at both endpoints affects the seam of a closed ring. | 1.00 |
| [sampling/glyph-sample-budget.mcfunction](sampling/glyph-sample-budget.mcfunction) | Compare the readability of the same glyph at 21 and 96 points. | 1.00 |
| [sampling/glyph-sample-order.mcfunction](sampling/glyph-sample-order.mcfunction) | Reveal a glyph in batches following point order. | 0.55 / 1.25 / 2.15 |
| [sampling/nonuniform-sampling.mcfunction](sampling/nonuniform-sampling.mcfunction) | Concentrate samples toward one end by remapping the parameter. | 1.00 |
| [sampling/point-spacing-and-size.mcfunction](sampling/point-spacing-and-size.mcfunction) | Compare the effects of tighter spacing and larger dots on line continuity. | 1.00 |
| [sampling/repeat-versus-along.mcfunction](sampling/repeat-versus-along.mcfunction) | Compare a straight row that includes the endpoint with a closed ring that distributes points evenly without duplicating the seam. | 1.00 |

## Formation

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [formation/sequential-strokes.mcfunction](formation/sequential-strokes.mcfunction) | Draw a diamond one stroke at a time with an edge delay and stroke progress from `sample.u`. | 0.65 / 1.55 |
| [formation/bright-pen-tip.mcfunction](formation/bright-pen-tip.mcfunction) | Move a narrow highlight along the curve and through the change in direction. | 0.65 / 1.15 |
| [formation/group-stagger.mcfunction](formation/group-stagger.mcfunction) | Use the index remainder to stagger three groups of strokes. | 0.45 / 0.90 |
| [formation/closure-handoff.mcfunction](formation/closure-handoff.mcfunction) | Expand and light the inner circle when the outer ring finishes closing. | 0.85 / 1.48 |
| [formation/radial-assembly.mcfunction](formation/radial-assembly.mcfunction) | Join segments from different heights and radii into a wheel. | 0.45 / 1.18 |
| [formation/hinge-unfold.mcfunction](formation/hinge-unfold.mcfunction) | Stagger blades as they hinge around their roots into a shared plane. | 0.50 / 1.30 |

## Motion and timing

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [motion/energy-conduit-pulse.mcfunction](motion/energy-conduit-pulse.mcfunction) | **3D energy conduction with a pulsing base**. The traveling pulse makes the upper ring flash and expand on contact. | 0.80 / 1.80 / 2.80 |
| [motion/kinetic-overshoot-lock.mcfunction](motion/kinetic-overshoot-lock.mcfunction) | **Speed contrast with overshoot and rebound**. Rush into place, overshoot slightly, and settle sharply. | 0.35 / 0.58 / 0.85 |
| [motion/anchored-wave.mcfunction](motion/anchored-wave.mcfunction) | Anchor the root and increase the wave amplitude toward the tip along the stroke. | 0.25 / 0.68 / 1.10 |
| [motion/braking-expansion.mcfunction](motion/braking-expansion.mcfunction) | Expand a shock ring rapidly at first, then brake to a stop. | 0.32 / 0.52 / 0.90 |
| [motion/counter-rotating-rings.mcfunction](motion/counter-rotating-rings.mcfunction) | Rotate two rings in opposite directions at different speeds. | 0.40 / 1.20 / 2.10 |
| [motion/orbiting-tail.mcfunction](motion/orbiting-tail.mcfunction) | Keep the orbiting point and fading trail continuous as they pass the guide origin. | 0.20 / 0.55 / 1.30 |
| [motion/staggered-lift.mcfunction](motion/staggered-lift.mcfunction) | Lift and lower neighboring instances in sequence. | 0.45 / 0.85 / 1.25 |
| [motion/traveling-highlight.mcfunction](motion/traveling-highlight.mcfunction) | Move a narrow highlight along samples while keeping the geometry fixed. | 0.60 / 1.35 / 2.10 |

## Exit dynamics

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [exit/vortex-implosion.mcfunction](exit/vortex-implosion.mcfunction) | **Inward collapse with angular momentum**. Expand slightly in anticipation, then accelerate inward, spin faster, and converge in a central ring flash. | 0.70 / 1.25 / 1.65 / 1.92 |
| [exit/tangential-fling.mcfunction](exit/tangential-fling.mcfunction) | **Staggered tangential fling**. Release the segments clockwise in sequence, accelerate along the tangent, and fade at high speed. | 0.65 / 1.25 / 1.70 |
| [exit/cascade-unravel.mcfunction](exit/cascade-unravel.mcfunction) | **Top-down cascade**. Collapse the top ring, break the column of light, then lift and fling the base. Overlap the layers for a continuous exit. | 0.70 / 1.25 / 1.55 / 1.85 |
| [exit/reverse-unwrite.mcfunction](exit/reverse-unwrite.mcfunction) | **Reverse a stroke with a glowing hot tip**. Accelerate backward along the path, leaving the receding endpoint bright. | 0.65 / 1.15 / 1.55 |
| [exit/updraft-dissolve.mcfunction](exit/updraft-dissolve.mcfunction) | **Spiraling updraft dissipation**. Start with a subtle destabilizing wobble, then spiral upward faster and disperse. | 0.65 / 1.15 / 1.65 (view obliquely) |
| [exit/fade-before-recycle.mcfunction](exit/fade-before-recycle.mcfunction) | **Fade to zero while still moving**. Fade in sync with accelerating dispersal so particles have fully cleared 0.4 seconds before `life` expires. | 0.85 / 1.65 / 2.05 |

## Emitters

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [emitters/burst-seeded-orbit.mcfunction](emitters/burst-seeded-orbit.mcfunction) | `init` fixes the random parameters and `frame` advances the orbit. | 0.40 / 1.40 |
| [emitters/state-tick-spring.mcfunction](emitters/state-tick-spring.mcfunction) | `state` and `tick` integrate position and velocity each tick from the previous state. | 0.35 / 0.85 / 1.45 |
| [emitters/stream-age-fountain.mcfunction](emitters/stream-age-fountain.mcfunction) | `emit stream` creates a continuous fountain and `particle.progress` fades each particle over its lifespan. | 0.20 / 1.00 |
| [emitters/delayed-window-burst.mcfunction](emitters/delayed-window-burst.mcfunction) | Use flat `window` for a delayed burst with `sample.ordinal` and `particle.ageTicks`. | 0.40 / 0.60 / 1.00 |
| [emitters/lifespan-curves.mcfunction](emitters/lifespan-curves.mcfunction) | Make a flashing core with `size_curve` and `alpha_curve`. | 0.10 / 0.55 |
| [emitters/template-arguments.mcfunction](emitters/template-arguments.mcfunction) | Reuse a ripple with arguments supplied through `template` and `use`. | 0.60 |

## Composition

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [composition/nested-repeat-clockwork.mcfunction](composition/nested-repeat-clockwork.mcfunction) | The outer repeat arranges the rings and sets their rotation. The inner repeat places the teeth. | 0.45 / 1.35 |
| [composition/orbiting-tangent-cantilevers.mcfunction](composition/orbiting-tangent-cantilevers.mcfunction) | Attach each cantilever to a circular guide and angle it along the local tangent. | 0.60 / 1.50 |
| [composition/look-overrides.mcfunction](composition/look-overrides.mcfunction) | Override inherited color, size, or glow on individual child primitives. | 0.70 |
| [composition/transform-order.mcfunction](composition/transform-order.mcfunction) | Change rotation order to get different orientations. | 0.55 / 1.55 |
| [composition/separate-local-guides.mcfunction](composition/separate-local-guides.mcfunction) | Give each of two independent child scopes its own guide and cursor. | 0.75 / 1.40 |

## Geometry

| File | Main technique | Suggested frames (seconds) |
| --- | --- | --- |
| [geometry/straight-and-arc.mcfunction](geometry/straight-and-arc.mcfunction) | Join a straight segment and a quarter-circle arc at a shared endpoint. | 0.80 |
| [geometry/polygon-outline.mcfunction](geometry/polygon-outline.mcfunction) | Connect the points at neighboring polar angles into a pentagon and mark its vertices. | 0.90 |
| [geometry/mirrored-curves.mcfunction](geometry/mirrored-curves.mcfunction) | Generate mirrored wings with one curve formula. | 0.90 |
| [geometry/signed-path-arcs.mcfunction](geometry/signed-path-arcs.mcfunction) | Carry forward and reverse arcs across the guide origin with their bright endpoints facing opposite ways. | 0.90 |
| [geometry/paired-helices.mcfunction](geometry/paired-helices.mcfunction) | Pair helices with a phase offset, a set pitch, and transverse markers. | 0.90 |

For preview and export commands, see the [ParticleViewer Preview and Verification Guide](../references/preview-and-verify.md). For recognizable shapes with a small particle budget, see [Aesthetics and Micro-Voxel Modeling](../references/aesthetic-and-micro-sculpting.md).
