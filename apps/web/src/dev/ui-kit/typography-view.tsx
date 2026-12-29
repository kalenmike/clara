import type { ComponentProps, ReactNode } from 'react'
import { Badge } from '@clara/ui/components/badge'
import { Card } from '@clara/ui/components/card'
import {
  Blockquote,
  CodeBlock,
  Em,
  Heading,
  InlineCode,
  List,
  ListItem,
  Strong,
  Text,
  TextLink,
  type HeadingLevel,
  type TypographyVariant,
} from '@clara/ui/components/typography'

type TextWeight = NonNullable<ComponentProps<typeof Text>['weight']>
type TextFont = NonNullable<ComponentProps<typeof Text>['font']>

type HeadingSpec = {
  level: HeadingLevel
  label: string
  spec: string
}

const HEADINGS: readonly HeadingSpec[] = [
  { level: 1, label: 'H1', spec: 'display · 24px · font-semibold · tracking-tight' },
  { level: 2, label: 'H2', spec: 'title · 20px · font-semibold · tracking-tight' },
  { level: 3, label: 'H3', spec: 'heading · 18px · font-semibold' },
  { level: 4, label: 'H4', spec: 'reading · 16px · font-semibold' },
  { level: 5, label: 'H5', spec: 'body · 14px · font-semibold' },
  { level: 6, label: 'H6', spec: 'caption · 12px · font-semibold · uppercase' },
]

type FontFamilySpec = {
  label: string
  variable: string
  token: string
  font: TextFont
  sample: string
  note: string
}

const FONT_FAMILIES: readonly FontFamilySpec[] = [
  {
    label: 'Sans',
    variable: '--font-sans',
    token: 'font-sans',
    font: 'sans',
    sample: 'Clara keeps agent threads clear.',
    note: 'Default body, controls, and headings',
  },
  {
    label: 'Heading',
    variable: '--font-heading',
    token: 'font-heading',
    font: 'heading',
    sample: 'Clara keeps agent threads clear.',
    note: 'Points at --font-sans; used by card and dialog titles',
  },
  {
    label: 'Display',
    variable: '--font-display',
    token: 'font-display',
    font: 'display',
    sample: 'Clara',
    note: 'Fraunces; wordmark and display accents (18px / 24px)',
  },
  {
    label: 'Mono',
    variable: '--font-mono',
    token: 'font-mono',
    font: 'mono',
    sample: 'const ready = true',
    note: 'Code, paths, metadata, and shortcuts',
  },
]

type VariantSpec = {
  variant: TypographyVariant
  token: string
  px: string
  note: string
}

const TYPE_VARIANTS: readonly VariantSpec[] = [
  { variant: 'micro', token: '--text-micro', px: '10px', note: 'Micro labels and badges' },
  {
    variant: 'caption',
    token: '--text-caption',
    px: '12px',
    note: 'Captions and secondary controls',
  },
  { variant: 'body', token: '--text-body', px: '14px', note: 'Default UI copy and controls' },
  { variant: 'reading', token: '--text-reading', px: '16px', note: 'Reading copy and inputs' },
  { variant: 'heading', token: '--text-heading', px: '18px', note: 'Section headings' },
  { variant: 'title', token: '--text-title', px: '20px', note: 'Page titles' },
  { variant: 'display', token: '--text-display', px: '24px', note: 'Large headings' },
  { variant: 'inherit', token: 'inherit', px: '—', note: 'Takes the surrounding text size' },
]

const WEIGHTS: readonly { label: string; note: string; weight: TextWeight }[] = [
  { label: 'font-normal', note: 'Body copy', weight: 'normal' },
  { label: 'font-medium', note: 'Controls and labels', weight: 'medium' },
  { label: 'font-semibold', note: 'Titles and emphasis', weight: 'semibold' },
]

function SpecimenSection({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="space-y-3">
      <div>
        <Heading level={4}>{title}</Heading>
        {description ? (
          <Text as="p" variant="caption" tone="muted" className="mt-0.5">
            {description}
          </Text>
        ) : null}
      </div>
      <Card className="gap-5 p-4">{children}</Card>
    </section>
  )
}

function FontFamiliesSection() {
  return (
    <SpecimenSection
      title="Font families"
      description="The four font tokens available to surfaces."
    >
      <div className="grid gap-3 md:grid-cols-2">
        {FONT_FAMILIES.map((font) => (
          <div key={font.label} className="rounded-popover border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text as="span" variant="caption" weight="medium">
                {font.label}
              </Text>
              <Text as="span" variant="micro" font="mono" tone="muted">
                {font.variable}
              </Text>
            </div>
            <Text as="p" variant="title" font={font.font} className="mt-2">
              {font.sample}
            </Text>
            <Text as="p" variant="micro" font="mono" tone="muted" className="mt-2">
              {font.token} · {font.note}
            </Text>
          </div>
        ))}
      </div>
    </SpecimenSection>
  )
}

function HeadingsSection() {
  return (
    <SpecimenSection
      title="Headings"
      description="Semantic H1 through H6 elements at the shared heading scale."
    >
      <div className="space-y-4">
        {HEADINGS.map(({ level, label, spec }) => (
          <div
            key={label}
            className="grid gap-1 border-b border-border pb-4 last:border-b-0 last:pb-0 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:items-baseline sm:gap-4"
          >
            <div className="flex flex-wrap items-baseline gap-1.5">
              <Badge variant="outline">
                <Text as="span" variant="micro" font="mono" weight="medium">
                  {label}
                </Text>
              </Badge>
              <Text as="span" variant="micro" font="mono" tone="muted">
                {spec}
              </Text>
            </div>
            <Heading level={level}>Clara keeps every agent thread clear</Heading>
          </div>
        ))}
      </div>
    </SpecimenSection>
  )
}

function TextStylesSection() {
  return (
    <SpecimenSection
      title="Paragraphs and text styles"
      description="Reading copy, muted text, links, quotes, lists, and code."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <Text as="p" variant="reading">
            Clara keeps every agent thread clear. Start a conversation, follow the plan, and review
            the result without losing sight of the workspace.
          </Text>
          <Text as="p" variant="body" tone="muted">
            Secondary copy uses the same sans face in a smaller size and the muted foreground token,
            so supporting details stay readable without competing with the main action.
          </Text>
          <Text as="p" variant="caption" tone="muted">
            Captions and timestamps use the caption variant with the muted token.
          </Text>
          <Text as="p" variant="micro" tone="muted">
            Paths and metadata use the micro variant, with font-mono where an exact value matters.
          </Text>
          <Text as="p" variant="micro" tone="muted" weight="semibold" overline>
            Overline label
          </Text>
        </div>
        <div className="space-y-3">
          <Text as="p" variant="body">
            Inline <Strong>strong</Strong>, <Em>emphasis</Em>,{' '}
            <TextLink href="#typography">a link</TextLink>, and <InlineCode>inline code</InlineCode>
            .
          </Text>
          <Blockquote>“A quoted note stays quiet and sits beside the conversation.”</Blockquote>
          <List>
            <ListItem>Unordered list item</ListItem>
            <ListItem>Another item with a second line that wraps cleanly</ListItem>
          </List>
          <List ordered>
            <ListItem>First ordered step</ListItem>
            <ListItem>Second ordered step</ListItem>
          </List>
          <CodeBlock>{'const ready = await waitForThread(threadId)\nconsole.log(ready)'}</CodeBlock>
        </div>
      </div>
    </SpecimenSection>
  )
}

function VariantsSection() {
  return (
    <SpecimenSection
      title="Type scale"
      description="Semantic text variants used across the three surfaces."
    >
      <div className="space-y-3">
        {TYPE_VARIANTS.map((spec) => (
          <div
            key={spec.variant}
            className="grid gap-1 border-b border-border pb-3 last:border-b-0 last:pb-0 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:items-baseline sm:gap-4"
          >
            <div className="flex flex-wrap items-baseline gap-2">
              <Text as="span" variant="micro" font="mono">
                {spec.token}
              </Text>
              <Text as="span" variant="micro" font="mono" tone="muted">
                {spec.px}
              </Text>
            </div>
            <div>
              {spec.variant === 'inherit' ? (
                <Text as="span" variant="title">
                  <Text as="span" variant="inherit">
                    Clara keeps agent threads clear.
                  </Text>
                </Text>
              ) : (
                <Text as="span" variant={spec.variant}>
                  Clara keeps agent threads clear.
                </Text>
              )}
              <Text as="span" variant="micro" tone="muted" className="ml-2 sm:ml-3">
                {spec.note}
              </Text>
            </div>
          </div>
        ))}
      </div>
    </SpecimenSection>
  )
}

function WeightsSection() {
  return (
    <SpecimenSection title="Weights" description="Font weights used in the interface.">
      <div className="grid gap-3 sm:grid-cols-3">
        {WEIGHTS.map((weight) => (
          <div key={weight.label} className="rounded-popover border border-border p-3">
            <Text as="p" variant="heading" weight={weight.weight}>
              The quick brown fox
            </Text>
            <Text as="p" variant="micro" font="mono" tone="muted" className="mt-2">
              {weight.label} · {weight.note}
            </Text>
          </div>
        ))}
      </div>
    </SpecimenSection>
  )
}

export function TypographyView() {
  return (
    <div id="typography" className="space-y-8">
      <div>
        <Heading level={1}>Typography</Heading>
        <Text as="p" tone="muted" className="mt-1 max-w-2xl">
          Typefaces, heading hierarchy, body styles, and the UI size scale rendered with the active
          theme.
        </Text>
      </div>

      <FontFamiliesSection />
      <HeadingsSection />
      <TextStylesSection />
      <VariantsSection />
      <WeightsSection />
    </div>
  )
}
