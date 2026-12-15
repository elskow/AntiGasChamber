export const BLE_SERVICE_UUID = '5f1b0001-7a4e-4d2b-9b1a-2f0c3c4d5e6f';
export const BLE_WRITE_CHARACTERISTIC_UUID = '5f1b0002-7a4e-4d2b-9b1a-2f0c3c4d5e6f';
export const BLE_NOTIFY_CHARACTERISTIC_UUID = '5f1b0003-7a4e-4d2b-9b1a-2f0c3c4d5e6f';
export const BLE_TIMEOUT_MS = 45000;
export const deviceIdPattern = /^[A-Za-z0-9._-]+$/;

const BLE_CHUNK_SIZE = 18;
const MAX_NOTIFICATION_LINE_BYTES = 4096;

export const WEB_BLUETOOTH_UNAVAILABLE_MESSAGE =
  'Web Bluetooth requires Chrome or Edge on localhost or HTTPS. It is not available in iOS Safari or Firefox. Use manual provisioning and the node setup hotspot instead.';

export type BleProvisioningStage =
  | 'connecting'
  | 'configuring'
  | 'connecting_wifi'
  | 'connecting_mqtt'
  | 'online';

export type BleDeviceErrorCode =
  | 'invalid_code'
  | 'wifi_failed'
  | 'mqtt_failed'
  | 'invalid_config'
  | 'wrong_device';

export type BleProvisioningErrorCode =
  | 'unavailable'
  | 'cancelled'
  | 'permission_denied'
  | 'invalid_device_name'
  | 'invalid_config'
  | 'connect_failed'
  | 'missing_service'
  | 'missing_characteristic'
  | 'disconnected'
  | 'timeout'
  | 'protocol'
  | 'device_error'
  | 'aborted'
  | 'unknown';

export class BleProvisioningError extends Error {
  constructor(
    readonly code: BleProvisioningErrorCode,
    message: string,
    readonly deviceError?: BleDeviceErrorCode,
  ) {
    super(message);
    this.name = 'BleProvisioningError';
  }
}

export interface BleProvisioningInput {
  code: string;
  ssid: string;
  password: string;
  mqttHost: string;
  mqttPort: number;
  mqttPassword: string;
}

export interface BleConfigureOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (stage: BleProvisioningStage) => void;
}

export interface BleProvisioningSession {
  readonly deviceId: string;
  configure(input: BleProvisioningInput, options?: BleConfigureOptions): Promise<void>;
  disconnect(): void;
}

interface BluetoothCharacteristicPropertiesLike {
  readonly write?: boolean;
  readonly writeWithoutResponse?: boolean;
  readonly notify?: boolean;
  readonly indicate?: boolean;
}

interface BluetoothRemoteGATTCharacteristicLike extends EventTarget {
  readonly properties?: BluetoothCharacteristicPropertiesLike;
  readonly value?: DataView | null;
  startNotifications?: () => Promise<BluetoothRemoteGATTCharacteristicLike>;
  writeValueWithResponse?: (value: Uint8Array) => Promise<void>;
  addEventListener(
    type: 'characteristicvaluechanged',
    listener: (event: Event) => void,
  ): void;
  removeEventListener(
    type: 'characteristicvaluechanged',
    listener: (event: Event) => void,
  ): void;
}

interface BluetoothRemoteGATTServiceLike {
  getCharacteristic(uuid: string): Promise<BluetoothRemoteGATTCharacteristicLike>;
}

interface BluetoothRemoteGATTServerLike {
  readonly connected: boolean;
  connect(): Promise<BluetoothRemoteGATTServerLike>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BluetoothRemoteGATTServiceLike>;
}

interface BluetoothDeviceLike extends EventTarget {
  readonly name?: string | null;
  readonly gatt?: BluetoothRemoteGATTServerLike | null;
}

interface BluetoothRequestDeviceFilterLike {
  services?: string[];
}

interface BluetoothRequestDeviceOptionsLike {
  filters?: BluetoothRequestDeviceFilterLike[];
  optionalServices?: string[];
}

interface BluetoothLike {
  requestDevice(options: BluetoothRequestDeviceOptionsLike): Promise<BluetoothDeviceLike>;
}

function domErrorName(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'name' in error &&
    typeof error.name === 'string'
  ) {
    return error.name;
  }
  return '';
}

function domErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.toLowerCase();
  }
  return '';
}

function toBleError(error: unknown, fallback: string): BleProvisioningError {
  if (error instanceof BleProvisioningError) {
    return error;
  }
  const name = domErrorName(error);
  switch (name) {
    case 'NotFoundError':
      if (domErrorMessage(error).includes('cancel')) {
        return new BleProvisioningError(
          'cancelled',
          'Bluetooth pairing was cancelled before a node was selected.',
        );
      }
      return new BleProvisioningError(
        'cancelled',
        'No compatible node was selected. Bring the node nearby and try again.',
      );
    case 'SecurityError':
      return new BleProvisioningError(
        'permission_denied',
        'Bluetooth access is blocked. Use Chrome or Edge on localhost or HTTPS and allow Bluetooth for this site.',
      );
    case 'NotAllowedError':
      return new BleProvisioningError(
        'permission_denied',
        'Bluetooth permission was denied. Allow Bluetooth access and try again.',
      );
    case 'NotSupportedError':
      return new BleProvisioningError('unavailable', WEB_BLUETOOTH_UNAVAILABLE_MESSAGE);
    case 'InvalidStateError':
      return new BleProvisioningError(
        'connect_failed',
        'Bluetooth is turned off or unavailable on this computer.',
      );
    case 'NetworkError':
      return new BleProvisioningError(
        'connect_failed',
        'The node could not be reached over Bluetooth. Keep it nearby and try again.',
      );
    case 'AbortError':
      return new BleProvisioningError('cancelled', 'Bluetooth pairing was cancelled.');
    default:
      return new BleProvisioningError('unknown', fallback);
  }
}

function deviceError(errorCode: unknown): BleProvisioningError {
  switch (errorCode) {
    case 'invalid_code':
      return new BleProvisioningError(
        'device_error',
        'The setup code was rejected. Check the six-digit code shown on the node OLED.',
        'invalid_code',
      );
    case 'wifi_failed':
      return new BleProvisioningError(
        'device_error',
        'The node could not join the Wi-Fi network. Check the SSID and password.',
        'wifi_failed',
      );
    case 'mqtt_failed':
      return new BleProvisioningError(
        'device_error',
        'The node could not connect to the MQTT broker. Check the MQTT host, port, and password.',
        'mqtt_failed',
      );
    case 'invalid_config':
      return new BleProvisioningError(
        'device_error',
        'The node rejected the configuration. Check all fields and try again.',
        'invalid_config',
      );
    case 'wrong_device':
      return new BleProvisioningError(
        'device_error',
        'The node reported a different device ID. Select the node you intend to pair.',
        'wrong_device',
      );
    default:
      return new BleProvisioningError(
        'device_error',
        'The node reported an error while applying the configuration.',
      );
  }
}

function validateInput(deviceId: string, input: BleProvisioningInput): BleProvisioningInput {
  if (!deviceIdPattern.test(deviceId)) {
    throw new BleProvisioningError(
      'invalid_device_name',
      'The selected device name is not a valid device ID.',
    );
  }
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) {
    throw new BleProvisioningError(
      'invalid_config',
      'Enter the six-digit setup code shown on the node OLED.',
    );
  }
  if (!input.ssid.trim()) {
    throw new BleProvisioningError('invalid_config', 'Enter the Wi-Fi network name.');
  }
  const mqttHost = input.mqttHost.trim();
  if (!mqttHost) {
    throw new BleProvisioningError('invalid_config', 'Enter the MQTT host.');
  }
  if (!Number.isInteger(input.mqttPort) || input.mqttPort < 1 || input.mqttPort > 65535) {
    throw new BleProvisioningError(
      'invalid_config',
      'Enter an MQTT port between 1 and 65535.',
    );
  }
  if (!input.mqttPassword) {
    throw new BleProvisioningError('invalid_config', 'The MQTT password is missing.');
  }
  return {
    code,
    ssid: input.ssid,
    password: input.password,
    mqttHost,
    mqttPort: input.mqttPort,
    mqttPassword: input.mqttPassword,
  };
}

function isBluetoothLike(value: unknown): value is BluetoothLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'requestDevice' in value &&
    typeof value.requestDevice === 'function'
  );
}

function bluetoothApi(): BluetoothLike | undefined {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return undefined;
  }
  if (window.isSecureContext === false) {
    return undefined;
  }
  if (!('bluetooth' in navigator)) {
    return undefined;
  }
  const candidate: unknown = navigator.bluetooth;
  return isBluetoothLike(candidate) ? candidate : undefined;
}

export function isWebBluetoothAvailable(): boolean {
  return bluetoothApi() !== undefined;
}

class WebBluetoothProvisioningSession implements BleProvisioningSession {
  constructor(
    private readonly device: BluetoothDeviceLike,
    readonly deviceId: string,
  ) {}

  disconnect(): void {
    const gatt = this.device.gatt;
    if (gatt?.connected) {
      try {
        gatt.disconnect();
      } catch {
        return;
      }
    }
  }

  async configure(
    input: BleProvisioningInput,
    options: BleConfigureOptions = {},
  ): Promise<void> {
    const validated = validateInput(this.deviceId, input);
    const { timeoutMs = BLE_TIMEOUT_MS, signal, onProgress = () => undefined } = options;

    if (signal?.aborted) {
      throw new BleProvisioningError('aborted', 'Provisioning was cancelled.');
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new BleProvisioningError('invalid_config', 'The setup timeout is invalid.');
    }

    const gatt = this.device.gatt;
    if (!gatt) {
      throw new BleProvisioningError(
        'unavailable',
        'This device does not support Bluetooth GATT connections.',
      );
    }

    const connection = gatt;
    const device = this.device;
    const deviceId = this.deviceId;
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const payload = encoder.encode(
      `${JSON.stringify({
        type: 'configure',
        deviceId,
        code: validated.code,
        ssid: validated.ssid,
        password: validated.password,
        mqttHost: validated.mqttHost,
        mqttPort: validated.mqttPort,
        mqttPassword: validated.mqttPassword,
      })}\n`,
    );

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let incoming: number[] = [];
      let timeoutId: number | undefined;
      let notifyCharacteristic: BluetoothRemoteGATTCharacteristicLike | null = null;

      function cleanup() {
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId);
          timeoutId = undefined;
        }
        device.removeEventListener('gattserverdisconnected', handleDisconnected);
        if (notifyCharacteristic) {
          notifyCharacteristic.removeEventListener(
            'characteristicvaluechanged',
            handleNotification,
          );
        }
        if (signal) {
          signal.removeEventListener('abort', handleAbort);
        }
        if (connection.connected) {
          try {
            connection.disconnect();
          } catch {
            return;
          }
        }
      }

      function fail(error: unknown) {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(
          error instanceof BleProvisioningError
            ? error
            : toBleError(error, 'Bluetooth setup failed. Try again.'),
        );
      }

      function succeed() {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve();
      }

      function emitProgress(stage: BleProvisioningStage) {
        if (settled) {
          return;
        }
        try {
          onProgress(stage);
        } catch {
          return;
        }
      }

      function handleLine(line: string) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(line);
        } catch {
          fail(new BleProvisioningError('protocol', 'The node sent an unreadable response.'));
          return;
        }
        if (!parsed || typeof parsed !== 'object') {
          fail(new BleProvisioningError('protocol', 'The node sent an unreadable response.'));
          return;
        }
        const state = 'state' in parsed ? parsed.state : undefined;
        const detail = 'message' in parsed ? parsed.message : undefined;
        if (state === 'connecting_wifi') {
          emitProgress('connecting_wifi');
          return;
        }
        if (state === 'connecting_mqtt') {
          emitProgress('connecting_mqtt');
          return;
        }
        if (state === 'online') {
          emitProgress('online');
          succeed();
          return;
        }
        if (state === 'error') {
          fail(deviceError(detail));
          return;
        }
        fail(
          new BleProvisioningError(
            'protocol',
            'The node sent an unexpected response during setup.',
          ),
        );
      }

      function handleNotification() {
        if (settled) {
          return;
        }
        const value = notifyCharacteristic?.value ?? null;
        if (!value) {
          return;
        }
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        for (const byte of bytes) {
          incoming.push(byte);
          if (byte === 0x0a) {
            const line = decoder.decode(new Uint8Array(incoming)).trim();
            incoming = [];
            if (line.length > 0) {
              handleLine(line);
            }
            if (settled) {
              return;
            }
          }
        }
        if (incoming.length > MAX_NOTIFICATION_LINE_BYTES) {
          fail(
            new BleProvisioningError(
              'protocol',
              'The node sent a response that was too large to read.',
            ),
          );
        }
      }

      function handleDisconnected() {
        fail(
          new BleProvisioningError(
            'disconnected',
            'The node disconnected over Bluetooth before setup finished. Keep it nearby and try again.',
          ),
        );
      }

      function handleAbort() {
        fail(new BleProvisioningError('aborted', 'Provisioning was cancelled.'));
      }

      timeoutId = window.setTimeout(() => {
        const seconds = Math.max(1, Math.round(timeoutMs / 1000));
        fail(
          new BleProvisioningError(
            'timeout',
            `Setup timed out after ${seconds} seconds. Keep the node nearby and try again.`,
          ),
        );
      }, timeoutMs);

      signal?.addEventListener('abort', handleAbort);
      device.addEventListener('gattserverdisconnected', handleDisconnected);

      const run = async () => {
        emitProgress('connecting');

        let server: BluetoothRemoteGATTServerLike;
        try {
          server = await connection.connect();
        } catch (error) {
          fail(toBleError(error, 'Could not connect to the node over Bluetooth.'));
          return;
        }
        if (settled) {
          if (connection.connected) {
            try {
              connection.disconnect();
            } catch {
              return;
            }
          }
          return;
        }

        let service: BluetoothRemoteGATTServiceLike;
        try {
          service = await server.getPrimaryService(BLE_SERVICE_UUID);
        } catch (error) {
          if (domErrorName(error) === 'NotFoundError') {
            fail(
              new BleProvisioningError(
                'missing_service',
                'The node does not expose the expected Bluetooth provisioning service.',
              ),
            );
          } else {
            fail(toBleError(error, 'Could not open the node provisioning service.'));
          }
          return;
        }
        if (settled) {
          return;
        }

        let writeCharacteristic: BluetoothRemoteGATTCharacteristicLike;
        try {
          writeCharacteristic = await service.getCharacteristic(BLE_WRITE_CHARACTERISTIC_UUID);
        } catch (error) {
          if (domErrorName(error) === 'NotFoundError') {
            fail(
              new BleProvisioningError(
                'missing_characteristic',
                'The node does not expose the required Bluetooth write characteristic.',
              ),
            );
          } else {
            fail(toBleError(error, 'Could not open the node write characteristic.'));
          }
          return;
        }
        if (settled) {
          return;
        }
        const writeValue = writeCharacteristic.writeValueWithResponse;
        if (
          typeof writeValue !== 'function' ||
          (writeCharacteristic.properties && !writeCharacteristic.properties.write)
        ) {
          fail(
            new BleProvisioningError(
              'missing_characteristic',
              'The node write characteristic does not support write with response.',
            ),
          );
          return;
        }

        let notify: BluetoothRemoteGATTCharacteristicLike;
        try {
          notify = await service.getCharacteristic(BLE_NOTIFY_CHARACTERISTIC_UUID);
        } catch (error) {
          if (domErrorName(error) === 'NotFoundError') {
            fail(
              new BleProvisioningError(
                'missing_characteristic',
                'The node does not expose the required Bluetooth notification characteristic.',
              ),
            );
          } else {
            fail(toBleError(error, 'Could not open the node notification characteristic.'));
          }
          return;
        }
        if (settled) {
          return;
        }
        const startNotifications = notify.startNotifications;
        if (
          typeof startNotifications !== 'function' ||
          (notify.properties && !notify.properties.notify && !notify.properties.indicate)
        ) {
          fail(
            new BleProvisioningError(
              'missing_characteristic',
              'The node notification characteristic does not support notifications.',
            ),
          );
          return;
        }

        notifyCharacteristic = notify;
        notifyCharacteristic.addEventListener('characteristicvaluechanged', handleNotification);

        try {
          await startNotifications.call(notify);
        } catch (error) {
          fail(toBleError(error, 'Could not subscribe to node status updates.'));
          return;
        }
        if (settled) {
          return;
        }

        emitProgress('configuring');

        for (let offset = 0; offset < payload.length; offset += BLE_CHUNK_SIZE) {
          if (settled) {
            return;
          }
          const chunk = payload.slice(offset, offset + BLE_CHUNK_SIZE);
          try {
            await writeValue.call(writeCharacteristic, chunk);
          } catch (error) {
            fail(toBleError(error, 'Could not send the configuration to the node.'));
            return;
          }
        }
      };

      void run();
    });
  }
}

export async function requestBleDevice(): Promise<BleProvisioningSession> {
  const bluetooth = bluetoothApi();
  if (!bluetooth) {
    throw new BleProvisioningError('unavailable', WEB_BLUETOOTH_UNAVAILABLE_MESSAGE);
  }

  let device: BluetoothDeviceLike;
  try {
    device = await bluetooth.requestDevice({
      filters: [{ services: [BLE_SERVICE_UUID] }],
      optionalServices: [BLE_SERVICE_UUID],
    });
  } catch (error) {
    throw toBleError(error, 'Could not select a Bluetooth node. Try again.');
  }

  const deviceId = typeof device.name === 'string' ? device.name.trim() : '';
  if (!deviceId) {
    throw new BleProvisioningError(
      'invalid_device_name',
      'The selected Bluetooth device did not report a device ID.',
    );
  }
  if (!deviceIdPattern.test(deviceId)) {
    throw new BleProvisioningError(
      'invalid_device_name',
      'The selected Bluetooth device name is not a valid device ID.',
    );
  }

  return new WebBluetoothProvisioningSession(device, deviceId);
}
