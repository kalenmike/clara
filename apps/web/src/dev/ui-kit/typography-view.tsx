import type { ReactNode } from 'react'
import { Badge } from '@clara/ui/components/badge'
import { Card } from '@clara/ui/components/card'
import { cn } from '@clara/ui/lib/utils'

type HeadingSpec = {
  tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
  label: string
  className: string
  spec: string
}

const HEADINGS: readonly HeadingSpec[] = [
  {
    tag: 'h1',
    label: 'H1',
    className: 'font-heading text-2xl leading-tight font-semibold tracking-tight',
    spec: 'text-2xl · font-semibold · tracking-tight',
  },
  {
    tag: 'h2',
    label: 'H2',
    className: 'font-heading text-xl leading-snug font-semibold tracking-tight',
    spec: 'text-xl · font-semibold · tracking-tight',
  },
  {
    tag: 'h3',
    label: 'H3',
    className: 'font-heading text-lg leading-snug font-semibold',
    spec: 'text-lg · font-semibold',
  },
  {
    tag: 'h4',
    label: 'H4',
    className: 'font-heading text-base leading-snug font-semibold',
    spec: 'text-base · font-semibold',
  },
  {
    tag: 'h5',
    label: 'H5',
    className: 'font-heading text-sm leading-normal font-semibold',
    spec: 'text-sm · font-semibold',
  },
  {
    tag: 'h6',
    label: 'H6',
    className: 'font-heading text-xs leading-normal font-semibold tracking-wide uppercase',
    spec: 'text-xs · font-semibold · uppercase',
  },
]

const FONT_FAMILIES = [
  {
    label: 'Sans',
    variable: '--font-sans',
    className: 'font-sans',
    sample: 'Clara keeps agent threads clear.',
    sampleClassName: 'text-xl',
    note: 'Default body, controls, and headings',
  },
  {
    label: 'Heading',
    variable: '--font-heading',
    className: 'font-heading',
    sample: 'Clara keeps agent threads clear.',
    sampleClassName: 'text-xl',
    note: 'Points at --font-sans; used by card and dialog titles',
  },
  {
    label: 'Display',
    variable: '--font-display',
    className: 'font-display',
    sample: 'Clara',
    sampleClassName: 'text-[1.375rem]',
    note: 'Fraunces; wordmark and display accents (18px / 22px)',
  },
  {
    label: 'Mono',
    variable: '--font-mono',
    className: 'font-mono',
    sample: 'const ready = true',
    sampleClassName: 'text-lg',
    note: 'Code, paths, metadata, and shortcuts',
  },
] as const

const TYPE_SIZES = [
  { className: 'text-[9px]', px: '9px', note: 'Tiny markers' },
  { className: 'text-[10px]', px: '10px', note: 'Micro labels and badges' },
  { className: 'text-[11px]', px: '11px', note: 'Metadata and paths' },
  { className: 'text-xs', px: '12px', note: 'Captions and secondary controls' },
  { className: 'text-[13px]', px: '13px', note: 'Compact copy' },
  { className: 'text-sm', px: '14px', note: 'Default UI copy and controls' },
  { className: 'text-base', px: '16px', note: 'Reading copy and inputs' },
  { className: 'text-lg', px: '18px', note: 'Section headings' },
  { className: 'text-xl', px: '20px', note: 'Page titles' },
  { className: 'text-2xl', px: '24px', note: 'Large headings' },
] as const

const WEIGHTS = [
  { label: 'font-normal', note: 'Body copy', className: 'font-normal' },
  { label: 'font-medium', note: 'Controls and labels', className: 'font-medium' },
  { label: 'font-semibold', note: 'Titles and emphasis', className: 'font-semibold' },
] as const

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
        <h3 className="text-base font-semibold">{title}</h3>
        {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      </div>
      <Card className="gap-5 p-4">{children}</Card>
    </section>
  )
}

export function TypographyView() {
  return (
    <div id="typography" className="space-y-8">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Typography</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Typefaces, heading hierarchy, body styles, and the UI size scale rendered with the active
          theme.
        </p>
      </div>

      <SpecimenSection
        title="Font families"
        description="The four font tokens available to surfaces."
      >
        <div className="grid gap-3 md:grid-cols-2">
          {FONT_FAMILIES.map((font) => (
            <div key={font.label} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium">{font.label}</span>
                <code className="font-mono text-[10px] text-muted-foreground">{font.variable}</code>
              </div>
              <p className={cn('mt-2 leading-tight', font.className, font.sampleClassName)}>
                {font.sample}
              </p>
              <p className="mt-2 font-mono text-[10px] text-muted-foreground">
                {font.className} · {font.note}
              </p>
            </div>
          ))}
        </div>
      </SpecimenSection>

      <SpecimenSection
        title="Headings"
        description="Semantic H1 through H6 elements at the shared heading scale."
      >
        <div className="space-y-4">
          {HEADINGS.map(({ tag: Tag, label, className, spec }) => (
            <div
              key={label}
              className="grid gap-1 border-b border-border pb-4 last:border-b-0 last:pb-0 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:items-baseline sm:gap-4"
            >
              <div className="flex flex-wrap items-baseline gap-1.5">
                <Badge variant="outline" className="font-mono text-[10px]">
                  {label}
                </Badge>
                <span className="font-mono text-[10px] text-muted-foreground">{spec}</span>
              </div>
              <Tag className={className}>Clara keeps every agent thread clear</Tag>
            </div>
          ))}
        </div>
      </SpecimenSection>

      <SpecimenSection
        title="Paragraphs and text styles"
        description="Reading copy, muted text, links, quotes, lists, and code."
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-3">
            <p className="text-base leading-relaxed">
              Clara keeps every agent thread clear. Start a conversation, follow the plan, and
              review the result without losing sight of the workspace.
            </p>
            <p className="text-sm leading-6 text-muted-foreground">
              Secondary copy uses the same sans face in a smaller size and the muted foreground
              token, so supporting details stay readable without competing with the main action.
            </p>
            <p className="text-xs leading-5 text-muted-foreground">
              Captions and timestamps use text-xs with the muted token.
            </p>
            <p className="text-[11px] leading-4 text-muted-foreground">
              Paths and metadata often use 11px, with font-mono where an exact value matters.
            </p>
            <p className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              Overline label
            </p>
          </div>
          <div className="space-y-3">
            <p className="text-sm leading-6">
              Inline <strong className="font-semibold">strong</strong>,{' '}
              <em className="italic">emphasis</em>,{' '}
              <span className="text-primary underline underline-offset-4">a link</span>, and{' '}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
                inline code
              </code>
              .
            </p>
            <blockquote className="border-l-2 border-border pl-3 text-sm leading-6 text-muted-foreground italic">
              “A quoted note stays quiet and sits beside the conversation.”
            </blockquote>
            <ul className="list-disc space-y-1 pl-5 text-sm leading-6">
              <li>Unordered list item</li>
              <li>Another item with a second line that wraps cleanly</li>
            </ul>
            <ol className="list-decimal space-y-1 pl-5 text-sm leading-6">
              <li>First ordered step</li>
              <li>Second ordered step</li>
            </ol>
            <pre className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
              <code>{'const ready = await waitForThread(threadId)\nconsole.log(ready)'}</code>
            </pre>
          </div>
        </div>
      </SpecimenSection>

      <SpecimenSection title="Sizes" description="UI text sizes used across the three surfaces.">
        <div className="space-y-3">
          {TYPE_SIZES.map((size) => (
            <div
              key={size.className}
              className="grid gap-1 border-b border-border pb-3 last:border-b-0 last:pb-0 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] sm:items-baseline sm:gap-4"
            >
              <div className="flex flex-wrap items-baseline gap-2">
                <code className="font-mono text-[10px]">{size.className}</code>
                <span className="font-mono text-[10px] text-muted-foreground">{size.px}</span>
              </div>
              <div>
                <span className={size.className}>Clara keeps agent threads clear.</span>
                <span className="ml-2 text-[10px] text-muted-foreground sm:ml-3">{size.note}</span>
              </div>
            </div>
          ))}
        </div>
      </SpecimenSection>

      <SpecimenSection title="Weights" description="Font weights used in the interface.">
        <div className="grid gap-3 sm:grid-cols-3">
          {WEIGHTS.map((weight) => (
            <div key={weight.label} className="rounded-lg border border-border p-3">
              <p className={cn('text-lg', weight.className)}>The quick brown fox</p>
              <p className="mt-2 font-mono text-[10px] text-muted-foreground">
                {weight.label} · {weight.note}
              </p>
            </div>
          ))}
        </div>
      </SpecimenSection>
    </div>
  )
}
