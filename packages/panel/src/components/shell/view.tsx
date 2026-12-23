import type { ReactNode } from 'react'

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
          <div className="panel-view-kicker">{kicker}</div>
          {meta ? (
            <div className="panel-view-title-row">
              <h1 id={headingId}>{title}</h1>
              {meta}
            </div>
          ) : (
            <h1 id={headingId}>{title}</h1>
          )}
          <p>{description}</p>
        </div>
        {actions ? <div className="panel-view-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  )
}
