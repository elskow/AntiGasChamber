import type { LiveAlert, LiveReading } from './api';

export type LiveReadingEvent = LiveReading & { seq: number };

export type LiveAlertEvent = LiveAlert & { seq: number };
