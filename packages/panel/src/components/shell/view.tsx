import type { ReactNode } from 'react'
import { Heading, Text } from '@clara/ui/components/typography'

/** Shared workbench view header. Mirrors the Clara Lab view-head pattern. */
export function View({
  id,
  kicker,
  title,
  description,
  actions,
  meta,
  children,
}: {
  id: string
  kicker: string
  title: string
  description: string
  actions?: ReactNode
  /** Status chips shown beside the title, wrapping below it on narrow screens. */
  meta?: ReactNode
  children: ReactNode
}) {
  const headingId = `${id}-title`

  return (
    <section className="panel-view" aria-labelledby={headingId}>
      <header className="panel-view-head">
        <div>
          <Text
            as="div"
            variant="micro"
            weight="semibold"
            tone="primary"
            overline
            className="panel-view-kicker"
          >
            {kicker}
          </Text>
          {meta ? (
            <div className="panel-view-title-row">
              <Heading level={1} id={headingId}>
                {title}
              </Heading>
              {meta}
            </div>
          ) : (
            <Heading level={1} id={headingId}>
              {title}
            </Heading>
          )}
          <Text>{description}</Text>
        </div>
        {actions ? <div className="panel-view-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  )
}
