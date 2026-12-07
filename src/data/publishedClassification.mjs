import registry from './contentClassificationRegistry.json' with { type: 'json' };
import { createOimLookup } from '../utils/publishedRegistryIndex.mjs';
export const isPublishedOimImage = createOimLookup(registry);
