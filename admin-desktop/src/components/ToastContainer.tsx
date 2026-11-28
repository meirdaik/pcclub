import React from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export default function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  const palette = {
    success: { border: '#00ff88', bg: 'rgba(6, 30, 22, 0.94)', text: '#6ee7b7', Icon: CheckCircle2 },
    error: { border: '#ff0055', bg: 'rgba(38, 8, 22, 0.94)', text: '#fda4af', Icon: XCircle },
    warning: { border: '#ffaa00', bg: 'rgba(38, 26, 8, 0.94)', text: '#fde68a', Icon: AlertTriangle },
    info: { border: '#00f0ff', bg: 'rgba(8, 22, 38, 0.94)', text: '#7dd3fc', Icon: Info },
  };

  return (
    <div style={styles.stack}>
      {toasts.map((t) => {
        const cfg = palette[t.type];
        const Icon = cfg.Icon;
        return (
          <div
            key={t.id}
            style={{
              ...styles.toast,
              backgroundColor: cfg.bg,
              borderColor: cfg.border,
              boxShadow: `0 8px 28px rgba(0,0,0,0.6), 0 0 16px ${cfg.border}33`,
            }}
          >
            <Icon size={16} color={cfg.border} style={{ flexShrink: 0 }} />
            <span style={{ ...styles.msg, color: cfg.text }}>{t.message}</span>
            <button onClick={() => onDismiss(t.id)} style={styles.closeBtn} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  stack: {
    position: 'fixed',
    bottom: '22px',
    right: '22px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    zIndex: 9999,
    maxWidth: '400px',
  },
  toast: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '12px 14px',
    borderRadius: '10px',
    border: '1px solid',
    backdropFilter: 'blur(14px)',
    color: '#fff',
    fontSize: '13px',
    fontWeight: 600,
  },
  msg: {
    flex: 1,
    lineHeight: 1.35,
  },
  closeBtn: {
    background: 'none',
    border: 'none',
    color: '#94a3b8',
    cursor: 'pointer',
    padding: '2px',
    display: 'flex',
    alignItems: 'center',
  },
};
