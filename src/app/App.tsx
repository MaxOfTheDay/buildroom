import { useEffect } from 'react';
import '../core/commands';
import { useScene, setStage } from '../core/model/store';
import { TopBar } from './TopBar';
import { StageRail } from './StageRail';
import { ContextPanel } from './ContextPanel';
import { IssuesTray } from './IssuesTray';
import { installShortcuts } from './shortcuts';
import { startIssues } from '../core/issues/store';
import { ViewportHost } from './ViewportHost';

export function App() {
  const stage = useScene((s) => s.stage);
  useEffect(installShortcuts, []);
  useEffect(startIssues, []);
  return (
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
    </div>
  );
}
