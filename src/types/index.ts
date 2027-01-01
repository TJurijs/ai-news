/** Where an image candidate came from, used for grouping in the picker. */
export type ImageOrigin = "article" | "search" | "library";

export interface ImageCandidate {
  url: string;
  width?: number;
  height?: number;
  alt?: string;
  origin: ImageOrigin;
  /** Set when the candidate is backed by a saved library entry. */
  libraryId?: string;
  /** True when the image was found inside the article body rather than page chrome. */
  inArticle?: boolean;
}

export interface Article {
  id: string;
  headline: string;
  summary: string;
  imageSuggestion: string;
  imageUrl?: string;
  sourceUrl?: string;
  sourceUrls?: string[];
  availableImages?: ImageCandidate[];
  imageQueries?: string[];
  createdAt?: string;
}

export interface LibraryEntry {
  id: string;
  /** Filename relative to data/library/files. */
  file: string;
  keywords: string[];
  alt?: string;
  sourceUrl?: string;
  width?: number;
  height?: number;
  mime: string;
  addedAt: string;
  useCount: number;
  /**
   * Set for crops and edits parked on disk purely to keep base64 out of
   * localStorage. Hidden from the Library tab and from keyword matching.
   */
  internal?: boolean;
}

export interface Edition {
  revision: number;
  articles: Article[];
}

export type Provider = "codex" | "gemini";
export interface ProviderStatus {
  provider: Provider;
  model: string;
  codex: boolean;
  gemini: boolean;
}

export interface NewsletterConfig {
  to: string[];
  cc: string[];
  provider: Provider;
  model: string;
  /** Send Cmd+V to Outlook automatically after opening the draft. */
  autoPaste: boolean;
  /** Pixel width used for the email tables and image downscaling. */
  emailWidth: number;
}

/** Result of turning a URL into summarisable content. */
export interface ExtractedArticle {
  title: string;
  text: string;
  /** Post-redirect, tracking-free link to use in the newsletter. */
  canonicalUrl: string;
  byline?: string;
  siteName?: string;
  images: ImageCandidate[];
  /** How well the body matched the headline, 0..1. */
  titleOverlap: number;
  /** Which extraction strategy won. */
  strategy: string;
}
