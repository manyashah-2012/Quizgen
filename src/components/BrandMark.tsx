import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { getInitials } from '../lib/api';

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <div className="w-8 h-8 rounded-lg bg-[#14B8A6]/15 border border-[#14B8A6]/35 flex items-center justify-center shrink-0">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 3L4 7.5V16.5L12 21L20 16.5V7.5L12 3Z"
            stroke="#14B8A6"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M12 8L15.5 12L12 16L8.5 12L12 8Z"
            fill="#38BDF8"
          />
        </svg>
      </div>
      {!compact && (
        <span className="text-lg font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
          Quiz<span className="text-[#14B8A6]">Gen</span>
        </span>
      )}
    </div>
  );
}

export function UserAvatar({
  name,
  color = '#14B8A6',
  size = 'md',
}: {
  name: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const dims =
    size === 'xs'
      ? 'w-6 h-6 text-[10px]'
      : size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
      ? 'w-12 h-12 text-base'
      : 'w-9 h-9 text-xs';
  return (
    <div
      className={`${dims} rounded-full flex items-center justify-center font-semibold text-[#0B1220] shrink-0 select-none`}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  type: ToastType;
  text: string;
}

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto z-50 flex flex-col gap-2 md:w-96 pointer-events-none">
      {toasts.map((t) => {
        const icon =
          t.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
          ) : t.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-[#EF4444] shrink-0" />
          ) : t.type === 'warning' ? (
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-[#38BDF8] shrink-0" />
          );
        const borderClass =
          t.type === 'success'
            ? 'border-[#22C55E]/40'
            : t.type === 'error'
            ? 'border-[#EF4444]/40'
            : t.type === 'warning'
            ? 'border-[#F59E0B]/40'
            : 'border-[#38BDF8]/40';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto animate-fade-in flex items-start gap-2.5 px-4 py-3 rounded-xl bg-[#111C2E] border ${borderClass} shadow-xl text-sm text-[#F8FAFC]`}
            role="status"
          >
            <div className="mt-0.5">{icon}</div>
            <p className="flex-1 leading-snug">{t.text}</p>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              className="text-[#94A3B8] hover:text-[#F8FAFC] p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1220]/80 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-[#111C2E] border border-[#263449] p-6 shadow-2xl animate-fade-in">
        <h3 className="text-lg font-semibold text-[#F8FAFC]">{title}</h3>
        <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">{message}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-sm font-medium text-[#F8FAFC] bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8]/50 transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
              variant === 'danger'
                ? 'bg-[#EF4444] text-white hover:bg-[#DC2626]'
                : 'bg-[#14B8A6] text-[#0B1220] hover:bg-[#0D9488]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
