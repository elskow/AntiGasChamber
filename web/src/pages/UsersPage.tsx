import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  DataTable,
  DataTableSkeleton,
  InlineNotification,
  Modal,
  OverflowMenu,
  OverflowMenuItem,
  PasswordInput,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableToolbar,
  TableToolbarSearch,
  TextInput,
} from '@carbon/react';
import { Add, Renew, UserMultiple, WarningAlt } from '@carbon/icons-react';
import type { AgcClient, Session, User } from '../api';
import { friendlyError } from '../api';
import type { Notify } from '../notify';
import { formatDateTime } from '../format';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';

interface UsersPageProps {
  client: AgcClient;
  session: Session;
  notify: Notify;
}

export function UsersPage({ client, session, notify }: UsersPageProps) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [addTouched, setAddTouched] = useState(false);
  const [adding, setAdding] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetTouched, setResetTouched] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadUsers = async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const result = await client.users();
      setUsers(result.users);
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
    void loadUsers();
  }, [client]);

  const openAdd = () => {
    setNewEmail('');
    setNewPassword('');
    setAddTouched(false);
    setActionError(null);
    setAddOpen(true);
  };

  const closeAdd = () => {
    setAddOpen(false);
    setActionError(null);
  };

  const addUser = async () => {
    setAddTouched(true);
    const email = newEmail.trim();
    if (!email.includes('@') || newPassword.length < 8) {
      return;
    }
    setAdding(true);
    setActionError(null);
    try {
      await client.createUser(email, newPassword);
      closeAdd();
      notify('success', 'User added', `${email} can now sign in.`);
      await loadUsers(true);
    } catch (addError) {
      setActionError(friendlyError(addError));
    } finally {
      setAdding(false);
    }
  };

  const openReset = (user: User) => {
    setResetTarget(user);
    setResetPassword('');
    setResetTouched(false);
    setActionError(null);
  };

  const closeReset = () => {
    setResetTarget(null);
    setActionError(null);
  };

  const resetUserPassword = async () => {
    setResetTouched(true);
    if (!resetTarget || resetPassword.length < 8) {
      return;
    }
    setResetting(true);
    setActionError(null);
    try {
      await client.resetPassword(resetTarget.id, resetPassword);
      const email = resetTarget.email;
      closeReset();
      notify('success', 'Password reset', `${email} has a new password.`);
    } catch (resetError) {
      setActionError(friendlyError(resetError));
    } finally {
      setResetting(false);
    }
  };

  const openDelete = (user: User) => {
    setDeleteTarget(user);
    setActionError(null);
  };

  const closeDelete = () => {
    setDeleteTarget(null);
    setActionError(null);
  };

  const deleteUser = async () => {
    if (!deleteTarget) {
      return;
    }
    setDeleting(true);
    setActionError(null);
    try {
      await client.deleteUser(deleteTarget.id);
      const email = deleteTarget.email;
      closeDelete();
      notify('success', 'User deleted', `${email} can no longer sign in.`);
      await loadUsers(true);
    } catch (deleteError) {
      setActionError(friendlyError(deleteError));
    } finally {
      setDeleting(false);
    }
  };

  const usersById = useMemo(() => new Map(users.map((user) => [String(user.id), user])), [users]);

  const headers = [
    { key: 'email', header: 'Email' },
    { key: 'createdAt', header: 'Created' },
    { key: 'actions', header: 'Actions' },
  ];

  const rows = users.map((user) => ({
    id: String(user.id),
    email: user.email,
    createdAt: user.createdAt ?? '',
    actions: '',
  }));

  const addEmailInvalid = addTouched && !newEmail.includes('@');
  const addPasswordInvalid = addTouched && newPassword.length < 8;
  const resetPasswordInvalid = resetTouched && resetPassword.length < 8;

  return (
    <div className="agc-page">
      <PageHeader
        title="Users"
        description="Accounts that can sign in to the console and the mobile app. New accounts are usable immediately."
        actions={
          <>
            <Button
              kind="ghost"
              renderIcon={Renew}
              onClick={() => void loadUsers(true)}
              disabled={loading || refreshing}
            >
              {refreshing ? 'Refreshing' : 'Refresh'}
            </Button>
            <Button kind="primary" renderIcon={Add} onClick={openAdd}>
              Add user
            </Button>
          </>
        }
      />

      {actionError && !addOpen && !resetTarget && !deleteTarget ? (
        <InlineNotification
          className="agc-notification"
          kind="error"
          title="User action failed"
          subtitle={actionError}
          lowContrast
        />
      ) : null}

      {loading ? (
        <div aria-busy="true">
          <p className="agc-visually-hidden" role="status">
            Loading users
          </p>
          <DataTableSkeleton columnCount={3} rowCount={4} showHeader={false} showToolbar={false} />
        </div>
      ) : null}

      {!loading && error && users.length === 0 ? (
        <EmptyState
          icon={<WarningAlt size={32} />}
          title="Could not load users"
          description={error}
          action={
            <Button kind="secondary" renderIcon={Renew} onClick={() => void loadUsers()}>
              Try again
            </Button>
          }
        />
      ) : null}

      {!loading && !(error && users.length === 0) && (
        <>
          {error ? (
            <InlineNotification
              className="agc-notification"
              kind="error"
              title="User data is out of date"
              subtitle={error}
              lowContrast
            />
          ) : null}

          {users.length === 0 ? (
            <EmptyState
              icon={<UserMultiple size={32} />}
              title="No users yet"
              description="Add the first account to let another operator sign in."
              action={
                <Button kind="primary" renderIcon={Add} onClick={openAdd}>
                  Add user
                </Button>
              }
            />
          ) : (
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
                  <TableContainer title="Accounts">
                    <TableToolbar {...getToolbarProps()}>
                      <TableToolbarSearch
                        persistent
                        placeholder="Filter users"
                        onChange={onInputChange}
                      />
                    </TableToolbar>
                    <Table {...getTableProps()} aria-label="Accounts">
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
                          const user = usersById.get(row.id);
                          if (!user) {
                            return null;
                          }
                          return (
                            <TableRow {...getRowProps({ row })} key={row.id}>
                              {row.cells.map((cell) => {
                                if (cell.info.header === 'email') {
                                  return (
                                    <TableCell key={cell.id}>
                                      <span className="agc-mono">{user.email}</span>
                                    </TableCell>
                                  );
                                }
                                if (cell.info.header === 'createdAt') {
                                  return (
                                    <TableCell key={cell.id}>
                                      <time dateTime={user.createdAt ?? undefined}>
                                        {formatDateTime(user.createdAt)}
                                      </time>
                                    </TableCell>
                                  );
                                }
                                if (cell.info.header === 'actions') {
                                  return (
                                    <TableCell key={cell.id}>
                                      <div className="agc-row-actions">
                                      <OverflowMenu
                                        aria-label={`Actions for ${user.email}`}
                                        iconDescription={`Actions for ${user.email}`}
                                        size="sm"
                                      >
                                        <OverflowMenuItem
                                          itemText="Reset password"
                                          onClick={() => openReset(user)}
                                        />
                                        <OverflowMenuItem
                                          hasDivider
                                          isDelete
                                          disabled={user.id === session.userId}
                                          title={
                                            user.id === session.userId
                                              ? 'You cannot delete the account you are signed in with.'
                                              : undefined
                                          }
                                          itemText="Delete user"
                                          onClick={() => openDelete(user)}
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
          )}
        </>
      )}

      <Modal
        open={addOpen}
        modalHeading="Add a user"
        modalLabel="Access"
        primaryButtonText={adding ? 'Adding' : 'Add user'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={adding}
        onRequestClose={closeAdd}
        onRequestSubmit={() => void addUser()}
        shouldSubmitOnEnter
      >
        <p className="agc-modal-copy">
          Create an account for the console and mobile app. Share the password with the account
          owner through a secure channel.
        </p>
        <TextInput
          id="new-user-email"
          type="email"
          labelText="Email"
          value={newEmail}
          autoComplete="off"
          invalid={addEmailInvalid}
          invalidText="Enter an email address."
          onChange={(event) => {
            setNewEmail(event.target.value);
            setAddTouched(true);
          }}
        />
        <PasswordInput
          id="new-user-password"
          labelText="Temporary password"
          helperText="At least 8 characters."
          value={newPassword}
          autoComplete="new-password"
          invalid={addPasswordInvalid}
          invalidText="Use at least 8 characters."
          onChange={(event) => {
            setNewPassword(event.target.value);
            setAddTouched(true);
          }}
        />
        {actionError ? (
          <InlineNotification
            className="agc-modal-notification"
            kind="error"
            title="User was not added"
            subtitle={actionError}
            lowContrast
          />
        ) : null}
      </Modal>

      <Modal
        open={resetTarget !== null}
        modalHeading={`Reset password for ${resetTarget?.email ?? 'this user'}`}
        modalLabel="Access"
        primaryButtonText={resetting ? 'Resetting' : 'Reset password'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={resetting}
        onRequestClose={closeReset}
        onRequestSubmit={() => void resetUserPassword()}
        shouldSubmitOnEnter
      >
        <p className="agc-modal-copy">Set a new password for this account.</p>
        <PasswordInput
          id="reset-user-password"
          labelText="New password"
          helperText="At least 8 characters."
          value={resetPassword}
          autoComplete="new-password"
          invalid={resetPasswordInvalid}
          invalidText="Use at least 8 characters."
          onChange={(event) => {
            setResetPassword(event.target.value);
            setResetTouched(true);
          }}
        />
        {actionError ? (
          <InlineNotification
            className="agc-modal-notification"
            kind="error"
            title="Password was not reset"
            subtitle={actionError}
            lowContrast
          />
        ) : null}
      </Modal>

      <Modal
        open={deleteTarget !== null}
        modalHeading={`Delete ${deleteTarget?.email ?? 'this user'}?`}
        modalLabel="Access"
        danger
        primaryButtonText={deleting ? 'Deleting' : 'Delete user'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={deleting || deleteTarget?.id === session.userId}
        onRequestClose={closeDelete}
        onRequestSubmit={() => void deleteUser()}
      >
        <p className="agc-modal-copy">
          This account will no longer be able to sign in. Devices and alerts are not owned by user
          accounts in this backend.
        </p>
        {actionError ? (
          <InlineNotification
            className="agc-modal-notification"
            kind="error"
            title="User was not deleted"
            subtitle={actionError}
            lowContrast
          />
        ) : null}
      </Modal>
    </div>
  );
}
