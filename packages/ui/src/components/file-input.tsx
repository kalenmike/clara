'use client'

import * as React from 'react'
import { cn } from '../lib/utils'

function FileInput({ className, type = 'file', ...props }: React.ComponentProps<'input'>) {
  return <input type={type} data-slot="file-input" className={cn(className)} {...props} />
}

export { FileInput }
