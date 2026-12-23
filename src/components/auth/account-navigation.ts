import { Building2, Mail, ReceiptText, Settings, UserRound } from "lucide-react";

export const accountNavigation = [
  { href: "/thiep-cua-toi", label: "Thiệp của tôi", icon: Mail },
  { href: "/lich-su-thanh-toan", label: "Lịch sử thanh toán", icon: ReceiptText },
  { href: "/tai-khoan", label: "Thông tin tài khoản", icon: UserRound },
  { href: "/partner", label: "Đối tác Studio", icon: Building2 },
  { href: "/admin", label: "Trang quản trị", icon: Settings, adminOnly: true },
] as const;

export function visibleAccountNavigation(isAdmin: boolean) {
  return accountNavigation.filter((item) => !("adminOnly" in item) || isAdmin);
}
