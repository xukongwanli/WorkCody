import { useEffect, useRef, useState } from 'react'
import { ArrowUpCircle, CheckCircle2, ExternalLink, Info, RefreshCw, X } from 'lucide-react'
import { version } from '../../package.json'
import { api, type ReleaseCheck } from '../bridge'
import { strings } from '../strings'
import { extractErrorMessage } from '../utils'
import { BrandMark } from './BrandMark'

const copy = strings.about
type CheckState = ReleaseCheck | { status: 'idle' | 'checking' } | { status: 'error'; message: string }

export function AboutWorkCody() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [useCli, setUseCli] = useState(false)
  const [result, setResult] = useState<CheckState>({ status: 'idle' })
  const [openError, setOpenError] = useState('')
  const busy = result.status === 'checking'
  const available = result.status === 'available'

  useEffect(() => {
    function menuAction(event: Event) {
      if (document.querySelector('.dialog-backdrop')) return
      dialog.current?.showModal()
      if (event.type === 'workcody-updates') {
        dialog.current?.querySelector<HTMLButtonElement>('#check-updates')?.click()
      }
    }
    window.addEventListener('workcody-about', menuAction)
    window.addEventListener('workcody-updates', menuAction)
    return () => {
      window.removeEventListener('workcody-about', menuAction)
      window.removeEventListener('workcody-updates', menuAction)
    }
  }, [])

  async function check() {
    if (busy) return
    setOpenError('')
    setResult({ status: 'checking' })
    try {
      setResult(await api.checkForUpdates(useCli))
    } catch (error) {
      setResult({ status: 'error', message: extractErrorMessage(error, copy.failed) })
    }
  }

  async function openReleases() {
    setOpenError('')
    try {
      await api.openReleases()
    } catch (error) {
      setOpenError(extractErrorMessage(error, copy.openFailed))
    }
  }

  return (
    <>
      <button
        id="about-workcody"
        type="button"
        className={available ? 'version-button has-update' : 'version-button'}
        title={available ? copy.available : copy.title}
        aria-label={[copy.title, version, available && copy.available].filter(Boolean).join(', ')}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        {available ? <ArrowUpCircle size={13} /> : <Info size={13} />}
        <span className="version-number">v{version}</span>
        {available && <span>{copy.available}</span>}
      </button>

      <dialog ref={dialog} className="dialog-sheet about" aria-labelledby="about-title">
        <header className="dialog-header">
          <BrandMark size={40} />
          <div className="dialog-copy">
            <h2 className="dialog-title" id="about-title">{copy.title}</h2>
            <span className="installed-version selectable">{copy.installed} · v{version}</span>
          </div>
          <button type="button" className="btn btn-ghost close-about" aria-label={copy.close}
            onClick={() => dialog.current?.close()}>
            <X size={16} />
          </button>
        </header>

        <div className="about-source">
          <p className="dialog-description">{copy.source}</p>
          <label>
            <input type="checkbox" checked={useCli} disabled={busy}
              onChange={(event) => {
                setUseCli(event.target.checked)
                setResult({ status: 'idle' })
              }} />
            {copy.private}
          </label>
        </div>

        <div role="status" className="release-result" data-status={result.status}>
          {result.status === 'error' && <span className="warn-text selectable">{result.message}</span>}
          {result.status === 'unpublished' && copy.unpublished}
          {result.status === 'current' && (
            <strong className="release-heading">
              <CheckCircle2 size={15} />
              {result.version === version ? copy.current : copy.latest(result.version)}
            </strong>
          )}
          {available && (
            <>
              <strong className="release-heading">
                <ArrowUpCircle size={16} /> {copy.available} · v{result.version}
              </strong>
              <h3>{copy.notes}</h3>
              <div className="release-notes selectable" tabIndex={0}>
                {result.notes || copy.noNotes}
              </div>
            </>
          )}
        </div>
        {openError && <div className="warn-text selectable" role="alert">{openError}</div>}

        <footer className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={openReleases}>
            {copy.releases} <ExternalLink size={13} />
          </button>
          <button type="button" className="btn btn-primary" id="check-updates"
            disabled={busy} onClick={check}>
            <RefreshCw size={13} className={busy ? 'spin' : ''} />
            {busy ? copy.checking : copy.check}
          </button>
        </footer>
      </dialog>
    </>
  )
}
