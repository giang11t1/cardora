import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { T } from "@/components/i18n/LocaleProvider";
import { authorizePartnerSession, readPartnerOrganizations } from "@/lib/partner-authorization";
import { serverSupabase } from "@/lib/supabase/server";

async function PartnerStart() {
  await connection();
  const session = await authorizePartnerSession(await serverSupabase());
  if (session.status === "unauthenticated") redirect("/dang-nhap?next=%2Fpartner%2Fregister");
  if (session.status !== "authorized") redirect("/partner");
  const organizations = await readPartnerOrganizations(session);
  if (!organizations || organizations.length > 0) redirect("/partner");
  return redirect("/partner/register");
}

export default function PartnerStartPage() {
  return <Suspense fallback={<main id="main-content" role="status"><T text="Đang kiểm tra đối tác…" /></main>}><PartnerStart /></Suspense>;
}
