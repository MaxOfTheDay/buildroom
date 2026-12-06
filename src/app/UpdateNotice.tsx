import { RefreshCw } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/components/popover';
import { Button } from '../ui/components/button';
import { Actions, Note } from '../ui/components/panel';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/components/tooltip';
import { useScene } from '../core/model/store';
import { useAutosave } from './autosave';
import { saveBuild } from './project';
import { reloadBlocker, reloadNow, setUpdateOpen, useUpdate } from './updates';

/**
 * "New version" in the top bar: an icon that appears only while a newer deploy is live, in a slot that is always
 * reserved (nothing in the bar moves). It never opens by itself; Reload waits until the build is safe.
 */
export function UpdateNotice() {
  const available = useUpdate((s) => s.available);
  const stale = useUpdate((s) => s.stale);
  const reloading = useUpdate((s) => s.reloading);
  const open = useUpdate((s) => s.open);
  const autosave = useAutosave((s) => s.status);
  const hasParts = useScene((s) => Object.keys(s.build.instances).length > 0);
  if (!available) return <span className="update-slot" aria-hidden="true" />;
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
          <Actions>
            {mustSave ? (
              <>
                <Button variant="primary" onClick={() => void saveBuild()}>Save as file</Button>
                <Button onClick={() => void reloadNow({ anyway: true })}>Reload anyway</Button>
              </>
            ) : (
              <Button variant="primary" disabled={reloading} onClick={() => void reloadNow()}>{reloading ? 'Saving the build…' : 'Reload now'}</Button>
            )}
          </Actions>
        </PopoverContent>
      </Popover>
    </span>
  );
}
