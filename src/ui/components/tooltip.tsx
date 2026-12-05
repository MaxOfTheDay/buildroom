import * as React from "react"
import { cn } from "@/ui/cn"
import { Tooltip as TooltipPrimitive } from "radix-ui"

/**
 * Tooltips name or complete what is under the pointer; they never hold controls. So by default the content is not
 * hoverable and lets the pointer through (`pointer-events-none`): moving from a trigger to its neighbour never lands
 * on the tooltip, keeps it open, or takes :hover away from the row underneath. Hint opts back in (longer text the
 * reader may want to keep open).
 */
function TooltipProvider({
  delayDuration = 300,
  disableHoverableContent = true,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      disableHoverableContent={disableHoverableContent}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

/**
 * Focus opens a tooltip only when it is keyboard focus (`:focus-visible`). Focus that code moves (a menu handing
 * focus back to its trigger on close, a panel focusing a field after a selection) never does, so a tooltip appears
 * only because the user pointed at or tabbed to something. Preventing default skips Radix's own focus handler.
 */
function keyboardFocusOnly(e: React.FocusEvent<HTMLElement>) {
  if (!e.currentTarget.matches(":focus-visible")) e.preventDefault()
}

function TooltipTrigger({
  onFocus,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={(e) => { onFocus?.(e); keyboardFocusOnly(e) }}
      {...props}
    />
  )
}

function TooltipContent({
  className,
  sideOffset = 0,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        className={cn(
          "pointer-events-none z-50 w-fit origin-(--radix-tooltip-content-transform-origin) animate-in rounded-md bg-foreground px-3 py-1.5 text-xs text-balance text-background fade-in-0 zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          className
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow className="z-50 size-2.5 translate-y-[calc(-50%_-_2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground" />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

/** True when text inside `el` is cut off (an ellipsis is showing). */
function isTruncated(el: Element | null): boolean {
  if (!el) return false
  return [el, ...el.querySelectorAll("*")].some((e) => e instanceof HTMLElement && e.scrollWidth > e.clientWidth + 1)
}

/**
 * A tooltip that only repeats text when that text is cut off: the full name of a truncated label. `children` is the
 * trigger (one element); nothing shows while the whole text is visible.
 */
function TruncatedTooltip({
  content,
  side = "right",
  children,
}: {
  content: React.ReactNode
  side?: "top" | "right" | "bottom" | "left"
  children: React.ReactElement
}) {
  const [open, setOpen] = React.useState(false)
  const ref = React.useRef<HTMLButtonElement>(null)
  return (
    <TooltipPrimitive.Root open={open} onOpenChange={(o) => setOpen(o && isTruncated(ref.current))}>
      <TooltipPrimitive.Trigger asChild ref={ref} onFocus={keyboardFocusOnly}>{children}</TooltipPrimitive.Trigger>
      <TooltipContent side={side}>{content}</TooltipContent>
    </TooltipPrimitive.Root>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, TruncatedTooltip, isTruncated }
