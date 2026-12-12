import '@fontsource-variable/jetbrains-mono';
import { ParticleAssets } from 'particle-viewer/src/assets/particle-assets.ts';
import { pointAssets } from 'particle-viewer/src/assets/point-assets.ts';
import { CommandIssue } from 'particle-viewer/src/command/input.ts';
import { parseCommand, type ParsedCommand } from 'particle-viewer/src/command/parse.ts';
import { locatedDiagnosticText } from 'particle-viewer/src/i18n/diagnostics.ts';
import { t } from 'particle-viewer/src/i18n/locale.ts';
import { composePlayback } from 'particle-viewer/src/preview/compose-playback.ts';
import { createPreview } from 'particle-viewer/src/preview/create-preview.ts';
import { filmstripTimes } from 'particle-viewer/src/preview/filmstrip.ts';
import { EMPTY_FRAME, TICKS_PER_SECOND, type Frame, type Preview } from 'particle-viewer/src/preview/model.ts';
import { Viewport } from 'particle-viewer/src/preview/viewport.ts';
import { Timeline } from 'particle-viewer/src/ui/timeline.ts';
import { maxFilmstripFrames, type ViewerCommand, type ViewerEvent } from './viewer-protocol.ts';
import { checkTimeline, emptyOutputWarning, formulaHint, outputError, yieldToBrowser } from './validation.ts';
import { createVisualReview, reviewProgress } from './visual-review.ts';

type LoadCommand = Extract<ViewerCommand, { type: 'load' }>;
type PlaybackState = Extract<ViewerEvent, { type: 'state' }>;

const host = document.getElementById('viewport')!;
const axes = document.getElementById('axes')!;
const player = new Timeline();
const origin = location.origin;

let viewport: Viewport | undefined;
let buffer: ReturnType<typeof composePlayback>;
let preview: Preview | undefined;
let frame = EMPTY_FRAME;
let displayedTick = 0;
let activeSource = '';
let activeId = 0;
let activeCapture: { id: number; cancelled: boolean } | undefined;
let hint: (() => string | undefined) | undefined;
let runtimeError: string | undefined;
let waitingLoad: LoadCommand | undefined;
let pointAssetChanged = false;
let hasCamera = false;
let cameraInput = 0;
host.addEventListener('pointerdown', () => cameraInput++);
host.addEventListener('wheel', () => cameraInput++, { passive: true });
let seekPending = false;
let loop = true;
let speed = 1;
let loadError: string | undefined;
let frameError: string | undefined;
let assetError: string | undefined;
let unavailable: string | undefined;

const assets = new ParticleAssets(() => {
  viewport?.setFrame(frame);
  const { state, missing } = assets.status;
  assetError = state === 'error' ? t('textures.missing', { name: missing.join(', ') }) : undefined;
});
const loadPoints = pointAssets(assets, () => { pointAssetChanged = true; });

try {
  viewport = new Viewport(host, axes, assets);
} catch (error) {
  unavailable = t('viewport.unavailable');
  console.error(error);
}

function reply(message: ViewerEvent) {
  if (parent !== window && origin !== 'null') parent.postMessage(message, origin);
}

function diagnostic(error: unknown, source: string) {
  if (error instanceof CommandIssue) return locatedDiagnosticText(error, source);
  console.error(error);
  return locatedDiagnosticText(new CommandIssue('issue.internal', source.length), source);
}

async function verify({ id, source }: LoadCommand, command: ParsedCommand | undefined, duration: number, first: Frame, fitMotion: boolean) {
  const startCameraInput = cameraInput;
  const current = () => activeId === id;
  let checked = 0;
  let count = first.count;
  let warning: string | undefined;
  let review: string | undefined;
  try {
    const missing = await assets.prepareActive();
    if (!current()) return;
    if (missing.length) assetError = t('textures.missing', { name: missing.join(', ') });
    if (!runtimeError && !assetError) {
      if (!command || !source.trim()) throw new CommandIssue('issue.empty', 0);
      if (duration === 0) {
        checked = 1;
        const visual = createVisualReview(0);
        visual.observe(first, 0);
        review = visual.finish(count).review;
      } else {
        // Worker playback and the checker must not share mutable simulation state.
        const parsed = parseCommand(source);
        if (parsed.issue) throw parsed.issue;
        if (!parsed.command) throw new CommandIssue('issue.empty', 0);
        const simulation = createPreview(parsed.command, loadPoints);
        const result = await checkTimeline(simulation, current, e => diagnostic(e, source), hint, undefined, first);
        if (!current()) return;
        checked = result.checked;
        count = result.count;
        runtimeError = result.error ?? runtimeError;
        if (!runtimeError) {
          warning = emptyOutputWarning(command, duration, count, result.transparent);
          review = result.review;
          // At t=0 an emitter can have just one particle at its origin. Use
          // the measured trajectory, unless a shot or user navigation owns the view.
          if (fitMotion && preview && !preview.camera && startCameraInput === cameraInput && result.bounds?.length) {
            viewport?.setPreview({ ...preview, bounds: [...preview.bounds, ...result.bounds] }, true, first);
            viewport?.setFrame(frame);
          }
        }
      }
    }
  } catch (error) {
    if (!current()) return;
    runtimeError = diagnostic(error, source);
  }
  reply({ type: 'loaded', id, duration, count, checked, error: runtimeError ?? frameError ?? assetError, warning, review });
}

function load(request: LoadCommand) {
  const { id, source, reset } = request;
  activeId = id;
  runtimeError = undefined;
  waitingLoad = undefined;
  if (!viewport) {
    reply({ type: 'loaded', id, duration: 0, count: 0, error: unavailable });
    return;
  }

  try {
    const { command, issue, formulas } = parseCommand(source);
    if (issue && issue.key !== 'issue.empty') throw issue;
    const next = command ? createPreview(command, loadPoints) : undefined;
    const first = next?.frame(0) ?? EMPTY_FRAME;

    // Commit the new model only after its initial frame has evaluated successfully.
    const cameraChanged = next?.camera && JSON.stringify(next.camera) !== JSON.stringify(preview?.camera);
    const fitMotion = (reset || !preview) && (command?.kind === 'emitter' || first.count < 2);
    if (hasCamera && ((!reset && preview && !cameraChanged) || !next)) {
      viewport.setPreview(next, false, first, viewport.cameraPose());
    } else {
      viewport.setPreview(next, true, first);
      if (next?.camera) {
        // Fit the ground grid to the scene before restoring its explicit camera shot.
        viewport.fit(true, first);
        viewport.setPreview(next, true, first);
      } else if (hasCamera && next) viewport.fit(true, first);
    }
    hasCamera ||= Boolean(next);

    buffer?.dispose();
    buffer = undefined;
    if (command && next) {
      try {
        buffer = composePlayback(source, command, next.duration);
      } catch (error) {
        console.warn('粒子采样 Worker 启动失败，预览将在主线程继续。', error);
      }
    }
    preview = next;
    activeSource = source;
    hint = () => {
      const candidate = formulaHint(source, formulas);
      return candidate && '请同时检查缺参调用 ' + candidate;
    };
    runtimeError = outputError(first, 0, hint);
    frame = first;
    displayedTick = 0;
    seekPending = false;
    loadError = frameError = undefined;
    player.replace(next?.duration ?? 0, true);
    player.replay();
    assets.setActive(next?.textures ?? []);
    if (next?.reloadTextures) assets.reload();
    viewport.setFrame(frame);
    buffer?.prepare(0);
    if (request.verify) void verify(request, command, player.duration, first, fitMotion);
    else reply({ type: 'loaded', id, duration: player.duration, count: first.count, error: runtimeError });
  } catch (error) {
    loadError = diagnostic(error, source);
    if (error instanceof CommandIssue && error.key === 'issue.pointLoading') {
      waitingLoad = request;
      return;
    }
    reply({ type: 'loaded', id, duration: player.duration, count: frame.count, error: loadError });
  }
}

function updateFrame() {
  if (displayedTick === player.frame) {
    seekPending = false;
    return;
  }
  try {
    if (seekPending && preview?.prepareFrame?.(player.frame, performance.now() + 8) === false) return;
    frame = preview?.frame(player.frame) ?? EMPTY_FRAME;
    displayedTick = player.frame;
    runtimeError ??= outputError(frame, displayedTick, hint);
    frameError = undefined;
    viewport?.setFrame(frame);
    buffer?.prepare(displayedTick);
  } catch (error) {
    frameError = diagnostic(error, activeSource);
    runtimeError ??= frameError;
    player.seek(displayedTick);
  }
  seekPending = false;
}

function captureCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('无法建立截图画布。');
  return context;
}

function captureJpeg(context: CanvasRenderingContext2D) {
  const image = context.canvas.toDataURL('image/jpeg', .88);
  if (!image.startsWith('data:image/jpeg;')) throw new Error('无法编码 JPEG 截图。');
  return image;
}

function captureTimes(duration: number, frames: number, start = 0, end = duration / TICKS_PER_SECOND) {
  if (!Number.isInteger(frames) || frames < 1 || frames > maxFilmstripFrames) {
    throw new Error('胶片条帧数须为 1–' + maxFilmstripFrames + ' 的整数。');
  }
  const seconds = duration / TICKS_PER_SECOND;
  const epsilon = 4 * Number.EPSILON * Math.max(1, seconds);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end > seconds + epsilon) {
    throw new Error('胶片条时间范围须在 0–' + seconds + ' 秒内，且起点不能晚于终点。');
  }
  return filmstripTimes(Math.min(start, seconds), Math.min(end, seconds), { mode: 'count', count: frames });
}

async function captureTimeline(
  viewport: Viewport, source: string, current: () => boolean,
  size: { width: number; height: number }, times: number[], filmstrip: boolean,
) {
  const end = performance.now() + (filmstrip ? 32_000 : 8_000);
  const check = () => {
    if (!current()) throw new Error('预览已更新，时间截图取消。');
    if (performance.now() >= end) throw new Error('时间截图超时。');
  };
  const view = viewport.captureView(size);
  try {
    await yieldToBrowser();
    check();
    const parsed = parseCommand(source);
    if (parsed.issue) throw parsed.issue;
    if (!parsed.command) throw new CommandIssue('issue.empty', 0);
    const simulation = createPreview(parsed.command, loadPoints);
    const images: string[] = [];
    const pageSize = filmstrip ? 6 : 4;
    for (let offset = 0; offset < times.length; offset += pageSize) {
      const page = times.slice(offset, offset + pageSize);
      const columns = Math.min(filmstrip ? 3 : 2, page.length);
      const context = captureCanvas(size.width * columns, size.height * Math.ceil(page.length / columns));
      for (const [index, time] of page.entries()) {
        const tick = Math.min(simulation.duration, time * TICKS_PER_SECOND);
        check();
        while (simulation.prepareFrame?.(tick, Math.min(end, performance.now() + 8)) === false) {
          await yieldToBrowser();
          check();
        }
        const sample = simulation.frame(tick);
        const error = outputError(sample, tick, hint);
        if (error) throw new Error(error);
        check();
        const x = (index % columns) * size.width;
        const y = Math.floor(index / columns) * size.height;
        view.draw(sample, image => context.drawImage(image, x, y, size.width, size.height));
        const label = filmstrip ? (offset + index + 1) + ' · ' + time.toFixed(3) + 's' :
          Math.round(reviewProgress[index] * 100) + '%';
        context.font = '12px sans-serif';
        context.fillStyle = '#111827';
        context.fillRect(x + 6, y + 6, context.measureText(label).width + 12, 19);
        context.fillStyle = '#fff';
        context.textBaseline = 'middle';
        context.fillText(label, x + 12, y + 16);
        await yieldToBrowser();
        check();
      }
      images.push(captureJpeg(context));
      check();
    }
    return images;
  } finally {
    if ('dispose' in view) view.dispose();
  }
}

async function captureFrame({ id, timeline, frames, start, end }: Extract<ViewerCommand, { type: 'capture' }>) {
  const request = { id, cancelled: false };
  activeCapture = request;
  const source = activeSource;
  const documentId = activeId;
  const current = () => activeCapture === request && !request.cancelled &&
    documentId === activeId && source === activeSource && !waitingLoad && !loadError;
  try {
    if (timeline !== undefined && typeof timeline !== 'boolean') throw new Error('截图模式无效。');
    if (frames === undefined && (start !== undefined || end !== undefined)) throw new Error('指定时间范围时需要提供帧数。');
    if (!viewport) throw new Error(unavailable || '预览不可用。');
    if (waitingLoad) throw new Error('当前预览仍在加载。');
    if (loadError) throw new Error(loadError);
    const view = viewport.captureView();
    if (!(view.width && view.height)) throw new Error('没有可截取的预览画面。');
    if (timeline || frames !== undefined) {
      if (!preview || !source.trim()) throw new Error('当前没有可截取的动画。');
      const duration = preview.duration;
      const times = frames === undefined ? reviewProgress.map(fraction => duration * fraction / TICKS_PER_SECOND) :
        captureTimes(duration, frames, start, end);
      const ratio = Math.min(1, (frames === undefined ? 480 : 420) / Math.max(view.width, view.height));
      const size = { width: Math.max(1, Math.round(view.width * ratio)), height: Math.max(1, Math.round(view.height * ratio)) };
      const images = await captureTimeline(viewport, source, current, size, times, frames !== undefined);
      if (!current()) throw new Error('预览已更新，时间截图取消。');
      if (frames !== undefined) reply({ type: 'capture', id, images, times });
      else reply({ type: 'capture', id, image: images[0] });
      return;
    }
    const ratio = Math.min(1, 960 / view.width);
    const context = captureCanvas(Math.max(1, Math.round(view.width * ratio)), Math.max(1, Math.round(view.height * ratio)));
    view.draw(frame, image => context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height));
    reply({ type: 'capture', id, image: captureJpeg(context) });
  } catch (error) {
    reply({ type: 'capture', id, error: request.cancelled ? '已取消截图。' : error instanceof CommandIssue ? diagnostic(error, source) :
      error instanceof Error ? error.message : '无法截取预览画面。' });
  } finally {
    if (activeCapture === request) activeCapture = undefined;
  }
}

function isCommand(data: unknown): data is ViewerCommand {
  if (!data || typeof data !== 'object') return false;
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case 'load': return Number.isSafeInteger(message.id) && typeof message.source === 'string' &&
      message.source.length <= 1_048_576 && typeof message.reset === 'boolean' &&
      (message.verify === undefined || typeof message.verify === 'boolean');
    case 'grid':
    case 'loop': return typeof message.value === 'boolean';
    case 'play':
    case 'pause':
    case 'replay':
    case 'fit':
    case 'reset': return true;
    case 'seek': return Number.isFinite(message.tick);
    case 'speed': return typeof message.value === 'number' && Number.isFinite(message.value) && message.value > 0;
    case 'capture':
    case 'cancelCapture': return Number.isSafeInteger(message.id);
    default: return false;
  }
}

window.addEventListener('message', event => {
  if (parent === window || event.source !== parent || event.origin !== origin || !isCommand(event.data)) return;
  const command = event.data;
  switch (command.type) {
    case 'load': load(command); break;
    case 'grid': viewport?.setGrid(command.value); break;
    case 'loop': loop = command.value; break;
    case 'play':
      if (!player.playing) {
        player.toggle();
        seekPending = player.frame !== displayedTick;
      }
      break;
    case 'pause': player.playing = false; break;
    case 'replay': player.replay(); seekPending = true; break;
    case 'seek': player.seek(command.tick); seekPending = true; break;
    case 'speed': speed = command.value; break;
    case 'fit': cameraInput++; viewport?.fit(false); break;
    case 'reset': cameraInput++; viewport?.fit(true); break;
    case 'capture': void captureFrame(command); break;
    case 'cancelCapture':
      if (activeCapture?.id === command.id) activeCapture.cancelled = true;
      break;
  }
});

let previousTime = performance.now();
let fpsStart = previousTime;
let fpsFrames = 0;
let fps = 0;
let lastReport = -Infinity;
let lastState: PlaybackState | undefined;

function report(time: number) {
  if (parent === window || time - lastReport < 1000 / 15) return;
  const state: PlaybackState = {
    type: 'state', id: activeId, tick: displayedTick, duration: player.duration, count: frame.count,
    playing: player.playing, fps, mode: viewport?.mode ?? '',
    error: unavailable ?? loadError ?? runtimeError ?? frameError ?? assetError,
  };
  if (lastState && state.id === lastState.id && state.tick === lastState.tick && state.duration === lastState.duration &&
      state.count === lastState.count && state.playing === lastState.playing && state.fps === lastState.fps &&
      state.mode === lastState.mode && state.error === lastState.error) return;
  lastReport = time;
  lastState = state;
  reply(state);
}

function render(time: number) {
  const dt = Math.max(0, time - previousTime) / 1000;
  previousTime = time;
  fpsFrames++;
  if (time - fpsStart >= 500) {
    fps = Math.round(fpsFrames * 1000 / (time - fpsStart));
    fpsFrames = 0;
    fpsStart = time;
  }

  if (pointAssetChanged) {
    pointAssetChanged = false;
    if (waitingLoad) load(waitingLoad);
  }
  if (player.playing && !seekPending) {
    if (buffer?.ready(time) !== false) {
      player.advance(dt * speed, loop);
      seekPending = player.frame < displayedTick;
    }
  } else if (!player.playing) buffer?.resetStart();

  updateFrame();
  // Skip a trailing empty tick during loop playback without changing the seekable timeline.
  if (loop && player.playing && !seekPending && player.duration > 1 &&
      player.frame >= player.duration - 1 && !frame.count) {
    player.seek(0, true);
    updateFrame();
  }
  try {
    viewport?.render(dt);
  } catch (error) {
    runtimeError ??= diagnostic(error, activeSource);
    player.playing = false;
  }
  report(time);
  requestAnimationFrame(render);
}

requestAnimationFrame(render);
reply({ type: 'ready' });
