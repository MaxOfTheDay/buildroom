// Stylelint: design-system rules for CSS. Values come from tokens (src/ui/tokens.css);
// tokens.css and theme.css are the only files that may hold raw values.
const fromToken = [/var\(--/, 'inherit', '0', 'none', 'unset'];
export default {
  rules: {
    'color-no-hex': true,
    'function-disallowed-list': ['rgb', 'rgba', 'hsl', 'hsla'],
    'color-named': 'never',
    'declaration-property-value-allowed-list': {
      'font-size': fromToken,
      '/^border(-(top|bottom)-(left|right))?-radius$/': [...fromToken, '50%', '999px'],
      'box-shadow': fromToken,
      'z-index': [...fromToken, '/^-?[0-9]$/'],
    },
  },
  ignoreFiles: ['src/ui/tokens.css', 'src/ui/theme.css', 'dist/**'],
};
