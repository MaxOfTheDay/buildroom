import { useEffect } from 'react';
import '../core/commands';
import { useScene, setStage } from '../core/model/store';
import { TopBar } from './TopBar';
import { StageRail } from './StageRail';
import { ContextPanel } from './ContextPanel';
import { IssuesTray } from './IssuesTray';
import { installShortcuts } from './shortcuts';

export function App() {
  const stage = useScene((s) => s.stage);
  useEffect(installShortcuts, []);
  return (
    <div className="app">
      <TopBar />
      <div className="body">
        <StageRail stage={stage} onStage={setStage} />
        <main className="center">
          <div className="viewport" aria-label="3D viewport">
            <div className="vp-empty"><div><b>Drop STL or 3MF files here</b>Parts land on the build plate of the selected machine.</div></div>
          </div>
          <IssuesTray />
        </main>
        <ContextPanel stage={stage} />
      </div>
    </div>
  );
}
