# Kinetic Design and Smooth Exit Dynamics

When a particle effect looks like static wallpaper, moves mechanically, or exits like a choppy slideshow fade, two mistakes account for 90% of cases. The idle phase relies on constant-speed rotation, and the exit uses `smoothstep`, which brings moving parts to a stop before they turn transparent. This guide gives formulas you can apply directly.

> **Rule zero: Purpose Before Motion**
> Before adding any animated layer, identify its physical or narrative purpose. Is it forming a shape through convergence, scattering sparks as components lock into place, conducting energy, or carrying dust along with a force field? Decorative petal curves and arbitrary rings compete with the subject when their movement has no cause. Around a complex subject, leave negative space and use sparse particles that respond to nearby events.

---

## 1. Why does the effect feel static? (Four causes and their remedies)

| Common symptom | Root cause | Formula you can use directly (`sec = time.s`) |
| --- | --- | --- |
| **The base or main ring stays fixed** | Position, radius, and brightness stay constant during the idle phase | Slow rotation with a subtle pulse: `r = r0 + 0.06 * sin(2.6 * sec)`, `ang = a0 + 0.22 * sec` |
| **A light column or helix just spins in place** | Constant angular velocity without directional energy flow | Send a recurring pulse along the curve: `cycle = fract(sec / 1.2); wave = exp(-36 * pow(sample.u - (-0.15 + 1.30 * cycle), 2));` |
| **Components move independently** | The base, light column, and core do not respond to each other | Let the core swell and flash as the pulse reaches the top: `hit = smoothstep(0.78, 0.86, cycle) * (1 - smoothstep(0.88, 1.0, cycle));` |
| **The entrance and settling motion feel weak** | Symmetric `smoothstep` throughout leaves no speed contrast or inertia | Start fast, ease out, and add one crisp overshoot and rebound: `ease_out = 1 - pow(1 - p, 3); over = 0.18 * exp(-6.5 * s) * sin(11 * s);` |

### Three layers of motion for idle phases longer than 2 seconds

Layer **at least three rhythms on different time scales** during the idle phase:

1. **Slow layer (0.15–0.35 rad/s)**. Rotate the main base and large outer ring slowly in opposing directions at different rates to give the structure a sense of scale and weight.
2. **Middle layer (1.2–2.5 s period)**. Let the core pulse in scale (±4–8%), rock gently, and vary in brightness so it feels like a living source of energy.
3. **Fast layer (0.8–1.5 s period)**. Draw the eye with light sweeps along rails or helices, traveling star trails, or rising beads of light. Give the core a small flash and swell whenever a pulse hits it.

---

## 2. Why does the exit feel stiff? (Two pitfalls and a four-step motion sequence)

### ❌ Two exit patterns to avoid

1. **Avoid driving exit displacement or scale with `smoothstep`**. The derivative of `smoothstep` drops to zero at the end, so components drift apart or shrink, brake to a stop in midair, and only then turn transparent. The pause makes the exit look stiff and choppy.
2. **Avoid moving every layer in lockstep or fading stationary parts**. When components begin and end their exits simultaneously, or disappear in place by lowering `alpha`, they look like textures being switched off.

### ✅ Four steps for a smooth exit

1. **Anticipation and destabilization (0.15–0.25 s)**. Add a small movement in the opposite direction before the breakup. Expand by about 10% before an implosion, or add a brief high-frequency tremor with `0.04 * sin(28 * sec)` before dispersal.
2. **Staggered spatial cascade (Cascade Overlap)**. Group exits in an order that follows the physical action. The top core might collapse first, followed by the light column retracting downward and the base being flung outward from the inside. Offset adjacent phases by `0.15–0.28s` and **make them overlap** so each starts before the preceding layer finishes.
3. **Accelerate & Fade in Motion**.
   - Use an **ease-in acceleration curve** for exit displacement, shrinkage, and fling motion: `q = clamp((sec - t_go) / dur, 0, 1); accel = pow(q, 2.0..2.4);`. Motion should accelerate through the exit.
   - Bring opacity smoothly to zero **during the faster second half of the motion**, for example with `1 - smoothstep(0.35, 0.96, q)`. Components should disappear while flying away or being pulled inward.
4. **Lingering tail**. Add a brief glint or faint expanding ripple as the effect collapses into a singularity, or leave a few slow-drifting embers after a breakup. This gives the exit a softer finish.

---

## 3. Five advanced smooth exit formulas

| Exit type | Suitable subjects | Core formula (`q = clamp((sec - t_go) / dur, 0, 1)`) | Runnable example |
| --- | --- | --- | --- |
| **Centripetal implosion with angular momentum** | Energy cores, spheres, and closing magic circles | `suck = pow(q, 2.2); r = (r0 + 0.2*pre) * (1 - 0.94*suck); spin = w0*sec + 4.8*pow(q, 2.6);` Add a small flash ring at the center as it reaches zero | `examples/exit/vortex-implosion.mcfunction` |
| **Domino-style tangential fling** | Base plates, outer rings, and mechanical armor | `t_go = t0 + 0.08*seg.index; acc = pow(q, 2.1); r = r0 + 2.5*acc; ang = a0 + 0.85*acc; fade = 1 - smoothstep(0.35, 0.96, q);` | `examples/exit/tangential-fling.mcfunction` |
| **Top-down cascading unravel** | Columns, layered structures, and ritual arrays | Collapse the top ring at `t_top`, retract the light column along its axis with a bright tip at `t_top + 0.22`, then fling base sections in sequence at `t_top + 0.45` | `examples/exit/cascade-unravel.mcfunction` |
| **Incandescent reverse unwrite** | Runes, polygon frameworks, and geometric wireframes | `remain = 1 - pow(q, 2.0); u_draw = sample.u * remain;` Attach a hot bright tip to the retracting endpoint with `smoothstep(0.84, 1, sample.u)` | `examples/exit/reverse-unwrite.mcfunction` |
| **Spiraling updraft dissolve** | Healing, spirits, plants, and airy magic | `rise = pow(q, 1.85); y = 2.6*rise; ang = a0 + 1.65*rise; r = r0 + 0.65*rise;` Begin with a light destabilizing tremor, then spiral upward and fade | `examples/exit/updraft-dissolve.mcfunction` |
