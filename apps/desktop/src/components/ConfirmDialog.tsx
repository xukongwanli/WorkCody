import { useEffect, useId, useRef } from 'react'
import { AlertTriangle } from 'lucide-react'
import { strings } from '../strings'

export interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  footnote?: string
  confirmLabel: string
  confirmBusyLabel: string
  busy: boolean
  errorMessage: string | null
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  footnote,
  confirmLabel,
  confirmBusyLabel,
  busy,
  errorMessage,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId()
  const descId = useId()
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null)
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null)
  const lastFocusedRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) {
      return
    }
    lastFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancelBtnRef.current?.focus()

    return () => {
      lastFocusedRef.current?.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!busy) {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
        return
      }

      if (event.key === 'Tab') {
        const focusables = [cancelBtnRef.current, confirmBtnRef.current].filter(
          (el): el is HTMLButtonElement => Boolean(el && !el.disabled),
        )
        if (focusables.length === 0) {
          event.preventDefault()
          return
        }
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [open, busy, onCancel])

  if (!open) {
    return null
  }

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel()
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="dialog-sheet"
      >
        <div className="dialog-header">
          <div className="dialog-icon-wrap" aria-hidden="true">
            <AlertTriangle size={18} />
          </div>
          <div className="dialog-copy">
            <h2 id={titleId} className="dialog-title">
              {title}
            </h2>
            <p id={descId} className="dialog-description">
              {description}
            </p>
            {footnote ? <p className="dialog-footnote">{footnote}</p> : null}
          </div>
        </div>

        {errorMessage ? (
          <div role="alert" className="inline-alert inline-alert-error">
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="dialog-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {strings.dialogs.cancel}
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? confirmBusyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
