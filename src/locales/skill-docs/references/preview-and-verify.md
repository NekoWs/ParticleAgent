# Preview, validation, and in-game Minecraft verification (v5.4)

## 1. ParticleAgent workbench

- `write` and `edit` validate automatically. Use `validate` on an existing document to rerun the checks. The workbench uses the bundled ParticleViewer parser and checks the preview from tick 0 to its end. Check for NaN, infinity, float overflow, empty output, and fully transparent output. An empty frame can be an intentional delay or exit. Judge it against the design and footage. If validation times out or is cancelled, report the checks that completed.
- Models with vision can use `snapshot`. Pass no arguments for the current frame or `{"timeline":true}` for a filmstrip of the whole preview. The default is 8 frames per model and can be changed in settings. Each request accepts 1–30 frames. To inspect a segment, use `{"timeline":true,"frames":12,"start":2,"end":4}`. Times are seconds within the preview, with an explicit end later than the start. The default range runs from 0 seconds to the scene end. The filmstrip divides the range into equal segments and samples the start of each segment.
- Check the entrance, peak, sustained motion, exit, and the scene after the effect clears. To inspect the final instant, move the playhead there and capture the current frame, or use the external CLI's `--times`. Check the silhouette, joins, occlusion, positions, and fade-out from front and oblique views. Record preview and target-game results separately.

## 2. Standalone ParticleViewer CLI

Run the following commands in a [ParticleViewer](https://github.com/NekoWs/ParticleViewer) checkout. Use Node.js 22.18 or later and run `npm ci` to install dependencies. You can also paste the commands into the [online ParticleViewer](https://viewer.nekow.work/), scrub the timeline, and inspect the scene. Use the official parser and renderer and record which verification route was available.

```sh
npm run --silent validate -- --command-file /path/to/effect.mcfunction
npm run --silent render -- --command-file /path/to/effect.preview.mcfunction --output peak.png --start 3.35 --width 1600 --height 900
npm run --silent render -- --command-file /path/to/effect.preview.mcfunction --filmstrip strip.png --seconds 8.8 --times '0.75,2.10,3.35,4.80,7.15,8.40' --columns 3 --width 960 --height 540
npm run --silent render -- --command-file /path/to/effect.preview.mcfunction --output play.mp4 --seconds 8.8 --fps 30 --width 1280 --height 720
```

- `validate` runs without a browser and reports JSON. `drawCount` counts standalone draws and compose draw statements. `expandedPoints` accounts for repeats, `also`, and `where` filtering. It can be `null` for draws that need resources, fonts, or scene state. `maxLifeSeconds` is the longest declared draw lifetime. It is `null` for an empty draw set or unlimited lifetimes, with `unboundedLife` set for the latter. Static validation checks the first active frame of formulas it can sample locally. Inspect `nonFinite` and render later times for further checks.
- `render` tries Playwright Chromium, Chrome, and Edge in that order. Use `--channel chrome` or `--channel msedge` to choose a browser explicitly. MP4 requires FFmpeg with libx264 on PATH. Repeat `--asset` to load local assets.
- Adjust the example times to fit the effect. `--seconds` sets the range length from `--start`, capped at the scene end. The CLI defaults to 5 seconds and accepts up to 60 seconds per export. Choose one sampling option for a filmstrip of up to 30 frames. `--samples` takes equal-segment starts, `--interval` uses a fixed step and includes the end if it aligns, and `--times` takes absolute timestamps in the supplied order and accepts both ends of the range.
- Add `execute as @p run pdraw camera look ~5.5 ~3.2 ~9.5 ~ ~2.5 ~ 45 0` to a preview copy or an in-game camera setup script. The final arguments are field of view and smoothing speed. A speed of 0 moves the camera immediately. Keep camera setup out of the effect's main datapack function.

## 3. In-game Minecraft verification

The command and recording reference is ParticleDrawing **1.0.36-ALPHA**. Select the mod build for the target Minecraft version and loader. Use compatible builds on the client and server.

### 3.1 In-game `dryrun`

Temporarily append `dryrun` to commands that support preflight, including `pdraw particle draw`, `compose`, `emitter`, `start`, and `burst`. When copying a line from a function into chat, strip `return run`, keep the execution dimension and position, and add the leading `/`. Preflight runs the applicable preparation and reports command-specific values such as members, action or mode, emission samples, rate, or live cap. Success returns 1 without changing registries or existing instances or emitting particle data. Play the effect in game to verify client-side formulas and rendering.

### 3.2 Windows background capture

Run `tools/recording/record.py` from the ParticleDrawing repository root. Use Python 3.9 or later, FFmpeg and FFprobe on PATH, and the JDK for the target version. The script can launch a temporary single-player copy of an installed NeoForge instance on a separate Windows desktop. The repository's Gradle development-client recording options are 1.21.1, 26.2, 26.3, and 26.4, with 26.3 as the default.

```powershell
python -B tools/recording/record.py --instance 'D:/Minecraft/instances/test' --setup setup.mcfunction --scene scene.mcfunction --seconds 8.8 --output effect.mp4
python -B tools/recording/record.py --instance 'D:/Minecraft/instances/test' --setup setup.mcfunction --scene scene.mcfunction --seconds 8.8 --filmstrip 6 --output strip.png
```

`--setup` sets up the scene and camera. `--scene` triggers the effect after the pre-roll, for example with a single `function demo:effect/start` line. The tool executes commands in order, one per line. The defaults are a 3-second warmup, a 0.5-second pre-roll, and 7 seconds after the trigger. Set `--seconds` to fit the effect. `--filmstrip` samples 2–64 frames including the first and last, with 6 by default. Use a new `.mp4` output path or pass `--pack-video` to encode an MP4. The tool removes raw frames after verifying the video.

### 3.3 Datapack formats and release checks

Minecraft 1.21 and later use `data/<namespace>/function/`. For a ZIP datapack, put `pack.mcmeta` and `data/` at the ZIP root. Save functions as UTF-8, omit leading slashes, and use a trailing backslash to continue a command. The table lists datapack formats and Java requirements. Confirm that a mod build is available for the target.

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

1. Run `/reload` and `/datapack list enabled`. Confirm the target pack is enabled and launch its entry point with `/function <namespace>:<path>`.
2. Check replay under the same name, early emission stop, and cleanup. Scope cleanup to the effect's own name or prefix. For a finite effect, confirm the fade completes before the lifetime expires and leave time to observe the tail.
3. Check occlusion, Bloom, `depth_fade`, and `distortion` where applicable under the target shader pack and terrain conditions. Use `light <1..15>` if the effect should light nearby blocks and verify it in game.
4. If the function returns 0 or shows nothing, look for the function ID, line number, or `[PD-command]` error ID in the server's `logs/latest.log`. Use `/pdraw particle group <name> status` to check delayed group actions. For client-side formula problems, look for `[PD-diag:program.` in the client log. In the client, `/pdraw animation debug` displays animation playback and recent diagnostics.
