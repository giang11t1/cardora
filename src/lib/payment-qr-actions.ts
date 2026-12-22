"use client";

export async function copyPaymentAccount(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Some in-app browsers expose the Clipboard API but deny access.
    }
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.readOnly = true;
  input.style.position = "fixed";
  input.style.opacity = "0";
  const previous = document.activeElement;
  const container = previous instanceof HTMLElement ? previous.closest("dialog[open]") ?? document.body : document.body;
  container.appendChild(input);
  try {
    input.focus();
    input.select();
    input.setSelectionRange(0, input.value.length);
    if (!document.execCommand("copy")) throw new Error("Copy failed");
  } finally {
    input.remove();
    if (previous instanceof HTMLElement) previous.focus();
  }
}

export async function savePaymentQr(canvas: HTMLCanvasElement): Promise<string | null> {
  const dataUrl = canvas.toDataURL("image/png");
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1]), (character) => character.charCodeAt(0));
  const file = new File([bytes], "cardora-payos-qr.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] }) && navigator.share) {
    try {
      await navigator.share({ files: [file] });
      return null;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
    }
  }
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = file.name;
  document.body.appendChild(link);
  try { link.click(); } finally { link.remove(); }
  const mobile = !window.matchMedia || window.matchMedia("(pointer: coarse)").matches
    || navigator.maxTouchPoints > 0 || /Zalo|iPhone|iPad|Android/i.test(navigator.userAgent);
  return mobile ? dataUrl : null;
}
