/**
 * Buildroom-specific stroke icons (logo, stages; 24×24 viewBox, currentColor). Generic icons come from lucide-react.
 * Every line icon draws a 4/3 px line whatever size CSS gives it: `ICON_STROKE` with `vector-effect: non-scaling-stroke`
 * (theme.css, `svg[data-icon]`); lucide icons get the same through `LucideProvider` in main.tsx.
 */
export const ICON_STROKE = 4 / 3;
const P = {
  logo: <><path d="M12 2 21 7v10l-9 5-9-5V7z" /><path d="M3 7l9 5 9-5M12 12v10" /></>,
  // machine: a build chamber with its window and a part inside
  machine: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 8h18" /><rect x="7" y="11" width="10" height="7" rx="1" /><path d="M17 5.5h1" /></>,
  // import: an arrow into a tray
  import: <><path d="M12 3v12M7 10l5 5 5-5" /><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" /></>,
  // inspect: a solid mesh triangle under a magnifier (solid, so it stays one mark at 20 px)
  inspect: <><circle cx="10.5" cy="10.5" r="7" /><path d="m20.5 20.5-5-5" /><path d="M10.5 7.2 13.6 12.8H7.4z" fill="currentColor" stroke="none" /></>,
  // place: two parts side by side in an open build volume
  place: <><path d="M3 4v16h18V4" /><rect x="6.5" y="12" width="5" height="5" rx="1" fill="currentColor" fillOpacity="0.4" /><rect x="12.5" y="12" width="5" height="5" rx="1" fill="currentColor" fillOpacity="0.4" /></>,
  support: <><path d="M4 20h16M7 20V12M12 20V9M17 20v-6" /><path d="M5 9h14l-2-5H7z" /></>,
  // validate: a checklist on a clipboard
  validate: <><path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2" /><rect x="9" y="2.5" width="6" height="3" rx="1" /><path d="m9 13.5 2 2 4-4.5" /></>,
  // export: a package ready to ship
  export: <><rect x="3" y="9" width="18" height="12" rx="1.5" /><path d="M3 9l2.5-5h13L21 9M12 4v5M10 13h4" /></>,
  // view modes: a cube drawn the way the mode draws parts
  shaded: <><path d="M12 2 21 7v10l-9 5-9-5V7z" fill="currentColor" fillOpacity="0.35" /><path d="M3 7l9 5 9-5M12 12v10" /></>,
  wireframe: <><path d="M12 2 21 7v10l-9 5-9-5V7z" /><path d="M3 7l9 5 9-5M12 12v10" /><path d="M3 17l9-5 9 5M12 2v10" strokeDasharray="2 2.5" /></>,
  xray: <><path d="M12 2 21 7v10l-9 5-9-5V7z" strokeDasharray="3 2.5" /><rect x="8.5" y="10" width="7" height="7" rx="1" fill="currentColor" fillOpacity="0.35" /></>,
  // wall thickness: a wall section with measuring ticks
  thickness: <><rect x="3" y="8" width="18" height="8" rx="1" /><path d="M7 8v3M11 8v4M15 8v3M19 8v4" /></>,
  // scale part: a small part with an arrow growing out of it (lucide's Scaling reads as "open in new window")
  scale: <><rect x="3" y="13" width="8" height="8" rx="1.5" /><path d="M14 10l7-7M15 3h6v6" /></>,
  // section view: a cube cut through the middle, the kept half solid, the removed half dashed
  section: <><path d="M3 12V7l9-5 9 5v5" strokeDasharray="2.4 2.4" /><path d="M3 12l9 5 9-5v5l-9 5-9-5z" fill="currentColor" fillOpacity="0.4" /><path d="M3 12l9-4.5 9 4.5" /></>,
  // camera views: a cube with the face the view looks at filled
  viewTop: <><path d="M12 2 21 7l-9 5-9-5z" fill="currentColor" fillOpacity="0.45" /><path d="M3 7v10l9 5 9-5V7M12 12v10" /></>,
  viewFront: <><path d="M3 7l9 5v10l-9-5z" fill="currentColor" fillOpacity="0.45" /><path d="M12 2 21 7v10l-9 5M3 7l9-5M12 12l9-5" /></>,
  viewRight: <><path d="M21 7l-9 5v10l9-5z" fill="currentColor" fillOpacity="0.45" /><path d="M12 2 3 7v10l9 5M21 7l-9-5M12 12 3 7" /></>,
};
export type IconName = keyof typeof P;

export function Icon({ name, size = 18, color = 'currentColor' }: { name: IconName; size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={ICON_STROKE} data-icon="" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}
