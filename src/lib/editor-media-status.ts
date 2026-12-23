const localAsset = /^(?:local-image|local):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function editorLocalAssets(value: unknown): string[] {
  const found = new Set<string>();
  const visit = (item: unknown) => {
    if (typeof item === "string" && localAsset.test(item)) found.add(item);
    else if (Array.isArray(item)) item.forEach(visit);
    else if (item && typeof item === "object") Object.values(item).forEach(visit);
  };
  visit(value);
  return [...found].sort();
}

export type EditorAssetIdentity = { asset_key: string; status: "uploading" | "ready"; verified_at: string | null };

export function editorMediaStatus(keys: string[], identities: EditorAssetIdentity[]): "local" | "pending" | null {
  const byKey = new Map(identities.map((identity) => [identity.asset_key, identity]));
  if (keys.some((key) => !byKey.has(key))) return "local";
  if (keys.some((key) => {
    const identity = byKey.get(key);
    return identity?.status !== "ready" || !identity.verified_at;
  })) return "pending";
  return null;
}
