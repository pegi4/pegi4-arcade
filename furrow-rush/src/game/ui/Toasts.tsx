import type { PanelProps } from './panels';

export function Toasts({ s }: PanelProps) {
  return (
    <div className="toasts">
      {s.toasts.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.icon}</span> {t.text}
        </div>
      ))}
    </div>
  );
}
