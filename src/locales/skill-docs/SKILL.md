---
name: design-particle-vfx
description: Design, write, tune, and validate Minecraft ParticleDrawing effects in v2 commands, .mcfunction files, and data packs. Choose vanilla particles, physics-based emitters, ribbons, hollow sculptures, or multistage 3D sequences and verify them with ParticleViewer.
---

# Particle VFX Design (Design-Particle-VFX v5.3)

ParticleAgent revision for ParticleDrawing `1.0.36-ALPHA` and the bundled ParticleViewer. Check the target game version first. For `1.0.34-ALPHA`, use explicit `at ~ ~ ~`, fixed `samples`, `rgb`, and basic arithmetic. Avoid relying on newer `max_gap`, `hsv`, and `bezier` support.

## 1. Choose techniques for the brief

Identify the subject, viewpoint, timing, and details that need to survive. Respect the requested style, dimensions, and budget. Combine these starting points as needed.

| Brief | Design priorities | Techniques |
| --- | --- | --- |
| **Vanilla, ambient, understated, or bloom-free** | Match the scene with texture, drift, and dissipation | `texture particle:minecraft:<texture_name>`, `glow none`, gravity and damping in a block `emitter`. Check lighting in the game. |
| **Explicitly a 2D ground sigil, a minimalist 0.3s slash, or a simple geometric shape** | **Honor the requested dimensions and duration.** Refine line weight, stroke-tip easing, and the fade during motion. | A single compact `compose` or `draw` with 1-2 clearly differentiated layers and no extra decoration |
| **Open brief or large scene** | Find the silhouette and primary motion in the subject, then choose a flat, spatial, or mixed composition. | Layer the motion with negative space and staggered timing. Try `glow normal` for shadows and `glow additive` for energy peaks, or convey material and inertia with just a few particles. |

## 2. Construction and verification checklist

The first seven entries cover syntax shared by the game and the bundled preview. The last three cover composition, timing, and delivery.

| # | Recommended construction | Checks |
| --- | --- | --- |
| 1 | `draw <primitive> [offset ...] [where (...)] render <points\|ribbon> [samples <N>\|max_gap <gap>] [seam duplicate] [{ look { ... } }]` | `where` only works on points. The preview accepts only `look` in the trailing `draw` block. Put local `let` declarations inside `look` or define geometry variables before `draw`. |
| 2 | `look { size 0.12; scale = 0.2 + sin(PI * sample.u); }` | `size` takes a positive numeric literal. Animate dot size or ribbon width directly with `scale = ...` in `compose`. |
| 3 | Use **`repeat 1 as <name> { transform ...; draw ... }`** to create an independent local transform scope in `compose`. | Using a bare `{ transform ...; draw ... }` block in `compose`. |
| 4 | A grid uses `render points` and derives its count from bounds and `step`. Supply `samples` elsewhere, or use `max_gap` on curves. Only circles take `seam duplicate`. | A `ribbon` needs at least two points and accepts `glow normal`, `none`, or `additive`. Adaptive sampling uses the tick-zero shape. Keep it extended and use `alpha` for reveals. |
| 5 | When specifying `glow`, choose `additive`, `normal`, or `none`. Request terrain lighting separately with `light <1..15>`. | Additive blending does not illuminate terrain automatically. Normal blending does not guarantee full occlusion. |
| 6 | Use `style soft_dot` for softness, `style square` for voxels, or `texture particle:minecraft:<name>` for vanilla particles. Use finite `alpha` for visibility. | Guard division, square roots, and inverse trig inputs. Fix NaN and Inf reported by ParticleAgent even if the renderer skips those points. |
| 7 | Use `time.s`, `sample.u`, `sample.index`, `sample.ordinal`, and `sample.count` in `compose`. Block emitters also expose `particle.ageTicks` and `particle.progress`. | `sample.pos` is available only inside a static `where`, which cannot read `time.*`. Define short names such as `u` and `t` before using them. |
| 8 | **Share anchors with root-scope `let` constants.** Connected parts such as tabletop and tome, column and arch, or blade and guard should use the same root heights and radii. | Hardcoding per-layer offsets leads to disconnected floating parts or inner and outer layers intersecting. |
| 9 | Time a finite exit to complete the intended fade before recycling. Match position, speed, and brightness across a loop boundary. | Check short bursts and endings frame by frame. Keep deliberate cuts or holds. |
| 10 | After editing in ParticleAgent, read the embedded ParticleViewer validation result and fix errors before delivery. Vision models can inspect poses and timing with `snapshot`. | Offline, use ParticleViewer `validate` and `render`. In-game `dryrun` is a preflight check. Verify scene lighting in the game and state what was tested. |

## 3. Make an object recognizable with only a few dozen particles

Particle objects can turn into a glowing blur or an unreadable mosaic even at high density. Viewers recognize a shape from silhouette changes, light and dark material regions, subtle thickness, and joint movement. These six techniques can make a sword, stone column, enchanting table, or glowing 3D book with turning pages recognizable with a few dozen to a couple of hundred particles.

1. **Concentrate particles where the silhouette changes (Silhouette Inflections).**
   - Even 500 particles make a uniform glowing rod look like a fluorescent tube. **Taper the last 20% of the sword point (`taper`), flare the guard 3× as wide with slightly upturned ends (`pow(abs(u), 1.6)`), abruptly narrow the grip, and add a round counterweight to the pommel.** A sword of **68 particles** then reads as an ancient blade from ten meters away.
   - For a column, flare the base and capital by `28%` over the outer 11% at each end. The shape reads as a weight-bearing stone column instead of a plastic pipe.
2. **Use a 7-2-1 distribution of materials and brightness (Material Albedo Segmentation).**
   - Try a **70% dark base** (`glow normal` with `rand(seed)` variation), **20% trim**, and **10% highlights**. Adjust the proportions for the subject and background while keeping the silhouette legible.
   - `glow normal` uses normal blending. Translucent surfaces still reveal the background. Check overlap from an oblique view, then adjust spacing, opacity, and color.
3. **Add ±0.05 blocks of relief to a thin surface (Micro-Depth Relief).**
   - Skip the interior fill. For a blade, use two `7×30` point grids, offset them by `±0.055` blocks along the normal, and keep the central ridge thicker than the cutting edges (`1 - 0.65 * abs(ix) / 3`). From an oblique angle, this produces the diamond-section ridge of a forged blade.
4. **Give rigid parts a hinge and flexible parts a bend (Hinge & Flex Micro-Kinematics).**
   - Joints and flex give motion more character than translating or scaling the whole object. For a 3D tome of **270 particles** across three layers (`63×2` for covers, `48×2` for static pages, and `48` for the turning page), hinge the covers and book block around the same spine axis (`±b_open`). Simulate air resistance on the turning page with `0.11 * sin(PI * uw) * sin(PI * flip_p)`. The page arches most when it is upright halfway through the turn and flattens as it settles on the other side.
5. **Simulate bounced light with color spill (Fake Bounce Light / Color Spill).**
   - Blend the central burst's cyan-gold spill onto the **inward-facing surfaces (`inward`)** of four stone columns while keeping their outer faces cool and dark. Light the enchanting table's top from the tome and greatsword above it, weighting the light by distance from center with `exp(-3.2 * r²)`. The shared lighting locates the separate particle layers in the same space without ray tracing.

6. **Give each moving element a purpose (Purposeful Choreography > Gratuitous Clutter).**
   - Each layer needs a reason to move. Inward convergence shows an object coming together, damped sparks can fall from a mechanism locking into place or an impact, and secondary particles can drift in response to the subject's force field and color.
   - When the main sculpture already has enough depth and detail, leave open space around it. A few dozen discrete particles that pulse and respond to the action can frame the subject without distracting outlines or unrelated magic circles.

For formulas line by line (the 68-particle ancient sword, Gothic columns, the enchanting table's four material regions, the 270-particle tome with hinged covers and turning pages, and a three-question starting point for new objects), see [references/aesthetic-and-micro-sculpting.md](references/aesthetic-and-micro-sculpting.md).

## 4. Reusable templates and formulas across styles

### 4.1 Choose a command

- **Multipart forms, cutouts, and parametric curves** → `pdraw particle compose`. The cap of `1,048,576` candidates includes all copies before `where`. Material, screen coverage, and formula costs also matter. Start with the samples the silhouette needs.
- **Physical vanilla smoke and sparks, independent random launch velocities, gravity and drag integration, and continuous fountains** → block `pdraw particle emitter` (`init` seeds randomness, `state/tick` advances physics, and `frame` draws appearance).
- **Delayed `window`, `trail`, velocity `stretch`, mesh `model`, or additive `burst gpu`** → flat `pdraw particle emitter`. GPU bursts accept up to `65,536` candidates.
- **Adaptive ribbons** → [Aurora ribbons](examples/sampling/adaptive-aurora.mcfunction) uses `bezier` for the curve, `max_gap` for subdivision, and `hsv` with hue in turns. Multiple commands can synchronize the main shape and ambient effects.

### 4.2 Template A: Authentic vanilla effects (`texture` + `glow none`, no bloom spill)

`emit stream` keeps producing particles. `life 56 ticks` controls each particle. Use `pdraw particle stop vfx_vanilla_hearth_smoke` in the game to stop emission.

```mcfunction
# Vanilla detail effect: unlit, curling campfire smoke that reacts to world lighting and disperses as it drifts with rising warm air.
pdraw particle emitter vfx_vanilla_hearth_smoke at ~ ~0.8 ~ { \
  emit stream rate 2 max 48; \
  life 56 ticks; \
  init { \
    let ang = 2 * PI * rand01(0); \
    let r0 = 0.08 + 0.18 * rand01(1); \
    let drift_x = (rand01(2) - 0.5) * 0.018; \
    let drift_z = (rand01(3) - 0.5) * 0.018; \
    let up_spd = 0.032 + 0.018 * rand01(4); \
    let sz0 = 0.24 + 0.14 * rand01(5); \
    let shade = 0.72 + 0.24 * rand01(6); \
  }; \
  state { px = r0 * cos(ang); py = 0; pz = r0 * sin(ang); vx = drift_x; vy = up_spd; vz = drift_z; }; \
  tick { \
    px = px + vx; py = py + vy; pz = pz + vz; \
    vx = vx * 0.985 + 0.0012 * sin(1.8 * time.s + py * 2.2); \
    vz = vz * 0.985 + 0.0012 * cos(1.5 * time.s + py * 2.0); \
    vy = vy * 0.992; \
  }; \
  frame { \
    let prog = particle.progress; \
    pos = vec3(px, py, pz); \
    color = rgb(shade, shade * 0.98, shade * 0.95); \
    color.a = 0.82 * smoothstep(0.0, 0.10, prog) * (1 - smoothstep(0.45, 0.98, prog)); \
    scale = sz0 * (0.75 + 0.85 * pow(prog, 0.8)); \
  }; \
  look { texture particle:minecraft:campfire_cosy_smoke@10; glow none; }; \
}
```

### 4.3 Template B: 3D structure and a smooth tangential exit (standard `compose` template)

```mcfunction
# Six-segment 3D pulse ring, closure shockwave, and staggered accelerating tangential exit (life 120).
pdraw particle compose vfx_demo_kinetic at ~ ~1.2 ~ { \
  let sec = time.s; \
  let turn = 2 * PI; \
  let ring_r0 = 3.0; \
  let t_peak = 1.65; \
  let c_core = rgb(1.0, 0.94, 0.78); \
  let c_main = rgb(0.26, 0.80, 1.0); \
  let cyc = fract(max(0, sec - t_peak) / 1.15); \
  let pulse = smoothstep(0.0, 0.16, cyc) * (1 - smoothstep(0.18, 0.48, cyc)) * smoothstep(t_peak, t_peak + 0.15, sec); \
  let flash = smoothstep(t_peak - 0.08, t_peak, sec) * (1 - smoothstep(t_peak + 0.05, t_peak + 0.36, sec)); \
  look { color = c_main; alpha = 0.72; size 0.08; glow additive; } \
  repeat 6 as seg { \
    let delay = 0.10 * seg.index; \
    let draw_p = 1 - pow(1 - clamp((sec - delay) / 0.62, 0, 1), 3); \
    let q_out = clamp((sec - (4.10 + 0.08 * seg.index)) / 0.78, 0, 1); \
    let fling = pow(q_out, 2.1); \
    let a0 = seg.index * turn / 6 + 0.28 * sec + 0.88 * fling; \
    let span = (turn / 12 - 0.03) * (1 - 0.36 * fling); \
    let r = ring_r0 + 0.06 * sin(2.8 * sec) + 2.4 * fling; \
    let lift_y = (0.48 + 0.25 * cos(seg.index * PI)) * fling; \
    let ang = a0 - span + 2 * span * draw_p * sample.u; \
    let fade = smoothstep(delay, delay + 0.08, sec) * (1 - smoothstep(0.35, 0.96, q_out)); \
    draw curve vec3(r * cos(ang), lift_y, r * sin(ang)) render ribbon samples 28 { \
      look { \
        let nib = smoothstep(0.84, 1.0, sample.u) * (1 - draw_p); \
        color = mix(c_main, c_core, clamp(0.70 * nib + 0.45 * flash + 0.30 * pulse, 0, 1)); \
        alpha = clamp(0.62 + 0.30 * nib + 0.22 * flash + 0.18 * pulse, 0, 1) * fade; \
      } \
    } \
  } \
  let q_wave = clamp((sec - t_peak) / 0.58, 0, 1); \
  draw circle plane xz radius (0.35 + 3.8 * (1 - pow(1 - q_wave, 3))) offset local.y (0.08) render ribbon samples 64 seam duplicate { \
    look { \
      color = c_core; \
      alpha = 0.88 * smoothstep(t_peak - 0.02, t_peak + 0.04, sec) * (1 - smoothstep(0.28, 0.98, q_wave)); \
      size 0.11; \
      emission 1.1; \
    } \
  } \
  life 120; \
}
```

### 4.4 Twelve reusable formulas for recognizable effects

| Effect | Formula fragments (`sec = time.s`, define local variables with `let` in the relevant scope and supply the parameters) | Details |
| --- | --- | --- |
| **Rising, meandering vanilla thermal drift** | `tick`: `vx = vx * 0.985 + 0.0012 * sin(1.8*time.s + py*2.2);` with `texture particle:minecraft:flame` or `campfire_cosy_smoke` + `glow none` | More natural than rising in a straight line. Expand slightly and fade with `prog`. |
| **Mottled 3D pixel surfaces** | `idx = sample.index; ix = mod(idx, W); iy = floor(idx / W);` with base color `mix(c_dark1, c_dark2, rand(sd))` and `style square; glow normal;` | Keep each particle’s `sd` stable to prevent texture flicker. |
| **Hollow `grid + where` sculpture** | `draw grid from -1.4 -1.4 -1.4 to 1.4 1.4 1.4 step 0.2 where (abs(length(sample.pos)-1.25)<=0.12) render points` | `sample.pos` is the initial geometric position before offsets and transforms. Animate with an outer transform or `look`. |
| **Book spine hinge and arched turning pages** | `arch = 0.11 * sin(PI * uw) * sin(PI * flip_p); lx = r * sin(flip_ang); ly = r * cos(flip_ang) + arch;` | The page bends at the upright midpoint of the turn and flattens as it settles. |
| **Tapered blade and double-sided diamond ridge** | `taper = clamp(iy / 5.5, 0.12, 1.0); bx = ((ix-3)/3)*0.26*taper; bz = fz_sgn*0.055*(1 - 0.65*abs(ix-3)/3)*taper;` | Two thin point grids show a raised blade ridge, dark steel fuller, and cool white cutting edges. |
| **Simulated inward-facing color spill** | `spill = inward_mask * (0.25 * core_awake + 0.40 * slam_flash) * exp(-3.2 * r_sq); color = mix(base_c, light_c, clamp(spill, 0, 0.8));` | Lights nearby columns and tabletops from the center without a dynamic light source. |
| **Phase-lagged wave along the body axis** | `phase = sec - 0.42 * sample.u;` with amplitude `A * sample.u * sample.u * sin(w * phase)` | The root stays anchored while the wave moves from root to tip. |
| **Fast sequential strokes with a traveling luminous tip** | `draw_p = 1 - pow(1 - p, 3); nib = smoothstep(0.84, 1.0, sample.u) * (1 - draw_p);` | Starts quickly, finishes steadily, and extinguishes the tip after the path closes. |
| **Mechanical lock with overshoot and rebound** | `s = max(0, sec - t0); over = 0.16 * exp(-7.0 * s) * sin(15.0 * s) * step(t0, sec);` | Adds one sharp jolt when a stele hits the ground, a greatsword plunges in, or a latch locks. |
| **Periodic energy pulse along a guide** | `cyc = fract(sec / 1.2); wave = exp(-34 * pow(sample.u - (-0.15 + 1.30 * cyc), 2));` | The energy pulse rolls from one end to the other. |
| **Inward collapse with angular momentum** | `q = clamp((sec - t_go)/dur, 0, 1); suck = pow(q, 2.2); r = r0*(1 - 0.92*suck); spin = w0*sec + 4.5*pow(q, 2.5);` | Speeds up inward and rotational motion, reaches zero at high speed, and avoids braking in midair. |
| **Size hierarchy** | `scale = 0.2 + 0.8 * pow(rand(17 + sample.index), 2.6);` | In a `compose` look, this creates a few larger points. In block emitter `init`, use `rand01(0)` with a nonnegative integer literal for the channel. |

## 5. Reference guides and 59 examples

- **From a blank canvas to a finished scene** → [references/production.md](references/production.md)

- **Aesthetics and low-particle micro-voxel modeling (sword, stone columns, enchanting table, and luminous tome with turning pages, explained line by line)** → [references/aesthetic-and-micro-sculpting.md](references/aesthetic-and-micro-sculpting.md)
- **Commands, formulas, sample budgets, and groups** → [references/syntax-and-dsl.md](references/syntax-and-dsl.md)
- **Recipes for five effect families, including vanilla `texture + glow none`, bursts, 3D sculpture, and fluid streams** → [references/vfx-recipes.md](references/vfx-recipes.md)
- **Three layers of motion rhythm and five ways to keep exit motion fluid** → [references/kinetic-and-exit-guide.md](references/kinetic-and-exit-guide.md)
- **Pixel scale conversion, value contrast, palettes by theme, and quick troubleshooting** → [references/visual-tuning.md](references/visual-tuning.md)
- **Automatic validation, filmstrips, game checks, and data pack versions** → [references/preview-and-verify.md](references/preview-and-verify.md)
- **59 runnable `.mcfunction` examples** → [examples/README.md](examples/README.md)
