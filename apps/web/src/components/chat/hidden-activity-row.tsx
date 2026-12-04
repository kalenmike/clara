/** The three-dot indicator that keeps live hidden work visible in the feed. */
export function HiddenActivityRow() {
  return (
    <div aria-hidden="true" className="flex items-center gap-1 px-4 py-2 sm:px-6">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="clara-typing-dot size-1.5 rounded-full bg-foreground/60"
          style={{ animationDelay: `${index * 150}ms` }}
        />
      ))}
    </div>
  )
}
