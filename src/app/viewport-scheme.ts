import { useSettings } from '../core/settings';
import { useTheme } from '../ui/theme';
import type { VpScheme } from '../viewport/colors';

/** The viewport's background scheme: the app theme ("Match theme", the default) or a fixed dark or light. */
export function useViewportScheme(): VpScheme {
  const [theme] = useTheme();
  const bg = useSettings((s) => s.viewportBackground);
  return bg === 'theme' ? theme : bg;
}
