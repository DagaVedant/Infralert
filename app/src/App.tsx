import type { ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { TabBar } from './components/TabBar';
import { backendConfigured } from './lib/backend';
import { hasFinishedOnboarding } from './lib/onboarding';
import { startReportQueueListener } from './lib/reportQueue';
import { startTripOutboxListener } from './lib/tripUpload';
import { startAccountSync } from './lib/accountSync';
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
import { HowItWorksScreen } from './screens/HowItWorksScreen';
import { AssistantScreen } from './screens/AssistantScreen';
import { strings } from './strings';
import { LicensesScreen } from './screens/legal/LicensesScreen';
import { PrivacyPolicyScreen } from './screens/legal/PrivacyPolicyScreen';
import { TermsOfUseScreen } from './screens/legal/TermsOfUseScreen';
import { NeighborhoodReportScreen } from './screens/priority/NeighborhoodReportScreen';
import { PriorityListScreen } from './screens/priority/PriorityListScreen';
import { NavigateScreen } from './screens/navigate/NavigateScreen';
import { IncidentReportScreen } from './screens/incidents/IncidentReportScreen';
import { IncidentReportsScreen } from './screens/incidents/IncidentReportsScreen';

startReportQueueListener();
startTripOutboxListener();
startAccountSync();

const TAB_PREFIXES = ['/map', '/list', '/hazard', '/report', '/reports', '/settings'];
const showDeveloperTools = import.meta.env.DEV;

function showsTabBar(pathname: string): boolean {
  if (pathname.startsWith('/drive')) return false;
  if (pathname.startsWith('/onboarding')) return false;
  if (pathname.startsWith('/trip/')) return false;
  if (pathname.startsWith('/replay/')) return false;
  if (pathname.startsWith('/demo')) return false;
  if (pathname.startsWith('/settings/privacy')) return false;
  if (pathname.startsWith('/settings/licenses')) return false;
  if (pathname.startsWith('/settings/terms')) return false;
  return TAB_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function AppLayout() {
  const { pathname } = useLocation();
  const tabs = showsTabBar(pathname);

  return (
    <div className="app-shell">
      <div className="app-column">
        {!backendConfigured ? <p className="app-simulated">{strings.app.simulatedBanner}</p> : null}
        <main className={`app-main${tabs ? ' with-tabs' : ''}`}>
          <Outlet />
        </main>
        {tabs ? <TabBar /> : null}
      </div>
    </div>
  );
}

function HomeRedirect() {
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
