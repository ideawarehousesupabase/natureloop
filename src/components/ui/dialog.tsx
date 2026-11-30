import React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass = 'max-w-2xl',
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#173C2B]/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={cn(
          'relative max-h-[90vh] w-full overflow-y-auto rounded-lg border border-[#E2E8E3] bg-white shadow-xl',
          maxWidthClass
        )}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-[#E2E8E3] bg-white px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-[#173C2B]">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-[#64748B]">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[#64748B] hover:bg-[#F7F9F6] hover:text-[#24332B] cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};
