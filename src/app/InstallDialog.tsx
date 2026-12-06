import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/components/dialog';
import { setInstallStepsOpen, useInstall } from './install';

/** Safari has no install prompt: Install Buildroom opens these steps instead (src/app/install.ts). */
export function InstallDialog() {
  const open = useInstall((s) => s.stepsOpen);
  return (
    <Dialog open={open} onOpenChange={setInstallStepsOpen}>
      <DialogContent className="sm:max-w-sm" aria-describedby="install-desc">
        <DialogTitle className="text-base font-semibold">Install Buildroom</DialogTitle>
        <DialogDescription id="install-desc">In Safari's menu bar, choose File › Add to Dock, then Add.</DialogDescription>
        <p className="text-muted-foreground">The Dock app keeps its own builds. To take this build along, save it as a file and open it there.</p>
      </DialogContent>
    </Dialog>
  );
}
