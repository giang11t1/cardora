import { SiteShell } from "@/components/site-shell";
import { AuthForm } from "@/components/auth/AuthForm";

export default function ForgotPasswordPage() {
  return <SiteShell><AuthForm mode="forgot" /></SiteShell>;
}
