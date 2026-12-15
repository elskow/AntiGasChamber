import { ToastNotification } from '@carbon/react';
import type { ToastKind } from '../notify';

export interface ToastMessage {
  id: number;
  kind: ToastKind;
  title: string;
  subtitle?: string;
}

interface ToastStackProps {
  items: ToastMessage[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ items, onDismiss }: ToastStackProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="agc-toasts" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <ToastNotification
          key={item.id}
          kind={item.kind}
          title={item.title}
          subtitle={item.subtitle}
          lowContrast
          onCloseButtonClick={() => onDismiss(item.id)}
        />
      ))}
    </div>
  );
}
