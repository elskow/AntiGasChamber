import { useState } from 'react';
import {
  Button,
  InlineNotification,
  PasswordInput,
  TextInput,
} from '@carbon/react';
import { friendlyError } from '../api';

interface LoginPageProps {
  onSignIn: (email: string, password: string) => Promise<void>;
  notice?: string | null;
}

export function LoginPage({ onSignIn, notice }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSignIn(email.trim(), password);
    } catch (signInError) {
      setError(friendlyError(signInError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="agc-login-page">
      <main className="agc-login-panel" aria-labelledby="login-title">
        <span className="agc-login-product">AntiGasChamber</span>
        <h1 id="login-title" className="agc-login-title">
          Sign in
        </h1>
        <p className="agc-login-copy">
          Monitor sensor nodes, review gas alerts, and manage console access.
        </p>

        {notice ? (
          <InlineNotification
            className="agc-login-notice"
            kind="warning"
            title="Session ended"
            subtitle={notice}
            lowContrast
            hideCloseButton
          />
        ) : null}

        {error ? (
          <InlineNotification
            className="agc-login-notice"
            kind="error"
            title="Sign-in failed"
            subtitle={error}
            lowContrast
            hideCloseButton
          />
        ) : null}

        <form
          className="agc-login-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <TextInput
            id="email"
            labelText="Email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <PasswordInput
            id="password"
            labelText="Password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <div className="agc-login-submit">
            <Button type="submit" kind="primary" disabled={busy}>
              {busy ? 'Signing in' : 'Sign in'}
            </Button>
          </div>
        </form>

        <p className="agc-login-note">
          Need access? Ask an existing operator to add your account in Users.
        </p>
      </main>
    </div>
  );
}
