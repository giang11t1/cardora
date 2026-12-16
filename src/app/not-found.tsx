import Link from "next/link";
import { Heart } from "lucide-react";
export default function NotFound() {
  return <main id="main-content" className="route-state"><Heart size={30} strokeWidth={1} /><h1>Lời mời này chưa có ở đây.</h1><p>Mẫu bạn tìm có thể không tồn tại. Khám phá bộ sưu tập để chọn một mẫu khác.</p><Link className="button" href="/templates">Về bộ sưu tập thiệp</Link></main>;
}
