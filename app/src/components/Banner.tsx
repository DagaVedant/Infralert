import type { ReactNode } from 'react';
import { Icon } from './Icon';

type BannerProps = {
  variant?: 'info' | 'offline' | 'error';
  children: ReactNode;
  action?: ReactNode;
};

const ICONS: Record<NonNullable<BannerProps['variant']>, string> = {
  info: 'info',
  offline: 'cloud_off',
  error: 'error',
};

export function Banner({ variant = 'info', children, action }: BannerProps) {
  return (
    <div className={`banner banner--${variant}`} role="status">
      <div className="banner__main">
        <Icon name={ICONS[variant]} className="banner__icon" size={22} />
        <div className="banner__body">{children}</div>
      </div>
      {action ? <div className="banner__actions">{action}</div> : null}
    </div>
  );
}
