"use client";

import { useSearchParams } from "next/navigation";
import { Heart } from "lucide-react";
import { z } from "zod";

export function PersonalizedGreeting() {
  const params = useSearchParams();
  const name = params.get("guest");
  if (name === null) return null;
  const result = z.string().trim().min(1).max(60).safeParse(name);
  if (!result.success) return <p className="personalized-greeting-error" role="alert">Tên khách mời trong link không hợp lệ. Mở lại link không có phần “guest” để xem thiệp mẫu.</p>;
  return <section className="personalized-greeting"><Heart size={20} strokeWidth={1} /><span>Trân trọng kính mời</span><strong>{result.data}</strong><p>Đến chung vui trong ngày chúng mình chung đôi.</p><small>Lời mời demo · Không phải xác nhận đã gửi</small></section>;
}
