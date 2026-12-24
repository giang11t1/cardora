const allowedImages = /^(?:hero-background|hero|cover|groom|bride|story-\d+|gallery:[\w-]+|venue:[\w-]+|gift:(?:bride|groom):(?:avatar|qr)|default:(?:venue:[\w-]+|gift:(?:bride|groom):(?:avatar|qr)))$/;
const allowedTextIds = /^(?:closingMessage|hero\.[\w-]+|couple\.(?:heading|subtitle)|couple:(?:bride|groom):(introduction|name|label)|story\.(?:heading|subtitle)|story:[\w-]+:(?:date|title|description)|closing\.(?:heading|message|groom|bride|date)|countdown\.(?:heading|date)|countdown:(?:days|hours|minutes|seconds):(?:value|label)|events\.(?:heading|subtitle|disclaimer)|event:[\w-]+:(?:family|title|date|venue|address|description)|gallery\.(?:heading|subtitle)|gallery:[\w-]+:caption|gallery:lightbox:[\w-]+:caption|calendar\.[\w-]+|gift\.(?:heading|description)|gift:(?:bride|groom):(?:name|bankName|accountHolder|accountNumber)|gift\.(?:dialog-heading|dialog-description|demo)|rsvp\.[\w.-]+|rsvp:deadline|guestbook\.[\w.-]+|road\.[\w-]+|footer\.credit)$/;
const allowedAnimationElements = /^(?:hero-names|hero-photo|gallery-\d+)$/;

function pick(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  return Object.fromEntries(keys.filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]));
}

function filterMap(value: unknown, pattern: RegExp) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([key]) => pattern.test(key)));
}

export function projectPublicWedding(source: Record<string, unknown>, publicId: string, independentPublication = false) {
  const couple = pick(source.couple, ["bride", "groom", "headline", "date", "heroImage", "closingMessage"]);
  couple.bride = pick((source.couple as Record<string, unknown> | undefined)?.bride, ["name", "fullName", "introduction", "photo"]);
  couple.groom = pick((source.couple as Record<string, unknown> | undefined)?.groom, ["name", "fullName", "introduction", "photo"]);
  const events = Array.isArray(source.events) ? source.events.map((event) => pick(event, ["id", "family", "kind", "title", "customText", "date", "timezone", "durationMinutes", "venue", "address", "latitude", "longitude", "mapsUrl", "embedUrl", "image", "description", "visible", "mapVisible"])) : [];
  const loveStory = Array.isArray(source.loveStory) ? source.loveStory.map((story) => pick(story, ["id", "date", "title", "description", "image"])) : [];
  const gallery = Array.isArray(source.gallery) ? source.gallery.map((photo) => pick(photo, ["src", "alt"])) : [];
  const giftSource = source.gift && typeof source.gift === "object" ? source.gift as Record<string, unknown> : {};
  const gift = pick(giftSource, ["enabled", "message", "qrPayload", "demo", "recipients"]);
  if (gift.demo) gift.qrPayload = "";
  gift.demo = false;
  if (gift.recipients && typeof gift.recipients === "object") {
    const recipients = gift.recipients as Record<string, unknown>;
    gift.recipients = Object.fromEntries(["bride", "groom"].filter((side) => recipients[side] && typeof recipients[side] === "object")
      .map((side) => [side, pick(recipients[side], ["enabled", "name", "avatar", "bankName", "accountHolder", "accountNumber", "qrImage"])]));
  }
  const sections = pick(source.sections, ["hero", "countdown", "couple", "story", "gallery", "events", "rsvp", "guestbook", "gift", "closing"]);
  sections.rsvp = Boolean((source.rsvp && typeof source.rsvp === "object" ? source.rsvp as Record<string, unknown> : {}).enabled);
  const guestbookSource = source.guestbook && typeof source.guestbook === "object" ? source.guestbook as Record<string, unknown> : {};
  const guestbookEnabled = independentPublication && guestbookSource.enabled === true && sections.guestbook === true;
  sections.guestbook = guestbookEnabled;
  const rsvpSource = source.rsvp && typeof source.rsvp === "object" ? source.rsvp as Record<string, unknown> : {};
  return {
    id: publicId,
    couple,
    events,
    loveStory,
    gallery,
    theme: pick(source.theme, ["accent", "background", "text"]),
    music: pick(source.music, ["enabled", "title", "source"]),
    rsvp: { enabled: Boolean(rsvpSource.enabled), maxGuests: Math.min(100, Math.max(1, Number(rsvpSource.maxGuests) || 1)), deadline: rsvpSource.deadline, ...(independentPublication && typeof rsvpSource.ceremonySelectionEnabled === "boolean" ? { ceremonySelectionEnabled: rsvpSource.ceremonySelectionEnabled } : {}) },
    guestbook: { enabled: guestbookEnabled, entries: [] },
    gift,
    sections,
  };
}

export function projectPublicDraft(source: Record<string, unknown>, independentPublication = false) {
  const result = pick(source, ["brideName", "groomName", "date", "headline", "customHeadline", "events", "accent", "music", "rsvpEnabled", "visibleSections"]);
  result.events = Array.isArray(source.events) ? source.events.map((event) => pick(event, ["id", "venue", "address"])) : [];
  result.visibleSections = Array.isArray(source.visibleSections)
    ? source.visibleSections.filter((section) => independentPublication || section !== "guestbook")
    : [];
  return result;
}

export function projectPublicArtwork(source: unknown) {
  if (source === null) return null;
  const artwork = pick(source, ["version", "background", "photo", "layers"]);
  artwork.layers = Array.isArray(artwork.layers) ? artwork.layers.map((layer) => pick(layer, ["id", "label", "text", "binding", "x", "y", "width", "size", "rotation", "color", "font", "fontFamily", "hidden", "animation"])) : [];
  return artwork;
}

export function projectPublicImages(source: unknown) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return {};
  return Object.fromEntries(Object.entries(source).filter(([key]) => allowedImages.test(key)));
}

export function projectPublicPresentation(source: Record<string, unknown>, independentPublication = false) {
  const output = pick(source, ["version", "sections", "continuousSections", "heroBackground", "imageTransforms", "useTemplateHero", "textElements", "textFields", "elements", "effects", "music", "weddingDate", "weddingEvents", "rsvpCeremonySelectionEnabled", "calendarSettings", "venueSettings", "gallerySettings", "galleryLimit", "galleryImages", "sectionOrder", "giftSettings", "liveWishes", "themeVariant", "removeBranding"]);
  if (output.imageTransforms) output.imageTransforms = Object.fromEntries(Object.entries(filterMap(output.imageTransforms, allowedImages))
    .map(([id, transform]) => [id, pick(transform, ["scale", "positionX", "positionY", "fit", "source"])]));
  output.sections = filterMap(output.sections, /^(?:hero|countdown|couple|story|gallery|events|rsvp|gift|closing)$/);
  output.continuousSections = filterMap(output.continuousSections, /^(?:hero|countdown|couple|story|gallery|events|rsvp|gift|closing)$/);
  output.textElements = filterMap(output.textElements, allowedTextIds);
  output.textFields = filterMap(output.textFields, allowedTextIds);
  output.elements = filterMap(output.elements, allowedAnimationElements);
  if (output.effects && typeof output.effects === "object") {
    const effects = pick(output.effects, ["opening", "hearts", "petals", "sparkles", "butterflies", "background", "guestbook", "scroll", "intensity", "falling"]);
    output.effects = { ...effects, guestbook: independentPublication && effects.guestbook === true };
  }
  if (output.music && typeof output.music === "object") output.music = pick(output.music, ["enabled", "trackId", "volume", "loop", "start", "showTitle", "appearance"]);
  if (output.giftSettings && typeof output.giftSettings === "object") {
    const settings = pick(output.giftSettings, ["enabled", "heading", "description", "customText", "style", "animation", "recipients"]);
    if (settings.recipients && typeof settings.recipients === "object") {
      const recipients = settings.recipients as Record<string, unknown>;
      settings.recipients = Object.fromEntries(["bride", "groom"].filter((side) => recipients[side] && typeof recipients[side] === "object")
        .map((side) => [side, pick(recipients[side], ["enabled", "name", "avatar", "bankName", "accountHolder", "accountNumber", "qrImage"])]));
    }
    output.giftSettings = settings;
  }
  if (output.liveWishes && typeof output.liveWishes === "object") {
    const wishes = pick(output.liveWishes, ["guestbookEnabled", "enabled", "allowSubmissions", "hearts", "backgroundColor", "textColor", "backgroundOpacity", "maxVisible", "displayDuration", "animationDuration"]);
    output.liveWishes = {
      ...wishes,
      guestbookEnabled: independentPublication && wishes.guestbookEnabled === true,
      enabled: independentPublication && wishes.enabled === true,
      allowSubmissions: independentPublication && wishes.allowSubmissions === true,
    };
  }
  return output;
}
