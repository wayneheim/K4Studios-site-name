// Stories index data for K4 Studios Picture Show Stories
import { storyMeta as sagebrushGritGraceMeta, storyData as sagebrushGritGraceData } from "./Sagebrush-Grit-and-Grace.mjs";
import { storyMeta as westernLivingHistoryMeta, storyData as westernLivingHistoryData } from "./Western-Living-History.mjs";
import { storyMeta as demoShowMeta, storyData as demoShowData } from "./DemoShow.mjs";
import { storyMeta as outlawsBanditsMeta, storyData as outlawsBanditsData } from "./Outlaws-and-Bandits.mjs";
import { storyMeta as costOfJourneyMeta, storyData as costOfJourneyData } from "./The-Cost-of-the-Journey.mjs";
import { storyMeta as loreAndLegacyShowMeta, storyData as loreAndLegacyShowData } from "./Lore-and-Legacy-Show.mjs";
import { storyMeta as loreAndLegacyChapter1Meta, storyData as loreAndLegacyChapter1Data } from "./Lore-and-Legacy-Chapter-1.mjs";
import { storyMeta as loreAndLegacyChapter2Meta, storyData as loreAndLegacyChapter2Data } from "./Lore-and-Legacy-Chapter-2.mjs";
import { storyMeta as loreAndLegacyChapter3Meta, storyData as loreAndLegacyChapter3Data } from "./Lore-and-Legacy-Chapter-3.mjs";
import { storyMeta as narrativeWesternArtV1Meta, storyData as narrativeWesternArtV1Data } from "./Narrative-Western-Art-V1.mjs";

// Helper function to get the first non-ghost slide's thumbnail image
function getFirstSlideThumbnail(storyData) {
  const firstNonGhostSlide = storyData.find(slide => slide.visibility !== "ghost");
  if (firstNonGhostSlide) {
    // Prefer srcS (small), fall back to srcM, then src, then srcL
    return firstNonGhostSlide.srcS || firstNonGhostSlide.srcM || firstNonGhostSlide.src || firstNonGhostSlide.srcL || "/images/K4-Stories logo1b.webp";
  }
  return "/images/K4-Stories logo1b.webp"; // fallback
}

export const stories = [
  {
    slug: "Narrative-Western-Art-V1",
    title: narrativeWesternArtV1Meta.showTitle,
    date: narrativeWesternArtV1Meta.savedAt ? new Date(narrativeWesternArtV1Meta.savedAt).toISOString().split('T')[0] : "2026-12-04",
    excerpt: narrativeWesternArtV1Meta.description,
    cover: getFirstSlideThumbnail(narrativeWesternArtV1Data),
    keywords: narrativeWesternArtV1Meta.keywords,
    alt: narrativeWesternArtV1Meta.alt
  },
  {
    slug: "Lore-and-Legacy-Show",
    title: loreAndLegacyShowMeta.showTitle,
    date: loreAndLegacyShowMeta.savedAt ? new Date(loreAndLegacyShowMeta.savedAt).toISOString().split('T')[0] : "2026-03-17",
    excerpt: loreAndLegacyShowMeta.description,
    cover: getFirstSlideThumbnail(loreAndLegacyShowData),
    keywords: loreAndLegacyShowMeta.keywords,
    alt: loreAndLegacyShowMeta.alt
  },
  {
    slug: "Lore-and-Legacy-Chapter-3",
    title: loreAndLegacyChapter3Meta.showTitle,
    date: loreAndLegacyChapter3Meta.savedAt ? new Date(loreAndLegacyChapter3Meta.savedAt).toISOString().split('T')[0] : "2026-03-17",
    excerpt: loreAndLegacyChapter3Meta.description,
    cover: getFirstSlideThumbnail(loreAndLegacyChapter3Data),
    keywords: loreAndLegacyChapter3Meta.keywords,
    alt: loreAndLegacyChapter3Meta.alt
  },
  {
    slug: "Lore-and-Legacy-Chapter-2",
    title: loreAndLegacyChapter2Meta.showTitle,
    date: loreAndLegacyChapter2Meta.savedAt ? new Date(loreAndLegacyChapter2Meta.savedAt).toISOString().split('T')[0] : "2026-03-13",
    excerpt: loreAndLegacyChapter2Meta.description,
    cover: getFirstSlideThumbnail(loreAndLegacyChapter2Data),
    keywords: loreAndLegacyChapter2Meta.keywords,
    alt: loreAndLegacyChapter2Meta.alt
  },
  {
    slug: "Lore-and-Legacy-Chapter-1",
    title: loreAndLegacyChapter1Meta.showTitle,
    date: loreAndLegacyChapter1Meta.savedAt ? new Date(loreAndLegacyChapter1Meta.savedAt).toISOString().split('T')[0] : "2026-03-13",
    excerpt: loreAndLegacyChapter1Meta.description,
    cover: getFirstSlideThumbnail(loreAndLegacyChapter1Data),
    keywords: loreAndLegacyChapter1Meta.keywords,
    alt: loreAndLegacyChapter1Meta.alt
  },
  {
    slug: "The-Cost-of-the-Journey",
    title: costOfJourneyMeta.showTitle,
    date: costOfJourneyMeta.savedAt ? new Date(costOfJourneyMeta.savedAt).toISOString().split('T')[0] : "2025-12-13",
    excerpt: costOfJourneyMeta.description,
    cover: getFirstSlideThumbnail(costOfJourneyData),
    keywords: costOfJourneyMeta.keywords,
    alt: costOfJourneyMeta.alt
  },
  {
    slug: "Sagebrush-Grit-and-Grace",
    title: sagebrushGritGraceMeta.showTitle,
    date: sagebrushGritGraceMeta.savedAt ? new Date(sagebrushGritGraceMeta.savedAt).toISOString().split('T')[0] : "2025-12-12",
    excerpt: sagebrushGritGraceMeta.description,
    cover: getFirstSlideThumbnail(sagebrushGritGraceData),
    keywords: sagebrushGritGraceMeta.keywords,
    alt: sagebrushGritGraceMeta.alt
  },
  {
    slug: "Outlaws-and-Bandits",
    title: outlawsBanditsMeta.showTitle,
    date: outlawsBanditsMeta.savedAt ? new Date(outlawsBanditsMeta.savedAt).toISOString().split('T')[0] : "2025-11-08",
    excerpt: outlawsBanditsMeta.description,
    cover: getFirstSlideThumbnail(outlawsBanditsData),
    keywords: outlawsBanditsMeta.keywords,
    alt: outlawsBanditsMeta.alt
  },
  {
    slug: "Western-Living-History",
    title: westernLivingHistoryMeta.showTitle,
    date: westernLivingHistoryMeta.savedAt ? new Date(westernLivingHistoryMeta.savedAt).toISOString().split('T')[0] : "2025-11-06",
    excerpt: westernLivingHistoryMeta.description,
    cover: getFirstSlideThumbnail(westernLivingHistoryData),
    keywords: westernLivingHistoryMeta.keywords,
    alt: westernLivingHistoryMeta.alt
  },
  {
    slug: "demo-show",
    title: demoShowMeta.showTitle || "Demo Show",
    date: demoShowMeta.savedAt ? new Date(demoShowMeta.savedAt).toISOString().split('T')[0] : "2025-11-01",
    excerpt: demoShowMeta.description || "Demo story showcasing the Picture Show format.",
    cover: getFirstSlideThumbnail(demoShowData),
    keywords: demoShowMeta.keywords || [],
    alt: demoShowMeta.alt || "Demo show"
  }
];