/** Product name lives here only, so a rename is a one-line change. */
export const brand = {
  name: 'Ракурс',
  tagline: 'Диспетчерская логистики предприятия',
  email: 'hello@rakurs.example',
  year: 2026,
} as const;

/** In-page anchors shared by the nav, the footer and CTA buttons. */
export const anchors = {
  story: 'story',
  preview: 'preview',
  how: 'how',
  sensors: 'sensors',
  pricing: 'pricing',
  faq: 'faq',
  order: 'order',
} as const;

export const navLinks: { href: string; label: string }[] = [
  { href: `#${anchors.story}`, label: 'Возможности' },
  { href: `#${anchors.preview}`, label: 'Интерфейс' },
  { href: `#${anchors.sensors}`, label: 'Датчики' },
  { href: `#${anchors.pricing}`, label: 'Тарифы' },
  { href: `#${anchors.faq}`, label: 'Вопросы' },
];
