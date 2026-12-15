import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  CodeSnippet,
  DataTable,
  DataTableSkeleton,
  InlineLoading,
  InlineNotification,
  Modal,
  OverflowMenu,
  OverflowMenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarSearch,
  Tag,
  TextInput,
  Tile,
} from '@carbon/react';
import { Add, DataBase, Renew, WarningAlt } from '@carbon/icons-react';
import type { AgcClient, Device, ProvisionedDevice, Reading } from '../api';
import { ApiError, friendlyError } from '../api';
import type { BleProvisioningSession, BleProvisioningStage } from '../ble';
import {
  deviceIdPattern,
  isWebBluetoothAvailable,
  requestBleDevice,
  WEB_BLUETOOTH_UNAVAILABLE_MESSAGE,
} from '../ble';
import type { LiveAlertEvent, LiveReadingEvent } from '../live';
import type { Notify } from '../notify';
import {
  formatDateTime,
  formatPpm,
  formatRelative,
  formatStatus,
  formatTemperature,
} from '../format';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

interface FleetPageProps {
  client: AgcClient;
  liveConnected: boolean;
  liveReading: LiveReadingEvent | null;
  liveAlert: LiveAlertEvent | null;
  notify: Notify;
}

type DeviceModal = 'provision' | 'pair' | 'rotate' | 'calibrate' | 'delete' | null;

type PairStage =
  | 'idle'
  | 'choosing'
  | 'provisioning'
  | 'rotating'
  | BleProvisioningStage;

function statusTagType(status: string): 'green' | 'red' | 'gray' {
  if (status === 'online') {
    return 'green';
  }
  if (status === 'alarm') {
    return 'red';
  }
  return 'gray';
}

function parseNumberInput(value: string): number {
  return value.trim() === '' ? Number.NaN : Number(value);
}

function pairStageLabel(stage: PairStage): string {
  switch (stage) {
    case 'choosing':
      return 'Select the node in the browser Bluetooth prompt';
    case 'provisioning':
      return 'Creating MQTT credentials';
    case 'rotating':
      return 'Existing device found; rotating MQTT secret';
    case 'connecting':
      return 'Connecting to the node over Bluetooth';
    case 'configuring':
      return 'Sending Wi-Fi and MQTT settings to the node';
    case 'connecting_wifi':
      return 'Node is joining Wi-Fi';
    case 'connecting_mqtt':
      return 'Node is connecting to MQTT';
    case 'online':
      return 'Node is online';
    case 'idle':
    default:
      return 'Ready to pair';
  }
}

export function FleetPage({
  client,
  liveConnected,
  liveReading,
  liveAlert,
  notify,
}: FleetPageProps) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<DeviceModal>(null);
  const [newDeviceId, setNewDeviceId] = useState('');
  const [provisionTouched, setProvisionTouched] = useState(false);
  const [pairSsid, setPairSsid] = useState('');
  const [pairPassword, setPairPassword] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [pairTouched, setPairTouched] = useState(false);
  const [pairStage, setPairStage] = useState<PairStage>('idle');
  const [pairError, setPairError] = useState<string | null>(null);
  const pairAbortRef = useRef<AbortController | null>(null);
  const [rotateTarget, setRotateTarget] = useState<Device | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Device | null>(null);
  const [calibrationTarget, setCalibrationTarget] = useState<Device | null>(null);
  const [calibrationR0, setCalibrationR0] = useState('');
  const [calibrationSlope, setCalibrationSlope] = useState('');
  const [calibrationIntercept, setCalibrationIntercept] = useState('');
  const [calibrationTouched, setCalibrationTouched] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<ProvisionedDevice | null>(null);
  const [readingsOpen, setReadingsOpen] = useState(false);
  const [readingsTarget, setReadingsTarget] = useState<Device | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [readingsLoading, setReadingsLoading] = useState(false);
  const [readingsError, setReadingsError] = useState<string | null>(null);

  const load = async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const nextDevices = await client.devices();
      setDevices(nextDevices);
    } catch (loadError) {
      setError(friendlyError(loadError));
    } finally {
      if (silent) {
        setRefreshing(false);
      } else {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void load();
  }, [client]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void load(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [client]);

  useEffect(() => {
    if (!liveReading) {
      return;
    }
    setDevices((current) =>
      current.map((device) =>
        device.deviceId === liveReading.deviceId
          ? {
              ...device,
              lastPpm: liveReading.ppm,
              lastSeen: new Date().toISOString(),
              status: device.status === 'offline' ? 'online' : device.status,
            }
          : device,
      ),
    );
  }, [liveReading]);

  useEffect(() => {
    if (!liveAlert) {
      return;
    }
    void load(true);
  }, [liveAlert]);

  useEffect(() => {
    if (
      !readingsOpen ||
      !liveReading ||
      !readingsTarget ||
      readingsTarget.deviceId !== liveReading.deviceId
    ) {
      return;
    }
    setReadings((current) => [
      {
        readingId: -liveReading.seq,
        deviceId: liveReading.deviceId,
        ppm: liveReading.ppm,
        receivedAt: new Date().toISOString(),
      },
      ...current,
    ]);
  }, [liveReading, readingsOpen, readingsTarget]);

  const alarms = devices.filter((device) => device.status === 'alarm').length;
  const offline = devices.filter((device) => device.status === 'offline').length;
  const reporting = devices.length - offline;

  const deviceById = useMemo(
    () => new Map(devices.map((device) => [device.deviceId, device])),
    [devices],
  );

  const rows = devices.map((device) => ({
    id: device.deviceId,
    deviceId: device.deviceId,
    status: device.status,
    lastPpm: device.lastPpm ?? '',
    lastSeen: device.lastSeen ?? '',
  }));

  const headers = [
    { key: 'deviceId', header: 'Device' },
    { key: 'status', header: 'Status' },
    { key: 'lastPpm', header: 'Last reading' },
    { key: 'lastSeen', header: 'Last seen' },
    { key: 'actions', header: 'Actions' },
  ];

  const openProvision = () => {
    pairAbortRef.current?.abort();
    pairAbortRef.current = null;
    setNewDeviceId('');
    setProvisionTouched(false);
    setActionError(null);
    setModal('provision');
  };

  const openPair = () => {
    pairAbortRef.current?.abort();
    pairAbortRef.current = null;
    setPairSsid('');
    setPairPassword('');
    setPairCode('');
    setPairTouched(false);
    setPairStage('idle');
    setPairError(null);
    setActionError(null);
    setModal('pair');
  };

  const closeModal = () => {
    pairAbortRef.current?.abort();
    pairAbortRef.current = null;
    setPairStage('idle');
    setPairError(null);
    setModal(null);
    setRotateTarget(null);
    setDeleteTarget(null);
    setCalibrationTarget(null);
    setCalibrationTouched(false);
    setActionError(null);
  };

  const openRotate = (device: Device) => {
    setRotateTarget(device);
    setActionError(null);
    setModal('rotate');
  };

  const openDelete = (device: Device) => {
    setDeleteTarget(device);
    setActionError(null);
    setModal('delete');
  };

  const openCalibration = (device: Device) => {
    setCalibrationTarget(device);
    setCalibrationR0(String(device.r0));
    setCalibrationSlope(String(device.slope));
    setCalibrationIntercept(String(device.intercept));
    setCalibrationTouched(false);
    setActionError(null);
    setModal('calibrate');
  };

  const provisionDevice = async () => {
    setProvisionTouched(true);
    const deviceId = newDeviceId.trim();
    if (!deviceIdPattern.test(deviceId)) {
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      const created = await client.provisionDevice(deviceId);
      setModal(null);
      setCredentials(created);
      notify('success', 'Device provisioned', `${created.deviceId} can now publish telemetry.`);
      await load(true);
    } catch (provisionError) {
      setActionError(friendlyError(provisionError));
    } finally {
      setActionPending(false);
    }
  };

  const pairNearby = async () => {
    if (pairStage !== 'idle') {
      return;
    }
    setPairTouched(true);
    const ssid = pairSsid.trim();
    const code = pairCode.trim();
    if (!ssid || !/^\d{6}$/.test(code)) {
      return;
    }
    if (!isWebBluetoothAvailable()) {
      setPairError(WEB_BLUETOOTH_UNAVAILABLE_MESSAGE);
      return;
    }
    pairAbortRef.current?.abort();
    const controller = new AbortController();
    pairAbortRef.current = controller;
    setPairError(null);
    const selection = requestBleDevice();
    setPairStage('choosing');
    let session: BleProvisioningSession;
    try {
      session = await selection;
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      pairAbortRef.current = null;
      setPairError(friendlyError(error));
      setPairStage('idle');
      return;
    }
    if (controller.signal.aborted) {
      session.disconnect();
      return;
    }
    try {
      setPairStage('provisioning');
      let credentials: ProvisionedDevice;
      try {
        credentials = await client.provisionDevice(session.deviceId);
      } catch (error) {
        if (!(error instanceof ApiError && (error.status === 409 || error.code === 'device_exists'))) {
          throw error;
        }
        if (controller.signal.aborted) {
          session.disconnect();
          return;
        }
        setPairStage('rotating');
        credentials = await client.rotateDevice(session.deviceId);
      }
      if (controller.signal.aborted) {
        session.disconnect();
        return;
      }
      await session.configure(
        {
          code,
          ssid,
          password: pairPassword,
          mqttHost: credentials.mqtt.host,
          mqttPort: credentials.mqtt.port,
          mqttPassword: credentials.secret,
        },
        {
          signal: controller.signal,
          onProgress: (stage) => {
            if (!controller.signal.aborted) {
              setPairStage(stage);
            }
          },
        },
      );
      if (controller.signal.aborted) {
        return;
      }
      pairAbortRef.current = null;
      closeModal();
      setPairSsid('');
      setPairPassword('');
      setPairCode('');
      setPairTouched(false);
      notify('success', 'Node paired', `${session.deviceId} is configured and connected to MQTT.`);
      await load(true);
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      pairAbortRef.current = null;
      setPairError(friendlyError(error));
      setPairStage('idle');
      session.disconnect();
    }
  };

  const rotateDevice = async () => {
    if (!rotateTarget) {
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      const rotated = await client.rotateDevice(rotateTarget.deviceId);
      closeModal();
      setCredentials(rotated);
      notify('success', 'Secret rotated', `${rotated.deviceId} has a new MQTT secret.`);
      await load(true);
    } catch (rotateError) {
      setActionError(friendlyError(rotateError));
    } finally {
      setActionPending(false);
    }
  };

  const deleteDevice = async () => {
    if (!deleteTarget) {
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      await client.deleteDevice(deleteTarget.deviceId);
      const deletedId = deleteTarget.deviceId;
      closeModal();
      notify('success', 'Device deleted', `${deletedId} and its readings were removed.`);
      await load(true);
    } catch (deleteError) {
      setActionError(friendlyError(deleteError));
    } finally {
      setActionPending(false);
    }
  };

  const saveCalibration = async () => {
    const target = calibrationTarget;
    if (!target) {
      return;
    }
    setCalibrationTouched(true);
    const r0Value = parseNumberInput(calibrationR0);
    const slopeValue = parseNumberInput(calibrationSlope);
    const interceptValue = parseNumberInput(calibrationIntercept);
    if (
      !Number.isFinite(r0Value) ||
      r0Value <= 0 ||
      !Number.isFinite(slopeValue) ||
      slopeValue >= 0 ||
      !Number.isFinite(interceptValue)
    ) {
      return;
    }
    setActionPending(true);
    setActionError(null);
    try {
      await client.updateDeviceCalibration(target.deviceId, {
        r0: r0Value,
        slope: slopeValue,
        intercept: interceptValue,
      });
      closeModal();
      notify(
        'success',
        'Calibration saved',
        `${target.deviceId} receives the new calibration on its next config sync.`,
      );
      await load(true);
    } catch (calibrationError) {
      setActionError(friendlyError(calibrationError));
    } finally {
      setActionPending(false);
    }
  };

  const openReadings = async (device: Device) => {
    setReadingsTarget(device);
    setReadingsOpen(true);
    setReadings([]);
    setReadingsError(null);
    setReadingsLoading(true);
    try {
      const page = await client.readings(device.deviceId, null, 50);
      setReadings(page.items);
    } catch (readingsLoadError) {
      setReadingsError(friendlyError(readingsLoadError));
    } finally {
      setReadingsLoading(false);
    }
  };

  const closeReadings = () => {
    setReadingsOpen(false);
  };

  const provisionInvalid = provisionTouched && !deviceIdPattern.test(newDeviceId.trim());
  const bluetoothAvailable = isWebBluetoothAvailable();
  const pairPending = pairStage !== 'idle';
  const pairInvalidSsid = pairTouched && !pairSsid.trim();
  const pairInvalidCode = pairTouched && !/^\d{6}$/.test(pairCode.trim());
  const calibrationR0Value = parseNumberInput(calibrationR0);
  const calibrationSlopeValue = parseNumberInput(calibrationSlope);
  const calibrationInterceptValue = parseNumberInput(calibrationIntercept);
  const calibrationR0Valid = Number.isFinite(calibrationR0Value) && calibrationR0Value > 0;
  const calibrationSlopeValid = Number.isFinite(calibrationSlopeValue) && calibrationSlopeValue < 0;
  const calibrationInterceptValid = Number.isFinite(calibrationInterceptValue);
  const calibrationValid =
    calibrationR0Valid && calibrationSlopeValid && calibrationInterceptValid;
  const calibrationR0Invalid = calibrationTouched && !calibrationR0Valid;
  const calibrationSlopeInvalid = calibrationTouched && !calibrationSlopeValid;
  const calibrationInterceptInvalid = calibrationTouched && !calibrationInterceptValid;

  return (
    <div className="agc-page">
      <PageHeader
        title="Fleet"
        description="Sensor nodes publish MQTT telemetry here. Provision a node to issue its credentials."
        actions={
          <>
            <Button
              kind="ghost"
              renderIcon={Renew}
              onClick={() => void load(true)}
              disabled={loading || refreshing}
            >
              {refreshing ? 'Refreshing' : 'Refresh'}
            </Button>
            <Button kind="secondary" onClick={openPair}>
              Pair nearby
            </Button>
            <Button kind="primary" renderIcon={Add} onClick={openProvision}>
              Provision device
            </Button>
          </>
        }
      >
        <Tag type={liveConnected ? 'green' : 'gray'} size="sm">
          {liveConnected ? 'Live updates connected' : 'Live updates reconnecting'}
        </Tag>
      </PageHeader>

      {loading ? (
        <div aria-busy="true">
          <p className="agc-visually-hidden" role="status">
            Loading devices
          </p>
          <DataTableSkeleton columnCount={5} rowCount={4} showHeader={false} showToolbar={false} />
        </div>
      ) : null}

      {!loading && error && devices.length === 0 ? (
        <EmptyState
          icon={<WarningAlt size={32} />}
          title="Could not load the fleet"
          description={error}
          action={
            <Button kind="secondary" renderIcon={Renew} onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      ) : null}

      {!loading && !(error && devices.length === 0) && (
        <>
          {error ? (
            <InlineNotification
              className="agc-notification"
              kind="error"
              title="Fleet data is out of date"
              subtitle={error}
              lowContrast
            />
          ) : null}

          {devices.length === 0 ? (
            <EmptyState
              icon={<DataBase size={32} />}
              title="No sensor nodes yet"
              description="Provision the first node to get its MQTT username, topic, and one-time secret."
              action={
                <Button kind="primary" renderIcon={Add} onClick={openProvision}>
                  Provision device
                </Button>
              }
            />
          ) : (
            <>
              <div className="agc-metrics">
                <Tile className="agc-metric">
                  <p className="agc-metric-label">Reporting</p>
                  <p className="agc-metric-value">{reporting}</p>
                  <p className="agc-metric-detail">{devices.length} provisioned</p>
                </Tile>
                <Tile className="agc-metric">
                  <p className="agc-metric-label">Alarming</p>
                  <p className="agc-metric-value">{alarms}</p>
                  <p className="agc-metric-detail">Needs attention now</p>
                </Tile>
                <Tile className="agc-metric">
                  <p className="agc-metric-label">Offline</p>
                  <p className="agc-metric-value">{offline}</p>
                  <p className="agc-metric-detail">No status heartbeat</p>
                </Tile>
              </div>

              <div className="agc-table-wrap">
                <DataTable rows={rows} headers={headers}>
                  {({
                    rows: tableRows,
                    headers: tableHeaders,
                    getHeaderProps,
                    getRowProps,
                    getTableProps,
                    getToolbarProps,
                    onInputChange,
                  }) => (
                    <TableContainer title="Provisioned devices">
                      <TableToolbar {...getToolbarProps()}>
                        <TableToolbarSearch
                          persistent
                          placeholder="Filter devices"
                          onChange={onInputChange}
                        />
                      </TableToolbar>
                      <Table {...getTableProps()} aria-label="Provisioned devices">
                        <TableHead>
                          <TableRow>
                            {tableHeaders.map((header) => (
                              <TableHeader {...getHeaderProps({ header })} key={header.key}>
                                {header.header}
                              </TableHeader>
                            ))}
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {tableRows.map((row) => {
                            const device = deviceById.get(row.id);
                            if (!device) {
                              return null;
                            }
                            return (
                              <TableRow {...getRowProps({ row })} key={row.id}>
                                {row.cells.map((cell) => {
                                  if (cell.info.header === 'deviceId') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <span className="agc-mono">{device.deviceId}</span>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'status') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <Tag type={statusTagType(device.status)} size="sm">
                                          {formatStatus(device.status)}
                                        </Tag>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'lastPpm') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <span className="agc-mono">{formatPpm(device.lastPpm)}</span>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'lastSeen') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <time
                                          dateTime={device.lastSeen ?? undefined}
                                          title={formatDateTime(device.lastSeen)}
                                        >
                                          {formatRelative(device.lastSeen)}
                                        </time>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'actions') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <div className="agc-row-actions">
                                        <OverflowMenu
                                          aria-label={`Actions for ${device.deviceId}`}
                                          iconDescription={`Actions for ${device.deviceId}`}
                                          size="sm"
                                        >
                                          <OverflowMenuItem
                                            itemText="View readings"
                                            onClick={() => void openReadings(device)}
                                          />
                                          <OverflowMenuItem
                                            itemText="Calibrate"
                                            onClick={() => openCalibration(device)}
                                          />
                                          <OverflowMenuItem
                                            itemText="Rotate secret"
                                            onClick={() => openRotate(device)}
                                          />
                                          <OverflowMenuItem
                                            hasDivider
                                            isDelete
                                            itemText="Delete device"
                                            onClick={() => openDelete(device)}
                                          />
                                        </OverflowMenu>
                                      </div>
                                    </TableCell>
                                    );
                                  }
                                  return <TableCell key={cell.id}>{cell.value}</TableCell>;
                                })}
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                </DataTable>
              </div>
            </>
          )}
        </>
      )}

      <Modal
        open={modal === 'provision'}
        modalHeading="Provision a device"
        modalLabel="Fleet"
        primaryButtonText={actionPending ? 'Provisioning' : 'Provision device'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={actionPending || !newDeviceId.trim() || provisionInvalid}
        onRequestClose={closeModal}
        onRequestSubmit={() => void provisionDevice()}
        shouldSubmitOnEnter
      >
        <p className="agc-modal-copy">
          Create credentials for a node. The device ID must match the value configured in the
          firmware.
        </p>
        <TextInput
          id="device-id"
          labelText="Device ID"
          placeholder="AGC-003"
          helperText="Letters, numbers, dots, underscores, and hyphens."
          value={newDeviceId}
          invalid={provisionInvalid}
          invalidText="Use only letters, numbers, dots, underscores, and hyphens."
          onChange={(event) => {
            setNewDeviceId(event.target.value);
            setProvisionTouched(true);
          }}
        />
        {actionError ? (
          <InlineNotification
            className="agc-modal-notification"
            kind="error"
            title="Device was not provisioned"
            subtitle={actionError}
            lowContrast
          />
        ) : null}
      </Modal>

      <Modal
        open={modal === 'pair'}
        modalHeading="Pair nearby node"
        modalLabel="Bluetooth setup"
        primaryButtonText={pairPending ? 'Pairing' : 'Pair node'}
        secondaryButtonText={bluetoothAvailable ? 'Cancel' : 'Close'}
        primaryButtonDisabled={
          pairPending ||
          !bluetoothAvailable ||
          !pairSsid.trim() ||
          !/^\d{6}$/.test(pairCode.trim())
        }
        onRequestClose={closeModal}
        onRequestSubmit={() => void pairNearby()}
        shouldSubmitOnEnter
      >
        <p className="agc-modal-copy">
          Power the node and keep it close to this computer. The browser asks which Bluetooth node
          to pair, then sends your Wi-Fi and MQTT credentials directly to it.
        </p>
        {!bluetoothAvailable ? (
          <div className="agc-pair-unavailable">
            <InlineNotification
              className="agc-modal-notification"
              kind="warning"
              title="Web Bluetooth is not available in this browser"
              subtitle={WEB_BLUETOOTH_UNAVAILABLE_MESSAGE}
              lowContrast
              hideCloseButton
            />
            <p className="agc-modal-copy agc-pair-unavailable-copy">
              Provision the device ID manually, then follow the node hotspot steps shown with its
              credentials to finish setup.
            </p>
            <Button kind="secondary" onClick={openProvision}>
              Use manual provisioning
            </Button>
          </div>
        ) : (
          <>
            <TextInput
              id="pair-wifi-ssid"
              labelText="Wi-Fi SSID"
              placeholder="Home network"
              value={pairSsid}
              invalid={pairInvalidSsid}
              invalidText="Enter the Wi-Fi network name."
              disabled={pairPending}
              onChange={(event) => {
                setPairSsid(event.target.value);
                setPairTouched(true);
              }}
            />
            <TextInput
              id="pair-wifi-password"
              labelText="Wi-Fi password"
              type="password"
              helperText="Leave empty for an open network."
              value={pairPassword}
              disabled={pairPending}
              onChange={(event) => {
                setPairPassword(event.target.value);
                setPairTouched(true);
              }}
            />
            <TextInput
              id="pair-setup-code"
              labelText="Six-digit setup code"
              placeholder="123456"
              helperText="Shown on the node OLED."
              inputMode="numeric"
              autoComplete="one-time-code"
              value={pairCode}
              invalid={pairInvalidCode}
              invalidText="Enter the six digits shown on the node OLED."
              disabled={pairPending}
              onChange={(event) => {
                setPairCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                setPairTouched(true);
              }}
            />
            {pairError ? (
              <InlineNotification
                className="agc-modal-notification"
                kind="error"
                title="Node was not paired"
                subtitle={pairError}
                lowContrast
              />
            ) : null}
            {pairPending ? (
              <div className="agc-pair-progress" role="status" aria-live="polite">
                <InlineLoading description={pairStageLabel(pairStage)} status="active" />
              </div>
            ) : null}
          </>
        )}
      </Modal>

      <Modal
        open={modal === 'rotate'}
        modalHeading={`Rotate the secret for ${rotateTarget?.deviceId ?? 'this device'}`}
        modalLabel="MQTT credentials"
        danger
        primaryButtonText={actionPending ? 'Rotating' : 'Rotate secret'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={actionPending}
        onRequestClose={closeModal}
        onRequestSubmit={() => void rotateDevice()}
      >
        <p className="agc-modal-copy">
          Rotating immediately replaces the node secret. Update the firmware before the node
          reconnects, or it will be rejected.
        </p>
        {actionError ? (
          <InlineNotification
            className="agc-modal-notification"
            kind="error"
            title="Secret was not rotated"
            subtitle={actionError}
            lowContrast
          />
        ) : null}
      </Modal>

      <Modal
        open={modal === 'calibrate'}
        modalHeading={`Calibrate ${calibrationTarget?.deviceId ?? 'this device'}`}
        modalLabel="MQ-2 calibration"
        primaryButtonText={actionPending ? 'Saving' : 'Save calibration'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={actionPending || !calibrationValid}
        onRequestClose={closeModal}
        onRequestSubmit={() => void saveCalibration()}
        shouldSubmitOnEnter
      >
        <p className="agc-modal-copy">
          Saved per node and pushed as retained MQTT config. R0 and the LPG curve convert the MQ-2
          voltage into ppm; the node stores them in NVS.
        </p>
        <TextInput
          id="calibration-r0"
          type="number"
          step="any"
          labelText="R0 calibration"
          helperText="Clean-air sensor resistance in kΩ. Must be greater than 0."
          value={calibrationR0}
          invalid={calibrationR0Invalid}
          invalidText="Enter an R0 greater than 0."
          onChange={(event) => {
            setCalibrationR0(event.target.value);
            setCalibrationTouched(true);
          }}
        />
        <TextInput
          id="calibration-slope"
          type="number"
          step="any"
          labelText="LPG slope (m)"
          helperText="MQ-2 LPG log-log curve slope. Must be negative."
          value={calibrationSlope}
          invalid={calibrationSlopeInvalid}
          invalidText="Enter a negative slope."
          onChange={(event) => {
            setCalibrationSlope(event.target.value);
            setCalibrationTouched(true);
          }}
        />
        <TextInput
          id="calibration-intercept"
          type="number"
          step="any"
          labelText="LPG intercept (b)"
          helperText="MQ-2 LPG log-log curve intercept."
          value={calibrationIntercept}
          invalid={calibrationInterceptInvalid}
          invalidText="Enter a valid intercept."
          onChange={(event) => {
            setCalibrationIntercept(event.target.value);
            setCalibrationTouched(true);
          }}
        />
        {actionError ? (
          <InlineNotification
            className="agc-modal-notification"
            kind="error"
            title="Calibration was not saved"
            subtitle={actionError}
            lowContrast
          />
        ) : null}
      </Modal>

      <Modal
        open={modal === 'delete'}
        modalHeading={`Delete ${deleteTarget?.deviceId ?? 'this device'}?`}
        modalLabel="Fleet"
        danger
        primaryButtonText={actionPending ? 'Deleting' : 'Delete device'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={actionPending}
        onRequestClose={closeModal}
        onRequestSubmit={() => void deleteDevice()}
      >
        <p className="agc-modal-copy">
          This removes the device, its readings, and its alerts. The node will be rejected until it
          is provisioned again.
        </p>
        {actionError ? (
          <InlineNotification
            className="agc-modal-notification"
            kind="error"
            title="Device was not deleted"
            subtitle={actionError}
            lowContrast
          />
        ) : null}
      </Modal>

      <Modal
        open={credentials !== null}
        modalHeading="Device credentials"
        modalLabel="Shown once"
        primaryButtonText="Done"
        onRequestClose={() => setCredentials(null)}
        onRequestSubmit={() => setCredentials(null)}
      >
        {credentials ? (
          <div className="agc-credentials">
            <p className="agc-modal-copy">
              Configure these values on {credentials.deviceId}. The secret is not shown again.
            </p>
            <InlineNotification
              className="agc-modal-notification"
              kind="warning"
              title="Store the secret now"
              subtitle="Closing this dialog discards the only copy shown by the console."
              lowContrast
              hideCloseButton
            />
            <div className="agc-secret-field">
              <p className="agc-secret-label">MQTT host</p>
              <CodeSnippet type="single" copyText={credentials.mqtt.host}>
                {credentials.mqtt.host}
              </CodeSnippet>
            </div>
            <div className="agc-secret-field">
              <p className="agc-secret-label">MQTT port</p>
              <CodeSnippet type="single" copyText={String(credentials.mqtt.port)}>
                {String(credentials.mqtt.port)}
              </CodeSnippet>
            </div>
            <div className="agc-secret-field">
              <p className="agc-secret-label">MQTT username</p>
              <CodeSnippet type="single" copyText={credentials.mqtt.username}>
                {credentials.mqtt.username}
              </CodeSnippet>
            </div>
            <div className="agc-secret-field">
              <p className="agc-secret-label">MQTT topic</p>
              <CodeSnippet type="single" copyText={credentials.mqtt.topic}>
                {credentials.mqtt.topic}
              </CodeSnippet>
            </div>
            <div className="agc-secret-field">
              <p className="agc-secret-label">MQTT password</p>
              <CodeSnippet type="single" copyText={credentials.secret}>
                {credentials.secret}
              </CodeSnippet>
            </div>
            <div className="agc-setup-help">
              <h3 className="agc-setup-title">Set up without Bluetooth</h3>
              <ol className="agc-setup-steps">
                <li>
                  Join the <span className="agc-mono">{credentials.deviceId}-Setup</span> Wi-Fi
                  hotspot broadcast by the node.
                </li>
                <li>
                  Open <span className="agc-mono">http://192.168.4.1</span> in a browser.
                </li>
                <li>Enter the six-digit setup code shown on the node OLED.</li>
                <li>
                  Fill in the Wi-Fi SSID and password, then the MQTT host, port, and password
                  shown above.
                </li>
              </ol>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={readingsOpen}
        size="lg"
        modalHeading={`${readingsTarget?.deviceId ?? 'Device'} readings`}
        modalLabel="Recent telemetry"
        primaryButtonText="Close"
        onRequestClose={closeReadings}
        onRequestSubmit={closeReadings}
      >
        {readingsLoading ? (
          <InlineLoading description="Loading recent readings" status="active" />
        ) : readingsError ? (
          <InlineNotification
            kind="error"
            title="Could not load readings"
            subtitle={readingsError}
            lowContrast
            hideCloseButton
          />
        ) : readings.length === 0 ? (
          <p className="agc-modal-copy">
            No readings have arrived from this node yet. Check that it is online and publishing to
            its MQTT topic.
          </p>
        ) : (
          <div className="agc-table-wrap">
            <Table aria-label="Recent readings">
              <TableHead>
                <TableRow>
                  <TableHeader>Received</TableHeader>
                  <TableHeader>Gas reading</TableHeader>
                  <TableHeader>Temperature</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {readings.map((reading) => (
                  <TableRow key={reading.readingId}>
                    <TableCell>
                      <time
                        dateTime={reading.receivedAt ?? undefined}
                        title={formatDateTime(reading.receivedAt)}
                      >
                        {formatDateTime(reading.receivedAt)}
                      </time>
                    </TableCell>
                    <TableCell className="agc-mono">{formatPpm(reading.ppm)}</TableCell>
                    <TableCell>{formatTemperature(reading.temp)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Modal>
    </div>
  );
}
