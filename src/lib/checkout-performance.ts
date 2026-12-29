export async function measureCheckoutStep<T>(stage: string, operation: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await operation();
  } finally {
    if (process.env.NODE_ENV === "development") {
      console.debug("[checkout timing]", stage, `${(performance.now() - started).toFixed(1)}ms`);
    }
  }
}

export async function forEachCheckoutAsset<T>(assets: readonly T[], operation: (asset: T) => Promise<void>): Promise<void> {
  for (let offset = 0; offset < assets.length; offset += 4) {
    // Drain each batch before surfacing failure; never reserve while copies are still in flight.
    const results = await Promise.allSettled(assets.slice(offset, offset + 4).map(asset => Promise.resolve().then(() => operation(asset))));
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }
}
