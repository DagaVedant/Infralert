import type { ReactNode } from 'react';
import { PageTitle } from './PageTitle';

type SignPanelProps = {
  title: string;
  subtitle?: ReactNode;
  className?: string;
  /** True where the app bar already holds the main heading of the screen. */
  secondary?: boolean;
};

export function SignPanel({ title, subtitle, className = '', secondary = false }: SignPanelProps) {
  return (
    <div className={`sign-panel${className ? ` ${className}` : ''}`}>
      {secondary ? (
        <h2 className="sign-panel__title">{title}</h2>
      ) : (
        <PageTitle className="sign-panel__title">{title}</PageTitle>
      )}
      {subtitle ? <p className="sign-panel__sub">{subtitle}</p> : null}
    </div>
  );
}
