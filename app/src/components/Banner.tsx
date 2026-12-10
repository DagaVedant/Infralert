import type { ReactNode } from 'react';

type BannerProps = {
  variant?: 'info' | 'offline' | 'error';
  children: ReactNode;
  action?: ReactNode;
};

export function Banner({ variant = 'info', children, action }: BannerProps) {
  return (
    <div className={`banner banner--${variant}`} role="status">
      <div>{children}</div>
      {action ? <div className="banner__actions">{action}</div> : null}
    </div>
  );
}
