import { useEffect } from 'react';
import '../core/commands';
import { useScene, setStage, scene } from '../core/model/store';
import { TopBar } from './TopBar';
import { StageRail } from './StageRail';
import { ContextPanel } from './ContextPanel';
import { PartsColumn } from './PartsColumn';
import { IssuesTray } from './IssuesTray';
import { installShortcuts } from './shortcuts';
import { startIssues } from '../core/issues/store';
import { startMeshGc } from '../core/model/mesh-gc';
import { ViewportHost } from './ViewportHost';
import { TooltipProvider } from '../ui/components/tooltip';
import { CommandPalette } from './CommandPalette';
import { AboutDialog } from './AboutDialog';
import { MachineDetailsDialog } from './MachinePicker';
import { InstallDialog } from './InstallDialog';
import { startInstall } from './install';
import { startFileLaunch } from './launch';
import { startWhatsNew } from './whats-new';
import { startUpdateChecks } from './updates';
import { startAutosave, autosaveCurrent, autosaveStore } from './autosave';

/** ?bench (benchmark scenes) and ?noautosave run without restoring or saving the build. */
const AUTOSAVE = !/[?&](bench|noautosave)\b/.test(location.search);
if (!AUTOSAVE) autosaveStore.setState({ status: 'off' });

/** Ask before a reload or close throws away changes autosave does not have yet (pending, failed, or another tab). */
function warnBeforeLeaving() {
  const onLeave = (e: BeforeUnloadEvent) => {
    if (Object.keys(scene.getState().build.instances).length === 0 || autosaveCurrent()) return;
    e.preventDefault();
    e.returnValue = ''; // older browsers need it set to show the prompt
  };
  window.addEventListener('beforeunload', onLeave);
  return () => window.removeEventListener('beforeunload', onLeave);
}

export function App() {
  const stage = useScene((s) => s.stage);
  useEffect(installShortcuts, []);
  useEffect(startIssues, []);
  useEffect(startUpdateChecks, []);
  useEffect(startInstall, []);
  useEffect(startFileLaunch, []);
  useEffect(() => { if (!import.meta.env.DEV) startWhatsNew(); }, []);
  const buildName = useScene((s) => s.build.name);
  useEffect(() => { document.title = buildName ? `${buildName} · Buildroom` : 'Buildroom'; }, [buildName]); // window and taskbar title of the installed app
  useEffect(() => startMeshGc(), []);
  useEffect(warnBeforeLeaving, []);
  useEffect(() => (AUTOSAVE ? startAutosave() : undefined), []);
  return (
    <TooltipProvider>
    <div className="app">
      <TopBar />
      <div className="body">
        <StageRail stage={stage} onStage={setStage} />
        <PartsColumn />
        <main className="center">
          <ViewportHost />
          <IssuesTray />
        </main>
        <ContextPanel stage={stage} />
      </div>
      <CommandPalette />
      <AboutDialog />
      <MachineDetailsDialog />
      <InstallDialog />
    </div>
    </TooltipProvider>
  );
}
