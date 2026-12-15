import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Theme } from '@carbon/react';
import { AgcClient, login, type LiveEvent, type Session } from './api';
import { useLive } from './useLive';
import type { LiveAlertEvent, LiveReadingEvent } from './live';
import type { Notify } from './notify';
import { routeFromPath, routePaths, routeTitles, type Route } from './routes';
import { AppShell } from './components/AppShell';
import { LoginPage } from './components/LoginPage';
import { ToastStack, type ToastMessage } from './components/ToastStack';
import { FleetPage } from './pages/FleetPage';
import { AlertsPage } from './pages/AlertsPage';
import { UsersPage } from './pages/UsersPage';
import { SettingsPage } from './pages/SettingsPage';

const sessionKey = 'agc.web.session';
const themeKey = 'agc.web.theme';

type ColorTheme = 'white' | 'g100';

function readSession(): Session | null {
  try {
    const raw = window.localStorage.getItem(sessionKey);
    if (!raw) {
      return null;
    }
    const value = JSON.parse(raw) as Partial<Session>;
    if (
      typeof value.token === 'string' &&
      value.token &&
      typeof value.userId === 'number' &&
      typeof value.email === 'string'
    ) {
      return { token: value.token, userId: value.userId, email: value.email };
    }
  } catch {
    return null;
  }
  return null;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(readSession);
  const [route, setRoute] = useState<Route>(() => routeFromPath(window.location.pathname));
  const [theme, setTheme] = useState<ColorTheme>(() =>
    window.localStorage.getItem(themeKey) === 'g100' ? 'g100' : 'white',
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [liveReading, setLiveReading] = useState<LiveReadingEvent | null>(null);
  const [liveAlert, setLiveAlert] = useState<LiveAlertEvent | null>(null);
  const toastSequence = useRef(0);
  const liveSequence = useRef(0);

  useEffect(() => {
    document.body.classList.remove('cds--white', 'cds--g100');
    document.body.classList.add(theme === 'g100' ? 'cds--g100' : 'cds--white');
    window.localStorage.setItem(themeKey, theme);
  }, [theme]);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(routeFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!session) {
      return;
    }
    const canonicalPath = routePaths[route];
    if (window.location.pathname !== canonicalPath) {
      window.history.replaceState(null, '', canonicalPath);
    }
  }, [session, route]);

  useEffect(() => {
    document.title = session
      ? `${routeTitles[route]} · AntiGasChamber`
      : 'Sign in · AntiGasChamber';
  }, [session, route]);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback<Notify>(
    (kind, title, subtitle) => {
      const id = ++toastSequence.current;
      setToasts((current) => [...current.slice(-2), { id, kind, title, subtitle }]);
      window.setTimeout(() => dismissToast(id), 8000);
    },
    [dismissToast],
  );

  const handleUnauthorized = useCallback(() => {
    setSession(null);
    window.localStorage.removeItem(sessionKey);
    setNotice('Your session expired. Sign in again to continue.');
    setLiveReading(null);
    setLiveAlert(null);
    setToasts([]);
  }, []);

  const client = useMemo(
    () => (session ? new AgcClient(session.token, handleUnauthorized) : null),
    [session, handleUnauthorized],
  );

  const handleLive = useCallback(
    (event: LiveEvent) => {
      const seq = ++liveSequence.current;
      if (event.type === 'reading') {
        setLiveReading({ ...event, seq });
        return;
      }
      const cleared = Boolean(event.cleared);
      setLiveAlert({ ...event, cleared, seq });
      if (cleared) {
        pushToast('info', 'Alert cleared', `${event.deviceId} returned to a safe reading.`);
      } else if (event.severity === 'alarm') {
        pushToast('error', 'Gas alarm', `${event.deviceId} peaked at ${Math.round(event.peakPpm)} ppm.`);
      } else {
        pushToast('warning', 'Gas warning', `${event.deviceId} peaked at ${Math.round(event.peakPpm)} ppm.`);
      }
    },
    [pushToast],
  );

  const liveConnected = useLive(session?.token ?? null, handleLive);

  const navigate = useCallback((nextRoute: Route) => {
    const nextPath = routePaths[nextRoute];
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, left: 0 });
  }, []);

  const signIn = async (email: string, password: string) => {
    const nextSession = await login(email, password);
    window.localStorage.setItem(sessionKey, JSON.stringify(nextSession));
    setSession(nextSession);
    setNotice(null);
    const targetRoute = routeFromPath(window.location.pathname);
    setRoute(targetRoute);
    if (window.location.pathname !== routePaths[targetRoute]) {
      window.history.replaceState(null, '', routePaths[targetRoute]);
    }
  };

  const signOut = () => {
    setSession(null);
    window.localStorage.removeItem(sessionKey);
    setNotice(null);
    setLiveReading(null);
    setLiveAlert(null);
    setToasts([]);
    window.history.replaceState(null, '', routePaths.fleet);
    setRoute('fleet');
  };

  return (
    <Theme theme={theme} className="agc-app">
      {session && client ? (
        <>
          <AppShell
            session={session}
            route={route}
            theme={theme}
            onNavigate={navigate}
            onToggleTheme={() => setTheme((current) => (current === 'g100' ? 'white' : 'g100'))}
            onSignOut={signOut}
          >
            {route === 'fleet' ? (
              <FleetPage
                client={client}
                liveConnected={liveConnected}
                liveReading={liveReading}
                liveAlert={liveAlert}
                notify={pushToast}
              />
            ) : null}
            {route === 'alerts' ? (
              <AlertsPage
                client={client}
                liveConnected={liveConnected}
                liveAlert={liveAlert}
                notify={pushToast}
              />
            ) : null}
            {route === 'users' ? (
              <UsersPage client={client} session={session} notify={pushToast} />
            ) : null}
            {route === 'settings' ? <SettingsPage client={client} notify={pushToast} /> : null}
          </AppShell>
          <ToastStack items={toasts} onDismiss={dismissToast} />
        </>
      ) : (
        <LoginPage onSignIn={signIn} notice={notice} />
      )}
    </Theme>
  );
}
