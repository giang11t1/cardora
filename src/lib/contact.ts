export type ContactLink = {
  id: "zalo" | "messenger" | "hotline" | "facebook";
  label: string;
  href: string;
  external: boolean;
};

function phone(value: string | undefined, name: string) {
  if (!value?.trim()) return undefined;
  const normalized = value.trim().replace(/[\s().-]/g, "");
  if (!/^\+?\d{7,15}$/.test(normalized)) throw new Error(`${name} must be a valid phone number.`);
  return normalized;
}

function socialUrl(value: string | undefined, name: string, hosts: string[]) {
  if (!value?.trim()) return undefined;
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error(`${name} must be a valid HTTPS URL.`); }
  if (url.protocol !== "https:" || !hosts.includes(url.hostname) || url.username || url.password || url.port || url.hash || url.pathname === "/") {
    throw new Error(`${name} must point to an official social account using HTTPS.`);
  }
  if (name === "NEXT_PUBLIC_CONTACT_MESSENGER_URL" && (!/^\/[A-Za-z0-9._-]+\/?$/.test(url.pathname) || url.search)) {
    throw new Error(`${name} must use https://m.me/{pageUsername}.`);
  }
  return url.href;
}

export function contactLinks(): ContactLink[] {
  const zalo = phone(process.env.NEXT_PUBLIC_CONTACT_ZALO_PHONE, "NEXT_PUBLIC_CONTACT_ZALO_PHONE");
  const hotline = phone(process.env.NEXT_PUBLIC_CONTACT_HOTLINE, "NEXT_PUBLIC_CONTACT_HOTLINE");
  const messenger = socialUrl(process.env.NEXT_PUBLIC_CONTACT_MESSENGER_URL, "NEXT_PUBLIC_CONTACT_MESSENGER_URL", ["m.me"]);
  const facebook = socialUrl(process.env.NEXT_PUBLIC_CONTACT_FACEBOOK_URL, "NEXT_PUBLIC_CONTACT_FACEBOOK_URL", ["facebook.com", "www.facebook.com"]);
  const links: ContactLink[] = [];
  if (zalo) links.push({ id: "zalo", label: "Nhắn tin qua Zalo", href: `https://zalo.me/${zalo.replace(/^\+/, "")}`, external: true });
  if (messenger) links.push({ id: "messenger", label: "Nhắn tin qua Messenger", href: messenger, external: true });
  if (hotline) links.push({ id: "hotline", label: "Gọi hotline", href: `tel:${hotline}`, external: false });
  if (facebook) links.push({ id: "facebook", label: "Facebook của Cardora", href: facebook, external: true });
  return links;
}

export function isContactPage(path: string) {
  return path === "/" || path === "/pricing" || path === "/templates" || /^\/templates\/[^/]+\/?$/.test(path)
    || ["/thiep-cuoi-online", "/thiep-cuoi-song-ngu", "/thiep-cuoi-online-co-nhac", "/thiep-cuoi-online-rsvp", "/cam-nang"].includes(path)
    || /^\/cam-nang\/[^/]+\/?$/.test(path);
}
