import { relative, sep } from 'node:path'
import {
  SURFACE_SVG_ALLOWLIST,
  isForbiddenInlineStyleKey,
  isForbiddenInteractiveRole,
  isSurfaceStructuralElement,
} from './ui-surfaces.mjs'

function normalize(path) {
  return path.split(sep).join('/')
}

function relativePath(context) {
  return normalize(relative(context.cwd, context.filename))
}

function jsxName(node) {
  return node.name.type === 'JSXIdentifier' ? node.name.name : null
}

function isAllowedSvg(context, node) {
  if (
    !relativePath(context).match(
      new RegExp(`^(?:${SURFACE_SVG_ALLOWLIST.map(escapeRegExp).join('|')})$`)
    )
  ) {
    return false
  }
  let current = node.parent
  while (current) {
    if (
      current.type === 'JSXElement' &&
      current.openingElement.name.type === 'JSXIdentifier' &&
      current.openingElement.name.name === 'svg'
    ) {
      return true
    }
    current = current.parent
  }
  return false
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function attribute(node, name) {
  return node.attributes.find(
    (item) =>
      item.type === 'JSXAttribute' && item.name.type === 'JSXIdentifier' && item.name.name === name
  )
}

function stringAttributeValue(node) {
  if (!node?.value) return null
  if (node.value.type === 'Literal' && typeof node.value.value === 'string') return node.value.value
  if (
    node.value.type === 'JSXExpressionContainer' &&
    node.value.expression.type === 'Literal' &&
    typeof node.value.expression.value === 'string'
  ) {
    return node.value.expression.value
  }
  return null
}

function propertyName(property) {
  if (property.type !== 'Property') return null
  if (!property.computed && property.key.type === 'Identifier') return property.key.name
  if (property.key.type === 'Literal' && typeof property.key.value === 'string') {
    return property.key.value
  }
  return null
}

export default {
  rules: {
    'no-surface-elements': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Restrict surface JSX to structural elements and shared UI kit components.',
        },
        schema: [],
        messages: {
          raw: 'Do not hand-code <{{name}}> in surface UI. Use a shared component from @clara/ui; add it to packages/ui if none fits.',
          svg: 'Do not draw UI with inline <svg> in surface code. Use @clara/ui or an approved icon set.',
        },
      },
      create(context) {
        return {
          JSXOpeningElement(node) {
            const name = jsxName(node)
            if (!name || !/^[a-z]/.test(name)) return
            if (name === 'svg') {
              if (!isAllowedSvg(context, node)) {
                context.report({ node, messageId: 'svg' })
              }
              return
            }
            if (isSurfaceStructuralElement(name)) return
            if (isAllowedSvg(context, node)) return
            context.report({ node, messageId: 'raw', data: { name } })
          },
        }
      },
    },
    'no-surface-interactive-role': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Layout elements in surfaces may not pretend to be controls through interactive ARIA roles.',
        },
        schema: [],
        messages: {
          role: 'Do not give <{{name}}> the interactive role "{{role}}". Use a shared control from @clara/ui.',
          editable:
            'Do not make <{{name}}> editable in surface code. Use a shared input control from @clara/ui.',
        },
      },
      create(context) {
        return {
          JSXOpeningElement(node) {
            const name = jsxName(node)
            if (!name || !/^[a-z]/.test(name) || !isSurfaceStructuralElement(name)) return
            const role = stringAttributeValue(attribute(node, 'role'))
            if (role && isForbiddenInteractiveRole(role)) {
              context.report({ node, messageId: 'role', data: { name, role } })
            }
            if (attribute(node, 'contentEditable')) {
              context.report({ node, messageId: 'editable', data: { name } })
            }
          },
        }
      },
    },
    'no-surface-dynamic-elements': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Surfaces may not construct JSX controls through React dynamic element APIs.',
        },
        schema: [],
        messages: {
          dynamic:
            'Do not construct UI elements with {{name}}. Render a shared component from @clara/ui.',
        },
      },
      create(context) {
        const reactFactoryLocals = new Set()

        function isReactFactory(name) {
          return (
            name === 'createElement' || name === 'cloneElement' || name === 'jsx' || name === 'jsxs'
          )
        }

        return {
          ImportDeclaration(node) {
            if (node.source.value !== 'react' && node.source.value !== 'react/jsx-runtime') return
            for (const specifier of node.specifiers) {
              if (specifier.type === 'ImportSpecifier' && isReactFactory(specifier.imported.name)) {
                reactFactoryLocals.add(specifier.local.name)
              }
            }
          },
          CallExpression(node) {
            if (node.callee.type === 'Identifier' && reactFactoryLocals.has(node.callee.name)) {
              context.report({
                node,
                messageId: 'dynamic',
                data: { name: node.callee.name },
              })
              return
            }
            if (
              node.callee.type === 'MemberExpression' &&
              !node.callee.computed &&
              node.callee.property.type === 'Identifier' &&
              isReactFactory(node.callee.property.name) &&
              node.callee.object.type === 'Identifier' &&
              /^React$/.test(node.callee.object.name)
            ) {
              context.report({
                node,
                messageId: 'dynamic',
                data: { name: `React.${node.callee.property.name}` },
              })
            }
          },
        }
      },
    },
    'no-surface-inline-typography': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Inline styles may not set typography in surfaces.',
        },
        schema: [],
        messages: {
          style:
            'Do not set "{{key}}" through inline style in surface UI. Use a shared typography component or control size prop.',
        },
      },
      create(context) {
        return {
          JSXAttribute(node) {
            if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'style') return
            if (node.value?.type !== 'JSXExpressionContainer') return
            if (node.value.expression.type !== 'ObjectExpression') return
            for (const property of node.value.expression.properties) {
              const key = propertyName(property)
              if (key && isForbiddenInlineStyleKey(key)) {
                context.report({ node: property, messageId: 'style', data: { key } })
              }
            }
          },
        }
      },
    },
  },
}
