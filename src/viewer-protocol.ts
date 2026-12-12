export const maxFilmstripFrames = 30
export const defaultFilmstripFrames = 8
export type FilmstripOptions = { frames: number; start?: number; end?: number }
export type Filmstrip = { images: string[]; times: number[] }

export type ViewerCommand =
  | { type: 'language'; value: import('./i18n.ts').Language }
  | { type: 'load'; source: string; id: number; reset: boolean; verify?: boolean }
  | { type: 'grid' | 'loop'; value: boolean }
  | { type: 'play' | 'pause' | 'replay' | 'fit' | 'reset' }
  | { type: 'seek'; tick: number }
  | { type: 'speed'; value: number }
  | { type: 'cancelCapture'; id: number }
  | { type: 'capture'; id: number; timeline?: boolean; frames?: number; start?: number; end?: number };

export type ViewerEvent =
  | { type: 'ready' }
  | { type: 'loaded'; id: number; error?: string; warning?: string; review?: string; timedOut?: boolean; duration: number; count: number; checked?: number }
  | { type: 'state'; id: number; tick: number; duration: number; count: number; playing: boolean; fps: number; mode: string; error?: string }
  | { type: 'capture'; id: number; image?: string; images?: string[]; times?: number[]; error?: string };
