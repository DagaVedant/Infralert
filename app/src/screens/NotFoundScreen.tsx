import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { SignPanel } from '../components/SignPanel';
import { Skeleton } from '../components/Skeleton';
import { isEmpty, isError, isLoading, useDemoState } from '../lib/demoState';
import { strings } from '../strings';
import './NotFoundScreen.css';

export function NotFoundScreen() {
  const navigate = useNavigate();
  const state = useDemoState();
  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);

  if (loading) {
    return (
      <div className="screen not-found-screen">
        <AppBar showBack />
        <div className="screen-scroll">
          <Skeleton rows={4} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen not-found-screen">
        <AppBar showBack title={strings.notFound.title} />
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{strings.notFound.errorTitle}</strong>
            <div>{strings.notFound.errorBody}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={strings.notFound.errorTitle}
            body={strings.notFound.errorBody}
            actionLabel={strings.notFound.action}
            onAction={() => navigate('/map')}
          />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen not-found-screen">
        <AppBar showBack />
        <div className="screen-scroll">
          <EmptyState
            icon="search_off"
            title={strings.notFound.emptyTitle}
            body={strings.notFound.emptyBody}
            actionLabel={strings.notFound.action}
            onAction={() => navigate('/map')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="screen not-found-screen">
      <AppBar showBack title={strings.notFound.title} />
      <div className="screen-scroll">
        <SignPanel secondary title={strings.notFound.roadClosed} subtitle={strings.notFound.body} />
        <div className="not-found-actions">
          <Button variant="primary" onClick={() => navigate('/map')}>
            {strings.notFound.action}
          </Button>
        </div>
      </div>
    </div>
  );
}
