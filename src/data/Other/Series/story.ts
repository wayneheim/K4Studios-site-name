import { getSeriesPricingEntries } from '../../pricing/printSeries.js';
import { getLimitedFirstEditionLadder } from '../../doorway/limitedFirstCopy.js';
import { getEditionSummary } from '../../editionPolicy.js';

const seriesPrices = (key: string) => `Sizes & prices: ${getSeriesPricingEntries(key).map(entry => `${entry.displaySize.replace(/\s*x\s*/i, ' × ')} · ${entry.displayPrice}`).join('; ')}.`;

export const seriesStory = [
  {
    title: null,
    subhead: null,
    paragraphs: [
      "Every image at K4 Studios begins as a finished work — but not every image carries the same weight, scale, or intent.",
      `The work is ${getLimitedFirstEditionLadder()}. Each edition reflects a different relationship between the work, the wall, and the person who chooses to live with it — from intimate studies held in the hand to statement works that define a space.`,
      "These structures are not marketing devices. They are rules of authorship, scarcity, and stewardship — designed to protect the integrity of the work while allowing collectors to engage at the level that feels right.",
      "You'll notice subtle symbols accompanying images across the site. These marks indicate which collector formats an image belongs to — from intimate studies to formally issued archive works."
    ]
  },
  {
    title: "How Images Evolve in the Archive",
    subhead: null,
    paragraphs: [
      "Images at K4 Studios are not static offerings. Each work begins fully formed, but only a small number are elevated into higher collector formats as their narrative strength, presence, and long-term relevance become clear.",
      "Some images remain intimate. Others prove they can carry scale, slow a room, or hold attention over time. Those images are curated upward — not to create hierarchy, but to place the work where it functions best.",
      "An image may exist across multiple collector formats, each governed by its own material, scale, and edition rules. Once an edition is issued, it is never altered. Evolution is refinement, not revision."
    ]
  },
  {
    title: "The Edition Structure",
    subhead: "✽ The Sketch Series — The Visual Lobby",
    paragraphs: [
      seriesPrices('sketch'),
      "The Sketch Series is filled with larger-than-life characters, quiet studies, and fragments of story. Purposefully presented at an intimate scale, each piece is a finished work — carrying its own weight and narrative presence.",
      "Like travelers passing through, some arrive with more grit than grace, others with memories heavier than their baggage. Each Sketch holds a suspended moment — a brief encounter carried forward by the viewer.",
      "Held in the hand, these images invite close looking and personal reflection — experienced quietly, directly, and without distance."
    ],
    list: [
      "Open edition",
      "5×7 format only",
      "Unsigned and unnumbered",
      "May be retired at any time"
    ]
  },
  {
    title: null,
    subhead: "✯ The Foundation Series — Where the Wall Begins",
    paragraphs: [
      seriesPrices('foundation'),
      "Foundation works move from the intimacy of the hand to the presence of the wall — still approachable, still open, but carrying greater balance and composure. Characters linger longer here. Stories unfold more slowly.",
      "Printed on archival paper in collector-friendly sizes, this series introduces scale and refinement without losing the quiet emotional weight that defines the work.",
      "Foundation images remain available until an image advances further — marking a period where the work is lived with, returned to, and allowed to grow into its next chapter."
    ],
    list: [
      "Open edition",
      "Larger formats than Sketches",
      "Unsigned and unnumbered",
      "Size-limited formats"
    ]
  },
  {
    title: null,
    subhead: "⌘ The Chronicle Series — Where the Story Settles",
    paragraphs: [
      seriesPrices('chronicle'),
      `Editions defined by size. When all listed sizes are offered: ${getEditionSummary('chronicle').disclosure} Totals include only the sizes offered for an artwork, with one artist’s proof per offered size.`,
      "The Chronicle Series marks the point where an image crosses from open exploration into recorded history. These works are released as signed, limited editions — formally issued, tracked, and preserved as part of the long-term archive.",
      "Presented at a scale meant to be lived with — not glanced past — Chronicle works establish presence. They slow a room and invite pause, becoming part of the story told by the person who chooses them.",
      "Once issued, Chronicle editions remain in circulation — carrying their history forward, edition by edition, collector by collector."
    ],
    list: [
      "Signed and numbered",
      ...getEditionSummary('chronicle').entries.map(entry => `${entry.size}: edition of ${entry.limit} + 1 AP`),
      "Larger formats than Foundation",
      "Upgraded fine art paper"
    ]
  },
  {
    title: null,
    subhead: "❖ Legend Series — A Statement of Voice and Legacy",
    paragraphs: [
      seriesPrices('legend'),
      `Editions defined by size. When both sizes are offered: ${getEditionSummary('legend').disclosure} A single-size artwork keeps that size’s stated limit, plus one artist’s proof.`,
      "Legend Series works exist for images that demand scale, restraint, and finality. These images no longer compete for attention — they command it.",
      "Choosing a Legend is not about what the image depicts, but what it communicates. These works reveal voice, confidence, and intention — reflecting as much about the collector as the story within the frame.",
      "Issued sparingly and with purpose, Legend Series works are allowed to settle into the long arc of a life — where meaning deepens with time, not explanation."
    ],
    list: [
      "Signed and numbered",
      ...getEditionSummary('legend').entries.map(entry => `${entry.size}: edition of ${entry.limit} + 1 AP`),
      "Monumental sizes only",
      "Signature museum-grade paper"
    ]
  },
  {
    title: "◈ Engrained Series — Where Story Meets Object",
    subhead: null,
    paragraphs: [
      "Engrained works fuse image and material into a single object. Printed directly into hand-selected Baltic Birch using a custom 5-layer UV process, the grain of the wood becomes inseparable from the story itself.",
      "Unlike conventional wood prints that flatten or overpower with solid ink, the Engrained process selectively controls where white underlayer is applied — allowing the natural grain to show through and participate in the final composition. Each knot, swirl, and texture adds meaning and warmth, creating a visual and tactile dialogue between image and material.",
      "Because every panel carries its own unique grain pattern, no two Engrained pieces are ever truly identical — even within the same edition. The wood doesn't just hold the image; it becomes part of it.",
      "Some legacy Engrained works were originally designated as editions of 50. Those editions have now been permanently closed early and capped at five numbered works per image. Existing /50 markings remain part of each work's documented history and do not indicate that additional numbered works will be produced. One Artist Proof may exist outside the numbered edition."
    ],
    list: [
      "Signed and numbered",
      "Limited edition of 5 per image (+1 Artist Proof)",
      "Material-defined formats",
      "May exist alongside Chronicle or Legend Series paper editions"
    ]
  },
  {
    title: "Story Panels — The Narrative Ensemble",
    subhead: null,
    paragraphs: [
      "Story Panels are authored narrative works — five images composed into a single horizontal piece. Individual frames become characters within a larger emotional or archetypal story.",
      "Produced as monumental Engrained works, Story Panels offer collectors a rare opportunity to own a complete psychological ensemble — bound in wood, scale, and intent."
    ],
    list: [
      "4–6 images (five as standard)",
      "Approx. 50 × 18 inches",
      "Engrained format",
      "Signed and numbered",
      "Limited edition",
      "Integrated title and thematic tag"
    ]
  },
  {
    title: "Materials & Custom Considerations",
    subhead: null,
    paragraphs: [
      "Materials are not selected à la carte. Each series is paired with papers, substrates, and production methods chosen to support its scale, intent, and longevity.",
      "Chronicle and Legend works are produced on museum-grade fine art papers. Engrained works are fused directly into Baltic Birch, creating a finished object rather than a mounted print.",
      "In rare cases, alternate materials are available for institutional or large-scale placements. Contact us for details."
    ]
  }
];
