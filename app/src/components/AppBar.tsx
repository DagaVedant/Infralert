import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { strings } from '../strings';
import { Icon } from './Icon';

type AppBarProps = {
  title?: string;
  centerTitle?: boolean;
  showBack?: boolean;
  onBack?: () => void;
  trailing?: ReactNode;
};

export function AppBar({
  title,
  centerTitle = false,
  showBack = false,
  onBack,
  trailing,
}: AppBarProps) {
  const navigate = useNavigate();

  return (
    <header className="app-bar">
      {showBack ? (
        <button
          type="button"
          className="icon-btn"
          aria-label={strings.common.back}
          onClick={() => (onBack ? onBack() : navigate(-1))}
        >
          <Icon name="arrow_back" />
        </button>
      ) : (
        <span style={{ width: 44 }} aria-hidden="true" />
      )}
      <div className={`app-bar__title${centerTitle ? ' center' : ''}`}>{title}</div>
      <div className="app-bar__trailing">
        {trailing ?? <span style={{ width: 44 }} aria-hidden="true" />}
      </div>
    </header>
  );
}
