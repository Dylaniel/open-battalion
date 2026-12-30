import React, { useLayoutEffect, useRef } from 'react';
import SurfaceCard from './SurfaceCard';

interface FormDialogProps {
  /** The id of the heading (`tabIndex={-1}`, before the fields): it names the pop-up. */
  headingId: string;
  onCancel: () => void;
  children: React.ReactNode;
}

/**
 * The card of a form pop-up: a modal `<dialog>` in the centre of the screen. Mount it only while
 * open. Escape cancels; a tap on the dimmed background does nothing. No click or submit reaches the
 * elements it is rendered in. The first focus is the heading, not a field, so opening it brings up
 * no phone keyboard, and the next Tab goes to the first field.
 */
export default function FormDialog({ headingId, onCancel, children }: FormDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    // `showModal` then focuses the heading and no field on the way. An attribute set here, because
    // React's `autoFocus` prop sets none; on the dialog itself Chrome ignores it.
    document.getElementById(headingId)?.setAttribute('autofocus', '');
    dialog.showModal();
    return () => dialog.close();
  }, [headingId]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      // The browser can close it anyway (Android's back gesture), so the app has to follow. `close`
      // arrives late: one from a dialog opened again since (strict mode) or removed says nothing.
      onClose={(e) => {
        if (!e.currentTarget.open && e.currentTarget.isConnected) onCancel();
      }}
      className="m-auto max-h-none w-[calc(100%-2rem)] max-w-md overflow-visible bg-transparent p-0 text-of-ink outline-none backdrop:bg-black/50 dark:text-of-ink-dark"
    >
      <SurfaceCard className="flex max-h-[calc(100dvh-2rem)] flex-col">{children}</SurfaceCard>
    </dialog>
  );
}
