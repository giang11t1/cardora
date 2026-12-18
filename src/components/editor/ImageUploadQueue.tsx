"use client";

import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { imageUploadLabels, type ImageUploadStage } from "@/lib/image-upload-policy";
import { localImageRepository } from "@/lib/wedding-images";
import "./image-upload-queue.css";

type UploadJob = { id: string; name: string; stage: ImageUploadStage; error?: string; src?: string };
type PendingUpload = { file: File; commit: (file: File, src: string) => boolean | Promise<boolean> };
const activeStages: ImageUploadStage[] = ["queued", "processing", "optimizing", "persisting", "uploading"];

export function useImageUploads() {
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const pending = useRef(new Map<string, PendingUpload>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const active = controllers.current;
    const files = pending.current;
    return () => { mounted.current = false; active.forEach((controller) => controller.abort()); files.clear(); };
  }, []);
  const update = (id: string, patch: Partial<UploadJob>) => {
    if (mounted.current) setJobs((current) => current.map((job) => job.id === id ? { ...job, ...patch } : job));
  };
  const execute = async (id: string) => {
    const job = pending.current.get(id);
    if (!job || controllers.current.has(id) || !mounted.current) return;
    const controller = new AbortController();
    controllers.current.set(id, controller);
    update(id, { stage: "queued", error: undefined });
    let src: string | undefined;
    try {
      src = await localImageRepository.upload(job.file, { signal: controller.signal, onStage: (stage) => update(id, { stage }) });
      if (controller.signal.aborted || !mounted.current) throw new DOMException("Đã hủy tải ảnh.", "AbortError");
      if (!await job.commit(job.file, src)) throw new Error("Không lưu được ảnh vào bản nháp. Hãy kiểm tra bộ nhớ trình duyệt rồi thử lại.");
      update(id, { stage: "complete", src });
      pending.current.delete(id);
    } catch (failure) {
      let error = failure instanceof Error ? failure.message : imageUploadLabels.error;
      if (src) {
        try { await localImageRepository.remove(src); }
        catch (cleanup) { error += ` ${cleanup instanceof Error ? cleanup.message : "Không xóa được ảnh chưa lưu."}`; console.error("[image upload] Could not remove uncommitted asset.", cleanup); }
      }
      update(id, { stage: controller.signal.aborted ? "cancelled" : "error", error: controller.signal.aborted && error === imageUploadLabels.cancelled ? undefined : error });
    } finally { controllers.current.delete(id); }
  };
  const upload = (files: File[], commit: PendingUpload["commit"]) => {
    if (!mounted.current || !files.length) return Promise.resolve();
    if (files.length > 100) {
      setJobs((current) => [...current, { id: crypto.randomUUID(), name: "Album", stage: "error", error: "Chỉ chọn tối đa 100 ảnh mỗi lần." }]);
      return Promise.resolve();
    }
    const entries = files.map((file) => {
      const id = crypto.randomUUID();
      pending.current.set(id, { file, commit });
      return { id, name: file.name, stage: "queued" as const };
    });
    setJobs((current) => [...current.filter((job) => activeStages.includes(job.stage) || pending.current.has(job.id)), ...entries]);
    // Keep full source decoding serialized, and commit each photo independently.
    return entries.reduce((chain, job) => chain.then(() => execute(job.id)), Promise.resolve());
  };
  const cancel = (id: string) => {
    controllers.current.get(id)?.abort();
    update(id, { stage: "cancelled" });
    // Queued entries have no controller yet; remove them from this batch, retaining retry data.
    const job = pending.current.get(id);
    if (job && !controllers.current.has(id)) {
      pending.current.delete(id);
      cancelled.current.set(id, job);
    }
  };
  const cancelled = useRef(new Map<string, PendingUpload>());
  useEffect(() => {
    const files = cancelled.current;
    return () => files.clear();
  }, []);
  const retry = (id: string) => {
    const job = cancelled.current.get(id);
    if (job) { pending.current.set(id, job); cancelled.current.delete(id); }
    void execute(id);
  };
  const dismiss = () => {
    setJobs((current) => current.filter((job) => activeStages.includes(job.stage)));
    for (const id of pending.current.keys()) if (!controllers.current.has(id)) pending.current.delete(id);
    cancelled.current.clear();
  };
  return { jobs, upload, cancel, retry, dismiss, busy: jobs.some((job) => activeStages.includes(job.stage)) };
}

export function ImageUploadQueue({ queue, completionMessage = "Đã lưu trong bản nháp trên thiết bị. Ảnh được đồng bộ lên máy chủ khi xuất bản." }: { queue: ReturnType<typeof useImageUploads>; completionMessage?: string }) {
  if (!queue.jobs.length) return null;
  return <section className="image-upload-queue" aria-label="Tiến trình tải ảnh" aria-live="polite">
    <header><strong>Tải ảnh</strong>{!queue.busy && <button type="button" onClick={queue.dismiss}>Đóng</button>}</header>
    <ul>{queue.jobs.map((job) => <li key={job.id} data-upload-stage={job.stage}>
      <span className="image-upload-name">{job.name}</span>
      <span role={job.stage === "error" ? "alert" : "status"}>{activeStages.includes(job.stage) && <LoaderCircle size={14} className="image-upload-spinner" aria-hidden="true" />}{imageUploadLabels[job.stage]}</span>
      {job.error && <small>{job.error}</small>}
      {job.stage === "complete" && <small>{completionMessage}</small>}
      {activeStages.includes(job.stage) && <button type="button" onClick={() => queue.cancel(job.id)} aria-label={`Hủy tải ${job.name}`}>Hủy</button>}
      {(job.stage === "error" || job.stage === "cancelled") && <button type="button" onClick={() => queue.retry(job.id)} aria-label={`Thử lại ${job.name}`}>Thử lại</button>}
    </li>)}</ul>
  </section>;
}
