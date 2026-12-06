import type { Change } from './whats-new';

/**
 * One line per merged change, its title written for users. Used by What's new and About Buildroom. Plain text:
 * a line is the note itself, and a link to the pull request would send people to GitHub, out of the app.
 */
export function ChangeList({ changes }: { changes: Change[] }) {
  return (
    <ul className="change-list">
      {changes.map((c) => <li key={c.pr}>{c.title}</li>)}
    </ul>
  );
}
