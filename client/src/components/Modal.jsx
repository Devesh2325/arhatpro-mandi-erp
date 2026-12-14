import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/*
 * Common dialog used by every popup in the app.
 *
 * - Rendered in a portal on <body>, so no parent transform/overflow can clip it.
 * - The page behind is locked while any dialog is open (no background scroll);
 *   the lock is reference-counted so nested dialogs work.
 * - The overlay scrolls, not the panel: long dialogs grow naturally and scroll
 *   as a whole, so there is never a scrollbar glued to the dialog's side or
 *   a cut-off footer on short screens.
 * - Esc closes the top-most dialog; Tab stays inside it; focus returns to the
 *   element that opened it.
 * - `printable` prints only the dialog (gate pass, purcha slips).
 *
 * Usage:
 *   {open && (
 *     <Modal onClose={() => setOpen(false)} className="max-w-md rounded-2xl p-6">
 *       ...panel content...
 *     </Modal>
 *   )}
 */

const openStack = [];
let lockCount = 0;
let savedBodyStyle = null;

function lockPageScroll() {
  if (lockCount++ > 0) return;
  const { body, documentElement } = document;
  const scrollbarWidth = window.innerWidth - documentElement.clientWidth;
  savedBodyStyle = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
  body.style.overflow = 'hidden';
  if (scrollbarWidth > 0) {
    const current = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${current + scrollbarWidth}px`;
  }
  body.classList.add('modal-open');
}

function unlockPageScroll() {
  if (lockCount === 0 || --lockCount > 0) return;
  const { body } = document;
  if (savedBodyStyle) {
    body.style.overflow = savedBodyStyle.overflow;
    body.style.paddingRight = savedBodyStyle.paddingRight;
    savedBodyStyle = null;
  }
  body.classList.remove('modal-open');
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

export default function Modal({
  open = true,
  onClose,
  children,
  className = '',
  closeOnBackdrop = false,
  closeOnEsc = true,
  printable = false,
  zIndex = 50,
  labelledBy,
  ariaLabel
}) {
  const panelRef = useRef(null);
  const idRef = useRef(Symbol('modal'));
  const onCloseRef = useRef(onClose);
  const pressStartedOnBackdrop = useRef(false);
  onCloseRef.current = onClose;

  // Page scroll lock + open-dialog stack + print mode
  useEffect(() => {
    if (!open) return undefined;
    const id = idRef.current;
    openStack.push(id);
    lockPageScroll();
    if (printable) document.body.classList.add('modal-printing');
    return () => {
      const i = openStack.lastIndexOf(id);
      if (i !== -1) openStack.splice(i, 1);
      unlockPageScroll();
      if (printable) document.body.classList.remove('modal-printing');
    };
  }, [open, printable]);

  // Move focus into the dialog, give it back on close
  useEffect(() => {
    if (!open) return undefined;
    const previouslyFocused = document.activeElement;
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      const autoFocus = panel.querySelector('[autofocus]');
      (autoFocus || panel).focus({ preventScroll: true });
    }
    return () => {
      if (previouslyFocused && typeof previouslyFocused.focus === 'function' && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // Esc to close, Tab kept inside — only for the top-most dialog
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (openStack[openStack.length - 1] !== idRef.current) return;
      if (e.key === 'Escape' && closeOnEsc && onCloseRef.current) {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const items = Array.from(panelRef.current.querySelectorAll(FOCUSABLE)).filter(
          (el) => el.offsetParent !== null || el === document.activeElement
        );
        if (items.length === 0) {
          e.preventDefault();
          panelRef.current.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !panelRef.current.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !panelRef.current.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeOnEsc]);

  if (!open || typeof document === 'undefined') return null;

  // React events from a nested dialog bubble up through the portal tree; only
  // react to presses that really happened on this dialog's own backdrop.
  const outsidePanel = (e) =>
    e.currentTarget.contains(e.target) && (!panelRef.current || !panelRef.current.contains(e.target));
  const handleMouseDown = (e) => {
    pressStartedOnBackdrop.current = outsidePanel(e);
  };
  const handleClick = (e) => {
    // Close only when both press and release happened on the backdrop,
    // so selecting text inside the dialog and releasing outside never closes it.
    if (closeOnBackdrop && onCloseRef.current && pressStartedOnBackdrop.current && outsidePanel(e)) {
      onCloseRef.current();
    }
    pressStartedOnBackdrop.current = false;
  };

  return createPortal(
    <div
      className={`modal-overlay fixed inset-0 overflow-y-auto overscroll-contain bg-slate-950/70 backdrop-blur-sm animate-fade-in ${printable ? 'modal-printable' : ''}`}
      style={{ zIndex }}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
    >
      <div className="modal-frame flex min-h-full items-center justify-center p-3 sm:p-6">
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={labelledBy}
          aria-label={labelledBy ? undefined : ariaLabel}
          tabIndex={-1}
          className={`modal-panel relative w-full bg-white shadow-2xl outline-none animate-modal-in ${className}`}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
