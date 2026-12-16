import { z } from "zod";
import { templates } from "./catalog.ts";
import { templateSlugSchema } from "./template-schema.ts";

export const favoriteKey = "hy:favorite-templates:v1";
export const favoritesSchema = z.array(templateSlugSchema).max(templates.length).refine((slugs) => new Set(slugs).size === slugs.length);
export type FavoriteTemplates = z.infer<typeof favoritesSchema>;
export const emptyFavorites: FavoriteTemplates = [];
export function toggleFavorite(favorites: FavoriteTemplates, slug: FavoriteTemplates[number]): FavoriteTemplates {
  return favorites.includes(slug) ? favorites.filter((item) => item !== slug) : [...favorites, slug];
}
