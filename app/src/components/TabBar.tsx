import { NavLink, useLocation } from 'react-router-dom';
import { strings } from '../strings';
import { Icon } from './Icon';

const TABS = [
  { to: '/map', label: strings.tabs.map, icon: 'map', match: ['/map', '/list', '/hazard'] },
  { to: '/drive', label: strings.tabs.drive, icon: 'directions_car', match: ['/drive'] },
  { to: '/report', label: strings.tabs.report, icon: 'add_location_alt', match: ['/report'] },
  { to: '/reports', label: strings.tabs.reports, icon: 'history', match: ['/reports'] },
  { to: '/settings', label: strings.tabs.settings, icon: 'settings', match: ['/settings'] },
] as const;

function isActivePath(pathname: string, match: readonly string[]): boolean {
  return match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
}

export function TabBar() {
  const { pathname } = useLocation();

  return (
    <nav className="tab-bar" aria-label={strings.common.mainNav}>
      {TABS.map((tab) => {
        const active = isActivePath(pathname, tab.match);
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={`tab-bar__link${active ? ' active' : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            <span className="tab-bar__ind">
              <Icon name={tab.icon} filled={active} size={26} />
            </span>
            <span>{tab.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
