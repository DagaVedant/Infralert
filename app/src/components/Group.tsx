import type { ReactNode } from 'react';

type GroupProps = {
  heading?: string;
  children: ReactNode;
  className?: string;
};

export function Group({ heading, children, className = '' }: GroupProps) {
  return (
    <section className={className}>
      {heading ? <h2 className="group__heading">{heading}</h2> : null}
      <div className="group" role="list">
        {children}
      </div>
    </section>
  );
}
