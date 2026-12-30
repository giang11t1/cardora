export const musicCategories = [
  { id: "Vietnamese Wedding", label: "Nhạc cưới Việt" },
  { id: "Romantic Piano", label: "Piano lãng mạn" },
  { id: "Korean Romance", label: "Tình ca Hàn Quốc" },
  { id: "Acoustic Love", label: "Acoustic tình yêu" },
  { id: "Cinematic", label: "Điện ảnh" },
  { id: "Traditional Wedding", label: "Đám cưới truyền thống" },
  { id: "Luxury Wedding", label: "Tiệc cưới sang trọng" },
  { id: "Happy Wedding", label: "Ngày cưới vui tươi" },
  { id: "Romantic Jazz", label: "Jazz lãng mạn" },
  { id: "Soft Piano", label: "Piano dịu dàng" },
  { id: "Romantic Instrumental", label: "Hòa tấu lãng mạn" },
  { id: "Violin Instrumental", label: "Hòa tấu violin" },
] as const;

export type MusicCategory = (typeof musicCategories)[number]["id"];

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  category: MusicCategory;
  /** Null for device-only uploads. Resolve the Blob from IndexedDB at playback time. */
  audioUrl: string | null;
  /** Seconds, verified by the browser for local uploads. */
  duration: number;
  coverImage: string | null;
  license: string;
  attribution: string;
  availablePlans: readonly string[];
  publication: "allowed" | "demo-only" | "user-authorized";
  rightsConfirmed?: true;
}

export const DEMO_MUSIC_TRACK_ID = "demo:ngay-chung-doi";
/** Temporary sample-template assignment; saved customer music is never overwritten. */
export const DEMO_TEMPLATE_MUSIC_ENABLED = true;

export const templateDefaultMusic: Record<TemplateSlug, string> = {
  "the-reunion": "library:efb4d6e4-6bf1-4478-94a8-0d1694685cb5",
  "the-dear-my-love": "library:26ad3f8c-9221-4f04-becb-b347bd828221",
  "moonlit-garden": "demo:marry-you",
  "hy-su": "demo:dam-cuoi-tren-duong-que",
  "love-letter": "demo:i-do",
  "dear-love": "demo:cham-em-mot-doi",
  "our-film": "demo:love-paradise",
  "just-married": "demo:ngay-dau-tien",
  "the-vow": "demo:ta-la-cua-nhau",
  "secret-garden": "demo:when-you-tell-me",
  amour: "demo:beautiful-in-white",
  "the-eternity": "demo:love-paradise",
};

/** Supplied assets are not covered by the generated WAV's CC0 dedication. */
const suppliedTracks: readonly MusicTrack[] = ([
  { id: "demo:beautiful-in-white", title: "Beautiful In White", category: "Luxury Wedding", audioUrl: "/music/demo/Beautiful-In-White.mp3", duration: 226.612245 },
  { id: "demo:i-do", title: "I Do", category: "Romantic Piano", audioUrl: "/music/demo/i-do.mp3", duration: 203.154286 },
  { id: "demo:cham-em-mot-doi", title: "Chạm em một đời", category: "Vietnamese Wedding", audioUrl: "/music/demo/cham-em-mot-doi.mp3", duration: 202.266122 },
  { id: "demo:love-paradise", title: "Love Paradise", category: "Cinematic", audioUrl: "/music/demo/love-paradise.mp3", duration: 196.284082 },
  { id: "demo:ngay-dau-tien", title: "Ngày đầu tiên", category: "Happy Wedding", audioUrl: "/music/demo/ngay-dau-tien.mp3", duration: 208.968 },
  { id: "demo:ta-la-cua-nhau", title: "Ta là của nhau", category: "Acoustic Love", audioUrl: "/music/demo/ta-la-cua-nhau.mp3", duration: 179.356735 },
  { id: "demo:when-you-tell-me", title: "When You Tell Me That You Love Me", category: "Soft Piano", audioUrl: "/music/demo/When-You-Tell-Me-That-You-Love-Me.mp3", duration: 238.152313 },
] satisfies readonly Pick<MusicTrack, "id" | "title" | "category" | "audioUrl" | "duration">[]).map((track) => ({
  ...track,
  artist: "Tệp nhạc được cung cấp",
  coverImage: null,
  license: "Chưa có hồ sơ quyền phân phối",
  attribution: "Chỉ thử nghiệm cục bộ; cần xác minh quyền sử dụng và phân phối trước khi phát hành.",
  availablePlans: ["demo"],
  publication: "demo-only" as const,
}));

/** Authorized files supplied for these template defaults; independent of managed uploads. */
export const bundledMusicTracks: readonly MusicTrack[] = Object.freeze([
  {
    id: "demo:marry-you", title: "Marry You", artist: "Bruno Mars",
    category: "Happy Wedding", audioUrl: "/music/Marry%20You.mp3", duration: 230.164898,
    coverImage: null, license: "Tệp nhạc do người dùng cung cấp",
    attribution: "Người cung cấp chịu trách nhiệm về quyền sử dụng bản thu.",
    availablePlans: ["basic", "premium", "luxury", "demo"], publication: "allowed",
  },
  {
    id: "demo:dam-cuoi-tren-duong-que", title: "Đám cưới trên đường quê", artist: "Tệp nhạc được cung cấp",
    category: "Vietnamese Wedding", audioUrl: "/music/%C4%90%C3%A1m%20C%C6%B0%E1%BB%9Bi%20Tr%C3%AAn%20%C4%90%C6%B0%E1%BB%9Dng%20Qu%C3%AA.mp3", duration: 340.68898,
    coverImage: null, license: "Tệp nhạc do người dùng cung cấp",
    attribution: "Người cung cấp chịu trách nhiệm về quyền sử dụng bản thu.",
    availablePlans: ["basic", "premium", "luxury", "demo"], publication: "allowed",
  },
]);

export const musicLibrary: readonly MusicTrack[] = Object.freeze([...suppliedTracks, ...bundledMusicTracks, {
  id: DEMO_MUSIC_TRACK_ID,
  title: "Ngày chung đôi · Nhạc thử nghiệm",
  artist: "Cardora · Hòa tấu tổng hợp",
  category: "Romantic Piano",
  audioUrl: "/music/demo/ngay-chung-doi.wav",
  duration: 26,
  coverImage: null,
  license: "CC0-1.0",
  attribution: "Giai điệu gốc tạo bằng mã, không dùng bản thu hoặc mẫu âm thanh bên ngoài. Chỉ minh họa tính năng.",
  availablePlans: ["basic", "premium", "luxury", "demo"],
  publication: "allowed",
}]);
import type { TemplateSlug } from "../lib/catalog";
