import * as React from 'react'
import { cn } from '../lib/utils'
import { Label as LabelPrimitive } from 'radix-ui'
import { textVariants, type TypographyVariant } from './typography'

function Label({
  className,
  variant = 'body',
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root> & { variant?: TypographyVariant }) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      data-variant={variant}
      className={cn(
        'flex items-center gap-2 leading-none select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        textVariants({ variant, weight: 'medium' }),
        className
      )}
      {...props}
    />
  )
}

export { Label }
