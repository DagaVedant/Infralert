import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { Button } from './Button';

type EmptyStateProps = {
  icon?: string;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  action?: ReactNode;
};

export function EmptyState({
  icon = 'map',
  title,
  body,
  actionLabel,
  onAction,
  action,
}: EmptyStateProps) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <Icon name={icon} size={32} />
      </span>
      <h2 className="empty-state__title">{title}</h2>
      <p className="empty-state__body">{body}</p>
      {action
        ? action
        : actionLabel && onAction
          ? (
              <Button variant="secondary" size="sm" onClick={onAction}>
                {actionLabel}
              </Button>
            )
          : null}
    </div>
  );
}
