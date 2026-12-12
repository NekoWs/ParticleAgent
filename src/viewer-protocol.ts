export type ViewerCommand =
  | { type: 'load'; source: string; id: number; reset: boolean; verify?: boolean }
  | { type: 'grid' | 'loop'; value: boolean }
  | { type: 'play' | 'pause' | 'replay' | 'fit' | 'reset' }
  | { type: 'seek'; tick: number }
  | { type: 'speed'; value: number }
  | { type: 'capture'; id: number };

export type ViewerEvent =
  | { type: 'ready' }
  | { type: 'loaded'; id: number; error?: string; duration: number; count: number; checked?: number }
  | { type: 'state'; id: number; tick: number; duration: number; count: number; playing: boolean; fps: number; mode: string; error?: string }
  | { type: 'capture'; id: number; image?: string; error?: string };
