import { useEffect, useState } from 'react'
import type { UploadedPhoto, UploadJob } from '../lib/useUploadJob'
import { Icon } from './instruments'

const stages = [
  ['uploading', 'Uploading'],
  ['layering', 'NB3 SVG_LAYERING'],
  ['surfaces', 'Detecting surfaces'],
] as const

export function UploadJobPill({ job, active, onDismiss, onRetry, onLoad }: {
  job: UploadJob
  active?: boolean
  onDismiss: () => void
  onRetry: (file: File) => void
  onLoad: (photo: UploadedPhoto) => void
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (job.ended) return
    const tick = () => setNow(Date.now())
    tick()
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [job.started, job.ended])
  const elapsed = Math.max(0, Math.floor(((job.ended ?? now) - job.started) / 1000))
  const timer = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`
  const step = stages.findIndex(([phase]) => phase === job.phase)

  return (
    <section className="upload-job" aria-label="Upload job" data-phase={job.phase}>
      <div className="job-thumb">{job.thumbnail
        ? <img src={job.thumbnail} alt="Uploaded photo thumbnail" />
        : <Icon name="upload" size={14} />}</div>
      <div className="job-info">
        <div className="job-title"><b>NB3 LAB</b><span title={job.file.name}>{job.file.name}</span></div>
        <p className="job-caption" role={job.phase === 'error' ? 'alert' : undefined}
          title={job.phase === 'error' ? job.error : undefined}>
          {job.phase === 'error' ? job.error : job.phase === 'ready'
            ? (active ? 'Loaded on stage · saved in presets' : 'Available in the preset switcher')
            : 'Keep playing presets while Gemini layers your photo'}
        </p>
      </div>
      <div className="job-telemetry">
        {step >= 0 ? (
          <div className="job-stages">
            {stages.map(([phase, label], index) => (
              <span key={phase} data-state={step === index ? 'active' : step > index ? 'done' : 'queued'}
                aria-current={step === index ? 'step' : undefined}>
                <b>{String(index + 1).padStart(2, '0')}</b> <span>{label}</span>
              </span>
            ))}
          </div>
        ) : job.phase === 'ready' ? (
          <span className="job-ready" role="status">Ready · {job.photo.scene.sprites.length} layers</span>
        ) : (
          <span className="job-error">Upload failed</span>
        )}
        <time className="job-timer" aria-label="Elapsed time" dateTime={`PT${elapsed}S`}>{timer}</time>
      </div>
      <div className="job-actions">
        {job.phase === 'ready' && !active && <button className="switch-btn job-load" type="button" onClick={() => onLoad(job.photo)}>Load Photo →</button>}
        {job.phase === 'error' && <button className="switch-btn" type="button" onClick={() => onRetry(job.file)}>Retry</button>}
        <button type="button" className="switch-btn job-close" aria-label={step >= 0 ? 'Cancel upload' : 'Dismiss upload job'} onClick={onDismiss}>×</button>
      </div>
    </section>
  )
}
