export type ToastKind = 'error' | 'info' | 'success' | 'warning';

export type Notify = (kind: ToastKind, title: string, subtitle?: string) => void;
