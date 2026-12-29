import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  CodeBlock,
  Heading,
  List,
  ListItem,
  Text,
  headingVariants,
  textLinkVariants,
  textVariants,
} from '@clara/ui/components/typography'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@clara/ui/components/table'
import { cn } from '@clara/ui/lib/utils'

describe('shared typography scale', () => {
  it.each([
    ['micro', 'text-micro'],
    ['caption', 'text-caption'],
    ['body', 'text-body'],
    ['reading', 'text-reading'],
    ['heading', 'text-heading'],
    ['title', 'text-title'],
    ['display', 'text-display'],
  ] as const)('maps the %s variant to its semantic type scale class', (variant, expected) => {
    expect(textVariants({ variant })).toContain(expected)
  })

  it('leaves inherit without a font-size class', () => {
    expect(textVariants({ variant: 'inherit' })).not.toContain('text-')
  })

  it('treats semantic text tokens as font sizes when merging classes', () => {
    expect(cn('text-body', 'text-muted-foreground')).toContain('text-body')
    expect(cn('text-body', 'text-muted-foreground')).toContain('text-muted-foreground')
    expect(cn('text-body', 'text-caption')).not.toContain('text-body')
  })

  it('composes font, weight, tone, and style variants', () => {
    const classes = textVariants({
      variant: 'caption',
      font: 'mono',
      weight: 'semibold',
      tone: 'muted',
      italic: true,
      overline: true,
    })
    expect(classes).toContain('text-caption')
    expect(classes).toContain('font-mono')
    expect(classes).toContain('font-semibold')
    expect(classes).toContain('text-muted-foreground')
    expect(classes).toContain('italic')
    expect(classes).toContain('uppercase')
    expect(textLinkVariants({ variant: 'quiet' })).toContain('no-underline')
  })

  it('keeps the heading scale aligned with semantic levels', () => {
    expect(headingVariants({ level: 6 })).toContain('uppercase')
    expect(headingVariants({ level: 1 })).toContain('tracking-tight')
    expect(renderToStaticMarkup(<Heading level={1}>Title</Heading>)).toContain(
      'data-variant="display"'
    )
    expect(renderToStaticMarkup(<Heading level={3}>Section</Heading>)).toContain(
      '<h3 data-slot="typography-heading"'
    )
    expect(renderToStaticMarkup(<Heading level={5}>Group</Heading>)).toContain('data-level="5"')
    expect(renderToStaticMarkup(<Heading level={6}>Caption</Heading>)).toContain(
      'data-variant="caption"'
    )
    expect(
      renderToStaticMarkup(
        <Heading level={1} variant="title">
          Override
        </Heading>
      )
    ).toContain('data-variant="title"')
  })

  it('preserves list, code, and table semantics', () => {
    const list = renderToStaticMarkup(
      <List ordered>
        <ListItem>First</ListItem>
      </List>
    )
    expect(list).toContain('<ol')
    expect(list).toContain('list-decimal')

    const plainList = renderToStaticMarkup(<List plain>Layout row</List>)
    expect(plainList).toContain('list-none')

    const code = renderToStaticMarkup(<CodeBlock label="ts">const ready = true</CodeBlock>)
    expect(code).toContain('<pre data-slot="code-block-pre"')
    expect(code).toContain('<code data-slot="code-block-code"')
    expect(code).toContain('>ts<')

    const table = renderToStaticMarkup(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Value</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    )
    expect(table).toContain('<table data-slot="table"')
    expect(table).toContain('data-size="body"')
    expect(table).toContain('<th data-slot="table-head"')
    expect(table).toContain('<td data-slot="table-cell"')
    expect(renderToStaticMarkup(<Table size="caption">Table</Table>)).toContain(
      'data-size="caption"'
    )
  })

  it('defaults text to paragraph semantics and supports inline spans', () => {
    const body = renderToStaticMarkup(<Text>Body</Text>)
    expect(body).toContain('<p data-slot="typography-text"')
    expect(body).toContain('data-variant="body"')
    const inline = renderToStaticMarkup(
      <Text as="span" variant="caption">
        Inline
      </Text>
    )
    expect(inline).toContain('<span data-slot="typography-text"')
    expect(inline).toContain('data-variant="caption"')
  })
})
