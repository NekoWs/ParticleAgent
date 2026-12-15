# ParticleDrawing syntax, expressions, and capacity reference (skill v5.3)

This reference targets ParticleDrawing `1.0.36-ALPHA` and the bundled ParticleViewer preview. The mod targets NeoForge and Fabric for `1.21–1.21.11`, `26.2`, `26.3`, and `26.4`. Check the builds installed on the target client and server. Older releases may lack formula functions such as `hsv`, `compose max_gap`, or per-copy subdivision. Multiplayer requires matching network protocols on client and server. The current protocol is 64.

## 1. Compound drawing with `compose`

Command skeleton `pdraw particle compose <name> at <position> { ... life <ticks>; } [dryrun]`

### 1.1 Clause order and supported primitives

Write each `draw` in this exact order.

```text
draw <primitive and arguments> [offset <axis> (<formula>)]... [where (<static condition>)] render <points|ribbon> [samples <N>|max_gap <blocks>] [seam duplicate] [{ look { ... } }]
```

- **Common primitives**
  - `draw curve vec3(x, y, z)` draws arbitrary parametric 3D curves, microvoxel pixel panels, or dynamically deforming surfaces. `sample.u` ranges from `0..1` and `sample.index` from `0..N-1`. Both endpoints are included, so omit `seam duplicate`.
  - `draw grid from <x0> <y0> <z0> to <x1> <y1> <z1> step <step>` samples a regular 3D or 2D candidate grid. Use **`where (<static condition>) render points`** to carve openwork crystal shells, crowns, hollow spheres, or rune floors. The bounds and positive step determine the count. Omit `samples <N>` and use `render points` only.
  - `draw circle plane <xz|xy|yz> radius (<formula>)` draws a planar circle (`xz` horizontal, `xy` and `yz` vertical). Only `draw circle` supports `seam duplicate`.
  - `draw path at (<turns>) render points samples 1` and `draw path from (<start turns>) to (<end turns>)` read the nearest parent scope's `path circle`. A path can cross the zero point, as in `from (0.98) to (1.02)`, or run in reverse. `path.u` keeps the unwrapped turn count.
  - `draw line from <x0 y0 z0> to <x1 y1 z1>` draws a local line. Use `draw line radial from <start> to (<end>)` with `along path` to draw radial ticks.
  - `draw text text "<text>" size <font size> facing <north|south|east|west>` uses built-in GNU Unifont bitmap glyphs. ParticleDrawing and ParticleViewer use identical glyph point order. The default facing is `south`. Use `\n` for a line break.
  - **Other primitives.** `compose` supports common `particle draw` primitives, including `draw sphere radius 2 render points samples 8`, `draw cuboid size 2 render points samples 8`, `beam`, `disc`, `rect`, and `helix`. Omit the standalone draw's `count` and use `at x y z` for local coordinates. For recognizable microvoxel sculpture and dynamic deformation, prefer `draw curve` with `sample.index` or `draw grid + where`.
- **Ribbon blending in `compose`**
  - **`render ribbon` supports `glow normal`, `glow none`, and `additive false`.** A child layer inherits `glow` and `additive` from the outer `look`. The default is `glow additive`. `glow normal` uses full-bright Over blending. `glow none` uses regular blending and receives block and sky lighting in game. Use `additive false` to disable additive blending independently.
  - Non-additive ribbons automatically use a depth-sorted standard `burst`, including when `burst instanced;` appears at the end of the composition. Purely additive ribbons still use GPU instancing. Adjacent segments share bounded miter cross-sections. The ribbon breaks at non-finite positions or `alpha <= 0.001` and reconnects when values recover.
- **Scene materials and non-finite value handling**
  - `look` supports `emission` (`0..8`), `depth_fade` (`0..16`), `distortion` (`0..32`), `dispersion` (`0..1`), and `refraction_tint` (`0..1`). A child layer can set `0` to override an inherited value. Batches using Bloom, depth fading, or refraction automatically use standard rendering.
  - A non-finite position (`NaN` or `Inf`) hides the particle for that frame. It reappears when the position becomes finite. For color, alpha, and scale output, `NaN` becomes zero and `Inf` is clamped to the valid bounds. `color` and `alpha` are clamped to `0..1`.
- **Common `compose` errors**
  1. **`look { size <number>; }` requires a positive numeric literal**, such as `size 0.135;`. A parenthesized dynamic formula like `size (0.2 * p);` reports that a valid number is required. Use `look { scale = <formula>; }` for dynamic scaling. Flat emitters also support `size_curve`.
  2. **Use `repeat 1 as <name> { transform ...; draw ... }` for an independent local transform scope.** A bare `{ ... }` block is unsupported.
  3. For both engines, use a single `{ look { let c = ...; color = c; } }` after `draw`. The game also accepts draw-local `let` and `transform` statements. For preview compatibility, put geometry bindings and transforms in an enclosing scope or a `repeat 1` block.

ParticleAgent still flags non-finite output even when the renderer safely skips a frame. Fix the calculation and use `alpha` for visibility.

### 1.2 Conditional sampling with `where (<static condition>)` (point rendering in `compose` only)

- **Evaluation.** The condition is evaluated once during preparation. Keep the point if it returns true or a nonzero number. Rejected candidates create no particle instances and incur no runtime overhead. Retained points keep their pre-filter indices and counts and still take part in time-varying animation in outer `transform`, `offset`, and `look`. Multiplayer transmits only grid parameters and a precomputed mask.
- **Variables.** `sample.pos` and `sample.pos.x/y/z` are available only inside `where`. They represent the primitive's initial geometry at time zero, before `offset`, `transform`, path placement, or command position. An outer scope's static `let` constants are also available.
- **Restrictions.**
  1. Do not read the clock (`time.*`), world state (`world.*`), or per-particle runtime state in `where`, directly or indirectly. Use `look { alpha = ... }` for runtime visibility. Use a flat emitter's `filter` to select particles at spawn time.
  2. Use `where` with `render points` only. `render ribbon` does not support it.
  3. Read `sample.pos` only inside `where`.

### 1.3 Paths, transforms, namespaces, and capacity

- **Paths and attachment**
  - `path circle [plane xz|xy|yz] radius (<formula>);` defaults to `xz`. Each scope supports one path. For several radii, declare each path in its own child block.
  - `repeat <N> as <name> { ... }` exposes `<name>.index` (`0..N-1`), `<name>.count` (`N`), and `<name>.u` (`index / max(1, N - 1)`).
  - `along path count <N> as <name> [phase (<turns formula>)] { ... }` distributes samples evenly around a loop. `<name>.u = index / N` avoids an overlapping endpoint. It also exposes `path.index`, `path.count`, and `path.u`.
- **Local offsets and rotation order.** Write `offset local.x/y/z (<formula>)` or a path-axis offset `offset local.radial/normal/tangent (<formula>)` before `render`. The engine evaluates local geometry and `offset` first, then runs transforms in written order, as in `transform rotate_x(<rad>), then rotate_y(<rad>), then rotate_z(<rad>);`. Angles are in radians.
- **Built-in namespaces**
  - Clock `time.s` (seconds), `time.ms` (milliseconds), and `time.deltaTicks`. Use `floor(time.ms / 50)` for cumulative whole ticks.
  - Sampling `sample.index`, `sample.count`, `sample.u`, `sample.ordinal`, within the current copy, plus `sample.pos(.x/y/z)` in `where`.
  - Paths `path.index`, `path.count`, and `path.u`.
  - Math constants `PI`, `E`, and `TAU`. The aliases `math.pi`, `math.e`, and `math.tau` are also immutable.
  - `compose` reserves fixed constants and the `__pd` prefix. Copy aliases also reserve `sample`, `time`, and `path`. Use descriptive names for bindings and copy aliases to avoid shadowing built-in fields.
  - **Removed unqualified read aliases.** The legacy aliases `i`, `n`, `u`, `t`, `dt`, `age`, `life`, `progress`, `scale`, `glow`, and `light` were deprecated and removed in the release. Use their current namespaced equivalents where applicable. You can still define custom locals, such as `let u = ...` or `let i = ...`.
- **Sampling budget and capacity.** A `compose` can expand at most **`1,048,576` candidate samples** before `where` filtering. For fixed layouts, sum `samples × copies` over all draws and use the grid bounds and step to count grid candidates. `dryrun` reports the retained count. Each `draw` creates a batch named after the composition, with suffixes such as `.2` and `.3` for later batches. Use `emitter inspect <batch>` and `delete emitter <batch>` to inspect or clean it up. Root `life` defaults to 80 ticks.
- Each formula can contain up to `2,048` characters. There is no fixed count limit on `let` declarations or statements. Network payload limits still apply. Extract repeated subexpressions into `let` bindings for readability. Their dependencies determine how often they run. The JVM compiles common numeric formulas and can fall back to the interpreter for more complex formulas.

### 1.4 Adaptive curve sampling

`draw curve <formula> render <points|ribbon> max_gap <positive blocks>` subdivides by estimated arc length. `draw expr` also accepts this syntax. Sampling includes both endpoints and uses the local geometry at time zero. Later frames reuse that layout. Curve probes may read `sample.u`, the clock, and enclosing copy variables. They cannot use random functions or read `sample.index`, `sample.ordinal`, or `sample.count` before the layout is established.

- When geometry depends on the copy, `render points max_gap` can subdivide each copy independently within the remaining composition budget. Indices and counts refer to the current copy.
- `render ribbon max_gap` subdivides an interval when any copy needs it. The ribbons share a layout and have the same vertex count. Adaptive ribbons and other shared adaptive layouts also have a `65,536`-candidate limit per draw, counting every copy. Offsets, transforms, animation, and filtering use the established layout.
- Grids determine their own count. Other primitives require `samples`. The `curve` and `expr` primitives can use `max_gap` instead. Each ribbon needs at least two samples.

```mcfunction
pdraw particle compose spectrum at ~ ~1 ~ { draw curve bezier(vec3(0,0,0),vec3(1,2,0),vec3(2,0,0),sample.u) render ribbon max_gap 0.05 { look { glow normal; size 0.18; color = hsv(sample.u + 0.2*time.s, 1, 1); alpha = 0.6; } }; life 80; }
```

## 2. Block `emitter` syntax (spawn, per-tick physics, and per-frame appearance)

`pdraw particle emitter <name> at <position> { emit ...; life ...; init { ... }; state { ... }; tick { ... }; frame { ... }; look { ... }; }` supports independent initial values, damping, and gravity. Include the phases you need.

Use block emitters for vanilla-style physics, per-particle random seeds, damping and gravity integration, or a continuous fountain.

```mcfunction
pdraw particle emitter phase_demo at ~ ~1 ~ { emit burst count 32; life 60 ticks; init { let k = rand01(0); }; state { x = 0; v = 0.2; }; tick { x = x + v; v = v * 0.9; }; frame { pos = vec3(x, sample.u, 0); color.a = 1 - particle.progress; scale = 0.12; }; look { texture particledrawing:builtin/keyframe_glow; size 0.4; glow additive; emission 1.0; }; }
```

- `emit burst count <N>` supports up to 1,048,576 samples. For continuous emission use `emit stream rate <per tick> max <limit>`. `init` runs once at spawn. `rand01(nonnegative integer constant)` stays stable for a particle and channel. `state` persists per particle and reads the zero default of other state fields during initialization. All `tick` updates read the previous state, then commit together.
- **Built-in particle reads.** `particle.ageTicks`, `particle.lifeTicks`, `particle.progress` (`0..1`, or `0` for infinite lifetime), `sample.index`, `sample.u`, `time.s`, and `time.ms`.
- **Fields writable in `frame`.** Only `pos` or `pos.x/y/z`, `color` or `color.r/g/b/a`, and `scale`. Dynamic `look` supports `color = rgb(...)`, `alpha = ...`, and `scale = ...`. Static `look` supports `emission`, `depth_fade`, `distortion`, `dispersion`, and `refraction_tint`. The default mode is `instanced`, with automatic standard rendering when scene materials are enabled.
- The client evaluates the per-frame stage, which does not support switching to `gpu` or `synced`. A non-finite position hides the particle for that frame without destroying it.

## 3. Flat `emitter`, standalone `draw`, control flow, point sets, and force fields

Use these commands for delayed emission with `window`, lifetime `size_curve` and `alpha_curve`, `trail` with custom `trail_profile` and `trail_twist`, velocity `stretch`, 3D mesh `model`, adaptive `sample curve ... adaptive live`, `burst gpu`, bounded `then if/repeat/call`, `field`, and entity `bind`.

| Feature | Syntax and limits |
| --- | --- |
| Flat `sample` | `count <N>` / `range` / `grid` allow up to `2,147,483,647` candidates. Explicit sample lists `pointset` / `image` / `mesh` / `text` / `points` allow up to **`65,536` points**. `sample curve <vec3> [count N \| adaptive max_gap <blocks> [limit N]] [live] [duration <ticks>]` supports adaptive refinement of dynamic curves. Use `sample.ordinal / sample.count` for even angles. |
| Assignment blocks and comments | Flat `let`, `update`, `spawn`, `move`, `both`, `with change`, and `emitter motion` support assignment blocks `{ a = ...; b = ...; }`. Block comments `/* comment */` are allowed inside. |
| Emission and modes | `start [standard\|instanced\|synced]` / `burst [standard\|instanced\|gpu\|synced]`. GPU mode supports only one-shot bursts, up to **`65,536` candidates**, with `glow additive` and constant acceleration. Synced mode requires `rate/max <= 256` per source and supports up to `8,192` synced sources per server. |
| Ribbons with `strand` | `strand <2..1048576>` or `strand all [edge_pairs]`. Strand size must divide the total sample count. The dual-edge `edge_pairs` ribbon is supported only in `standard` mode. Each strand needs an even count of at least 4 samples and supports scene materials. **An explicit low-level `strand ... burst instanced` still requires `glow additive` and `light 0`.** |
| Trails with `trail` | `trail <0..32>` (ticks), `trail_sides <0\|3..12>`, `trail_linger <0..200>`, `trail_width <tail> <head>`, `trail_color <tail\|inherit> <head\|inherit>`, `trail_profile open\|closed <x,y:x,y:...>` (custom cross-section, takes precedence over `trail_sides`), `trail_twist <-3600..3600>`, `trail_length <maximum blocks>`, and `trail_head true\|false`. |
| Sequencing and bounded control flow | `draw ... then if <condition> then <action>... [else then <action>...] end`, `then repeat <1..65536> then ... end` (use `{r}` for the iteration), and `particle program define <name> [with <parameter> <default>] then ...` with `then call <template>`. Expansion is limited to 65,536 instructions and 32 levels of nesting. |
| Templates and live edits | `pdraw particle template <name> param <p> <default> ...` with `use <name> as <instance> arg <p> <value> burst`. Use `emitter edit <name>` to change parameters in place. Use `emitter apply/remove_selected/motion` for selective modifications. |
| Named point sets | `pdraw particle pointset define\|copy\|transform\|combine\|filter\|sort\|shuffle ... into <name>` supports up to `65,536` points per set. Reuse sets in `draw pointset`, `sample pointset`, and `then morph target pointset`. |
| Force fields with `particle field` | Use `wind`, `vortex`, `attract`, or `turbulence`, followed optionally by `falloff <0..8>` and `seed <int>`. Read `field.acceleration.x/y/z` in the emitter. |
| Entity attachment with `bind` | `pdraw particle bind <name> [emit <template>] {on impact\|death\|<event ID> burst <template> [each] [stop]}`. Use this for arrow trails and impact bursts without polling. |
| Atomic `runtime` | `/pdraw runtime ...` supports persistent block-surface overlays, incremental member binding (`PER_MEMBER` / `MERGED` ≤ `65,536`), guards, LOD, and performance budgets. |

### 3.1 Draw groups and emitter groups

- Use `pdraw particle group <name> create at <position>` to create a draw group, `reset at <position>` to rebuild it, and `append <primitive and arguments>` to add members, as in `group demo append sphere at ~ ~1 ~ radius 2 count 8`. Use `program [append|replace] then <action> ...` for group animation. Membership is fixed after the first program is sent. Use `status`, `group list`, and `delete group <name>` to inspect, list, and clean up draw groups. Use `morph configure/start/inspect/reset` to manage morphs. Ordinary draws and unprogrammed groups allow up to 1,000,000 members. Group programs allow up to 65,536.
- For ordinary primitives, `pdraw particle draw` defaults to the command execution position when `at` is omitted. Use an explicit `at` to choose the origin in both preview and game. `group create/reset` still requires `at`.
- A flat emitter can join an emitter group with `with group <name>`. Use `emitter motion group <name> ... where "<condition>"` or `emitter remove_selected group <name> where "<condition>"` to select existing particles. Draw groups, emitter groups, and composition batches have separate controls.

## 4. Appearance materials and independent `glow` and `light`

| Field | Allowed values | Behavior and practical notes |
| --- | --- | --- |
| **`glow`** | **`glow additive \| normal \| none`** | Controls blending and full brightness only. It no longer emits block light. Use `additive` for luminous energy, `normal` for dark solids and solid-color ribbons (depth-sorted Over blending by default), and `none` for vanilla smoke and ambient particles lit by block light and skylight. Set `additive false` in the same `look` to turn off additive blending independently. Bare `glow` and `glow true` are invalid. |
| **`light`** | `0..15` (default `0`) | Explicit dynamic terrain lighting. Configure `light_intensity <nonnegative multiplier>` (alias `intensity`, final brightness capped at 15), `spot <outer half-angle[,inner half-angle[,edge sharpness]]>` (e.g. `spot 45,25,2`, with the inner cone defaulting to 60% of the outer and sharpness to 1), `light_dir <yaw> <pitch>` in degrees (yaw 0 toward `+Z`, yaw `+90` toward `-X`, pitch `-90` downward), `light_range <0..64>` (0 uses the client default), `light_falloff constant\|linear\|smooth\|inverse\|inverse_square` (default `linear`), `light_only` (invisible light source), and `light_curve <tick:value[:easing],...>`. |
| **`color` and `style` (shape)** | `color = rgb(0.2,0.7,1);` or `color = hsv(0.55,0.8,1);` | In a `compose` look, set opacity with `alpha = 0.8;` and choose the point shape with `style`. Color and shape can be changed independently. |
| **`style`** | `soft_dot` / `square` / `line` | `render points` defaults to hard-edged white squares without `style` or `texture`. Use `style soft_dot` for softly glowing cores and `style square` for voxels. |
| **`texture`** | `particle:minecraft:<name>[#frame][@FPS]`, `particledrawing:builtin/soft_dot_hd`, `particledrawing:builtin/keyframe_glow`, `sheet:<ns>:<name>` | The built-in `soft_dot_hd` and `keyframe_glow` are high-resolution soft halos for close-up glows. For a vanilla look, use `particle:minecraft:campfire_cosy_smoke@10` or the `flame`, `end_rod`, or `enchant` textures. |
| **`model`** | `particledrawing:builtin/cube`, `particledrawing:builtin/octahedron`, `none` | Flat emitters support actual 3D meshes. Use `uv_grid <nx> <ny> <nz>` (`1..16`) with `builtin/cube` to split block textures. |
| `through_blocks` | `true \| false` (default `false`) | When enabled, particles remain visible through blocks by ignoring scene depth, `soft`, and `depth_fade`. Block physics collisions still apply. |
| `emission` | `0..8` | Bloom intensity independent of `glow`. Opaque surfaces in front occlude it, and translucent coverage attenuates it. `instanced` and `gpu` do not support scene materials. |
| `depth_fade` | `0..16` | Per-fragment soft fade distance at terrain intersections. A large soft halo near the ground typically uses `2..4`. `soft <0..4>` adjusts particle opacity based on the six axial block collision faces. |
| `distortion` | `0..32` | Screen-space refraction offset in pixels for heat haze or gravity effects. Add `dispersion 0..1` for color separation or `refraction_tint 0..1` for tint. |

Use ParticleViewer to check layout, formulas, opacity, and relative color. Verify dynamic terrain lighting, depth intersections, refraction, and world state in the target Minecraft scene. The browser’s Canvas fallback approximates some rendering effects. Trails, subemitters, and long-running streams also have browser simulation budgets.

## 5. Math functions and syntax pitfalls

- **Scalars.** `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2(y,x)`, `sqrt`, `abs`, `sign`, `exp`, `log`/`ln`, `floor`, `ceil`, `round`, `fract`, `pow(x,y)`, `min(a,b)`, `max(a,b)`, `clamp(x,lo,hi)`, `map_range(x,a,b,c,d)`, `remap(x,a,b,c,d)`, `step(edge,x)`, `smoothstep(e0,e1,x)`, and `mod(a,b)`.
- **Interpolation and easing.** `mix(a,b,t)`, `lerp(a,b,t)`, `ease_linear`, `ease_in_out`, `ease_out_back`, and `ease_in_elastic`.
- **Randomness and noise.** Use `rand01(nonnegative integer constant)` in block `init`. General formulas support `rand(seed)`, `hash(seed,salt)`, `noise(x,y,z[,seed])`, and `fbm(x,y,z[,octaves=4][,seed])`.
- **Vectors and coordinates.** Use `vec2`, `vec3`, and `vec4` and methods such as `.len`, `.normalize`, `.dot(v)`, `.cross(v)`, `.dist(v)`, `.lerp(v,t)`, and `.rotateX/Y/Z(rad)`. `polar(r,theta[,y])` rotates around Y from +X toward +Z and defaults to `y=0`. In `spherical(r,theta,phi)`, `phi` is elevation from the XZ plane toward +Y. Both functions use radians.
- **Distance and interpolation.** `hypot(x,y[,z])` measures length from components. `length(v)` and `distance(a,b)` measure vector length and distance between equal-dimension vectors (2D, 3D, or 4D). `mix(a,b,t)` interpolates two scalars or equal-dimension vectors. `bezier(p0,p1,p2,t)` evaluates a quadratic curve. Add `p3` before `t` for a cubic curve. Control points must all be scalars or all be equal-dimension vectors. Values of `t` outside `0..1` extrapolate.
- **Color.** `rgb(r,g,b)` and `hsv(h,s,v)` return three channels. `color(r,g,b,a)` can set four. Hue wraps every turn, including negative values. `0`, `1/3`, and `2/3` give red, green, and blue. Saturation and value clamp to `0..1`. Use `look { color = hsv(sample.u + 0.2*time.s, 1, 1); alpha = 0.6; }` for a scrolling gradient with independent opacity.
- `hypot`, `length`, `distance`, `bezier`, `mix`, `rgb`, `hsv`, `polar`, and `spherical` also accept the `math.` prefix.
- **Common errors.**
  1. `min(a, b)` and `max(a, b)` take exactly two arguments. Use `min(a, min(b, c))` to find the smallest of three values.
  2. A parsed formula may be at most `2,048` characters. Split long formulas into `let` intermediates to stay under the limit.
  3. Keep `#` comments on separate lines outside complete commands. Never place them inside a command continued with `\`. Flat assignment blocks `{ ... }` allow `/* ... */` comments.
