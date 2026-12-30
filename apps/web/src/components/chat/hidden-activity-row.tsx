import { Text } from '@clara/ui/components/typography'
import { formatUsageSummary, type UsageSummary } from '@/features/chat/usage-summary'

/**
 * The three-dot indicator that keeps live hidden work visible in the feed. The
 * line below it matches a reply's footer, which takes over these figures once
 * the reply appears. The reasoning character count is left out.
 */
export function HiddenActivityRow({ usageSummary }: { usageSummary: UsageSummary }) {
  const hasUsage =
    usageSummary.hasTokens ||
    (usageSummary.cost !== undefined && (usageSummary.cost > 0 || usageSummary.costEstimated)) ||
    usageSummary.tools > 0

  return (
    // Matches a message row's padding plus its reserved border, so text lines up.
    <div className="px-[1.4375rem] py-4 sm:px-[1.9375rem]">
      <div aria-hidden="true" className="flex items-center gap-1">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="clara-typing-dot size-1.5 rounded-full bg-foreground/60"
            style={{ animationDelay: `${index * 150}ms` }}
          />
        ))}
      </div>
      {hasUsage ? (
        <Text
          as="p"
          variant="caption"
          tone="muted"
          className="mt-2 leading-5 break-words text-muted-foreground/80"
        >
          {formatUsageSummary({ ...usageSummary, chars: 0 })}
        </Text>
      ) : null}
    </div>
  )
}
