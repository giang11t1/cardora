import { ImageOptimizationUnavailable, optimizeImageInWorker } from "./image-optimization-core";

globalThis.onmessage = (event: MessageEvent<File>) => {
  void optimizeImageInWorker(event.data, (stage) => globalThis.postMessage({ stage }))
    .then((result) => globalThis.postMessage({ result }))
    .catch((failure: unknown) => globalThis.postMessage({ error: failure instanceof Error ? failure.message : "Không thể tối ưu ảnh.", unavailable: failure instanceof ImageOptimizationUnavailable }));
};
