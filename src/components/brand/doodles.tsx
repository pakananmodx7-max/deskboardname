import { cn } from '@/lib/utils'

/*
 * Hand-drawn style doodles (decoration only, like the GeoLab note sheets):
 * round line caps, slightly wobbly outlines, pastel fills from the theme
 * tokens (--tone-*), ink from --foreground. Every doodle is aria-hidden and
 * carries no text, so it never stands in for content.
 */

const INK = 'color-mix(in oklab, var(--foreground) 72%, transparent)'
const fill = (tone: string, pct = 38) => `color-mix(in oklab, var(--tone-${tone}) ${pct}%, var(--card))`

/** A teacher's desk corner: a stack of books, an apple, a pencil cup and a
 * little plant, with sparkles. Used in the greeting banner on phones. */
export function DeskDoodle({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 160 120" fill="none" className={cn('shrink-0', className)}>
      <g stroke={INK} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        {/* desk line */}
        <path d="M6 108c30-1.5 60 1 88-.5s44 1 60 .2" />
        {/* books */}
        <path d="M20 106l1-15c18 .8 36 .3 54 1l-.6 14.5c-18-.4-36 0-54-.5z" fill={fill('lavender')} />
        <path d="M26 91l1.5-13c15 .5 30 .2 44 .8l-.5 12.8" fill={fill('peach')} />
        <path d="M30 78l1-12c12 .4 24 .1 36 .6l-.4 11.6" fill={fill('mint')} />
        <path d="M28 99c14 .2 30 .4 44 .3M33 85c10 .1 22 .3 34 .1M36 72c8 .1 18 .2 26 .1" strokeWidth="1.6" />
        {/* apple on the books */}
        <path d="M49 65c-7-1-11 4-10 9.5s5 9 10 7.5c5 1.5 9.5-2 10-7.5s-3-10.5-10-9.5z" fill={fill('pink', 55)} />
        <path d="M49 65c0-3 1-5.5 3-7" />
        <path d="M52 60c3-2.5 7-2 8.5.5-3.5 1.6-6.5 1.4-8.5-.5z" fill={fill('mint', 60)} />
        {/* pencil cup */}
        <path d="M96 106l-3-24c8 1 16 .8 24 0l-3 24c-6 .6-12 .6-18 0z" fill={fill('sky')} />
        <path d="M99 82l-4-20 4.5-1 4 20.5M106 82l1-23 4.5.2-1 22.8M112 82l5-17 4 1.3-5 16" fill={fill('butter', 60)} />
        <path d="M95.5 62l2-6 2.5 5.2M107 59l2.6-5.5 2 5.6M117 65l3.6-4.6.4 5.8" fill={INK} strokeWidth="1.4" />
        {/* plant */}
        <path d="M128 106l-2.5-14c6 .6 12 .5 18 0l-2.5 14c-4.5.5-8.5.5-13 0z" fill={fill('peach', 45)} />
        <path d="M135 92c0-8-1-14 0-20M135 82c-6-1-10-5-11-11 6 0 10 4 11 11zM135 76c5-1 9-5 9.5-11-5.5.3-9 4.6-9.5 11z" fill={fill('mint', 55)} />
      </g>
      {/* sparkles */}
      <g stroke={`var(--tone-butter)`} strokeWidth="2" strokeLinecap="round">
        <path d="M84 28v10M79 33h10" />
        <path d="M146 30v7M142.5 33.5h7" stroke="var(--tone-pink)" />
        <path d="M20 40v6M17 43h6" stroke="var(--tone-sky)" />
      </g>
      <circle cx="112" cy="18" r="2.4" fill="var(--tone-lavender)" opacity="0.7" />
      <circle cx="60" cy="22" r="1.8" fill="var(--tone-mint)" opacity="0.7" />
    </svg>
  )
}

/** A small hand-drawn squiggle under a heading. */
export function SquiggleUnderline({ className, tone = 'butter' }: { className?: string; tone?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 10" fill="none" preserveAspectRatio="none" className={cn('block h-2 w-24', className)}>
      <path d="M2 6c10-5 18 4 28 0s18-5 28 0 18 4 28 0 18-5 32-1" stroke={`var(--tone-${tone})`} strokeWidth="3" strokeLinecap="round" opacity="0.75" />
    </svg>
  )
}

/** The app mark: a rounded blob with a doodled graduation cap. */
export function ClassNBlobMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" fill="none" className={cn('shrink-0', className)}>
      <path d="M20 2.5c9 0 16.5 5.5 17.3 15.2.9 10-6.6 19.8-17.6 19.8C9.2 37.5 2 30 2.8 19.6 3.5 9.4 11 2.5 20 2.5z" fill="var(--primary)" />
      <path d="M33 9.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" fill="var(--tone-peach)" opacity="0.9" />
      <g stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8.5 18.5L20 13l11.5 5.5L20 24z" fill="color-mix(in oklab, #ffffff 25%, transparent)" />
        <path d="M13.5 21v5.5c4 3 9 3 13 0V21M31.5 18.5v6.5" />
      </g>
    </svg>
  )
}
