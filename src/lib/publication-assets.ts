const assetKey = /^(?:local-image:[0-9a-f-]{36}|local:[0-9a-f-]{36})$/;
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const assetPath = new RegExp(`^${uuid}/${uuid}/${uuid}\\.(?:jpg|png|webp|mp3|wav|ogg|m4a)$`);

export function validateAssetMap(assetMap: Record<string, string>, ownerId: string, invitationId: string): string[] {
  const expectedPrefix = `${ownerId}/${invitationId}/`;
  const paths = new Set<string>();
  for (const [key, path] of Object.entries(assetMap)) {
    if (!assetKey.test(key) || !assetPath.test(path) || !path.startsWith(expectedPrefix)) {
      throw new Error("Asset reference does not belong to this invitation.");
    }
    paths.add(path);
  }
  return [...paths];
}

export function rewriteAssetReferences(value: unknown, assetMap: Record<string, string>, used: Set<string>): unknown {
  if (typeof value === "string" && /\/storage\/v1\/object\/(?:sign|public)\/invitation-assets\//.test(value)) {
    throw new Error("Stored signed or public storage URLs are not accepted as source assets.");
  }
  if (typeof value === "string" && /^(?:local-image:[0-9a-f-]{36}|local:[0-9a-f-]{36})$/.test(value)) {
    const path = assetMap[value];
    if (!path) throw new Error("A custom image or music file is missing. Upload it again before publishing.");
    used.add(path);
    return `storage://${path}`;
  }
  if (Array.isArray(value)) return value.map((item) => rewriteAssetReferences(item, assetMap, used));
  if (value && typeof value === "object") return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, rewriteAssetReferences(child, assetMap, used)]),
  );
  return value;
}

export function assertAssetPathsMatch(usedPaths: Iterable<string>, submittedPaths: Iterable<string>) {
  const used = new Set(usedPaths);
  const submitted = new Set(submittedPaths);
  if (used.size !== submitted.size || [...used].some((path) => !submitted.has(path))) {
    throw new Error("Snapshot assets must exactly match authorized asset paths.");
  }
}
