import { Check, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  text: string;
  tone?: 'neutral' | 'success' | 'urgent';
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;

  const toneClass =
    toast.tone === 'urgent'
      ? 'border-red-200 bg-red-50 text-red-900'
      : toast.tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
      : 'border-slate-200 bg-slate-900 text-white';

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed right-4 bottom-4 z-50 max-w-sm sm:right-6 sm:bottom-6"
    >
      <div
        className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${toneClass}`}
      >
        {toast.tone === 'success' ? (
          <Check className="h-4 w-4 shrink-0 text-emerald-700" />
        ) : (
          <Info className="h-4 w-4 shrink-0 opacity-80" />
        )}
        <span className="leading-snug">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="ml-1 shrink-0 cursor-pointer opacity-70 hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
