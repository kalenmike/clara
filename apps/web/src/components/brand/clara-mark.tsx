import { cn } from '@clara/ui/lib/utils'

/**
 * The Clara aperture mark. Draws with `currentColor` by default and follows the
 * active palette in the header, drawer, and empty states. The bundled palette
 * paints it with the brand gradient from the `index.html` sprite; see the
 * `clara-mark` rule in `index.css`. The app icons use the badge variants in
 * `public/`, which bake in the same gradient.
 */
export function ClaraMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={cn('clara-mark shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
    >
      <path d="M 46.141 48.853 A 22 22 0 1 1 46.141 15.147" strokeWidth="8.5" />
      <path d="M 34.287 42.76 A 11 11 0 1 1 34.287 21.24" strokeWidth="3.6" />
    </svg>
  )
}
