import { useEffect, useState, type ReactNode } from 'react';
import {
  Header,
  HeaderGlobalAction,
  HeaderGlobalBar,
  HeaderMenuButton,
  HeaderName,
  SideNav,
  SideNavItems,
  SideNavLink,
  SkipToContent,
} from '@carbon/react';
import {
  Asleep,
  Dashboard,
  Light,
  Logout,
  Notification,
  Settings,
  UserMultiple,
} from '@carbon/icons-react';
import type { Session } from '../api';
import { routePaths, type Route } from '../routes';

interface AppShellProps {
  session: Session;
  route: Route;
  theme: 'white' | 'g100';
  onNavigate: (route: Route) => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
  children: ReactNode;
}

interface NavigationProps {
  route: Route;
  onNavigate: (route: Route) => void;
  onClose: () => void;
}

function Navigation({ route, onNavigate, onClose }: NavigationProps) {
  return (
    <SideNavItems>
      <SideNavLink
        href={routePaths.fleet}
        renderIcon={Dashboard}
        isActive={route === 'fleet'}
        onClick={(event) => {
          event.preventDefault();
          onNavigate('fleet');
          onClose();
        }}
      >
        Fleet
      </SideNavLink>
      <SideNavLink
        href={routePaths.alerts}
        renderIcon={Notification}
        isActive={route === 'alerts'}
        onClick={(event) => {
          event.preventDefault();
          onNavigate('alerts');
          onClose();
        }}
      >
        Alerts
      </SideNavLink>
      <SideNavLink
        href={routePaths.users}
        renderIcon={UserMultiple}
        isActive={route === 'users'}
        onClick={(event) => {
          event.preventDefault();
          onNavigate('users');
          onClose();
        }}
      >
        Users
      </SideNavLink>
      <SideNavLink
        href={routePaths.settings}
        renderIcon={Settings}
        isActive={route === 'settings'}
        onClick={(event) => {
          event.preventDefault();
          onNavigate('settings');
          onClose();
        }}
      >
        Settings
      </SideNavLink>
    </SideNavItems>
  );
}

export function AppShell({
  session,
  route,
  theme,
  onNavigate,
  onToggleTheme,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    const largeScreen = window.matchMedia('(min-width: 66rem)');
    const closeMobileNav = () => {
      if (largeScreen.matches) {
        setMobileNavOpen(false);
      }
    };
    largeScreen.addEventListener('change', closeMobileNav);
    return () => largeScreen.removeEventListener('change', closeMobileNav);
  }, []);

  const sidenavMeta = (
    <div className="agc-sidenav-meta">
      <span className="agc-sidenav-meta-label">Signed in</span>
      <span className="agc-sidenav-meta-value">{session.email}</span>
    </div>
  );

  return (
    <>
      <SkipToContent />
      <Header aria-label="AntiGasChamber">
        <HeaderMenuButton
          className="agc-mobile-menu-button"
          aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
          isActive={mobileNavOpen}
          onClick={() => setMobileNavOpen((open) => !open)}
          isCollapsible
        />
        <HeaderName
          href={routePaths.fleet}
          prefix="AGC"
          onClick={(event) => {
            event.preventDefault();
            onNavigate('fleet');
          }}
        >
          AntiGasChamber
        </HeaderName>
        <HeaderGlobalBar>
          <HeaderGlobalAction
            aria-label={theme === 'g100' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={onToggleTheme}
          >
            {theme === 'g100' ? <Light size={20} /> : <Asleep size={20} />}
          </HeaderGlobalAction>
          <HeaderGlobalAction aria-label="Sign out" onClick={onSignOut}>
            <Logout size={20} />
          </HeaderGlobalAction>
        </HeaderGlobalBar>
      </Header>

      <SideNav
        aria-label="Main navigation"
        isFixedNav
        isPersistent
        expanded
        className="agc-sidenav-desktop"
      >
        <Navigation route={route} onNavigate={onNavigate} onClose={() => undefined} />
        {sidenavMeta}
      </SideNav>

      <SideNav
        aria-label="Main navigation"
        isPersistent={false}
        expanded={mobileNavOpen}
        onOverlayClick={() => setMobileNavOpen(false)}
        className="agc-sidenav-mobile"
      >
        <Navigation route={route} onNavigate={onNavigate} onClose={() => setMobileNavOpen(false)} />
        {sidenavMeta}
      </SideNav>

      <main id="main-content" tabIndex={-1} className="agc-main">
        {children}
      </main>
    </>
  );
}
