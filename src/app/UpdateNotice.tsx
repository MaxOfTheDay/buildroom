import { RefreshCw, Sparkles } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Button } from '../ui/components/button';
import { Actions, Note } from '../ui/components/panel';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { useScene } from '../core/model/store';
import { useAutosave } from './autosave';
import { saveBuild } from './project';
import { reloadBlocker, reloadNow, setUpdateOpen, useUpdate } from './updates';
import { setWhatsNewOpen, useWhatsNew, versionLabel } from './whats-new';
import { ChangeList } from './ChangeList';

/**
 * "New version" in the top bar: an icon that appears only while a newer deploy is live, in a slot that is always
 * reserved (nothing in the bar moves). It never opens by itself; Reload waits until the build is safe.
 */
export function UpdateNotice() {
  const available = useUpdate((s) => s.available);
  const stale = useUpdate((s) => s.stale);
  const reloading = useUpdate((s) => s.reloading);
  const stopped = useUpdate((s) => s.stopped);
  const open = useUpdate((s) => s.open);
  const autosave = useAutosave((s) => s.status);
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  const changes = useWhatsNew((s) => s.changes);
  if (!available) return changes.length ? <WhatsNew /> : <span className="update-slot" aria-hidden="true" />;
  // commands and drags are waited for inside reloadNow; here only what needs the user
  const blocker = reloadBlocker({ commandsRunning: false, dragging: false, autosave, hasParts });
  const mustSave = blocker?.kind === 'save';
  return (
    <span className="update-slot">
      <Popover open={open} onOpenChange={setUpdateOpen}>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="text-accent-text" aria-label="New version available"><RefreshCw /></Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>New version available</TooltipContent>
        </Tooltip>
        <PopoverContent align="end" className="update-notice w-72" aria-label="New version">
          <p className="font-semibold">New version of Buildroom</p>
          <Note>{stale ? 'Part of this version is no longer online. Reload to keep working.' : 'Reload to use it.'} Your build is kept; undo history starts fresh.</Note>
          {mustSave && <Note>{blocker.reason}</Note>}
          {!mustSave && stopped && <Note>{stopped}</Note>}
          <Actions>
            {mustSave ? (
              <>
                <Button variant="primary" onClick={() => void saveBuild()}>Save as file</Button>
                <Button onClick={() => void reloadNow({ anyway: true })}>Reload anyway</Button>
              </>
            ) : (
              <Button variant="primary" disabled={!!reloading} onClick={() => void reloadNow()}>{reloading ?? 'Reload now'}</Button>
            )}
          </Actions>
        </PopoverContent>
      </Popover>
    </span>
  );
}

/**
 * After an update, the same reserved slot offers what changed since the version this browser ran last: a quiet
 * icon for this session that never opens by itself and is gone once its list has been closed.
 */
function WhatsNew() {
  const changes = useWhatsNew((s) => s.changes);
  const open = useWhatsNew((s) => s.open);
  return (
    <span className="update-slot">
      <Popover open={open} onOpenChange={setWhatsNewOpen}>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="What's new"><Sparkles /></Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent>What's new</TooltipContent>
        </Tooltip>
        <PopoverContent align="end" className="update-notice w-80" aria-label="What's new">
          <p className="font-semibold">Updated to {versionLabel()}</p>
          <ChangeList changes={changes} />
        </PopoverContent>
      </Popover>
    </span>
  );
}
