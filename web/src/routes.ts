export type Route = 'fleet' | 'alerts' | 'users' | 'settings';

export const routePaths: Record<Route, string> = {
  fleet: '/fleet',
  alerts: '/alerts',
  users: '/users',
  settings: '/settings',
};

export const routeTitles: Record<Route, string> = {
  fleet: 'Fleet',
  alerts: 'Alerts',
  users: 'Users',
  settings: 'Settings',
};

export function routeFromPath(pathname: string): Route {
  if (pathname === routePaths.alerts) {
    return 'alerts';
  }
  if (pathname === routePaths.users) {
    return 'users';
  }
  if (pathname === routePaths.settings) {
    return 'settings';
  }
  return 'fleet';
}
