import { useEffect, useState } from 'react';
import { Button, InlineLoading, InlineNotification, TextInput, Toggle } from '@carbon/react';
import { Renew, Save, WarningAlt } from '@carbon/icons-react';
import type { AgcClient, Settings } from '../api';
import { friendlyError } from '../api';
import type { Notify } from '../notify';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

interface SettingsPageProps {
  client: AgcClient;
  notify: Notify;
}

interface SettingsForm {
  warningPpm: string;
  alarmPpm: string;
  clearMarginPpm: string;
  confirmations: string;
  minAlertIntervalMinutes: string;
  readingRetentionDays: string;
  offlineTimeoutSeconds: string;
  apnsKeyPath: string;
  apnsKeyId: string;
  apnsTeamId: string;
  apnsBundleId: string;
  apnsProduction: boolean;
  fcmProjectId: string;
}

function formatNumber(value: number): string {
  return String(value);
}

function toForm(settings: Settings): SettingsForm {
  return {
    warningPpm: formatNumber(settings.warningPpm),
    alarmPpm: formatNumber(settings.alarmPpm),
    clearMarginPpm: formatNumber(settings.clearMarginPpm),
    confirmations: String(settings.confirmations),
    minAlertIntervalMinutes: String(settings.minAlertIntervalMinutes),
    readingRetentionDays: String(settings.readingRetentionDays),
    offlineTimeoutSeconds: String(settings.offlineTimeoutSeconds),
    apnsKeyPath: settings.apnsKeyPath,
    apnsKeyId: settings.apnsKeyId,
    apnsTeamId: settings.apnsTeamId,
    apnsBundleId: settings.apnsBundleId,
    apnsProduction: settings.apnsProduction,
    fcmProjectId: settings.fcmProjectId,
  };
}

function parseNumber(value: string): number | null {
  if (!value.trim()) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseInteger(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function validateForm(form: SettingsForm): {
  value: Settings | null;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};
  const warningPpm = parseNumber(form.warningPpm);
  const alarmPpm = parseNumber(form.alarmPpm);
  const clearMarginPpm = parseNumber(form.clearMarginPpm);
  const confirmations = parseInteger(form.confirmations);
  const minAlertIntervalMinutes = parseInteger(form.minAlertIntervalMinutes);
  const readingRetentionDays = parseInteger(form.readingRetentionDays);
  const offlineTimeoutSeconds = parseInteger(form.offlineTimeoutSeconds);

  if (warningPpm === null || warningPpm <= 0) {
    errors.warningPpm = 'Enter a value greater than 0.';
  }
  if (alarmPpm === null || warningPpm === null || alarmPpm <= warningPpm) {
    errors.alarmPpm = 'Must be greater than the warning threshold.';
  }
  if (
    clearMarginPpm === null ||
    warningPpm === null ||
    clearMarginPpm < 0 ||
    clearMarginPpm >= warningPpm
  ) {
    errors.clearMarginPpm = 'Must be at least 0 and less than the warning threshold.';
  }
  if (confirmations === null || confirmations < 1 || confirmations > 100) {
    errors.confirmations = 'Enter a whole number between 1 and 100.';
  }
  if (
    minAlertIntervalMinutes === null ||
    minAlertIntervalMinutes < 0 ||
    minAlertIntervalMinutes > 43200
  ) {
    errors.minAlertIntervalMinutes = 'Enter a whole number between 0 and 43200.';
  }
  if (
    readingRetentionDays === null ||
    readingRetentionDays < 1 ||
    readingRetentionDays > 3650
  ) {
    errors.readingRetentionDays = 'Enter a whole number between 1 and 3650.';
  }
  if (
    offlineTimeoutSeconds === null ||
    offlineTimeoutSeconds < 10 ||
    offlineTimeoutSeconds > 86400
  ) {
    errors.offlineTimeoutSeconds = 'Enter a whole number between 10 and 86400.';
  }

  const apnsKeyPath = form.apnsKeyPath.trim();
  const apnsKeyId = form.apnsKeyId.trim();
  const apnsTeamId = form.apnsTeamId.trim();
  const apnsBundleId = form.apnsBundleId.trim();
  const fcmProjectId = form.fcmProjectId.trim();
  if (apnsKeyPath) {
    if (!apnsKeyId) {
      errors.apnsKeyId = 'Required when an APNs key path is set.';
    }
    if (!apnsTeamId) {
      errors.apnsTeamId = 'Required when an APNs key path is set.';
    }
    if (!apnsBundleId) {
      errors.apnsBundleId = 'Required when an APNs key path is set.';
    }
  }

  if (Object.keys(errors).length > 0) {
    return { value: null, errors };
  }

  return {
    value: {
      warningPpm: warningPpm as number,
      alarmPpm: alarmPpm as number,
      clearMarginPpm: clearMarginPpm as number,
      confirmations: confirmations as number,
      minAlertIntervalMinutes: minAlertIntervalMinutes as number,
      readingRetentionDays: readingRetentionDays as number,
      offlineTimeoutSeconds: offlineTimeoutSeconds as number,
      apnsKeyPath,
      apnsKeyId,
      apnsTeamId,
      apnsBundleId,
      apnsProduction: form.apnsProduction,
      fcmProjectId,
    },
    errors,
  };
}

export function SettingsPage({ client, notify }: SettingsPageProps) {
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fcmCredentialConfigured, setFcmCredentialConfigured] = useState(false);
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [credentialError, setCredentialError] = useState<string | null>(null);

  const load = async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const [next, credential] = await Promise.all([
        client.settings(),
        client.firebaseServiceAccountStatus(),
      ]);
      setForm(toForm(next));
      setFcmCredentialConfigured(credential.configured);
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

  const update = <K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    setActionError(null);
  };

  const result = form ? validateForm(form) : { value: null, errors: {} };
  const hasErrors = Object.keys(result.errors).length > 0;

  const save = async () => {
    if (!result.value || saving) {
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const saved = await client.updateSettings(result.value);
      setForm(toForm(saved));
      notify('success', 'Settings saved', 'Changes apply immediately.');
    } catch (saveError) {
      setActionError(friendlyError(saveError));
    } finally {
      setSaving(false);
    }
  };

  const uploadFirebaseCredential = async (file: File) => {
    if (credentialBusy) {
      return;
    }
    setCredentialBusy(true);
    setCredentialError(null);
    try {
      const uploaded = await client.uploadFirebaseServiceAccount(file);
      const next = await client.settings();
      setForm(toForm(next));
      setFcmCredentialConfigured(uploaded.configured);
      notify(
        'success',
        'Service account uploaded',
        `FCM project ${uploaded.projectId ?? next.fcmProjectId} is configured.`,
      );
    } catch (uploadError) {
      setCredentialError(friendlyError(uploadError));
    } finally {
      setCredentialBusy(false);
    }
  };

  const removeFirebaseCredential = async () => {
    if (credentialBusy) {
      return;
    }
    setCredentialBusy(true);
    setCredentialError(null);
    try {
      await client.removeFirebaseServiceAccount();
      setFcmCredentialConfigured(false);
      notify(
        'success',
        'Service account removed',
        'FCM falls back to backend environment credentials or dry-run mode.',
      );
    } catch (removeError) {
      setCredentialError(friendlyError(removeError));
    } finally {
      setCredentialBusy(false);
    }
  };

  return (
    <div className="agc-page">
      <PageHeader
        title="Settings"
        description="Alert thresholds, reading retention, and push delivery for every node on this deployment."
        actions={
          <>
            <Button
              kind="ghost"
              renderIcon={Renew}
              onClick={() => void load(true)}
              disabled={loading || refreshing || saving}
            >
              {refreshing ? 'Refreshing' : 'Refresh'}
            </Button>
            <Button
              kind="primary"
              renderIcon={Save}
              onClick={() => void save()}
              disabled={!form || loading || saving || hasErrors}
            >
              {saving ? 'Saving' : 'Save settings'}
            </Button>
          </>
        }
      />

      {actionError ? (
        <InlineNotification
          className="agc-notification"
          kind="error"
          title="Settings were not saved"
          subtitle={actionError}
          lowContrast
        />
      ) : null}

      {loading && !form ? (
        <div aria-busy="true" className="agc-settings-loading">
          <InlineLoading description="Loading settings" status="active" />
        </div>
      ) : null}

      {!loading && error && !form ? (
        <EmptyState
          icon={<WarningAlt size={32} />}
          title="Could not load settings"
          description={error}
          action={
            <Button kind="secondary" renderIcon={Renew} onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      ) : null}

      {error && form ? (
        <InlineNotification
          className="agc-notification"
          kind="error"
          title="Settings are out of date"
          subtitle={error}
          lowContrast
        />
      ) : null}

      {form ? (
        <form
          className="agc-settings-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <section className="agc-settings-section">
            <h2 className="agc-settings-section-title">Alerting</h2>
            <p className="agc-settings-section-copy">
              Thresholds are evaluated on the server and pushed to nodes for local alarm behavior.
              Changes apply to the next reading and to connected nodes without reflashing.
            </p>
            <div className="agc-settings-grid">
              <TextInput
                id="settings-warning-ppm"
                type="number"
                labelText="Warning threshold (ppm)"
                helperText="Triggers a warning at or above this reading."
                value={form.warningPpm}
                invalid={Boolean(result.errors.warningPpm)}
                invalidText={result.errors.warningPpm}
                onChange={(event) => update('warningPpm', event.target.value)}
              />
              <TextInput
                id="settings-alarm-ppm"
                type="number"
                labelText="Alarm threshold (ppm)"
                helperText="Triggers a gas leak alarm at or above this reading."
                value={form.alarmPpm}
                invalid={Boolean(result.errors.alarmPpm)}
                invalidText={result.errors.alarmPpm}
                onChange={(event) => update('alarmPpm', event.target.value)}
              />
              <TextInput
                id="settings-clear-margin-ppm"
                type="number"
                labelText="Clear margin (ppm)"
                helperText="Alerts clear once readings fall below warning minus this margin."
                value={form.clearMarginPpm}
                invalid={Boolean(result.errors.clearMarginPpm)}
                invalidText={result.errors.clearMarginPpm}
                onChange={(event) => update('clearMarginPpm', event.target.value)}
              />
              <TextInput
                id="settings-confirmations"
                type="number"
                labelText="Confirmations"
                helperText="Consecutive readings required before an alert is raised."
                value={form.confirmations}
                invalid={Boolean(result.errors.confirmations)}
                invalidText={result.errors.confirmations}
                onChange={(event) => update('confirmations', event.target.value)}
              />
              <TextInput
                id="settings-cooldown"
                type="number"
                labelText="Alert cooldown (minutes)"
                helperText="Minimum gap between alert notifications per device. 0 disables cooldown."
                value={form.minAlertIntervalMinutes}
                invalid={Boolean(result.errors.minAlertIntervalMinutes)}
                invalidText={result.errors.minAlertIntervalMinutes}
                onChange={(event) => update('minAlertIntervalMinutes', event.target.value)}
              />
            </div>
          </section>

          <section className="agc-settings-section">
            <h2 className="agc-settings-section-title">Data and devices</h2>
            <p className="agc-settings-section-copy">
              Control how long telemetry stays in SQLite and when quiet nodes drop offline.
            </p>
            <div className="agc-settings-grid">
              <TextInput
                id="settings-retention-days"
                type="number"
                labelText="Reading retention (days)"
                helperText="Readings older than this are pruned every hour."
                value={form.readingRetentionDays}
                invalid={Boolean(result.errors.readingRetentionDays)}
                invalidText={result.errors.readingRetentionDays}
                onChange={(event) => update('readingRetentionDays', event.target.value)}
              />
              <TextInput
                id="settings-offline-timeout"
                type="number"
                labelText="Offline timeout (seconds)"
                helperText="A silent node is marked offline after this many seconds. Checked every 10 seconds."
                value={form.offlineTimeoutSeconds}
                invalid={Boolean(result.errors.offlineTimeoutSeconds)}
                invalidText={result.errors.offlineTimeoutSeconds}
                onChange={(event) => update('offlineTimeoutSeconds', event.target.value)}
              />
            </div>
          </section>

          <section className="agc-settings-section">
            <h2 className="agc-settings-section-title">Push notifications</h2>
            <p className="agc-settings-section-copy">
              Leave a provider blank to keep it in dry-run mode, which logs deliveries instead of
              sending them. Upload the Firebase service account JSON to enable FCM HTTP v1; it is
              stored on the backend data volume and the project ID is filled automatically. The
              APNs key file stays on the backend host.
            </p>
            <div className="agc-settings-grid">
              <TextInput
                id="settings-apns-key-path"
                labelText="APNs key path"
                helperText="Path to the .p8 key on the backend host."
                value={form.apnsKeyPath}
                invalid={Boolean(result.errors.apnsKeyPath)}
                invalidText={result.errors.apnsKeyPath}
                onChange={(event) => update('apnsKeyPath', event.target.value)}
              />
              <TextInput
                id="settings-apns-key-id"
                labelText="APNs key ID"
                value={form.apnsKeyId}
                invalid={Boolean(result.errors.apnsKeyId)}
                invalidText={result.errors.apnsKeyId}
                onChange={(event) => update('apnsKeyId', event.target.value)}
              />
              <TextInput
                id="settings-apns-team-id"
                labelText="APNs team ID"
                value={form.apnsTeamId}
                invalid={Boolean(result.errors.apnsTeamId)}
                invalidText={result.errors.apnsTeamId}
                onChange={(event) => update('apnsTeamId', event.target.value)}
              />
              <TextInput
                id="settings-apns-bundle-id"
                labelText="APNs bundle ID"
                value={form.apnsBundleId}
                invalid={Boolean(result.errors.apnsBundleId)}
                invalidText={result.errors.apnsBundleId}
                onChange={(event) => update('apnsBundleId', event.target.value)}
              />
              <TextInput
                id="settings-fcm-project-id"
                labelText="FCM project ID"
                helperText="Set automatically when a service account JSON is uploaded; falls back to backend application-default credentials."
                value={form.fcmProjectId}
                invalid={Boolean(result.errors.fcmProjectId)}
                invalidText={result.errors.fcmProjectId}
                onChange={(event) => update('fcmProjectId', event.target.value)}
              />
              <div className="agc-settings-upload">
                <div className="agc-settings-upload-header">
                  <label className="agc-settings-upload-label" htmlFor="settings-fcm-service-account">
                    Firebase service account JSON
                  </label>
                  <span
                    className={`agc-settings-upload-status${fcmCredentialConfigured ? ' is-configured' : ''}`}
                  >
                    {fcmCredentialConfigured ? 'Configured' : 'Not uploaded'}
                  </span>
                </div>
                <p className="agc-settings-upload-help">
                  Upload the Firebase service account JSON to enable FCM HTTP v1. It is saved in
                  the backend data volume and the project ID is filled automatically. The private
                  key is never returned to the browser.
                </p>
                <div className="agc-settings-upload-actions">
                  <input
                    id="settings-fcm-service-account"
                    className="agc-settings-file-input"
                    type="file"
                    accept=".json,application/json"
                    disabled={credentialBusy}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (file) {
                        void uploadFirebaseCredential(file);
                      }
                    }}
                  />
                  {fcmCredentialConfigured ? (
                    <Button
                      kind="danger--tertiary"
                      size="sm"
                      disabled={credentialBusy}
                      onClick={() => void removeFirebaseCredential()}
                    >
                      {credentialBusy ? 'Working…' : 'Remove service account'}
                    </Button>
                  ) : null}
                </div>
                {credentialError ? (
                  <InlineNotification
                    className="agc-notification"
                    kind="error"
                    title="Service account was not updated"
                    subtitle={credentialError}
                    lowContrast
                  />
                ) : null}
              </div>
            </div>
            <Toggle
              id="settings-apns-production"
              className="agc-settings-toggle"
              labelText="APNs environment"
              labelA="Development"
              labelB="Production"
              toggled={form.apnsProduction}
              onToggle={(checked) => update('apnsProduction', checked)}
            />
          </section>
        </form>
      ) : null}
    </div>
  );
}
