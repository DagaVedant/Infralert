import { Suspense, lazy, useLayoutEffect, useState, type ComponentType, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { TabBar } from './components/TabBar';
import { InstallGate } from './components/InstallGate';
import { installGate } from './lib/installHint';
import { moveBetween, type Move } from './lib/motion';
import { hasFinishedOnboarding } from './lib/onboarding';
import { interruptedDrive } from './lib/localDriveTrips';
import { startReportQueueListener } from './lib/reportQueue';
import { startTripOutboxListener } from './lib/tripUpload';
import { startAccountSync } from './lib/accountSync';

import { NotFoundScreen } from './screens/NotFoundScreen';

// each screen's code is fetched the first time it opens; the service worker precaches it all
function screen<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => load().then((module) => ({ default: module[name] })));
}

const BenchScreen = screen(() => import('./screens/BenchScreen'), 'BenchScreen');
const DemoScreen = screen(() => import('./screens/DemoScreen'), 'DemoScreen');
const DriveScreen = screen(() => import('./screens/DriveScreen'), 'DriveScreen');
const HazardDetailScreen = screen(() => import('./screens/HazardDetailScreen'), 'HazardDetailScreen');
const ListScreen = screen(() => import('./screens/ListScreen'), 'ListScreen');
const MapScreen = screen(() => import('./screens/MapScreen'), 'MapScreen');
const ModeratorScreen = screen(() => import('./screens/ModeratorScreen'), 'ModeratorScreen');
const OnboardingScreen = screen(() => import('./screens/OnboardingScreen'), 'OnboardingScreen');
const RecorderScreen = screen(() => import('./screens/RecorderScreen'), 'RecorderScreen');
const ReplayScreen = screen(() => import('./screens/ReplayScreen'), 'ReplayScreen');
const ReportScreen = screen(() => import('./screens/ReportScreen'), 'ReportScreen');
const ReportsScreen = screen(() => import('./screens/ReportsScreen'), 'ReportsScreen');
const SettingsScreen = screen(() => import('./screens/SettingsScreen'), 'SettingsScreen');
const TripReviewScreen = screen(() => import('./screens/TripReviewScreen'), 'TripReviewScreen');
const HowItWorksScreen = screen(() => import('./screens/HowItWorksScreen'), 'HowItWorksScreen');
const AssistantScreen = screen(() => import('./screens/AssistantScreen'), 'AssistantScreen');
const LicensesScreen = screen(() => import('./screens/legal/LicensesScreen'), 'LicensesScreen');
const PrivacyPolicyScreen = screen(() => import('./screens/legal/PrivacyPolicyScreen'), 'PrivacyPolicyScreen');
const TermsOfUseScreen = screen(() => import('./screens/legal/TermsOfUseScreen'), 'TermsOfUseScreen');
const NeighborhoodReportScreen = screen(() => import('./screens/priority/NeighborhoodReportScreen'), 'NeighborhoodReportScreen');
const PriorityListScreen = screen(() => import('./screens/priority/PriorityListScreen'), 'PriorityListScreen');
const NavigateScreen = screen(() => import('./screens/navigate/NavigateScreen'), 'NavigateScreen');
const IncidentReportScreen = screen(() => import('./screens/incidents/IncidentReportScreen'), 'IncidentReportScreen');
const IncidentReportsScreen = screen(() => import('./screens/incidents/IncidentReportsScreen'), 'IncidentReportsScreen');

startReportQueueListener();
startTripOutboxListener();
startAccountSync();

const TAB_PREFIXES = ['/map', '/list', '/drive', '/hazard', '/report', '/reports', '/settings'];
const showDeveloperTools = import.meta.env.DEV;

function showsTabBar(pathname: string): boolean {
  if (pathname.startsWith('/onboarding')) return false;
  if (pathname.startsWith('/trip/')) return false;
  if (pathname.startsWith('/replay/')) return false;
  if (pathname.startsWith('/demo')) return false;
  if (pathname.startsWith('/settings/privacy')) return false;
  if (pathname.startsWith('/settings/licenses')) return false;
  if (pathname.startsWith('/settings/terms')) return false;
  return TAB_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

let swiped = false;
window.addEventListener('popstate', (event) => {
  swiped = event.hasUAVisualTransition;
});

function AppLayout() {
  const { pathname } = useLocation();
  const popped = useNavigationType() === 'POP';
  const [last, setLast] = useState<{ pathname: string; move: Move }>({ pathname, move: 'tab' });
  if (last.pathname !== pathname) {
    setLast({ pathname, move: moveBetween(last.pathname, pathname, popped, swiped) });
  }
  // a new screen starts at its top; going back returns to the old place
  useLayoutEffect(() => {
    if (!popped) document.documentElement.scrollTop = 0;
  }, [pathname, popped]);
  const tabs = showsTabBar(pathname);
  const gate = installGate(pathname);
  if (gate) return <InstallGate platform={gate} />;

  return (
    <div className="app-shell">
      <div className="app-column">
        <main className={`app-main${tabs ? ' with-tabs' : ''}`} data-move={last.move}>
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </main>
        {tabs ? <TabBar /> : null}
      </div>
    </div>
  );
}

function HomeRedirect() {
  // the phone can restart the app mid-drive, and it comes back here
  if (interruptedDrive()) return <Navigate to="/drive" replace />;
  return <Navigate to={hasFinishedOnboarding() ? '/map' : '/onboarding'} replace />;
}

function DevOnly({ children }: { children: ReactNode }) {
  if (!showDeveloperTools) return <NotFoundScreen />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/onboarding" element={<OnboardingScreen />} />
        <Route path="/map" element={<MapScreen />} />
        <Route path="/list" element={<ListScreen />} />
        <Route path="/hazard/:id" element={<HazardDetailScreen />} />
        <Route path="/drive" element={<DriveScreen />} />
        <Route path="/navigate" element={<NavigateScreen />} />
        <Route path="/priority" element={<PriorityListScreen />} />
        <Route path="/priority/report" element={<NeighborhoodReportScreen />} />
        <Route path="/trip/:id/review" element={<TripReviewScreen />} />
        <Route path="/replay/:id" element={<ReplayScreen />} />
        <Route path="/report" element={<ReportScreen />} />
        <Route path="/reports" element={<ReportsScreen />} />
        <Route path="/reports/incidents" element={<IncidentReportsScreen />} />
        <Route path="/reports/incidents/:id" element={<IncidentReportScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/settings/privacy" element={<PrivacyPolicyScreen />} />
        <Route path="/settings/how-it-works" element={<HowItWorksScreen />} />
        <Route path="/settings/assistant" element={<AssistantScreen />} />
        <Route path="/settings/licenses" element={<LicensesScreen />} />
        <Route path="/settings/terms" element={<TermsOfUseScreen />} />
        <Route
          path="/settings/recorder"
          element={<DevOnly><RecorderScreen /></DevOnly>}
        />
        <Route
          path="/settings/bench"
          element={<DevOnly><BenchScreen /></DevOnly>}
        />
        <Route path="/settings/moderator" element={<ModeratorScreen />} />
        <Route
          path="/demo"
          element={<DemoScreen />}
        />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}
