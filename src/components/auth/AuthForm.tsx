"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { z } from "zod";
import { browserSupabase } from "@/lib/supabase/browser";
import { safeAuthRedirect } from "@/lib/supabase/redirect";
import { useAppLocale } from "@/components/i18n/LocaleProvider";

type Mode = "login" | "register" | "forgot" | "reset";
const emailSchema = z.email().max(254);
const passwordSchema = z.string().min(8).max(72);

export function AuthForm({ mode, linkError = false, configError = false, oauthError = false, next }: { mode: Mode; linkError?: boolean; configError?: boolean; oauthError?: boolean; next?: string }) {
  const { t } = useAppLocale();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [socialBusy, setSocialBusy] = useState<"google" | "facebook" | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [error, setError] = useState(linkError ? "Liên kết không hợp lệ hoặc đã hết hạn. Hãy yêu cầu liên kết mới." : configError ? "Tính năng tài khoản chưa được cấu hình. Vui lòng liên hệ quản trị viên." : oauthError ? "Đăng nhập đã bị hủy hoặc không thành công. Vui lòng thử lại." : "");
  const [message, setMessage] = useState("");
  const router = useRouter();
  const target = safeAuthRedirect(next);
  const accountLink = (path: string) => `${path}?${new URLSearchParams({ next: target })}`;
  const titles = { login: "Đăng nhập", register: "Tạo tài khoản", forgot: "Quên mật khẩu", reset: "Đặt mật khẩu mới" };
  const descriptions = {
    login: "Đăng nhập để trở lại những tấm thiệp của bạn.",
    register: "Bắt đầu lưu giữ những lời mời của riêng bạn.",
    forgot: "Nhập email để nhận liên kết đặt lại mật khẩu.",
    reset: "Chọn một mật khẩu mới để tiếp tục.",
  };
  async function socialSignIn(provider: "google" | "facebook") {
    setError(""); setMessage("");
    const client = browserSupabase();
    if (!client) { setError("Tính năng tài khoản chưa được cấu hình. Vui lòng liên hệ quản trị viên."); return; }
    setSocialBusy(provider);
    try {
      const callback = new URL("/auth/callback", window.location.origin);
      callback.searchParams.set("next", target);
      const { data, error: authError } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: callback.toString() } });
      if (authError || !data.url) {
        setError("Không thể bắt đầu đăng nhập. Vui lòng thử lại.");
        setSocialBusy(null);
      }
    } catch {
      setError("Không thể kết nối dịch vụ tài khoản. Vui lòng thử lại.");
      setSocialBusy(null);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setMessage("");
    if (mode !== "reset" && !emailSchema.safeParse(email.trim()).success) { setError("Vui lòng nhập email hợp lệ."); return; }
    if (mode !== "forgot" && (mode === "login" ? !password || password.length > 72 : !passwordSchema.safeParse(password).success)) { setError("Mật khẩu phải có từ 8 đến 72 ký tự."); return; }
    if ((mode === "register" || mode === "reset") && password !== confirmation) { setError("Mật khẩu xác nhận chưa khớp."); return; }
    const client = browserSupabase();
    if (!client) { setError("Tính năng tài khoản chưa được cấu hình. Vui lòng liên hệ quản trị viên."); return; }
    setBusy(true);
    try {
      if (mode === "login") {
        const { error: authError } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) { setError("Không thể đăng nhập. Hãy kiểm tra email, mật khẩu và xác nhận email của bạn."); return; }
        router.replace(target); router.refresh();
      } else if (mode === "register") {
        const confirmationUrl = new URL("/auth/confirm", window.location.origin);
        confirmationUrl.searchParams.set("next", target);
        const { data, error: authError } = await client.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: confirmationUrl.toString() } });
        if (authError) { setError("Không thể đăng ký lúc này. Hãy kiểm tra thông tin hoặc thử lại sau."); return; }
        if (data.session) { router.replace(target); router.refresh(); return; }
        setMessage("Nếu có thể đăng ký email này, hãy kiểm tra hộp thư để xác nhận tài khoản.");
        setPassword(""); setConfirmation("");
      } else if (mode === "forgot") {
        const confirmationUrl = new URL("/auth/confirm", window.location.origin);
        const { error: authError } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: confirmationUrl.toString() });
        if (authError) { setError("Không thể gửi yêu cầu lúc này. Hãy thử lại sau."); return; }
        setMessage("Nếu email có tài khoản, bạn sẽ nhận được liên kết đặt lại mật khẩu.");
      } else {
        const { error: authError } = await client.auth.updateUser({ password });
        if (authError) { setError("Không thể đổi mật khẩu. Liên kết có thể đã hết hạn; hãy yêu cầu liên kết mới."); return; }
        setPassword(""); setConfirmation("");
        setMessage("Đã đổi mật khẩu. Bạn có thể tiếp tục đến Thiệp của tôi.");
      }
    } catch {
      setError("Không thể kết nối dịch vụ tài khoản. Vui lòng thử lại.");
    } finally { setBusy(false); }
  }
  return <main id="main-content" className="account-page"><div className="account-card">
    <h1>{t(titles[mode])}</h1><p>{t(descriptions[mode])}</p>
    {(mode === "login" || mode === "register") && <><div className="account-social">
      <button type="button" disabled={busy || !!socialBusy} onClick={() => void socialSignIn("google")}><svg aria-hidden="true" viewBox="0 0 48 48" width="20" height="20"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.73 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6C44.4 38.02 46.98 31.84 46.98 24.55z"/><path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.27 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>{t(socialBusy === "google" ? "Đang kết nối…" : "Tiếp tục với Google")}</button>
      <button type="button" disabled={busy || !!socialBusy} onClick={() => void socialSignIn("facebook")}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="#0866FF" d="M24 12a12 12 0 1 0-13.875 11.854v-8.385H7.078V12h3.047V9.356c0-3.007 1.792-4.668 4.532-4.668 1.312 0 2.686.234 2.686.234v2.953H15.83c-1.49 0-1.954.925-1.954 1.874V12h3.328l-.532 3.469h-2.796v8.385A12 12 0 0 0 24 12z"/></svg>{t(socialBusy === "facebook" ? "Đang kết nối…" : "Tiếp tục với Facebook")}</button>
    </div><div className="account-separator"><span>{t("Hoặc sử dụng email")}</span></div></>}
    <form className="account-form" onSubmit={submit}>
      {mode !== "reset" && <label>{t("Email")}<input type="email" autoComplete="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} /></label>}
      {mode !== "forgot" && <div className="account-field"><label htmlFor="account-password">{t("Mật khẩu")}</label>{mode !== "login" && <span className="account-help">{t("Từ 8 đến 72 ký tự")}</span>}<span className="account-password"><input id="account-password" type={showPassword ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" aria-label={t(showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu")} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={19} /> : <Eye size={19} />}</button></span></div>}
      {(mode === "register" || mode === "reset") && <div className="account-field"><label htmlFor="account-confirmation">{t("Xác nhận mật khẩu")}</label><span className="account-password"><input id="account-confirmation" type={showConfirmation ? "text" : "password"} autoComplete="new-password" maxLength={72} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /><button type="button" aria-label={t(showConfirmation ? "Ẩn mật khẩu xác nhận" : "Hiện mật khẩu xác nhận")} aria-pressed={showConfirmation} onClick={() => setShowConfirmation(!showConfirmation)}>{showConfirmation ? <EyeOff size={19} /> : <Eye size={19} />}</button></span></div>}
      {error && <p className="account-error" role="alert">{t(error)}</p>}
      {message && <p className="account-success" role="status">{t(message)}</p>}
      <button className="button" type="submit" disabled={busy || !!socialBusy}>{t(busy ? "Đang xử lý…" : mode === "forgot" ? "Gửi liên kết" : mode === "reset" ? "Lưu mật khẩu" : titles[mode])}</button>
    </form>
    <div className="account-links">
      {mode === "login" && <><Link href="/quen-mat-khau">{t("Quên mật khẩu?")}</Link><Link href={accountLink("/dang-ky")}>{t("Tạo tài khoản")}</Link></>}
      {mode !== "login" && <Link href={accountLink("/dang-nhap")}>{t("Đến trang đăng nhập")}</Link>}
      {mode === "reset" && message && <Link href="/thiep-cua-toi">{t("Thiệp của tôi")}</Link>}
    </div>
  </div></main>;
}
