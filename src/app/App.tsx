import { useEffect } from 'react';
import '../core/commands';
import { useScene, setStage } from '../core/model/store';
import { TopBar } from './TopBar';
import { StageRail } from './StageRail';
import { ContextPanel } from './ContextPanel';
import { IssuesTray } from './IssuesTray';
import { installShortcuts } from './shortcuts';
import { startIssues } from '../core/issues/store';
import { startMeshGc } from '../core/model/mesh-gc';
import { ViewportHost } from './ViewportHost';
import { TooltipProvider } from '../ui/components/tooltip';
import { CommandPalette } from './CommandPalette';

export function App() {
  const stage = useScene((s) => s.stage);
  useEffect(installShortcuts, []);
  useEffect(startIssues, []);
  useEffect(() => startMeshGc(), []);
  return (
    <TooltipProvider>
    <div className="app">
      <TopBar />
      <div className="body">
        <StageRail stage={stage} onStage={setStage} />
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
