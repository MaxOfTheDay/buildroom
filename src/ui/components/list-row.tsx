import * as React from 'react';
import { cn } from '@/ui/cn';

/**
 * Rows (docs/design-system.md, "Rows"). Every clickable row in the app is a `ListRow` inside a `RowList`:
 *
 * - The hover fill means the whole row is one target: a click anywhere on it runs `onActivate`, its one main job.
 *   A row without `onActivate` only states something: no hover fill, no click.
 * - The row's small controls (chevron, status mark, eye, ⓘ, a fix button) are buttons of their own: a click on one
 *   never reaches the row. The row's main button (`data-row-main`: its name or title) is the keyboard path to
 *   `onActivate` and carries no click handler of its own.
 * - States are data attributes the shared CSS draws: selected, partly selected, hovered (from elsewhere, such as
 *   the 3D view), current (the shown issue). Focus is a ring around the whole row, from the keyboard only.
 * - A `RowList` is one Tab stop: arrows move between rows, Right/Left open and close (`data-row-toggle`) or step
 *   in and out a level, Home/End jump, Enter/Space run the row's job. Small controls leave the Tab order; their
 *   actions are on keys and in the row's right-click menu.
 */

/** True when a click on a row began on one of its own controls (anything interactive but the row's main button). */
export function fromOwnControl(e: React.MouseEvent): boolean {
  const own = (e.target as Element).closest('button, a[href], input, textarea, select, [role=button], [role=checkbox], [role=switch]');
  return !!own && own !== e.currentTarget && e.currentTarget.contains(own) && !own.hasAttribute('data-row-main');
}

export type RowProps = {
  /** The row's one job (show, select, open). Left out = a row that only states a fact. */
  onActivate?(e: React.MouseEvent): void;
  selected?: boolean;
  /** Some of what the row stands for is selected (a part with some copies selected). */
  partly?: boolean;
  /** Hovered somewhere else (the same part under the pointer in the 3D view). */
  hovered?: boolean;
  /** The one item shown elsewhere right now (the focused issue). Drawn like selected. */
  current?: boolean;
  /** 1 for a top row, 2 for a row under it (copies, a group's issues): Left steps up from 2. */
  level?: number;
};

type AsProps<E extends 'li' | 'div'> = { as?: E } & RowProps & Omit<React.ComponentProps<E>, 'onClick'>;

export function ListRow<E extends 'li' | 'div' = 'li'>({ as, onActivate, selected, partly, hovered, current, level = 1, className, children, ...props }: AsProps<E>) {
  const Tag = (as ?? 'li') as 'li';
  return (
    // the whole row is the pointer target; its main button is the keyboard path (RowList moves focus between them)
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-static-element-interactions
    <Tag data-slot="list-row" data-static={onActivate ? undefined : true} data-selected={selected || undefined} data-partly={(!selected && partly) || undefined}
      data-hovered={hovered || undefined} data-current={current || undefined} data-level={level}
      className={cn('list-row', className)}
      onClick={onActivate && ((e: React.MouseEvent) => { if (!fromOwnControl(e)) onActivate(e); })}
      {...(props as React.ComponentProps<'li'>)}>
      {children}
    </Tag>
  );
}

const ROW = '[data-slot=list-row]:not([data-static])';
const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]';
const visible = (el: Element) => (el as HTMLElement).offsetParent !== null;

/**
 * Roving focus for the rows inside `root` (a list, or a panel holding several lists): one Tab stop, the arrow keys
 * between rows. A RowList inside another leaves this to the outer one.
 */
export function useRowKeys(root: React.RefObject<HTMLElement | null>) {
  const active = React.useRef<Element | null>(null);
  React.useEffect(() => {
    const el = root.current;
    if (!el || el.parentElement?.closest('[data-row-keys]')) return;
    el.setAttribute('data-row-keys', '');
    const rows = () => [...el.querySelectorAll(ROW)].filter(visible);
    const main = (row: Element) => row.querySelector<HTMLElement>('[data-row-main]');
    // one tab stop: the active row's main button (else the selected or current row's, else the first row's)
    const sync = () => {
      const all = rows();
      if (!active.current || !el.contains(active.current) || !visible(active.current))
        active.current = all.find((r) => r.hasAttribute('data-selected') || r.hasAttribute('data-current')) ?? all[0] ?? null;
      for (const f of el.querySelectorAll<HTMLElement>(FOCUSABLE)) if (!f.closest('[data-slot=list-row-free]') && !(f instanceof HTMLInputElement)) f.tabIndex = -1;
      const m = active.current && main(active.current);
      if (m) m.tabIndex = 0;
    };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-selected', 'data-current', 'aria-expanded'] });
    const onFocus = (e: FocusEvent) => {
      const row = (e.target as Element).closest(ROW);
      if (row && row !== active.current) { active.current = row; sync(); }
    };
    const go = (row: Element | undefined) => { if (!row) return; active.current = row; sync(); main(row)?.focus(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target as Element).closest('input, textarea, select')) return;
      const row = (e.target as Element).closest(ROW);
      if (!row || !el.contains(row)) return;
      const all = rows(), i = all.indexOf(row), level = Number(row.getAttribute('data-level') ?? 1);
      const toggle = row.querySelector<HTMLElement>('[data-row-toggle]');
      const open = toggle?.getAttribute('aria-expanded') === 'true';
      if (e.key === 'ArrowDown') go(all[i + 1]);
      else if (e.key === 'ArrowUp') go(all[i - 1]);
      else if (e.key === 'Home') go(all[0]);
      else if (e.key === 'End') go(all[all.length - 1]);
      else if (e.key === 'ArrowRight') { if (toggle && !open) toggle.click(); else if (open) go(all[i + 1]); else return; }
      else if (e.key === 'ArrowLeft') {
        if (toggle && open) toggle.click();
        else if (level > 1) go(all.slice(0, i).reverse().find((r) => Number(r.getAttribute('data-level') ?? 1) < level));
        else return;
      } else return;
      e.preventDefault();
    };
    el.addEventListener('focusin', onFocus);
    el.addEventListener('keydown', onKey);
    return () => { mo.disconnect(); el.removeEventListener('focusin', onFocus); el.removeEventListener('keydown', onKey); el.removeAttribute('data-row-keys'); };
  }, [root]);
}

/** A list of ListRows: one Tab stop with the row keys (`useRowKeys`). */
export function RowList({ className, ...props }: React.ComponentProps<'ul'>) {
  const ref = React.useRef<HTMLUListElement>(null);
  useRowKeys(ref);
  return <ul ref={ref} data-slot="row-list" className={cn('row-list', className)} {...props} />;
}
