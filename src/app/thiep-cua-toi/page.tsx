import { Suspense } from "react";
import { SiteShell } from "@/components/site-shell";
import { requireUser } from "@/lib/supabase/require-user";
import { InvitationDashboard } from "@/components/invitations/InvitationDashboard";
import { AccountLayout } from "@/components/auth/AccountLayout";
import { T } from "@/components/i18n/LocaleProvider";

async function MyInvitations() {
  const user = await requireUser();
  return <AccountLayout><InvitationDashboard key={user.id} ownerId={user.id} /></AccountLayout>;
}
export default function MyInvitationsPage() {
  return <SiteShell><Suspense fallback={<main id="main-content" className="account-page" role="status"><T text="Đang tải thiệp…" /></main>}><MyInvitations /></Suspense></SiteShell>;
}
