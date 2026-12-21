type GuestPublication = {
  id: string;
  legacy: boolean;
  entitlement: { plan: "basic" | "premium" | "luxury" } | null;
};

export function publicationAllowsGuestManagement(publication: GuestPublication) {
  return publication.legacy || publication.entitlement?.plan === "premium" || publication.entitlement?.plan === "luxury";
}

export function selectGuestPublication<T extends GuestPublication>(publications: T[], requestedId?: string) {
  const selected = requestedId === undefined
    ? publications.find((item) => item.legacy)
    : publications.find((item) => item.id === requestedId);
  if (requestedId !== undefined && !selected) return { status: "not_found" as const };
  if (selected && !publicationAllowsGuestManagement(selected)) return { status: "not_allowed" as const };
  return { status: "ok" as const, publication: selected ?? null };
}
