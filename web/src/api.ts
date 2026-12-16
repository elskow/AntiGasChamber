export interface Session {
  token: string;
  userId: number;
  email: string;
}

export interface DeviceCalibration {
  r0: number;
  slope: number;
  intercept: number;
}

export interface CalibrationResult extends DeviceCalibration {
  deviceId: string;
}

export interface Device extends DeviceCalibration {
  deviceId: string;
  status: string;
  lastSeen?: string | null;
  lastPpm?: number | null;
}

export interface Reading {
  readingId: number;
  deviceId: string;
  ppm: number;
  temp?: number | null;
  rawRatio?: number | null;
  receivedAt?: string | null;
}

export interface Alert {
  alertId: string;
  deviceId: string;
  severity: string;
  peakPpm: number;
  triggeredAt?: string | null;
  clearedAt?: string | null;
  readAt?: string | null;
}

export interface User {
  id: number;
  email: string;
  createdAt?: string | null;
}

export interface MqttInfo {
  host: string;
  port: number;
  username: string;
  topic: string;
}

export interface ProvisionedDevice {
  deviceId: string;
  secret: string;
  mqtt: MqttInfo;
}

export interface Settings {
  warningPpm: number;
  alarmPpm: number;
  clearMarginPpm: number;
  confirmations: number;
  minAlertIntervalMinutes: number;
  readingRetentionDays: number;
  offlineTimeoutSeconds: number;
  apnsKeyPath: string;
  apnsKeyId: string;
  apnsTeamId: string;
  apnsBundleId: string;
  apnsProduction: boolean;
  fcmProjectId: string;
}

export interface FirebaseServiceAccountStatus {
  configured: boolean;
  projectId?: string;
}

export interface Paged<T> {
  items: T[];
  next?: string | null;
}

export interface LiveReading {
  type: 'reading';
  deviceId: string;
  ppm: number;
}

export interface LiveAlert {
  type: 'alert';
  alertId: string;
  deviceId: string;
  severity: string;
  peakPpm: number;
  cleared?: boolean;
}

export type LiveEvent = LiveReading | LiveAlert;

interface ProblemBody {
  code?: unknown;
  message?: unknown;
  details?: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function friendlyError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return error.message;
    }
    return error.message || 'The request failed. Try again.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'The request failed. Try again.';
}

function problemMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object') {
    const problem = body as ProblemBody;
    if (typeof problem.message === 'string' && problem.message) {
      if (Array.isArray(problem.details) && problem.details.length > 0) {
        const first = problem.details[0] as { field?: unknown; message?: unknown };
        if (typeof first.field === 'string' && typeof first.message === 'string') {
          return `${first.field}: ${first.message}`;
        }
      }
      return problem.message;
    }
  }
  return status === 401 ? 'Sign in again to continue.' : `Request failed (${status}).`;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  token?: string,
  onUnauthorized?: () => void,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'network', 'Cannot reach the backend. Check that the server is running.');
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && onUnauthorized) {
      onUnauthorized();
    }
    const code =
      body && typeof body === 'object' && typeof (body as ProblemBody).code === 'string'
        ? ((body as ProblemBody).code as string)
        : 'request_failed';
    throw new ApiError(response.status, code, problemMessage(body, response.status));
  }

  return body as T;
}

export async function login(email: string, password: string): Promise<Session> {
  const result = await request<{ token: string; userId: number }>('/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return { token: result.token, userId: result.userId, email };
}

export class AgcClient {
  constructor(
    private readonly token: string,
    private readonly onUnauthorized?: () => void,
  ) {}

  private send<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    return request<T>(
      path,
      {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      this.token,
      this.onUnauthorized,
    );
  }

  devices(): Promise<Device[]> {
    return this.send<Device[]>('/devices');
  }

  readings(deviceId: string, before?: string | null, limit = 100): Promise<Paged<Reading>> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) {
      params.set('before', before);
    }
    return this.send<Paged<Reading>>(
      `/devices/${encodeURIComponent(deviceId)}/readings?${params.toString()}`,
    );
  }

  alerts(before?: string | null, limit = 50): Promise<Paged<Alert>> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) {
      params.set('before', before);
    }
    return this.send<Paged<Alert>>(`/alerts?${params.toString()}`);
  }

  markAlertRead(alertId: string): Promise<{ status: string }> {
    return this.send<{ status: string }>(`/alerts/${encodeURIComponent(alertId)}/read`, 'POST');
  }

  provisionDevice(deviceId: string): Promise<ProvisionedDevice> {
    return this.send<ProvisionedDevice>('/devices', 'POST', { deviceId });
  }

  rotateDevice(deviceId: string): Promise<ProvisionedDevice> {
    return this.send<ProvisionedDevice>(`/devices/${encodeURIComponent(deviceId)}/rotate`, 'POST');
  }

  updateDeviceCalibration(
    deviceId: string,
    calibration: DeviceCalibration,
  ): Promise<CalibrationResult> {
    return this.send<CalibrationResult>(
      `/devices/${encodeURIComponent(deviceId)}/calibration`,
      'PUT',
      calibration,
    );
  }

  deleteDevice(deviceId: string): Promise<{ status: string }> {
    return this.send<{ status: string }>(
      `/devices/${encodeURIComponent(deviceId)}`,
      'DELETE',
    );
  }

  users(): Promise<{ users: User[] }> {
    return this.send<{ users: User[] }>('/users');
  }

  settings(): Promise<Settings> {
    return this.send<Settings>('/settings');
  }

  updateSettings(settings: Settings): Promise<Settings> {
    return this.send<Settings>('/settings', 'PUT', settings);
  }

  firebaseServiceAccountStatus(): Promise<FirebaseServiceAccountStatus> {
    return this.send<FirebaseServiceAccountStatus>('/settings/firebase-service-account');
  }

  uploadFirebaseServiceAccount(file: File): Promise<FirebaseServiceAccountStatus> {
    const body = new FormData();
    body.append('file', file);
    return request<FirebaseServiceAccountStatus>(
      '/settings/firebase-service-account',
      { method: 'POST', body },
      this.token,
      this.onUnauthorized,
    );
  }

  removeFirebaseServiceAccount(): Promise<FirebaseServiceAccountStatus> {
    return this.send<FirebaseServiceAccountStatus>('/settings/firebase-service-account', 'DELETE');
  }

  createUser(email: string, password: string): Promise<{ token: string; userId: number }> {
    return this.send<{ token: string; userId: number }>('/users', 'POST', {
      email,
      password,
    });
  }

  deleteUser(userId: number): Promise<{ status: string }> {
    return this.send<{ status: string }>(`/users/${userId}`, 'DELETE');
  }

  resetPassword(userId: number, password: string): Promise<{ status: string }> {
    return this.send<{ status: string }>(`/users/${userId}/password`, 'PATCH', { password });
  }
}
