/**
 * What every FeastoX email shares: identity and palette. Colours come from the web app (ink and flame). The logo is the transparent mark the site already serves (it has wide empty margins, so the header draws it larger than it looks): mail clients cannot load SVG or localhost, so it has to be a PNG on the live domain.
 */
export const BRAND = {
  name: "FeastoX",
  tagline: "Smarter restaurant management",
  url: "https://feastox.com",
  logoUrl: "https://feastox.com/feastox-transparent-icon-2048.png",
  supportEmail: "support@feastox.com",
} as const;

export const COLOUR = {
  /** Warm paper behind the card. */
  page: "#f6f2eb",
  card: "#ffffff",
  ink: "#241910",
  inkSoft: "#5f4e3f",
  inkFaint: "#6f5e4e",
  /** The one border colour: the card, the rules, the panels. */
  hairline: "#ebe6dd",
  panel: "#faf8f4",
  flame: "#ff5e3a",
  /** Status tones: a quiet tint behind text dark enough to read on it. */
  good: "#2b6b45",
  goodTint: "#e8f2ec",
  bad: "#a8321a",
  badTint: "#fbebe6",
} as const;

export const FONT = {
  serif: "Georgia, 'Times New Roman', Times, serif",
  sans: "'Helvetica Neue', Helvetica, Arial, sans-serif",
  mono: "'SF Mono', Menlo, Consolas, 'Courier New', monospace",
} as const;
