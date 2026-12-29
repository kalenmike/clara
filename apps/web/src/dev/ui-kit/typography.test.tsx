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

describe('shared typography scale', () => {
  it('maps every size token to its expected type scale class', () => {
    expect(textVariants({ size: 'nano' })).toContain('text-[9px]')
    expect(textVariants({ size: 'micro' })).toContain('text-[10px]')
    expect(textVariants({ size: 'tiny' })).toContain('text-[11px]')
    expect(textVariants({ size: 'xs' })).toContain('text-xs')
    expect(textVariants({ size: 'compact' })).toContain('text-[13px]')
    expect(textVariants({ size: 'sm' })).toContain('text-sm')
    expect(textVariants({ size: 'base' })).toContain('text-base')
    expect(textVariants({ size: 'lg' })).toContain('text-lg')
    expect(textVariants({ size: 'xl' })).toContain('text-xl')
    expect(textVariants({ size: '2xl' })).toContain('text-2xl')
    expect(textVariants({ size: 'inherit' })).not.toContain('text-')
  })

  it('composes font, weight, tone, and style variants', () => {
    const classes = textVariants({
      size: 'xs',
      font: 'mono',
      weight: 'semibold',
      tone: 'muted',
      italic: true,
      overline: true,
    })
    expect(classes).toContain('font-mono')
    expect(classes).toContain('font-semibold')
    expect(classes).toContain('text-muted-foreground')
    expect(classes).toContain('italic')
    expect(classes).toContain('uppercase')
    expect(textLinkVariants({ variant: 'quiet' })).toContain('no-underline')
  })

  it('keeps the heading scale aligned with semantic levels', () => {
    expect(headingVariants({ level: 1 })).toContain('text-2xl')
    expect(headingVariants({ level: 6 })).toContain('uppercase')
    expect(renderToStaticMarkup(<Heading level={3}>Section</Heading>)).toContain(
      '<h3 data-slot="typography-heading"'
    )
    expect(renderToStaticMarkup(<Heading level={5}>Group</Heading>)).toContain('data-level="5"')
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
    expect(table).toContain('<th data-slot="table-head"')
    expect(table).toContain('<td data-slot="table-cell"')
  })

  it('defaults text to paragraph semantics and supports inline spans', () => {
    expect(renderToStaticMarkup(<Text>Body</Text>)).toContain('<p data-slot="typography-text"')
    expect(renderToStaticMarkup(<Text as="span">Inline</Text>)).toContain(
      '<span data-slot="typography-text"'
    )
  })
})
