import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/components/dialog';
import { BUILD_INFO, LICENCES_URL, setAboutOpen, useAboutOpen } from './about';
import { CHANGES, REPO } from './whats-new';
import { ChangeList } from './ChangeList';

/** About Buildroom: version, commit, the recent changes and the third-party licence notice. Reached from Settings and the palette only. */
export function AboutDialog() {
  const open = useAboutOpen();
  const { version, commit } = BUILD_INFO; // the version is the build date
  return (
    <Dialog open={open} onOpenChange={setAboutOpen}>
      <DialogContent className="about-dialog sm:max-w-sm" aria-describedby="about-desc">
        <DialogTitle className="text-base font-semibold">Buildroom</DialogTitle>
        <DialogDescription id="about-desc" className="text-muted-foreground">Build preparation for powder bed fusion.</DialogDescription>
        <dl className="about-facts">
          <dt className="text-muted-foreground">Version</dt><dd>{version}</dd>
          {commit && <><dt className="text-muted-foreground">Commit</dt><dd><a className="text-accent-text" href={`${REPO}/commit/${commit}`} target="_blank" rel="noreferrer">{commit}</a></dd></>}
        </dl>
        {CHANGES.length > 0 && <>
          <p className="font-semibold">Recent changes</p>
          <ChangeList changes={CHANGES.slice(0, 5)} />
        </>}
        <p className="text-muted-foreground">
          Made with open-source software. <a className="text-accent-text" href={LICENCES_URL} target="_blank" rel="noreferrer">Third-party licences</a>
        </p>
      </DialogContent>
    </Dialog>
  );
}
