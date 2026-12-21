import { useEffect } from 'react';

type PageTitleProps = {
  children: string;
  className?: string;
  id?: string;
};

/** The one main heading of a screen, also shown on the browser tab. Use the sr-only class where the design shows no title. */
export function PageTitle({ children, className, id }: PageTitleProps) {
  useEffect(() => {
    document.title = `${children} - Infralert`;
  }, [children]);
  return <h1 id={id} className={className}>{children}</h1>;
}
