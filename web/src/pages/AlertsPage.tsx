import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  DataTable,
  DataTableSkeleton,
  Dropdown,
  InlineNotification,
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
} from '@carbon/react';
import { Notification, Renew, WarningAlt } from '@carbon/icons-react';
import type { AgcClient, Alert } from '../api';
import { friendlyError } from '../api';
import type { LiveAlertEvent } from '../live';
import type { Notify } from '../notify';
import { formatDateTime, formatPpm, formatStatus } from '../format';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

type AlertFilter = 'all' | 'unread' | 'active';

interface AlertFilterItem {
  id: AlertFilter;
  label: string;
}

const alertFilters: AlertFilterItem[] = [
  { id: 'all', label: 'All alerts' },
  { id: 'unread', label: 'Unread alerts' },
  { id: 'active', label: 'Active alerts' },
];

interface AlertsPageProps {
  client: AgcClient;
  liveConnected: boolean;
  liveAlert: LiveAlertEvent | null;
  notify: Notify;
}

function severityTagType(severity: string): 'red' | 'magenta' | 'gray' {
  if (severity === 'alarm') {
    return 'red';
  }
  if (severity === 'warning') {
    return 'magenta';
  }
  return 'gray';
}

export function AlertsPage({ client, liveConnected, liveAlert, notify }: AlertsPageProps) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<AlertFilter>('all');
  const [markingId, setMarkingId] = useState<string | null>(null);

  const loadAlerts = async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const page = await client.alerts(null, 50);
      setAlerts(page.items);
      setNext(page.next || null);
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
    void loadAlerts();
  }, [client]);

  useEffect(() => {
    if (!liveAlert) {
      return;
    }
    void loadAlerts(true);
  }, [liveAlert]);

  const loadMore = async () => {
    if (!next || loadingMore) {
      return;
    }
    setLoadingMore(true);
    setActionError(null);
    try {
      const page = await client.alerts(next, 50);
      setAlerts((current) => {
        const known = new Set(current.map((alert) => alert.alertId));
        return [...current, ...page.items.filter((alert) => !known.has(alert.alertId))];
      });
      setNext(page.next || null);
    } catch (moreError) {
      setActionError(friendlyError(moreError));
    } finally {
      setLoadingMore(false);
    }
  };

  const markRead = async (alert: Alert) => {
    setMarkingId(alert.alertId);
    setActionError(null);
    try {
      await client.markAlertRead(alert.alertId);
      setAlerts((current) =>
        current.map((item) =>
          item.alertId === alert.alertId ? { ...item, readAt: new Date().toISOString() } : item,
        ),
      );
      notify('success', 'Alert marked read', `${alert.deviceId} alert`);
    } catch (markError) {
      setActionError(friendlyError(markError));
    } finally {
      setMarkingId(null);
    }
  };

  const visibleAlerts = useMemo(
    () =>
      alerts.filter((alert) => {
        if (filter === 'unread') {
          return !alert.readAt;
        }
        if (filter === 'active') {
          return !alert.clearedAt;
        }
        return true;
      }),
    [alerts, filter],
  );

  const selectedFilter = alertFilters.find((item) => item.id === filter) ?? alertFilters[0];

  const headers = [
    { key: 'severity', header: 'Severity' },
    { key: 'deviceId', header: 'Device' },
    { key: 'peakPpm', header: 'Peak reading' },
    { key: 'triggeredAt', header: 'Triggered' },
    { key: 'state', header: 'State' },
    { key: 'read', header: 'Read' },
  ];

  const rows = visibleAlerts.map((alert) => ({
    id: alert.alertId,
    severity: alert.severity,
    deviceId: alert.deviceId,
    peakPpm: alert.peakPpm,
    triggeredAt: alert.triggeredAt ?? '',
    state: alert.clearedAt ? 'cleared' : 'active',
    read: alert.readAt ? 'read' : 'unread',
  }));

  const alertById = useMemo(
    () => new Map(visibleAlerts.map((alert) => [alert.alertId, alert])),
    [visibleAlerts],
  );

  return (
    <div className="agc-page">
      <PageHeader
        title="Alerts"
        description="Gas events classified by the backend. Investigate active alarms and mark reviewed events as read."
        actions={
          <>
            <div className="agc-filter">
              <Dropdown
                id="alert-filter"
                titleText="Filter alerts"
                label="Filter alerts"
                items={alertFilters}
                selectedItem={selectedFilter}
                itemToString={(item) => (item ? item.label : '')}
                onChange={({ selectedItem: item }) => setFilter(item?.id ?? 'all')}
                size="sm"
              />
            </div>
            <Button
              kind="ghost"
              renderIcon={Renew}
              onClick={() => void loadAlerts(true)}
              disabled={loading || refreshing}
            >
              {refreshing ? 'Refreshing' : 'Refresh'}
            </Button>
          </>
        }
      >
        <Tag type={liveConnected ? 'green' : 'gray'} size="sm">
          {liveConnected ? 'Live updates connected' : 'Live updates reconnecting'}
        </Tag>
      </PageHeader>

      {actionError ? (
        <InlineNotification
          className="agc-notification"
          kind="error"
          title="Alert action failed"
          subtitle={actionError}
          lowContrast
        />
      ) : null}

      {loading ? (
        <div aria-busy="true">
          <p className="agc-visually-hidden" role="status">
            Loading alerts
          </p>
          <DataTableSkeleton columnCount={6} rowCount={5} showHeader={false} showToolbar={false} />
        </div>
      ) : null}

      {!loading && error && alerts.length === 0 ? (
        <EmptyState
          icon={<WarningAlt size={32} />}
          title="Could not load alerts"
          description={error}
          action={
            <Button kind="secondary" renderIcon={Renew} onClick={() => void loadAlerts()}>
              Try again
            </Button>
          }
        />
      ) : null}

      {!loading && !(error && alerts.length === 0) && (
        <>
          {error ? (
            <InlineNotification
              className="agc-notification"
              kind="error"
              title="Alert data is out of date"
              subtitle={error}
              lowContrast
            />
          ) : null}

          {visibleAlerts.length === 0 ? (
            <EmptyState
              icon={<Notification size={32} />}
              title={alerts.length === 0 ? 'No alerts yet' : 'No alerts match this filter'}
              description={
                alerts.length === 0
                  ? 'Alerts appear when a sensor reports sustained gas levels. A low reading clears an active alarm.'
                  : 'Change the filter to see cleared or read events.'
              }
              action={
                alerts.length > 0 ? (
                  <Button kind="secondary" onClick={() => setFilter('all')}>
                    Show all alerts
                  </Button>
                ) : (
                  <Button kind="ghost" renderIcon={Renew} onClick={() => void loadAlerts()}>
                    Refresh alerts
                  </Button>
                )
              }
            />
          ) : (
            <>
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
                    <TableContainer title="Alert history" description="Newest events first">
                      <TableToolbar {...getToolbarProps()}>
                        <TableToolbarSearch
                          persistent
                          placeholder="Filter alerts"
                          onChange={onInputChange}
                        />
                      </TableToolbar>
                      <Table {...getTableProps()} aria-label="Alert history">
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
                            const alert = alertById.get(row.id);
                            if (!alert) {
                              return null;
                            }
                            return (
                              <TableRow {...getRowProps({ row })} key={row.id}>
                                {row.cells.map((cell) => {
                                  if (cell.info.header === 'severity') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <Tag type={severityTagType(alert.severity)} size="sm">
                                          {formatStatus(alert.severity)}
                                        </Tag>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'deviceId') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <span className="agc-mono">{alert.deviceId}</span>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'peakPpm') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <span className="agc-mono">{formatPpm(alert.peakPpm)}</span>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'triggeredAt') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <time
                                          dateTime={alert.triggeredAt ?? undefined}
                                          title={formatDateTime(alert.triggeredAt)}
                                        >
                                          {formatDateTime(alert.triggeredAt)}
                                        </time>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'state') {
                                    return (
                                      <TableCell key={cell.id}>
                                        <Tag
                                          type={alert.clearedAt ? 'green' : 'red'}
                                          size="sm"
                                        >
                                          {alert.clearedAt ? 'Cleared' : 'Active'}
                                        </Tag>
                                      </TableCell>
                                    );
                                  }
                                  if (cell.info.header === 'read') {
                                    return (
                                      <TableCell key={cell.id}>
                                        {alert.readAt ? (
                                          <span className="agc-muted">Read</span>
                                        ) : (
                                          <Button
                                            kind="ghost"
                                            size="sm"
                                            onClick={() => void markRead(alert)}
                                            disabled={markingId === alert.alertId}
                                          >
                                            {markingId === alert.alertId ? 'Marking' : 'Mark read'}
                                          </Button>
                                        )}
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

              {next ? (
                <div className="agc-load-more">
                  <Button kind="ghost" onClick={() => void loadMore()} disabled={loadingMore}>
                    {loadingMore ? 'Loading older alerts' : 'Load older alerts'}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
