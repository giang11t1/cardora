type NameContent = {
  reunion?: { className?: unknown; schoolName?: unknown } | null;
  draft?: { groomName?: unknown; brideName?: unknown } | null;
  wedding?: { couple?: { groom?: { name?: unknown } | null; bride?: { name?: unknown } | null } | null } | null;
} | null | undefined;

/** The saved draft is projected over the base wedding by applyDraft in the editor. */
export function invitationDisplayName(content: NameContent, fallback: string): string {
  if (content?.reunion) return [content.reunion.className, content.reunion.schoolName].filter((value): value is string => typeof value === "string" && !!value.trim()).join(" — ") || fallback;
  const name = (draft: unknown, base: unknown) => {
    const value = typeof draft === "string" ? draft : base;
    return typeof value === "string" ? value.trim() : "";
  };
  const groom = name(content?.draft?.groomName, content?.wedding?.couple?.groom?.name);
  const bride = name(content?.draft?.brideName, content?.wedding?.couple?.bride?.name);
  return [groom, bride].filter(Boolean).join(" & ") || fallback;
}
