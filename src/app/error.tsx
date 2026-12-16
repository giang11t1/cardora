"use client";

import Link from "next/link";
import { useEffect } from "react";
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error("Cardora route error", error); }, [error]);
  return <main id="main-content" className="route-state"><h1>Chưa mở được trang này.</h1><p>Hãy thử lại. Những thông tin demo đã lưu vẫn ở trên thiết bị của bạn.</p><button className="button" onClick={reset}>Thử lại</button><Link className="text-link" href="/">Về trang chủ</Link></main>;
}
