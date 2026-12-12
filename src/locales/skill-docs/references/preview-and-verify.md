# ParticleViewer validation, preview, and in-game Minecraft recording (v5.1)

Before delivering any `/pdraw` command, use the official **ParticleViewer** for real syntax parsing and keyframe checks from multiple viewpoints. Then verify in the target Minecraft version with `dryrun` and the background capture tool.

---

## 0. Always use the official renderer

> **Engineering requirement.** If `ParticleViewer` is unavailable locally, do not write an HTML, Canvas, Three.js, or Python renderer to simulate ParticleDrawing effects. A substitute does not use the real `/pdraw` v2 parser and cannot reproduce `glow normal` occlusion, the default white square, or static `size` validation in `compose`. It can hide both syntax errors and visual problems.

Use the first available verification route.

1. **An existing `NekoWs/ParticleViewer` checkout in a local or temporary directory.** Run `npm run --silent validate` for fast headless validation, then use `render` to export keyframes or a filmstrip.
2. **Network access, with no local installation.** Clone and install the official repository at <https://github.com/NekoWs/ParticleViewer.git>, requesting confirmation if needed. With browser access, paste the commands into the [official online viewer](https://nekows.github.io/ParticleViewer/), apply, scrub the timeline, and inspect from an oblique angle. It supports WebGL and **Perspective · CPU Preview** for machines without a dedicated GPU. Use the [official viewer site](https://viewer.nekow.work/) for timeline animation editing.
3. **Offline with no local checkout.** Tell the user the commands have not been verified by ParticleViewer's real parser and renderer. Include the validation command for the user to run locally, or ask them to append `dryrun` in game. Never fabricate render results.

---

## 1. Install the ParticleViewer CLI and validate headlessly in 0.2 seconds

Requires Node.js >= 22.18. If Playwright Chromium is missing, the CLI falls back automatically to locally installed Chrome. On Windows, you can also pass `--channel msedge`.

```bash
VIEWER_DIR="${TMPDIR:-/tmp}/ParticleViewer"
if [ ! -d "$VIEWER_DIR/.git" ]; then
  git clone --depth 1 https://github.com/NekoWs/ParticleViewer.git "$VIEWER_DIR"
  cd "$VIEWER_DIR" && npm ci
fi

# Step 1. Validate without opening a browser. In about 0.2 seconds this reports parse status,
# expanded point count, and maximum lifetime. Errors report line and column numbers.
cd "$VIEWER_DIR"
npm run --silent validate -- --command-file "/abs/path/to/effect.mcfunction"
```

---

## 2. Export oblique keyframes, a filmstrip, and video from ParticleViewer

Add a fixed oblique camera as the first line of a preview copy such as `effect.preview.mcfunction` to check 3D volume. Keep `pdraw camera` out of the main datapack function delivered to players.

```mcfunction
execute as @p run pdraw camera look ~5.5 ~3.2 ~9.5 ~ ~2.5 ~ 45 0
```

```bash
SCENE="/abs/path/to/effect.preview.mcfunction"
OUT="/abs/path/to/preview"
mkdir -p "$OUT"

# 1) High-resolution oblique frame. Check microvoxel proportions, joins between parts, shading, and occlusion.
npm run --silent render -- --command-file "$SCENE" --output "$OUT/peak.png" --start 3.35 --width 1600 --height 900

# 2) Filmstrip at exact times. Cover entrance, peak, idle motion, mid-exit, and full fade-out.
npm run --silent render -- --command-file "$SCENE" --filmstrip "$OUT/strip.png" --seconds 8.8 --times 0.75,2.10,3.35,4.80,7.15,8.40 --columns 3 --width 960 --height 540

# 3) 30 fps MP4. Check motion smoothness and look for abrupt stops in midair during the exit.
npm run --silent render -- --command-file "$SCENE" --output "$OUT/play.mp4" --seconds 8.8 --fps 30 --width 1280 --height 720
```

---

## 3. Minecraft verification, recording without window focus, and the datapack version matrix

### 3.1 In-game `dryrun` and background capture without focus (`tools/recording/record.py`)

- **Side-effect-free preflight.** Temporarily append `dryrun` to any `compose`, block `emitter`, `draw`, `start`, or `burst` in game. The server completes parsing, sampling, and capacity preparation and reports the point count without spawning particles or modifying registries.
- **Official in-game background capture.** The ParticleDrawing repository includes `tools/recording/record.py`. With the client JVM flag `-Dpd.capture.port=25580`, it can capture PNG batches from the real Minecraft renderer without taking mouse focus. This preserves shader Bloom, `depth_fade`, `distortion`, and block lighting. Use `--filmstrip` to assemble a filmstrip or `--pack-video` to export video.

### 3.2 Datapack directory and `pack.mcmeta` version matrix (1.21–26.4)

For 1.21 and later, the datapack function directory is singular, `data/<namespace>/function/`. The older directory name was `functions`.

| Minecraft version | Java requirement | `pack.mcmeta` (`pack` fields) |
| --- | :---: | --- |
| `1.21 – 1.21.1` | 21 | `"pack_format": 48` |
| `1.21.2 – 1.21.3` | 21 | `"pack_format": 57` |
| `1.21.4` | 21 | `"pack_format": 61` |
| `1.21.5` | 21 | `"pack_format": 71` |
| `1.21.6` | 21 | `"pack_format": 80` |
| `1.21.7 – 1.21.8` | 21 | `"pack_format": 81` |
| `1.21.9 – 1.21.10` | 21 | `"min_format": [88, 0], "max_format": [88, 0]` |
| `1.21.11` | 21 | `"min_format": [94, 1], "max_format": [94, 1]` |
| `26.2` | 25 | `"min_format": [107, 1], "max_format": [107, 1]` |
| `26.3` | 25 | `"min_format": [121, 0], "max_format": [121, 0]` |
| `26.4` | 25 | `"min_format": [129, 0], "max_format": [129, 0]` |

- **Pre-release checks.**
  1. `/reload` succeeds. A finite effect fades fully to zero before `life` expires, preventing a flash on the last frame.
  2. Replaying the same name and issuing an early `stop` or `clear` work. Clear only the prefix reserved for this effect to avoid deleting other effects.
  3. With an Iris shader pack active, check Bloom for overexposure. Use `glow normal` for dark solid layers and `glow none` for vanilla smoke and dust.
  4. To light nearby terrain, explicitly set `light <1..15>`. The `glow` setting no longer adds block lighting.
  5. If a function returns `0` or shows nothing, check server `logs/latest.log` for a `[PD-command]` error ID, client logs for `[PD-diag:program.` diagnostic entries, or run `/pdraw animation debug` in the client to view the last 10 exceptions.
