import type { ComponentProps, ReactNode } from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import { cn } from '../lib/utils'

const textVariants = cva('font-sans', {
  variants: {
    size: {
      inherit: '',
      nano: 'text-[9px] leading-3',
      micro: 'text-[10px] leading-4',
      tiny: 'text-[11px] leading-4',
      xs: 'text-xs leading-4',
      compact: 'text-[13px] leading-5',
      sm: 'text-sm leading-5',
      base: 'text-base leading-6',
      lg: 'text-lg leading-7',
      xl: 'text-xl leading-7',
      '2xl': 'text-2xl leading-8',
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
    size: 'sm',
    tone: 'default',
    weight: 'normal',
    font: 'sans',
    italic: false,
    overline: false,
  },
})

type TextProps = Omit<ComponentProps<'p'>, 'color'> &
  VariantProps<typeof textVariants> & {
    as?: 'p' | 'span' | 'div'
  }

function Text({
  as: Comp = 'p',
  className,
  size,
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
      data-size={size ?? 'sm'}
      data-tone={tone ?? 'default'}
      className={cn(textVariants({ size, tone, weight, font, italic, overline }), className)}
      {...props}
    />
  )
}

const headingVariants = cva('font-heading text-foreground', {
  variants: {
    level: {
      1: 'text-2xl leading-tight font-semibold tracking-tight',
      2: 'text-xl leading-snug font-semibold tracking-tight',
      3: 'text-lg leading-snug font-semibold',
      4: 'text-base leading-snug font-semibold',
      5: 'text-sm leading-normal font-semibold',
      6: 'text-xs leading-normal font-semibold tracking-wide uppercase',
    },
  },
  defaultVariants: {
    level: 2,
  },
})

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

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
  className,
  ...props
}: ComponentProps<'h2'> & { level?: HeadingLevel }) {
  const Tag = HEADING_TAG[level]

  return (
    <Tag
      data-slot="typography-heading"
      data-level={level}
      className={cn(headingVariants({ level }), className)}
      {...props}
    />
  )
}

const textLinkVariants = cva(
  'rounded-sm text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50',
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
      className={cn('rounded-sm bg-muted px-0.5 text-foreground', className)}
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
      className={cn('rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]', className)}
      {...props}
    />
  )
}

function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      data-slot="typography-kbd"
      className={cn(
        'rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground',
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
        'border-l-2 border-border pl-3 text-sm leading-6 text-muted-foreground italic',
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
    : cn('my-2 space-y-1 pl-5 text-sm leading-5', ordered ? 'list-decimal' : 'list-disc')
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

function DescriptionList({ className, ...props }: ComponentProps<'dl'>) {
  return (
    <dl
      data-slot="typography-description-list"
      className={cn('text-sm leading-5', className)}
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
      className={cn('overflow-hidden rounded-lg border border-border bg-muted/40', className)}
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
              size="micro"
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
          'overflow-x-auto whitespace-pre p-3 font-mono text-xs leading-relaxed',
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
