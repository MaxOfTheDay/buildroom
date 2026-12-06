import { REPO, type Change } from './whats-new';

/** One line per merged pull request, linked to it. Used by What's new and About Buildroom. */
export function ChangeList({ changes }: { changes: Change[] }) {
  return (
    <ul className="change-list">
      {changes.map((c) => (
        <li key={c.pr}>
          <span>{c.title}</span>
          <a className="text-muted-foreground" href={`${REPO}/pull/${c.pr}`} target="_blank" rel="noreferrer">#{c.pr}</a>
        </li>
      ))}
    </ul>
  );
}
