import type { ComponentProps, ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import { cn } from '../lib/utils'

const textVariants = cva('font-sans', {
  variants: {
    variant: {
      inherit: '',
      micro: 'text-micro',
      caption: 'text-caption',
      body: 'text-body',
      reading: 'text-reading',
      heading: 'text-heading',
      title: 'text-title',
      display: 'text-display',
    },
    tone: {
      default: '',
      muted: 'text-muted-foreground',
      destructive: 'text-destructive',
      primary: 'text-primary',
      inherit: 'text-inherit',
    },
    weight: {
      normal: 'font-normal',
      medium: 'font-medium',
      semibold: 'font-semibold',
    },
    font: {
      sans: '',
      heading: 'font-heading',
      display: 'font-display',
      mono: 'font-mono',
    },
    italic: {
      true: 'italic',
      false: '',
    },
    overline: {
      true: 'uppercase tracking-[0.08em]',
      false: '',
    },
  },
  defaultVariants: {
    variant: 'body',
    tone: 'default',
    weight: 'normal',
    font: 'sans',
    italic: false,
    overline: false,
  },
})

export type TypographyVariant = NonNullable<VariantProps<typeof textVariants>['variant']>

type TextProps = Omit<ComponentProps<'p'>, 'color'> &
  VariantProps<typeof textVariants> & {
    as?: 'p' | 'span' | 'div'
  }

function Text({
  as: Comp = 'p',
  className,
  variant,
  tone,
  weight,
  font,
  italic,
  overline,
  ...props
}: TextProps) {
  return (
    <Comp
      data-slot="typography-text"
      data-variant={variant ?? 'body'}
      data-tone={tone ?? 'default'}
      className={cn(textVariants({ variant, tone, weight, font, italic, overline }), className)}
      {...props}
    />
  )
}

const headingVariants = cva('font-heading text-foreground font-semibold', {
  variants: {
    level: {
      1: 'tracking-tight',
      2: 'tracking-tight',
      3: '',
      4: '',
      5: '',
      6: 'tracking-wide uppercase',
    },
  },
  defaultVariants: {
    level: 2,
  },
})

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

const HEADING_VARIANT = {
  1: 'display',
  2: 'title',
  3: 'heading',
  4: 'reading',
  5: 'body',
  6: 'caption',
} as const satisfies Record<HeadingLevel, TypographyVariant>

const HEADING_TAG = {
  1: 'h1',
  2: 'h2',
  3: 'h3',
  4: 'h4',
  5: 'h5',
  6: 'h6',
} as const

function Heading({
  level = 2,
  variant,
  className,
  ...props
}: ComponentProps<'h2'> & { level?: HeadingLevel; variant?: TypographyVariant }) {
  const Tag = HEADING_TAG[level]
  const resolvedVariant = variant ?? HEADING_VARIANT[level]

  return (
    <Tag
      data-slot="typography-heading"
      data-level={level}
      data-variant={resolvedVariant}
      className={cn(
        textVariants({ variant: resolvedVariant, font: 'heading', weight: 'semibold' }),
        headingVariants({ level }),
        className
      )}
      {...props}
    />
  )
}

const textLinkVariants = cva(
  'rounded-trace text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50',
  {
    variants: {
      variant: {
        inline: 'underline',
        quiet: 'no-underline hover:underline',
      },
    },
    defaultVariants: {
      variant: 'inline',
    },
  }
)

function TextLink({
  className,
  variant,
  asChild = false,
  ...props
}: ComponentProps<'a'> & VariantProps<typeof textLinkVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'a'

  return (
    <Comp
      data-slot="typography-link"
      className={cn(textLinkVariants({ variant, className }))}
      {...props}
    />
  )
}

function Strong({ className, ...props }: ComponentProps<'strong'>) {
  return (
    <strong data-slot="typography-strong" className={cn('font-semibold', className)} {...props} />
  )
}

function Em({ className, ...props }: ComponentProps<'em'>) {
  return <em data-slot="typography-em" className={cn('italic', className)} {...props} />
}

function Mark({ className, ...props }: ComponentProps<'mark'>) {
  return (
    <mark
      data-slot="typography-mark"
      className={cn('rounded-trace bg-muted px-0.5 text-foreground', className)}
      {...props}
    />
  )
}

function Del({ className, ...props }: ComponentProps<'del'>) {
  return <del data-slot="typography-del" className={cn('line-through', className)} {...props} />
}

function InlineCode({ className, ...props }: ComponentProps<'code'>) {
  return (
    <code
      data-slot="typography-inline-code"
      className={cn('rounded-trace bg-muted px-1 py-0.5 font-mono text-[0.85em]', className)}
      {...props}
    />
  )
}

function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="typography-kbd"
      className={cn(
        'rounded-trace border border-border bg-muted px-1.5 py-0.5 font-mono text-micro text-muted-foreground',
        className
      )}
      {...props}
    />
  )
}

function Blockquote({ className, ...props }: ComponentProps<'blockquote'>) {
  return (
    <blockquote
      data-slot="typography-blockquote"
      className={cn(
        'border-l-2 border-border pl-3 text-body leading-6 text-muted-foreground italic',
        className
      )}
      {...props}
    />
  )
}

function List({
  ordered = false,
  plain = false,
  className,
  ...props
}: ComponentProps<'ul'> & { ordered?: boolean; plain?: boolean }) {
  const layout = plain
    ? 'list-none'
    : cn('my-2 space-y-1 pl-5 text-body', ordered ? 'list-decimal' : 'list-disc')
  const shared = {
    'data-slot': 'typography-list',
    'data-ordered': ordered,
    className: cn(layout, className),
  } as const

  if (ordered) {
    return <ol {...shared} {...(props as ComponentProps<'ol'>)} />
  }
  return <ul {...shared} {...props} />
}

function ListItem({ className, ...props }: ComponentProps<'li'>) {
  return <li data-slot="typography-list-item" className={cn(className)} {...props} />
}

function DescriptionList({
  className,
  variant = 'body',
  ...props
}: ComponentProps<'dl'> & { variant?: TypographyVariant }) {
  return (
    <dl
      data-slot="typography-description-list"
      data-variant={variant}
      className={cn(textVariants({ variant }), className)}
      {...props}
    />
  )
}

function DescriptionTerm({ className, ...props }: ComponentProps<'dt'>) {
  return <dt data-slot="typography-description-term" className={cn(className)} {...props} />
}

function DescriptionDetails({ className, ...props }: ComponentProps<'dd'>) {
  return <dd data-slot="typography-description-details" className={cn(className)} {...props} />
}

function CodeBlock({
  label,
  actions,
  className,
  preClassName,
  codeClassName,
  children,
  ...props
}: ComponentProps<'div'> & {
  label?: ReactNode
  actions?: ReactNode
  preClassName?: string
  codeClassName?: string
}) {
  return (
    <div
      data-slot="code-block"
      className={cn('overflow-hidden rounded-popover border border-border bg-muted/40', className)}
      {...props}
    >
      {label || actions ? (
        <div
          data-slot="code-block-header"
          className="flex items-center justify-between border-b border-border bg-muted/60 px-3 py-1.5"
        >
          {label ? (
            <Text
              as="span"
              variant="micro"
              font="mono"
              tone="muted"
              className="uppercase tracking-wider"
            >
              {label}
            </Text>
          ) : null}
          {actions}
        </div>
      ) : null}
      <pre
        data-slot="code-block-pre"
        className={cn(
          'overflow-x-auto whitespace-pre p-3 font-mono text-caption leading-relaxed',
          preClassName
        )}
      >
        <code data-slot="code-block-code" className={cn('font-mono', codeClassName)}>
          {children}
        </code>
      </pre>
    </div>
  )
}

export {
  Blockquote,
  CodeBlock,
  Del,
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  Em,
  Heading,
  InlineCode,
  Kbd,
  List,
  ListItem,
  Mark,
  Strong,
  Text,
  TextLink,
  headingVariants,
  textLinkVariants,
  textVariants,
}
