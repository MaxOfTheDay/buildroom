import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/components/collapsible';
import { cn } from '../ui/cn';

export function IssuesTray() {
  const [open, setOpen] = useState(true);
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section className="tray" aria-label="Issues">
        <div className="tray-head">
          <CollapsibleTrigger className="flex items-center gap-2 rounded-sm">
            <h2>Issues</h2><ChevronDown className={cn('size-3.5 text-muted-foreground transition-transform', !open && 'rotate-180')} />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent><p>No issues yet. Mesh checks arrive in the Inspect stage.</p></CollapsibleContent>
      </section>
    </Collapsible>
  );
}
