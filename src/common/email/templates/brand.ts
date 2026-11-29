/**
 * What every FeastoX email shares: identity and palette. Colours come from the web app (ink and flame). The logo is the one the
 * site already serves publicly (its Organization logo): mail clients cannot load SVG or localhost, so it has to be a PNG on the live domain.
 */
export const BRAND = {
  name: "FeastoX",
  tagline: "Smarter restaurant management",
  url: "https://feastox.com",
  logoUrl: "https://feastox.com/android-chrome-512x512.png",
  supportEmail: "support@feastox.com",
} as const;

export const COLOUR = {
  page: "#ffffff",
  ink: "#241910",
  inkSoft: "#5f4e3f",
  inkFaint: "#7a6857",
  /** The one border colour: the card and the code panel. */
  hairline: "#ebe6dd",
  panel: "#faf8f4",
  flame: "#ff5e3a",
} as const;

export const FONT = {
  sans: "'Helvetica Neue', Helvetica, Arial, sans-serif",
  mono: "'SF Mono', Menlo, Consolas, 'Courier New', monospace",
} as const;
