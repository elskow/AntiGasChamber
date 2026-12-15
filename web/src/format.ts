const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(value?: string | null): string {
  if (!value) {
    return 'Not reported';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Not reported';
  }
  return dateTimeFormatter.format(date);
}

export function formatRelative(value?: string | null): string {
  if (!value) {
    return 'Not reported';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Not reported';
  }
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) {
    return 'Just now';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `${days}d ago`;
  }
  return formatDateTime(value);
}

export function formatPpm(value?: number | null): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'Not reported';
  }
  return `${Math.round(value).toLocaleString()} ppm`;
}

export function formatTemperature(value?: number | null): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'Not reported';
  }
  return `${value.toFixed(1)} °C`;
}

export function formatStatus(value: string): string {
  if (!value) {
    return 'Unknown';
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}
