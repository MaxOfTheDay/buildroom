import { useState } from 'react';
import { Icon } from '../ui/icons';

export function IssuesTray() {
  const [open, setOpen] = useState(true);
  return (
    <section className="tray" aria-label="Issues">
      <div className="tray-head">
        <button className="toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <h2>Issues</h2><Icon name={open ? 'chevron' : 'chevronUp'} size={14} color="var(--muted)" />
        </button>
      </div>
      {open && <p>No issues yet. Mesh checks arrive in the Inspect stage.</p>}
    </section>
  );
}
