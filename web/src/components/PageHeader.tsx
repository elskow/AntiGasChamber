import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  description: string;
  actions?: ReactNode;
  children?: ReactNode;
}

export function PageHeader({ title, description, actions, children }: PageHeaderProps) {
  return (
    <div className="agc-page-header">
      <div className="agc-page-heading">
        <h1 className="agc-page-title">{title}</h1>
        <p className="agc-page-description">{description}</p>
        {children ? <div className="agc-page-meta">{children}</div> : null}
      </div>
      {actions ? <div className="agc-page-actions">{actions}</div> : null}
    </div>
  );
}
