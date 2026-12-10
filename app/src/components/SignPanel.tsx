import type { ReactNode } from 'react';

type SignPanelProps = {
  title: string;
  subtitle?: ReactNode;
  className?: string;
};

export function SignPanel({ title, subtitle, className = '' }: SignPanelProps) {
  return (
    <div className={`sign-panel${className ? ` ${className}` : ''}`}>
      <h1 className="sign-panel__title">{title}</h1>
      {subtitle ? <p className="sign-panel__sub">{subtitle}</p> : null}
    </div>
  );
}
