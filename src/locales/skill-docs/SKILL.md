---
name: design-particle-vfx
description: Design, write, tune, and validate procedural Minecraft ParticleDrawing VFX (.mcfunction, data packs, and v2 commands for 1.21-1.21.11 and 26.2-26.4). Covers both authentic vanilla effects (vanilla textures with glow none for unlit physical smoke, sparks, and subtle effects) and recognizable 3D effects (low-particle micro-voxel sculptures, grid+where cutouts, solid occlusion and contrast, and multistage sequences). Includes engineering safeguards, micro-voxel modeling principles, and the ParticleViewer validation workflow.
---

# Particle VFX Design (ParticleDrawing VFX · v5.1 Toolkit and Micro-Voxel Modeling)

Use this skill for reliable command construction and reusable techniques across visual styles. Put spatial anchors directly in root-scope `let` constants and write runnable, lively `/pdraw` commands without first filling out a planning table.

## 1. Follow the user's brief before choosing a default style

Identify what the user is asking for before writing commands. Follow any explicit style requirements.

| User's brief | Style direction | Techniques |
| --- | --- | --- |
| **Explicitly vanilla, understated, without glow or style, or an ambient detail** | **Keep the restrained vanilla look throughout.** Avoid spinning magic circles, glaring bloom, and 3D pedestals. | `texture particle:minecraft:<texture_name>` + **`glow none`** (uses world block light without emitting its own) + block `emitter` with gravity, damping, and thermal drift |
| **Explicitly a 2D ground sigil, a minimalist 0.3s slash, or a simple geometric shape** | **Honor the requested dimensions and duration.** Refine line weight, stroke-tip easing, and the fade during motion. | A single compact `compose` or `draw` with 1-2 clearly differentiated layers and no extra decoration |
| **Open brief like “something cool,” a spectacular ultimate, an altar, a summoned sword, or a reality marble** | **Default to a fully 3D effect.** Avoid flat 2D cutouts and rigid constant-speed rotation. | Solid or hollow X/Y/Z geometry + **`glow normal` for real shadow-side occlusion** to frame **`glow additive` energy highlights** + three layers of temporal rhythm + an accelerating exit |

## 2. Ten engineering requirements for every style

Whether you are making a 20-particle vanilla campfire wisp or an 8,000-particle reality marble, avoid these syntax errors and visual defects.

| # | Correct construction | Causes errors or visible defects |
| --- | --- | --- |
| 1 | `draw <primitive> [offset ...] [where (...)] render <points\|ribbon> [samples <N>] [seam duplicate] [{ look { ... } }]` | Placing `offset` or `where` after `render`, or adding a `let` directly in the trailing `draw` block, which accepts only one `look { ... }`. |
| 2 | In a `compose` `look`, **`size 0.12;` must be a positive numeric literal.** For dynamic sizing, use `frame { scale = ...; }` in a block `emitter`. | Writing `size (0.12 * p);` inside the `compose` `look` triggers a “valid number required” syntax error. |
| 3 | Use **`repeat 1 as <name> { transform ...; draw ... }`** to create an independent local transform scope in `compose`. | Using a bare `{ transform ...; draw ... }` block in `compose`. |
| 4 | `render ribbon` in `compose` natively supports `glow normal` and `glow none`, switching automatically to depth-sorted ribbons with limited miter joins. The default remains `glow additive` if omitted. `seam duplicate` is only for `draw circle`. `draw grid` derives point count from `step`, takes no `samples`, and supports no `ribbon`. | Explicit low-level `emitter ... strand ... burst instanced` still requires `glow additive`. Do not use `seam duplicate` on `draw curve` or `grid`. |
| 5 | **`glow` and `light` are independent.** Specify `glow additive \| normal \| none`. Add `light <1..15>` explicitly to illuminate terrain. | Writing `glow;` or `glow true`, or assuming `glow additive` will light nearby ground blocks. |
| 6 | **Set appearance explicitly for `render points`.** Use `style soft_dot` for soft light (`texture particledrawing:builtin/soft_dot_hd` or `builtin/keyframe_glow` for large close-up halos), `style square` for voxels, or `texture particle:minecraft:<name>` for vanilla. A nonfinite `pos` or `alpha <= 0.001` cleanly hides or breaks ordinary ribbons. | Omitting `style` or `texture` and getting large, opaque, hard-edged white squares instead of soft dots. |
| 7 | **Use namespaced built-ins.** Use `time.s`, `sample.u`, `sample.index`, `sample.ordinal`, `sample.count`, `particle.ageTicks`, and `particle.progress`. Read `sample.pos.x/y/z` only inside `where (...)`, where `time.*` is unavailable. | Reading deprecated bare aliases `i`, `n`, `u`, `t`, `dt`, `age`, or `progress`. A local variable such as `let u = ...` is valid as long as its name is outside the 21 reserved roots. |
| 8 | **Share anchors with root-scope `let` constants.** Connected parts such as tabletop and tome, column and arch, or blade and guard should use the same root heights and radii. | Hardcoding per-layer offsets leads to disconnected floating parts or inner and outer layers intersecting. |
| 9 | **Fade to zero early and accelerate the exit.** In a finite effect, reach zero `alpha` at least `0.25s` before `life / 20` ends. Use `pow(q, 1.8..2.4)` for accelerating dispersal, drifting away, or collapse. | Leaving particles bright until `life` cuts them off, or using `smoothstep` on exit displacement so they brake in midair and then simply fade. |
| 10 | **Verify with the actual parser.** Use official `ParticleViewer` (CLI `validate` or `render`, or Web `Perspective · CPU Preview`) or in-game `dryrun`. | Creating a stand-in HTML, Canvas, or Three.js preview if `ParticleViewer` is unavailable. Report when official validation has yet to run. |

## 3. Make an object recognizable with only a few dozen particles

Particle objects can turn into a glowing blur or an unreadable mosaic even at high density. Viewers recognize a shape from silhouette changes, light and dark material regions, subtle thickness, and joint movement. These six techniques can make a sword, stone column, enchanting table, or glowing 3D book with turning pages recognizable with a few dozen to a couple of hundred particles.

1. **Concentrate particles where the silhouette changes (Silhouette Inflections).**
   - Even 500 particles make a uniform glowing rod look like a fluorescent tube. **Taper the last 20% of the sword point (`taper`), flare the guard 3× as wide with slightly upturned ends (`pow(|u|, 1.6)`), abruptly narrow the grip, and add a round counterweight to the pommel.** A sword of **68 particles** then reads as an ancient blade from ten meters away.
   - For a column, flare the base and capital by `28%` over the outer 11% at each end. The shape reads as a weight-bearing stone column instead of a plastic pipe.
2. **Use a 7-2-1 distribution of materials and brightness (Material Albedo Segmentation).**
   - Uniform brightness obscures the form. Use a **70% dark solid base** (`glow normal` for real occlusion, with per-particle `rand(seed)` for mottled stone, dark iron, or leather), **20% structural trim or secondary material** (gold inlay, crimson velvet, or blade fullers), and **10% bright focal points** (pulsing corner diamonds, a guard gem, cool white edges, or luminous ink).
   - The dark, non-additive `glow normal` base gives that 10% of highlights the appearance of gems set into a physical object, with the highlights remaining distinct.
3. **Add ±0.05 blocks of relief to a thin surface (Micro-Depth Relief).**
   - Skip the interior fill. For a blade, use two `7×30` point grids, offset them by `±0.055` blocks along the normal, and keep the central ridge thicker than the cutting edges (`1 - 0.65 * |ix| / 3`). From an oblique angle, this produces the diamond-section ridge of a forged blade.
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

- **3D micro-voxel objects, hollow `grid + where` sculptures, coordinated hinges, and smooth exits** → `pdraw particle compose` (engine cap `1,048,576` points, typical skills `300-4,000`, large reality marbles `5,000-15,000`).
- **Physical vanilla smoke and sparks, independent random launch velocities, gravity and drag integration, and continuous fountains** → block `pdraw particle emitter` (`init` seeds randomness, `state/tick` advances physics, and `frame` draws appearance).
- **Delayed `window`, `trail`, velocity `stretch`, built-in 3D mesh `model`, or 65,000-particle `burst gpu`** → flat `pdraw particle emitter`.
- **Combined large sequences** → use 1-4 `compose` commands for the main structure and one self-terminating `emit burst` block `emitter` for ambient dust or sparks, all in one `.mcfunction` with a shared ignition time.

### 4.2 Template A: Authentic vanilla effects (`texture` + `glow none`, no bloom spill)

Use for campfires, cauldron steam, dusty sword trails, and subdued enchantment particles that fit the vanilla Minecraft world.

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

| Effect | Reusable formula (`sec = time.s`) | Details |
| --- | --- | --- |
| **Rising, meandering vanilla thermal drift** | `tick`: `vx = vx * 0.985 + 0.0012 * sin(1.8*time.s + py*2.2);` with `texture particle:minecraft:flame` or `campfire_cosy_smoke` + `glow none` | More natural than rising in a straight line. Expand slightly and fade with `prog`. |
| **Mottled solid 3D pixel surfaces** | `idx = sample.index; ix = mod(idx, W); iy = floor(idx / W);` with base color `mix(c_dark1, c_dark2, rand(sd))` and `style square; glow normal;` | Maintains real occlusion without washing out. Use `rand` for per-particle assembly and breakup. |
| **Hollow `grid + where` sculpture** | `repeat 1 as g { transform rotate_y(w*sec); draw grid from -1.4 -1.4 -1.4 to 1.4 1.4 1.4 step 0.2 where (abs(length(sample.pos)-1.25)<=0.12) render points }` | Rejected points incur no instance cost. Within `where`, use `sample.pos` and static constants. `time.*` is unavailable. |
| **Book spine hinge and arched turning pages** | `arch = 0.11 * sin(PI * uw) * sin(PI * flip_p); lx = r * sin(flip_ang); ly = r * cos(flip_ang) + arch;` | The page bends at the upright midpoint of the turn and flattens as it settles. |
| **Tapered blade and double-sided diamond ridge** | `taper = clamp(iy / 5.5, 0.12, 1.0); bx = ((ix-3)/3)*0.26*taper; bz = fz_sgn*0.055*(1 - 0.65*abs(ix-3)/3)*taper;` | Two thin point grids show a raised blade ridge, dark steel fuller, and cool white cutting edges. |
| **Simulated inward-facing color spill** | `spill = inward_mask * (0.25 * core_awake + 0.40 * slam_flash) * exp(-3.2 * r_sq); color = mix(base_c, light_c, clamp(spill, 0, 0.8));` | Lights nearby columns and tabletops from the center without a dynamic light source. |
| **Phase-lagged wave along the body axis** | `phase = sec - 0.42 * sample.u;` with amplitude `A * sample.u * sample.u * sin(w * phase)` | The root stays anchored while the wave moves from root to tip. |
| **Fast sequential strokes with a traveling luminous tip** | `draw_p = 1 - pow(1 - p, 3); nib = smoothstep(0.84, 1.0, sample.u) * (1 - draw_p);` | Starts quickly, finishes steadily, and extinguishes the tip after the path closes. |
| **Mechanical lock with overshoot and rebound** | `s = max(0, sec - t0); over = 0.16 * exp(-7.0 * s) * sin(15.0 * s) * step(t0, sec);` | Adds one sharp jolt when a stele hits the ground, a greatsword plunges in, or a latch locks. |
| **Periodic energy pulse along a guide** | `cyc = fract(sec / 1.2); wave = exp(-34 * pow(sample.u - (-0.15 + 1.30 * cyc), 2));` | The energy pulse rolls from one end to the other. |
| **Inward collapse with angular momentum** | `q = clamp((sec - t_go)/dur, 0, 1); suck = pow(q, 2.2); r = r0*(1 - 0.92*suck); spin = w0*sec + 4.5*pow(q, 2.5);` | Speeds up inward and rotational motion, reaches zero at high speed, and avoids braking in midair. |
| **Three size bands to reduce visual noise** | `sz = s_min + s_span * pow(rand01(k), 2.6);` | Use 70% tiny particles, 25% medium particles, and 5% main anchors for a clear size hierarchy. |

## 5. Reference guides and 58 tested examples

- **Aesthetics and low-particle micro-voxel modeling (sword, stone columns, enchanting table, and luminous tome with turning pages, explained line by line)** → [references/aesthetic-and-micro-sculpting.md](references/aesthetic-and-micro-sculpting.md)
- **Full current DSL syntax, 1.04 million point engine cap, independent `glow` and `light`, and data pack version table** → [references/syntax-and-dsl.md](references/syntax-and-dsl.md)
- **Recipes for five effect families, including vanilla `texture + glow none`, bursts, 3D sculpture, and fluid streams** → [references/vfx-recipes.md](references/vfx-recipes.md)
- **Three layers of motion rhythm and five ways to keep exit motion fluid** → [references/kinetic-and-exit-guide.md](references/kinetic-and-exit-guide.md)
- **Pixel scale conversion, value contrast, palettes by theme, and quick troubleshooting** → [references/visual-tuning.md](references/visual-tuning.md)
- **ParticleViewer (CLI `validate` and `render`, Web `Perspective · CPU Preview`) and acceptance testing with in-game footage** → [references/preview-and-verify.md](references/preview-and-verify.md)
- **Index of 58 runnable `.mcfunction` examples, including the official .pdraw 3D prism, vanilla campfire smoke, Astral Enchanting Sanctuary, and Reality Marble: Temple of Falling Stars and Ten Thousand Swords** → [examples/README.md](examples/README.md)
