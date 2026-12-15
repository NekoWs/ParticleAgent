import '@fontsource-variable/jetbrains-mono';
import { ParticleAssets } from 'particle-viewer/src/assets/particle-assets.ts';
import { pointAssets } from 'particle-viewer/src/assets/point-assets.ts';
import { CommandIssue } from 'particle-viewer/src/command/input.ts';
import { parseCommand, type ParsedCommand } from 'particle-viewer/src/command/parse.ts';
import { locatedDiagnosticText } from 'particle-viewer/src/i18n/diagnostics.ts';
import { setLanguage as setViewerLanguage, t } from 'particle-viewer/src/i18n/locale.ts';
import { isLanguage, language, setLanguage, t as label, translateLabel, type Language } from './i18n.ts';
import { composePlayback } from 'particle-viewer/src/preview/compose-playback.ts';
import { sceneBounds } from 'particle-viewer/src/preview/scene-bounds.ts';
import { createPreview } from 'particle-viewer/src/preview/create-preview.ts';
import { filmstripTimes } from 'particle-viewer/src/preview/filmstrip.ts';
import { EMPTY_FRAME, TICKS_PER_SECOND, type Frame, type Preview } from 'particle-viewer/src/preview/model.ts';
import { Viewport } from 'particle-viewer/src/preview/viewport.ts';
import { Timeline } from 'particle-viewer/src/ui/timeline.ts';
import { captureSharePng } from 'particle-viewer/src/ui/share-image.ts';
import { isShareCamera } from 'particle-viewer/src/ui/share-payload.ts';
import { validOutputSize, type OutputSize } from 'particle-viewer/src/ui/output-size.ts';
import { maxFilmstripFrames, maxSourceLength, type ViewerCommand, type ViewerEvent } from './viewer-protocol.ts';
import { checkTimeline, emptyOutputWarning, formulaHint, outputError, yieldToBrowser } from './validation.ts';
import { reviewTimes } from './review-times.ts';
import { trailPath } from 'particle-viewer/src/preview/trails.ts';
import { renderSurface } from 'particle-viewer/src/preview/render-surface.ts';
import { PerspectiveCamera, Vector3 } from 'three';
import { createVisualReview, reviewProgress, visibleBounds } from './visual-review.ts';

type LoadCommand = Extract<ViewerCommand, { type: 'load' }>;
type PlaybackState = Extract<ViewerEvent, { type: 'state' }>;

setViewerLanguage(language(), false);
document.title = label('preview.title');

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
let automaticShot: number | undefined;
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

// Keep the parser issue around so a language change can reformat it without
// reloading the simulation or touching camera, playback and validation state.
const issues = new Map<string, () => string>();
function diagnostic(error: unknown, source: string) {
  if (!(error instanceof CommandIssue)) console.error(error);
  const issue = error instanceof CommandIssue ? error : new CommandIssue('issue.internal', source.length);
  const render = () => locatedDiagnosticText(issue, source);
  const text = render();
  issues.set(text, render);
  return text;
}

function localizePreview(next: Language) {
  if (next === language()) return;
  setLanguage(next, false);
  setViewerLanguage(next, false);
  document.title = label('preview.title');
  if (unavailable) unavailable = t('viewport.unavailable');
  if (assetError) assetError = t('textures.missing', {name:assets.status.missing.join(', ')});
  const previous = [...issues];
  issues.clear();
  function localize(text?: string) {
    if (!text) return;
    for (const [old, render] of previous) {
      if (text.endsWith(old)) {
        const translated = render();
        issues.set(translated, render);
        return text.slice(0, text.length - old.length) + translated;
      }
    }
    return text.split(' · ').map(translateLabel).join(' · ');
  }
  loadError = localize(loadError);
  runtimeError = localize(runtimeError);
  frameError = localize(frameError);
}

function span(box: ReturnType<typeof sceneBounds>) {
  return box.min.distanceTo(box.max);
}

async function verify({ id, source, audit, camera, reset }: LoadCommand, command: ParsedCommand | undefined, duration: number, first: Frame, fitMotion: boolean) {
  const startCameraInput = cameraInput;
  const current = () => activeId === id;
  let checked = 0;
  let count = first.count;
  let timedOut: boolean | undefined;
  let warning: string | undefined;
  let review: string | undefined;
  let moments: number[] | undefined;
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
        const result = await checkTimeline(simulation, current, e => diagnostic(e, source), hint, undefined, first, !!audit);
        if (!current()) return;
        timedOut = result.timedOut;
        checked = result.checked;
        count = result.count;
        runtimeError = result.error ?? runtimeError;
        if (!runtimeError) {
          warning = emptyOutputWarning(command, duration, count, result.transparent);
          review = result.review;
          moments = result.moments;
          // An opening pose can occupy a small corner of the full animation.
          // Follow the complete visible trajectory only while the user has
          // not orbited, zoomed or selected a shot since the initial fit.
          const follow = audit && automaticShot === cameraInput;
          if ((reset || fitMotion || follow) && !camera && preview && !preview.camera &&
              startCameraInput === cameraInput && result.bounds?.length) {
            const visible = { ...preview, bounds: result.bounds };
            const box = sceneBounds(visible);
            // Quick validation only samples a few frames. Prefer that box
            // to the original framing only for extreme invisible outliers.
            const fitVisible = follow || span(sceneBounds(preview, first)) > 12 * Math.max(2, span(box));
            if (fitVisible && viewport) {
              // Capture can start in the same tick. Snap to the visible
              // volume, otherwise the first review sees an unfinished pan.
              const center = box.getCenter(box.min.clone());
              const aspect = host.clientWidth / Math.max(1, host.clientHeight);
              const angle = Math.atan(Math.tan(19 * Math.PI / 180) * Math.min(1, aspect));
              const distance = Math.min(1500, Math.max(4.8, span(box) * .55 / Math.sin(angle)));
              const eye = center.clone().set(.66, .7, 1).setLength(distance).add(center);
              viewport.setPreview(visible, true, EMPTY_FRAME);
              viewport.setPreview(visible, false, EMPTY_FRAME, [eye.x, eye.y, eye.z, center.x, center.y, center.z, 38]);
            } else if (fitMotion) {
              viewport?.setPreview({ ...preview, bounds: [...preview.bounds, ...result.bounds] }, true, first);
            }
            if (fitMotion || fitVisible) viewport?.setFrame(frame);
          }
        }
      }
    }
  } catch (error) {
    if (!current()) return;
    runtimeError = diagnostic(error, source);
  }
  reply({ type: 'loaded', id, duration, count, checked, timedOut, error: runtimeError ?? frameError ?? assetError, warning, review, moments });
}

function load(request: LoadCommand) {
  const { id, source, reset } = request;
  activeId = id;
  issues.clear();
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
    if (reset) automaticShot = request.audit && !request.camera && !next?.camera ? cameraInput : undefined;
    const cameraChanged = next?.camera && JSON.stringify(next.camera) !== JSON.stringify(preview?.camera);
    const fitMotion = (reset || !preview) && (command?.kind === 'emitter' || first.count < 2);
    // Avoid moving the grid/camera toward invisible points outside PV's
    // far plane during initial loading, including saved projects.
    const extreme = next && reset && !request.camera && !next.camera && span(sceneBounds(next, first)) > 20_000;
    if (!request.camera && hasCamera && ((!reset && preview && !cameraChanged) || !next)) {
      viewport.setPreview(next, false, first, viewport.cameraPose());
    } else if (extreme && next) {
      viewport.setPreview({ ...next, bounds: [] }, true, EMPTY_FRAME);
    } else {
      viewport.setPreview(next, true, first);
      if (next && (request.camera || next.camera)) {
        // Fit the grid first. A shared pose takes precedence over the scripted shot.
        viewport.fit(true, first);
        viewport.setPreview(next, true, first, request.camera);
      } else if (hasCamera && next) viewport.fit(true, first);
    }
    hasCamera ||= Boolean(next);

    buffer?.dispose();
    buffer = undefined;
    if (command && next) {
      try {
        buffer = composePlayback(source, command, next.duration);
      } catch (error) {
        console.warn(label('preview.worker'), error);
      }
    }
    preview = next;
    activeSource = source;
    hint = () => {
      const candidate = formulaHint(source, formulas);
      return candidate && label('preview.checkArgs', {call:candidate});
    };
    runtimeError = outputError(first, 0, hint);
    frame = first;
    displayedTick = 0;
    seekPending = false;
    loadError = frameError = undefined;
    player.replace(next?.duration ?? 0, true);
    if (request.tick !== undefined) {
      player.seek(request.tick);
      seekPending = player.frame !== 0;
    } else player.replay();
    assets.setActive(next?.textures ?? []);
    if (next?.reloadTextures) assets.reload();
    viewport.setFrame(frame);
    buffer?.prepare(0);
    if (request.verify || extreme) void verify(request, command, player.duration, first, fitMotion);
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
  if (!context) throw new Error(label('capture.canvas'));
  return context;
}

function captureJpeg(context: CanvasRenderingContext2D) {
  const image = context.canvas.toDataURL('image/jpeg', .88);
  if (!image.startsWith('data:image/jpeg;')) throw new Error(label('capture.jpeg'));
  return image;
}

function captureTimes(duration: number, frames: number, start = 0, end = duration / TICKS_PER_SECOND) {
  if (!Number.isInteger(frames) || frames < 1 || frames > maxFilmstripFrames) {
    throw new Error(label('capture.frames', {max:maxFilmstripFrames}));
  }
  const seconds = duration / TICKS_PER_SECOND;
  const epsilon = 4 * Number.EPSILON * Math.max(1, seconds);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || end > seconds + epsilon) {
    throw new Error(label('capture.range', {seconds}));
  }
  return filmstripTimes(Math.min(start, seconds), Math.min(end, seconds), { mode: 'count', count: frames });
}

// A second, grid-free PV surface shows the same instant from several
// directions without touching playback, user orbit or the export camera.
async function inspectFrame(viewport: Viewport, simulation: Preview, sample: Frame, check: () => void) {
  const bounds = visibleBounds(sample, trailPath);
  const box = bounds.length ? sceneBounds({ ...simulation, bounds }) : sceneBounds(simulation, sample);
  const center = box.getCenter(new Vector3());
  const radius = Math.max(.35, box.getSize(new Vector3()).length() * .5);
  const distance = radius * 1.07 / Math.sin(19 * Math.PI / 180);
  const camera = new PerspectiveCamera(38, 1, distance * .01, distance * 3);
  const side = 440;
  const context = captureCanvas(2 * side, 2 * side);
  const surface = renderSurface(() => document.createElement('canvas'), assets, {
    cpu: viewport.mode === 'cpu', oit: new URLSearchParams(location.search).get('transparency') === 'oit',
  });
  try {
    surface.scene.resize(side, side);
    const views = [
      ['+Z', 0, 0, 1], ['+X', 1, 0, 0], ['+Y', 0, 1, .001], ['-X +Y -Z', -.65, .45, -1],
    ] as const;
    for (const [i, [name, x, y, z]] of views.entries()) {
      check();
      camera.position.set(x,y,z).setLength(distance).add(center);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      surface.scene.draw(sample, camera, center);
      const left = (i % 2) * side, top = Math.floor(i / 2) * side;
      context.drawImage(surface.canvas, left, top, side, side);
      context.font = '14px monospace';
      context.fillStyle = '#ffffff';
      context.fillText(name, left + 10, top + 20);
      await yieldToBrowser();
    }
    check();
    return captureJpeg(context);
  } finally {
    surface.scene.dispose();
  }
}

async function captureTimeline(
  viewport: Viewport, source: string, current: () => boolean,
  size: { width: number; height: number }, times: number[], filmstrip: boolean, inspect?: boolean,
) {
  const end = performance.now() + (filmstrip ? 32_000 : 8_000);
  const check = () => {
    if (!current()) throw new Error(label('capture.changed'));
    if (performance.now() >= end) throw new Error(label('capture.timeout'));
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
        if (inspect) return [await inspectFrame(viewport, simulation, sample, check)];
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

async function captureFrame({ id, timeline, frames, start, end, moments, sampleTimes, inspect }: Extract<ViewerCommand, { type: 'capture' }>) {
  const request = { id, cancelled: false };
  activeCapture = request;
  const source = activeSource;
  const documentId = activeId;
  const current = () => activeCapture === request && !request.cancelled &&
    documentId === activeId && source === activeSource && !waitingLoad && !loadError;
  try {
    if (timeline !== undefined && typeof timeline !== 'boolean') throw new Error(label('capture.mode'));
    if (inspect !== undefined && (typeof inspect !== 'boolean' || inspect && (frames !== 1 || start === undefined)))
      throw new Error(label('capture.mode'));
    if (frames === undefined && (start !== undefined || end !== undefined)) throw new Error(label('capture.countMissing'));
    if (!viewport) throw new Error(unavailable || label('capture.unavailable'));
    if (waitingLoad) throw new Error(label('capture.loading'));
    if (loadError) throw new Error(loadError);
    const view = viewport.captureView();
    if (!(view.width && view.height)) throw new Error(label('capture.empty'));
    if (timeline || frames !== undefined) {
      if (!preview || !source.trim()) throw new Error(label('capture.noMotion'));
      const duration = preview.duration;
      let times: number[];
      if (inspect) times = captureTimes(duration, 1, start, start);
      else if (frames === undefined) times = reviewProgress.map(fraction => duration * fraction / TICKS_PER_SECOND);
      else if ((moments?.length || sampleTimes) && start === undefined && end === undefined)
        times = reviewTimes(duration / TICKS_PER_SECOND, frames, moments ?? [], sampleTimes);
      else times = captureTimes(duration, frames, start, end);
      const ratio = Math.min(1, (frames === undefined ? 480 : 420) / Math.max(view.width, view.height));
      const size = { width: Math.max(1, Math.round(view.width * ratio)), height: Math.max(1, Math.round(view.height * ratio)) };
      const camera = viewport.cameraPose();
      const pose = [size.width, size.height, ...camera].map(n => n.toFixed(3)).join(',');
      const [x,y,z,tx,ty,tz,fov] = camera;
      // Match captureView's vertical FOV adjustment for aspect rounding.
      const height = Math.min(size.height, size.width * view.height / view.width);
      const unitsPerPixel = 2 * Math.hypot(x-tx, y-ty, z-tz) * Math.tan(fov * Math.PI / 360) / height;
      const images = await captureTimeline(viewport, source, current, size, times, frames !== undefined, inspect);
      if (!current()) throw new Error(label('capture.changed'));
      if (frames !== undefined) reply({ type: 'capture', id, images, times, ...(inspect ? {} : {view:pose, unitsPerPixel}) });
      else reply({ type: 'capture', id, image: images[0] });
      return;
    }
    const ratio = Math.min(1, 960 / view.width);
    const context = captureCanvas(Math.max(1, Math.round(view.width * ratio)), Math.max(1, Math.round(view.height * ratio)));
    view.draw(frame, image => context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height));
    reply({ type: 'capture', id, image: captureJpeg(context) });
  } catch (error) {
    reply({ type: 'capture', id, error: request.cancelled ? label('capture.cancelled') : error instanceof CommandIssue ? diagnostic(error, source) :
      error instanceof Error ? error.message : label('capture.failure') });
  } finally {
    if (activeCapture === request) activeCapture = undefined;
  }
}

function shareable() {
  return Boolean(viewport && preview && !waitingLoad && !seekPending && !loadError && !frameError &&
    !runtimeError && !assetError && assets.status.state !== 'loading');
}

async function shareFrame({ id, version, size, visualCode }: Extract<ViewerCommand, { type: 'share' }>) {
  if (version !== activeId || !viewport || !shareable()) {
    reply({ type: 'share', id, error: t('share.imageUnavailable') });
    return;
  }
  try {
    const state = { source: activeSource, camera: viewport.cameraPose(), tick: displayedTick };
    const image = await captureSharePng({ viewport, frame }, state, size, visualCode);
    if (image) reply({ type: 'share', id, image });
    else reply({ type: 'share', id, error: t('outputSize.unsupported') });
  } catch {
    reply({ type: 'share', id, error: t('share.imageError') });
  }
}

function isCommand(data: unknown): data is ViewerCommand {
  if (!data || typeof data !== 'object') return false;
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case 'language': return isLanguage(message.value);
    case 'load': return Number.isSafeInteger(message.id) && typeof message.source === 'string' &&
      message.source.length <= maxSourceLength && typeof message.reset === 'boolean' &&
      (message.camera === undefined || isShareCamera(message.camera)) &&
      (message.tick === undefined || (typeof message.tick === 'number' && Number.isFinite(message.tick) && message.tick >= 0)) &&
      (message.verify === undefined || typeof message.verify === 'boolean');
    case 'share': return Number.isSafeInteger(message.id) && Number.isSafeInteger(message.version) &&
      typeof message.visualCode === 'boolean' && !!message.size && validOutputSize(message.size as OutputSize);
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
    case 'language': localizePreview(command.value); break;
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
    case 'share': void shareFrame(command); break;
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
    playing: player.playing, fps, mode: viewport?.mode ?? '', shareable: shareable(),
    error: unavailable ?? loadError ?? runtimeError ?? frameError ?? assetError,
  };
  if (lastState && state.id === lastState.id && state.tick === lastState.tick && state.duration === lastState.duration &&
      state.count === lastState.count && state.playing === lastState.playing && state.fps === lastState.fps &&
      state.mode === lastState.mode && state.error === lastState.error && state.shareable === lastState.shareable) return;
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
