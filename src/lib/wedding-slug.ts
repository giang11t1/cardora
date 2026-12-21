const reservedSlugs = new Set(["admin", "api", "auth", "editor", "login", "logout", "register", "settings", "support", "templates", "www"]);

export function weddingSlugFromNames(bride: string, groom: string): string {
  return `${bride}-${groom}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "");
}

export function isValidWeddingSlug(slug: string): boolean {
  return slug.length >= 3 && slug.length <= 60 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !reservedSlugs.has(slug);
}

export async function suggestWeddingSlug(
  slug: string,
  isAvailable: (candidate: string) => Promise<boolean>,
): Promise<string | null> {
  if (!isValidWeddingSlug(slug)) return null;
  for (let suffix = 2; suffix <= 21; suffix++) {
    const ending = `-${suffix}`;
    const candidate = `${slug.slice(0, 60 - ending.length).replace(/-+$/g, "")}${ending}`;
    if (await isAvailable(candidate)) return candidate;
  }
  return null;
}
