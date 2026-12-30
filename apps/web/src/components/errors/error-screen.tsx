import { useState } from 'react'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardFooter, CardHeader } from '@clara/ui/components/card'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { CodeBlock, Heading, Text, TextLink } from '@clara/ui/components/typography'
import {
  CheckIcon,
  CopyIcon,
  HouseIcon,
  ArrowClockwiseIcon,
  WarningIcon,
} from '@phosphor-icons/react'

type ErrorScreenProps = {
  detail?: string
  stack?: string
  route?: string
}

/**
 * The last line of defense when the app crashes. It deliberately uses no
 * providers or app state so it can still render when those are the problem.
 */
export function ErrorScreen({ detail, stack, route }: ErrorScreenProps) {
  const dev = import.meta.env.DEV
  const [copied, setCopied] = useState(false)

  const copyDetails = async () => {
    const text = [
      detail,
      route ? `Route: ${route}` : undefined,
      stack ? `Stack:\n${stack}` : undefined,
    ]
      .filter((part): part is string => Boolean(part))
      .join('\n\n')

    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard access can be denied; the button simply stays unchanged.
    }
  }

  return (
    <div className="flex h-full items-center justify-center overflow-auto bg-background px-4 py-10 text-foreground">
      <Card role="alert" className="w-full max-w-xl">
        <CardHeader>
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-popover bg-destructive/10 text-destructive">
              <WarningIcon className="size-5" />
            </div>
            <div className="min-w-0">
              <Text as="p" variant="caption" tone="muted">
                Clara
              </Text>
              <Heading
                level={1}
                variant="heading"
                className="leading-snug font-medium tracking-normal"
              >
                {dev ? 'Something broke' : 'Something went wrong'}
              </Heading>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Text as="p" tone="muted">
            {dev
              ? 'Clara hit an unexpected error. The details below are only shown in development.'
              : 'Clara hit an unexpected problem. Reload to try again.'}
          </Text>
          {dev && detail && (
            <CodeBlock
              className="max-h-48 overflow-auto rounded-popover border-0 bg-muted"
              preClassName="px-3 py-2 font-mono break-words whitespace-pre-wrap text-foreground"
            >
              {detail}
            </CodeBlock>
          )}
          {dev && (stack || route) && (
            <Disclosure className="rounded-popover border bg-muted/40">
              <DisclosureSummary className="cursor-pointer px-3 py-2 text-muted-foreground transition-colors select-none hover:text-foreground">
                <Text as="span" variant="caption" weight="medium" tone="inherit">
                  Technical details
                </Text>
              </DisclosureSummary>
              <div className="space-y-2 border-t px-3 py-2">
                {route && (
                  <Text as="p" variant="caption" font="mono" tone="muted" className="break-all">
                    {route}
                  </Text>
                )}
                {stack && (
                  <CodeBlock
                    className="max-h-64 overflow-auto rounded-none border-0 bg-transparent"
                    preClassName="p-0 font-mono leading-normal break-all whitespace-pre-wrap text-muted-foreground"
                  >
                    {stack}
                  </CodeBlock>
                )}
              </div>
            </Disclosure>
          )}
        </CardContent>
        <CardFooter className="flex-wrap justify-end gap-2">
          {dev && (
            <>
              <Button variant="ghost" asChild>
                <TextLink
                  href="/"
                  variant="quiet"
                  className="text-current no-underline hover:no-underline"
                >
                  <HouseIcon />
                  Back to home
                </TextLink>
              </Button>
              <Button variant="outline" onClick={copyDetails}>
                {copied ? <CheckIcon /> : <CopyIcon />}
                {copied ? 'Copied' : 'Copy details'}
              </Button>
            </>
          )}
          <Button onClick={() => window.location.reload()}>
            <ArrowClockwiseIcon />
            Reload
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
