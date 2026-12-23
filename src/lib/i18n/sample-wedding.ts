import type { WeddingData } from "../wedding";
import type { Locale } from "./translate";

export function localizeSampleWedding(wedding: WeddingData, locale: Locale): WeddingData {
  if (locale === "vi") return wedding;
  const events: Record<string, [string, string, string]> = {
    bride: ["Bride's ceremony", "Bride's family home", "18 Hoa Mai Street, Phu Nhuan District, Ho Chi Minh City"],
    groom: ["Wedding ceremony", "Groom's family home", "26 Tran Nao Street, An Khanh Ward, Ho Chi Minh City"],
    reception: ["Reception", "The Garden House (sample venue)", "District 3, Ho Chi Minh City"],
  };
  const stories: Record<string, [string, string, string]> = {
    meeting: ["June 2021", "Our first meeting", "One rainy afternoon at a small café, we happened to sit together and lost track of time."],
    journey: ["August 2023", "Exploring the world together", "From familiar streets to new places, every journey became more beautiful together."],
    proposal: ["February 2027", "A promise for life", "No grand speech, just a question, a nod, and the beginning of a new journey."],
  };
  const gallery = ["A couple on their wedding day", "Wedding venue decorated with white flowers", "A romantic wedding moment", "An outdoor wedding venue", "An elegantly decorated wedding table", "A wedding celebration"];
  return {
    ...wedding,
    couple: {
      ...wedding.couple,
      bride: { ...wedding.couple.bride, introduction: "She loves slow mornings, fresh flowers, and unplanned journeys." },
      groom: { ...wedding.couple.groom, introduction: "He loves photography, good coffee, and sharing every season with his loved one." },
      headline: "Together is home.",
      closingMessage: "Thank you for being part of our story. We look forward to seeing you on our special day.",
    },
    events: wedding.events.map((event) => {
      const translated = events[event.id];
      return translated ? { ...event, title: translated[0], venue: translated[1], address: translated[2] } : event;
    }),
    loveStory: wedding.loveStory.map((story) => {
      const translated = story.id ? stories[story.id] : undefined;
      return translated ? { ...story, date: translated[0], title: translated[1], description: translated[2] } : story;
    }),
    gallery: wedding.gallery.map((photo, index) => ({ ...photo, alt: gallery[index] ?? photo.alt })),
    gift: { ...wedding.gift, message: "Your presence is the greatest gift. The code below is for illustration only and does not accept payments." },
    guestbook: { ...wedding.guestbook, entries: wedding.guestbook.entries.map((entry) => ({ ...entry, message: entry.id === "demo-1" ? "Wishing you a peaceful life and many happy seasons together!" : entry.id === "demo-2" ? "So happy to witness your special day. See you at the wedding!" : entry.message })) },
    music: { ...wedding.music, title: "A day together — demo melody" },
  };
}
