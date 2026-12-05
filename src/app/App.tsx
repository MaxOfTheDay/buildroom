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

/** The build lives only in this tab until saving exists: ask before a reload or close throws it away. */
function warnBeforeLeaving() {
  const onLeave = (e: BeforeUnloadEvent) => {
    if (Object.keys(scene.getState().build.instances).length === 0) return;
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
  useEffect(() => startMeshGc(), []);
  useEffect(warnBeforeLeaving, []);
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
    </div>
    </TooltipProvider>
  );
}
