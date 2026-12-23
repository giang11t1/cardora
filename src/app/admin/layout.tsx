import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import "./admin.css";
import { T } from "@/components/i18n/LocaleProvider";
import { HeaderLanguageSwitcher } from "@/components/i18n/HeaderLanguageSwitcher";
import { PageSkeleton } from "@/components/PageSkeleton";

async function AdminShell({ children }: { children: ReactNode }) {
  await connection();
  const result = await authorizeAdmin(await serverSupabase());
  if (result.status === "unauthenticated") redirect("/dang-nhap?next=%2Fadmin");
  if (result.status !== "authorized") return <main className="admin-denied">{result.status === "forbidden" ? "Bạn không có quyền truy cập trang quản trị." : "Không thể kiểm tra quyền quản trị. Hãy thử lại."}</main>;
  return <div className="admin-shell">
    <header className="admin-header"><Link href="/admin" className="admin-brand">Cardora <span>Quản trị</span></Link><HeaderLanguageSwitcher /><Link href="/">Về trang chủ</Link></header>
    <div className="admin-layout">
      <nav className="admin-nav" aria-label="Điều hướng quản trị">
        <Link href="/admin">Tổng quan</Link><Link href="/admin/thanh-toan">Thanh toán</Link><Link href="/admin/khach-hang">Khách hàng</Link><Link href="/admin/thiep-cuoi">Thiệp cưới</Link><Link href="/admin/nhac">Quản lý nhạc</Link>
        <Link href="/admin/doi-tac"><T text="Đơn đăng ký đối tác" /></Link>
        <Link href="/admin/rut-tien"><T text="Rút tiền đối tác" /></Link>
      </nav>
      <main id="main-content" className="admin-content">{children}</main>
    </div>
  </div>;
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageSkeleton label="Đang kiểm tra quyền truy cập…" />}><AdminShell>{children}</AdminShell></Suspense>;
}
