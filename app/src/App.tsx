import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { TabBar } from './components/TabBar';
import { BenchScreen } from './screens/BenchScreen';
import { DemoScreen } from './screens/DemoScreen';
import { DriveScreen } from './screens/DriveScreen';
import { HazardDetailScreen } from './screens/HazardDetailScreen';
import { ListScreen } from './screens/ListScreen';
import { MapScreen } from './screens/MapScreen';
import { ModeratorScreen } from './screens/ModeratorScreen';
import { NotFoundScreen } from './screens/NotFoundScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { RecorderScreen } from './screens/RecorderScreen';
import { ReplayScreen } from './screens/ReplayScreen';
import { ReportScreen } from './screens/ReportScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { TripReviewScreen } from './screens/TripReviewScreen';

const TAB_PREFIXES = ['/map', '/list', '/hazard', '/report', '/reports', '/settings'];

function showsTabBar(pathname: string): boolean {
  if (pathname.startsWith('/drive')) return false;
  if (pathname.startsWith('/onboarding')) return false;
  if (pathname.startsWith('/trip/')) return false;
  if (pathname.startsWith('/replay/')) return false;
  if (pathname.startsWith('/demo')) return false;
  return TAB_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function AppLayout() {
  const { pathname } = useLocation();
  const tabs = showsTabBar(pathname);

  return (
    <div className="app-shell">
      <div className="app-column">
        <main className={`app-main${tabs ? ' with-tabs' : ''}`}>
          <Outlet />
        </main>
        {tabs ? <TabBar /> : null}
      </div>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Navigate to="/map" replace />} />
        <Route path="/onboarding" element={<OnboardingScreen />} />
        <Route path="/map" element={<MapScreen />} />
        <Route path="/list" element={<ListScreen />} />
        <Route path="/hazard/:id" element={<HazardDetailScreen />} />
        <Route path="/drive" element={<DriveScreen />} />
        <Route path="/trip/:id/review" element={<TripReviewScreen />} />
        <Route path="/replay/:id" element={<ReplayScreen />} />
        <Route path="/report" element={<ReportScreen />} />
        <Route path="/reports" element={<ReportsScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/settings/recorder" element={<RecorderScreen />} />
        <Route path="/settings/bench" element={<BenchScreen />} />
        <Route path="/settings/moderator" element={<ModeratorScreen />} />
        <Route path="/demo" element={<DemoScreen />} />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}
