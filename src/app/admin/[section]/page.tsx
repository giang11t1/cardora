import { notFound } from "next/navigation";

const sections: Record<string, string> = { "thanh-toan": "Thanh toán", "khach-hang": "Khách hàng", "thiep-cuoi": "Thiệp cưới" };

export default async function AdminSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  const title = sections[section];
  if (!title) notFound();
  return <><h1>{title}</h1><p>Tính năng quản lý sẽ được bổ sung trong giai đoạn tiếp theo.</p></>;
}
