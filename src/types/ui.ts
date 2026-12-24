export type ActiveTab =
  | 'dashboard'
  | 'explorer'
  | 'analysis'
  | 'intelligence'
  | 'developer'
  | 'hidden'
  | 'applications'
  | 'duplicates'
  | 'cleanup'
  | 'history'
  | 'settings';

export type ScanStatus = 'idle' | 'ready' | 'scanning' | 'completed' | 'paused';
