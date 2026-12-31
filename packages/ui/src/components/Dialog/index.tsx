import { CloseIcon } from '@orbisloom/icons';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { forwardRef, memo, type ReactNode } from 'react';

import { cn } from '../../utils/cn';
import { IconButton } from '../IconButton';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps extends Omit<DialogPrimitive.DialogContentProps, 'title'> {
  title?: ReactNode;
  description?: ReactNode;
  widthClassName?: string;
  hideClose?: boolean;
}

export const DialogContent = memo(
  forwardRef<HTMLDivElement, DialogContentProps>(
    (
      {
        className,
        title,
        description,
        widthClassName = 'w-[min(440px,calc(100vw-32px))]',
        hideClose = false,
        children,
        ...props
      },
      ref,
    ) => (
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="ol-animate-fade-in fixed inset-0 z-50 bg-ol-bg-scrim backdrop-blur-[6px]" />
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
          <DialogPrimitive.Content
            ref={ref}
            className={cn(
              'ol-dialog ol-animate-dialog-in pointer-events-auto relative max-h-[calc(100vh-40px)] flex flex-col',
              'rounded-ol-16 border border-ol-border-l2 bg-ol-bg-float text-ol-text-default shadow-ol-400 outline-none overflow-hidden',
              widthClassName,
              className,
            )}
            {...props}
          >
            {(title || description || !hideClose) && (
              <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 shrink-0">
                <div className="min-w-0">
                  {title && (
                    <DialogPrimitive.Title className="text-ol-heading-md text-ol-text-default m-0">
                      {title}
                    </DialogPrimitive.Title>
                  )}
                  {description && (
                    <DialogPrimitive.Description className="text-ol-body-xs text-ol-text-secondary mt-1 mb-0 leading-relaxed">
                      {description}
                    </DialogPrimitive.Description>
                  )}
                </div>
                {!hideClose && (
                  <DialogPrimitive.Close asChild>
                    <IconButton size="xs" variant="ghost" aria-label="Close">
                      <CloseIcon />
                    </IconButton>
                  </DialogPrimitive.Close>
                )}
              </div>
            )}
            {children}
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    ),
  ),
);
DialogContent.displayName = 'DialogContent';

export function DialogBody({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('px-5 py-3 overflow-y-auto', className)}>{children}</div>;
}

export function DialogFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex items-center justify-end gap-2 px-5 py-3 border-t border-ol-border-l1 bg-ol-bg-overlay shrink-0',
        className,
      )}
    >
      {children}
    </div>
  );
}
