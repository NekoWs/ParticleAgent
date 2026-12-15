import type { ShareState } from 'particle-viewer/src/ui/share-payload.ts'
import type { OutputSize } from 'particle-viewer/src/ui/output-size.ts'

export const maxSourceLength = 1_048_576
export type SharedView = Omit<ShareState, 'source'>
export type ShareImage = OutputSize & { blob: Blob; omittedVisualCode: boolean }
export const maxFilmstripFrames = 30
export const defaultFilmstripFrames = 8
export type FilmstripOptions = { frames: number; inspect?: boolean; sampleTimes?: number[]; moments?: number[]; start?: number; end?: number }
export type Filmstrip = { images: string[]; times: number[]; view?: string; unitsPerPixel?: number }

export type ViewerCommand =
  | { type: 'language'; value: import('./i18n.ts').Language }
  | ({ type: 'load'; source: string; id: number; reset: boolean; verify?: boolean; audit?: boolean } & SharedView)
  | { type: 'share'; id: number; version: number; size: OutputSize; visualCode: boolean }
  | { type: 'grid' | 'loop'; value: boolean }
  | { type: 'play' | 'pause' | 'replay' | 'fit' | 'reset' }
  | { type: 'seek'; tick: number }
  | { type: 'speed'; value: number }
  | { type: 'cancelCapture'; id: number }
  | ({ type: 'capture'; id: number; timeline?: boolean } & Partial<FilmstripOptions>);

export type ViewerEvent =
  | { type: 'ready' }
  | { type: 'loaded'; id: number; error?: string; warning?: string; review?: string; moments?: number[]; timedOut?: boolean; duration: number; count: number; checked?: number }
  | { type: 'state'; id: number; tick: number; duration: number; count: number; playing: boolean; fps: number; mode: string; error?: string; shareable?: boolean }
  | { type: 'share'; id: number; image?: ShareImage; error?: string }
  | { type: 'capture'; id: number; image?: string; images?: string[]; times?: number[]; view?: string; unitsPerPixel?: number; error?: string };
