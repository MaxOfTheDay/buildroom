import { useEffect, useState } from 'react';
import { useScene, cancelJob } from '../core/model/store';
import { Button } from '../ui/components/button';

/** Jobs show once they have run this long: quick commands never flash the strip (CLAUDE.md §1.1: > 200 ms). */
const SHOW_AFTER_MS = 200;

/** Every running command and export, wherever the user is: progress and Cancel. */
export function JobStrip() {
  const jobs = useScene((s) => s.jobs);
  const [now, setNow] = useState(Date.now());
  const waiting = jobs.filter((j) => now - j.started < SHOW_AFTER_MS);
  useEffect(() => {
    if (!waiting.length) return;
    const t = setTimeout(() => setNow(Date.now()), SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [jobs, now, waiting.length]);
  const shown = jobs.filter((j) => now - j.started >= SHOW_AFTER_MS);
  if (!shown.length) return null;
  return (
    <div className="job-strip" role="status" aria-live="polite">
      {shown.map((j) => {
        const cancelling = j.abort.signal.aborted;
        return (
          <div key={j.id} className="job">
            <div className="job-row">
              <span className="truncate">{j.message ?? `${j.label}…`}</span>
              <Button variant="outline" size="xs" disabled={cancelling} onClick={() => cancelJob(j.id)} aria-label={`Cancel ${j.label}`}>Cancel</Button>
            </div>
            <div className="progress" role="progressbar" aria-label={j.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(j.fraction * 100)}><div style={{ width: `${j.fraction * 100}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}
