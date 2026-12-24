import LandingPage from "@/components/seo/LandingPage";
import { seoLandings } from "@/lib/seo-content";
import { pageMetadata } from "@/lib/seo";

const page = seoLandings.find((item) => item.slug === "thiep-cuoi-online-co-nhac")!;
export const metadata = pageMetadata(`/${page.slug}`, page.title, page.description);
export default function Page() { return <LandingPage slug={page.slug} />; }
