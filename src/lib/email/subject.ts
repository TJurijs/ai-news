export const NEWSLETTER_SUBJECT_TAGLINE = "Things you probably missed.";

export function formatNewsletterSubject(hooks: unknown, storyCount: number, weeks: number): string {
  if (!Array.isArray(hooks) || hooks.length !== Math.min(3, storyCount) || !hooks.length) {
    throw new Error("The subject needs one hook per selected story, up to three.");
  }
  const stories = new Set<number>();
  const phrases = new Set<string>();
  const sentences = hooks.map((hook) => {
    const story = hook?.story;
    const text = typeof hook?.text === "string"
      ? hook.text.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").trim()
      : "";
    if (
      !Number.isInteger(story) || story < 1 || story > storyCount || stories.has(story) ||
      !text || text.length > 65 || phrases.has(text.toLowerCase())
    ) {
      throw new Error("The subject hooks must be short and refer to different stories.");
    }
    stories.add(story);
    phrases.add(text.toLowerCase());
    return `${text}.`;
  });
  return `${weeks} ${weeks === 1 ? "Week" : "Weeks"} in AI: ${NEWSLETTER_SUBJECT_TAGLINE} ${sentences.join(" ")}`;
}
