// Slides of a lesson page, read from the bars that lib/sync.mjs puts
// at the top of each slide. Used by SlideTimeline.astro and SlideRail.astro.
export interface Slide {
  n: string;
  title: string;
  /** 1 = `#` heading in the deck, 2 = `##`, 3 = deeper */
  level: number;
}

const unescape = (t: string) =>
  t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

export function readSlides(body: string | undefined): Slide[] {
  return [...(body ?? '').matchAll(/<div class="slide-bar" id="slide-(\d+)" data-title="([^"]*)" data-level="(\d)"/g)].map(
    ([, n, title, level]) => ({ n, title: unescape(title), level: Number(level) }),
  );
}
