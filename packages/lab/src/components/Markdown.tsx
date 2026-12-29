import { isValidElement, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { Separator } from '@clara/ui/components/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@clara/ui/components/table'
import {
  Blockquote,
  CodeBlock,
  Del,
  Em,
  Heading,
  InlineCode,
  List,
  ListItem,
  Mark,
  Strong,
  Text,
  TextLink,
} from '@clara/ui/components/typography'

type CodeElementProps = { className?: string; children?: ReactNode }

/** `pre` receives the rendered code element; read its raw text for CodeBlock. */
function readCodeElement(children: ReactNode): string {
  const child = Array.isArray(children) ? children[0] : children
  if (!isValidElement<CodeElementProps>(child)) return ''
  return String(child.props.children ?? '').replace(/\n$/, '')
}

const components: Components = {
  h1: ({ node: _node, ...props }) => <Heading level={1} {...props} />,
  h2: ({ node: _node, ...props }) => <Heading level={2} {...props} />,
  h3: ({ node: _node, ...props }) => <Heading level={3} {...props} />,
  h4: ({ node: _node, ...props }) => <Heading level={4} {...props} />,
  h5: ({ node: _node, ...props }) => <Heading level={5} {...props} />,
  h6: ({ node: _node, ...props }) => <Heading level={6} {...props} />,
  p: ({ node: _node, ...props }) => <Text as="p" variant="inherit" {...props} />,
  a: ({ node: _node, ...props }) => <TextLink variant="inline" {...props} />,
  strong: ({ node: _node, ...props }) => <Strong {...props} />,
  em: ({ node: _node, ...props }) => <Em {...props} />,
  mark: ({ node: _node, ...props }) => <Mark {...props} />,
  del: ({ node: _node, ...props }) => <Del {...props} />,
  code: ({ node: _node, ...props }) => <InlineCode {...props} />,
  pre: ({ node: _node, children }) => (
    <CodeBlock className="contents">{readCodeElement(children)}</CodeBlock>
  ),
  ul: ({ node: _node, ...props }) => <List {...props} />,
  ol: ({ node: _node, ...props }) => <List ordered {...props} />,
  li: ({ node: _node, ...props }) => <ListItem {...props} />,
  blockquote: ({ node: _node, ...props }) => <Blockquote {...props} />,
  hr: ({ node: _node, ...props }) => <Separator {...props} />,
  table: ({ node: _node, ...props }) => <Table {...props} />,
  thead: ({ node: _node, ...props }) => <TableHeader {...props} />,
  tbody: ({ node: _node, ...props }) => <TableBody {...props} />,
  tr: ({ node: _node, ...props }) => <TableRow {...props} />,
  th: ({ node: _node, ...props }) => <TableHead {...props} />,
  td: ({ node: _node, ...props }) => <TableCell {...props} />,
}

export function Markdown({ children, breaks = false }: { children: string; breaks?: boolean }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={breaks ? [remarkGfm, remarkBreaks] : [remarkGfm]}
        components={components}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
