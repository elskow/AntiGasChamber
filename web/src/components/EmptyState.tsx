import type { ReactNode } from 'react';
import { Tile } from '@carbon/react';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <Tile className="agc-empty">
      <div className="agc-empty-icon">{icon}</div>
      <h2 className="agc-empty-title">{title}</h2>
      <p className="agc-empty-copy">{description}</p>
      {action ? <div className="agc-empty-action">{action}</div> : null}
    </Tile>
  );
}
