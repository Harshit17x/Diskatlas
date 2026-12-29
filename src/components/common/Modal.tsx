import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 'md',
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // The keyboard starts inside the dialog and goes back to where it was afterwards.
  useEffect(() => {
    if (!isOpen) return;
    const before = document.activeElement as HTMLElement | null;
    if (!modalRef.current?.contains(before)) modalRef.current?.focus();
    return () => before?.focus?.();
  }, [isOpen]);

  if (!isOpen) return null;

  const keepTabInside = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !modalRef.current) return;
    const fields = [...modalRef.current.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], audio, video')].filter(
      (field) => !field.hasAttribute('disabled') && field.offsetParent !== null
    );
    const [first, last] = [fields[0], fields[fields.length - 1]];
    const isAtEdge = document.activeElement === (e.shiftKey ? first : last) || document.activeElement === modalRef.current;
    if (!first || !isAtEdge) return;
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  };

  const maxWidthStyles = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center md:p-4 dark:bg-black/70 backdrop-blur-sm anim-fade">
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={`w-full ${maxWidthStyles[maxWidth]} bg-panel border border-border outline-none rounded-t-xl md:rounded-xl shadow-float flex flex-col overflow-hidden pb-[var(--safe-bottom)] text-primary anim-pop md:pb-0`}
      >
        {/* Header */}
        <div className="px-5 md:px-6 pt-5 pb-3 flex items-start justify-between">
          <div>
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-primary">{title}</h2>
            {description && (
              <p className="text-xs text-secondary mt-0.5">{description}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="-mr-2 -mt-1 p-2 md:m-0 md:p-1 rounded text-secondary hover:text-primary hover:bg-elevated transition-colors"
            title="Close"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="px-5 md:px-6 pb-6 pt-1 overflow-y-auto max-h-[70vh] text-xs space-y-4">
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="px-5 md:px-6 py-4 border-t border-border flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

