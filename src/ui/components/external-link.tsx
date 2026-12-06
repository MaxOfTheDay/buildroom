import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/ui/cn';

/**
 * The only link in the app: it opens its page beside Buildroom (a new tab, or the browser when Buildroom is
 * installed) and never in Buildroom's own window, so the build, the undo history and the installed window stay
 * where they are. The ↗ says before the click that the page opens elsewhere. Lint rule `br/no-raw-link` keeps
 * every other `<a>` out of app code; downloads use an anchor made in code (`a.download`), not JSX.
 */
export function ExternalLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn('external-link', className)}>
      {children}
      <ArrowUpRight aria-hidden="true" />
      <span className="sr-only"> (opens in a new window)</span>
    </a>
  );
}
