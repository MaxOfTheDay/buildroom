// Buildroom's own lint rules (oxlint JS plugin). They keep app code on the design system:
// see the UI rules in CLAUDE.md and docs/design-system.md. Existing code is baselined
// (scripts/lint/baseline.json); new code must pass.

const CONTROLS = new Set(['button', 'input', 'select', 'textarea']);
// Inline style is for positions, sizes that follow the pointer, and CSS variables only.
const STYLE_OK = new Set([
  'position', 'left', 'top', 'right', 'bottom', 'inset', 'width', 'height', 'flexBasis', 'transform', 'translate',
]);
const COLOUR = /(^|[\s(,:])#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![0-9a-z_-])|\b(rgba?|hsla?)\(/i;
// Tailwind arbitrary values: text-[13px], rounded-[5px], bg-[#fff], [mask:…]
const ARBITRARY = /(^|\s)[\w:!-]*\[[^\]\s]+\](\s|$)/;

const tagName = (n) => (n.name.type === 'JSXIdentifier' ? n.name.name : null);
const isIntrinsic = (name) => !!name && /^[a-z]/.test(name);

function stringsIn(node, out = []) {
  if (!node) return out;
  if (node.type === 'Literal' && typeof node.value === 'string') out.push([node, node.value]);
  else if (node.type === 'TemplateLiteral') for (const q of node.quasis) out.push([q, q.value.cooked ?? '']);
  else if (node.type === 'JSXExpressionContainer') stringsIn(node.expression, out);
  else if (node.type === 'ConditionalExpression') { stringsIn(node.consequent, out); stringsIn(node.alternate, out); }
  else if (node.type === 'LogicalExpression' || node.type === 'BinaryExpression') { stringsIn(node.left, out); stringsIn(node.right, out); }
  else if (node.type === 'CallExpression') for (const a of node.arguments) stringsIn(a, out);
  else if (node.type === 'ArrayExpression') for (const e of node.elements) stringsIn(e, out);
  return out;
}

export default {
  meta: { name: 'br' },
  rules: {
    'no-raw-control': {
      create(ctx) {
        return {
          JSXOpeningElement(n) {
            const t = tagName(n);
            if (t && CONTROLS.has(t)) ctx.report({ node: n, message: `Raw <${t}>: use a component from src/ui/components (Button, IconButton, NumberField, …).` });
          },
        };
      },
    },
    'no-title-attr': {
      create(ctx) {
        return {
          JSXAttribute(n) {
            if (n.name.type === 'JSXIdentifier' && n.name.name === 'title' && isIntrinsic(tagName(n.parent)))
              ctx.report({ node: n, message: 'title= tooltip: use the Tip/IconButton label, or a Hint for explanations.' });
          },
        };
      },
    },
    'no-arbitrary-tailwind': {
      create(ctx) {
        return {
          JSXAttribute(n) {
            if (n.name.type !== 'JSXIdentifier' || n.name.name !== 'className') return;
            for (const [node, s] of stringsIn(n.value)) {
              if (ARBITRARY.test(s)) ctx.report({ node, message: `Tailwind arbitrary value in "${s.trim().slice(0, 40)}": add a token instead.` });
            }
          },
        };
      },
    },
    'style-positions-only': {
      create(ctx) {
        return {
          JSXAttribute(n) {
            if (n.name.type !== 'JSXIdentifier' || n.name.name !== 'style' || !isIntrinsic(tagName(n.parent))) return;
            const e = n.value?.type === 'JSXExpressionContainer' ? n.value.expression : null;
            if (!e || e.type !== 'ObjectExpression') return;
            for (const p of e.properties) {
              if (p.type !== 'Property') continue;
              const k = p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null;
              if (k == null || k.startsWith('--') || STYLE_OK.has(k)) continue;
              ctx.report({ node: p, message: `Inline style "${k}": inline styles are for positions and CSS variables; put the rest in CSS with tokens.` });
            }
          },
        };
      },
    },
    // Presses are followed by startDrag (src/ui/pointer-drag.ts): capture, every cancel path, click-vs-drag
    // threshold, no text selection. Hand-written release/capture handling is what left drags stuck.
    'no-raw-drag': {
      create(ctx) {
        if ((ctx.filename ?? ctx.getFilename?.() ?? '').endsWith('pointer-drag.ts')) return {};
        const RELEASE = new Set(['pointerup', 'pointercancel', 'mouseup', 'mousemove', 'lostpointercapture']);
        const JSX = new Set(['onPointerUp', 'onPointerCancel', 'onMouseUp', 'onMouseDown', 'onLostPointerCapture']);
        const msg = 'Follow presses with startDrag (src/ui/pointer-drag.ts), not raw release/capture handlers.';
        return {
          CallExpression(n) {
            const c = n.callee;
            if (c.type !== 'MemberExpression' || c.property.type !== 'Identifier') return;
            const name = c.property.name;
            if (name === 'setPointerCapture') { ctx.report({ node: n, message: msg }); return; }
            const a = n.arguments[0];
            if (name === 'addEventListener' && a?.type === 'Literal' && RELEASE.has(a.value)) ctx.report({ node: n, message: msg });
          },
          JSXAttribute(n) {
            if (n.name.type === 'JSXIdentifier' && JSX.has(n.name.name)) ctx.report({ node: n, message: msg });
          },
        };
      },
    },
    // Links open beside the app, never in its window: a navigation there replaces the build view (and, installed,
    // the app window itself). Every link is ExternalLink (src/ui/components/external-link.tsx).
    'no-raw-link': {
      create(ctx) {
        if ((ctx.filename ?? ctx.getFilename?.() ?? '').endsWith('external-link.tsx')) return {};
        const isLocation = (e) => e && ((e.type === 'Identifier' && e.name === 'location')
          || (e.type === 'MemberExpression' && e.property.type === 'Identifier' && e.property.name === 'location'));
        return {
          JSXOpeningElement(n) {
            if (tagName(n) === 'a') ctx.report({ node: n, message: 'Raw <a>: use ExternalLink (src/ui/components/external-link.tsx), which opens beside the app.' });
          },
          CallExpression(n) {
            const c = n.callee;
            const prop = c.type === 'MemberExpression' && c.property.type === 'Identifier' ? c.property.name : null;
            if ((c.type === 'Identifier' && c.name === 'open') || (prop === 'open' && c.object.type === 'Identifier' && c.object.name === 'window'))
              ctx.report({ node: n, message: 'window.open: use ExternalLink, so a page opens from a click the user can see coming.' });
            if ((prop === 'assign' || prop === 'replace') && isLocation(c.object))
              ctx.report({ node: n, message: 'location.assign/replace navigates the app window away from the build.' });
          },
          AssignmentExpression(n) {
            const l = n.left;
            if (isLocation(l) || (l.type === 'MemberExpression' && l.property.type === 'Identifier' && l.property.name === 'href' && isLocation(l.object)))
              ctx.report({ node: n, message: 'Setting location navigates the app window away from the build.' });
          },
        };
      },
    },
    'no-raw-colour': {
      create(ctx) {
        const check = (node, s) => {
          if (COLOUR.test(s)) ctx.report({ node, message: 'Raw colour: use a token (src/ui/tokens.css) or src/viewport/colors.ts.' });
        };
        return {
          Literal(n) { if (typeof n.value === 'string' && n.parent?.type !== 'ImportDeclaration') check(n, n.value); },
          TemplateElement(n) { check(n, n.value.cooked ?? ''); },
        };
      },
    },
  },
};
