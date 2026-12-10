import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './Icon';

type RowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  to?: string;
  onClick?: () => void;
  disabled?: boolean;
};

export function Row({
  title,
  subtitle,
  leading,
  trailing,
  chevron = false,
  to,
  onClick,
  disabled,
}: RowProps) {
  const body = (
    <>
      {leading ? <span className="row__leading">{leading}</span> : null}
      <span className="row__body">
        <span className="row__title">{title}</span>
        {subtitle ? <span className="row__sub">{subtitle}</span> : null}
      </span>
      {trailing ? <span className="row__trailing">{trailing}</span> : null}
      {chevron ? (
        <span className="row__chevron" aria-hidden="true">
          <Icon name="chevron_right" size={20} />
        </span>
      ) : null}
    </>
  );

  if (to) {
    return (
      <Link className="row" to={to} role="listitem">
        {body}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" className="row" onClick={onClick} disabled={disabled} role="listitem">
        {body}
      </button>
    );
  }

  return (
    <div className="row" role="listitem">
      {body}
    </div>
  );
}
