import * as React from "react"
import { cn } from "@/ui/cn"

/** Text input with the shared field look (`.ui-control` in theme.css; docs/design-system.md "Inputs"). */

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "ui-control px-2 selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Input }
