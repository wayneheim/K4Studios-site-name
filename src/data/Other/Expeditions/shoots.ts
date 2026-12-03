import registry from "./registry.json";

export type Expedition = {
  title: string;
  year: number;
  slug: string;
  formerName?: string;
  description: string;
  image?: string;
  imageAlt?: string;
  galleryUrl: string;
  status: "Expedition Gallery";
  location?: string;
  sourceDataset: string;
  graduationHref: string;
  refreshIntegration: "active" | "pending";
};

// Every Expedition uses the same gallery, pagination and commerce stack.
export const expeditions: Expedition[] = registry as Expedition[];
