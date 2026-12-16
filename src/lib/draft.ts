import type { WeddingData, WeddingSection } from "./wedding";
import type { WeddingDraft } from "./demo-store";

export function createInitialDraft(data: WeddingData): WeddingDraft {
  return {
    brideName: data.couple.bride.name,
    groomName: data.couple.groom.name,
    date: data.couple.date.slice(0, 10),
    headline: data.couple.headline,
    events: data.events.map(({ id, venue, address }) => ({ id, venue, address })),
    accent: data.theme.accent,
    music: data.music.enabled,
    rsvpEnabled: data.rsvp.enabled,
    ...(!data.gift.demo && !data.gift.enabled ? { realGiftDefaults: true as const } : {}),
    visibleSections: (Object.keys(data.sections) as WeddingSection[]).filter((section) => data.sections[section]),
  };
}

export function applyDraft(data: WeddingData, draft: WeddingDraft): WeddingData {
  const weddingDate = draft.date === data.couple.date.slice(0, 10) ? data.couple.date : `${draft.date}${data.couple.date.slice(10)}`;
  const dateShift = new Date(weddingDate).getTime() - new Date(data.couple.date).getTime();
  const sections = { ...data.sections };
  for (const section of Object.keys(sections) as WeddingSection[]) sections[section] = draft.visibleSections.includes(section);
  return {
    ...data,
    couple: {
      ...data.couple,
      bride: { ...data.couple.bride, name: draft.brideName, fullName: draft.brideName },
      groom: { ...data.couple.groom, name: draft.groomName, fullName: draft.groomName },
      date: weddingDate,
      headline: draft.headline,
    },
    events: data.events.map((event) => ({ ...event, ...draft.events.find((item) => item.id === event.id), date: dateShift === 0 ? event.date : new Date(new Date(event.date).getTime() + dateShift).toISOString() })),
    theme: { ...data.theme, accent: draft.accent },
    music: { ...data.music, enabled: draft.music },
    gift: draft.realGiftDefaults && data.gift.demo
      ? { ...data.gift, enabled: false, demo: false, qrPayload: "", recipients: undefined }
      : data.gift,
    rsvp: { ...data.rsvp, enabled: draft.rsvpEnabled ?? data.rsvp.enabled, deadline: dateShift === 0 ? data.rsvp.deadline : new Date(new Date(data.rsvp.deadline).getTime() + dateShift).toISOString() },
    sections,
  };
}
