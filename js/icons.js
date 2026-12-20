// Lodestone — hand-drawn line icons (24px grid, stroke = currentColor).

const PATHS = {
  magnet:
    '<path d="M6 4v8a6 6 0 0 0 12 0V4h-3.6v8a2.4 2.4 0 0 1-4.8 0V4Z"/><path d="M6 7.8h3.6M14.4 7.8H18"/>',
  droplet:
    '<path d="M12 3.5c3.2 4 5.5 6.8 5.5 10a5.5 5.5 0 0 1-11 0c0-3.2 2.3-6 5.5-10Z"/><path d="M9.4 13.6a2.6 2.6 0 0 0 2.6 2.6"/>',
  sun:
    '<circle cx="12" cy="12" r="3.8"/><path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6"/>',
  moon:
    '<path d="M19.2 14.6A7.8 7.8 0 0 1 9.4 4.8a7.8 7.8 0 1 0 9.8 9.8Z"/>',
  reset:
    '<path d="M4 10a8 8 0 1 1 2.3 7"/><path d="M4 4.5V10h5.5"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  trash:
    '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12h9.4l.8-12"/><path d="M10 10.5v5M14 10.5v5"/>',
  rotate:
    '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v4.5h-4.5"/>',
  feather:
    '<path d="M19.5 4.5C13 4.2 7.6 7.3 6.2 13.2c-.5 2 .1 3.5.9 4.6L4 21"/><path d="M5 14.5c4.8.2 9.6-2.5 13-8.5"/><path d="M8.2 12.2 10.5 14.5M11.5 9.5 14 11.8M14.6 7.4 16.5 9.2"/>',
  rake:
    '<path d="M4.5 5.5h15"/><path d="M6.2 5.5v11.5M10.1 5.5v11.5M14 5.5v11.5M17.9 5.5v11.5"/>',
  stylus:
    '<path d="M5 19l3.2-8.2L16.8 4l3.2 3.2-6.8 8.6L5 19Z"/><path d="M8.2 10.8 13.2 15.8"/><circle cx="9.4" cy="14.8" r="1"/>',
  paddle:
    '<path d="M4 14.5 14.5 4l5.5 5.5L9.5 20H4v-5.5Z"/><path d="M11 7.5 16.5 13"/>',
  whisk:
    '<path d="M12 21v-6"/><path d="M12 15c-4.5 0-6-3-6-6 0-2.3 2-4.5 6-4.5s6 2.2 6 4.5c0 3-1.5 6-6 6Z"/><path d="M12 15c-2.2-1.4-3.2-3.3-3.2-5.5M12 15c2.2-1.4 3.2-3.3 3.2-5.5"/><path d="M12 15V4.5"/>',
  puff:
    '<path d="M3 8h9a2.8 2.8 0 1 0-2.8-2.8"/><path d="M3 12h14a2.8 2.8 0 1 1-2.8 2.8"/><path d="M3 16h6"/>',
  sieve:
    '<path d="M4 10a8 8 0 0 1 16 0H4Z"/><path d="M8 10c0-2.8 1.7-5.2 4-5.2s4 2.4 4 5.2M12 4.8V10"/><path d="M18 5.5 21 3.5"/><path d="M7.2 13.8v1.4M10.8 14.2v1.6M14.4 13.8v1.4M17.6 14.8v1.2"/>',
  pinch:
    '<path d="M3.5 8h6M7.2 5.5 9.7 8l-2.5 2.5"/><path d="M20.5 16h-6M16.8 13.5 14.3 16l2.5 2.5"/><circle cx="12" cy="12" r="1.5"/><path d="M12 5.8v2.4M12 15.8v2.4M5.8 12h2.4M15.8 12h2.4"/>',
  finger:
    '<path d="M9.6 11.5V5.2a1.7 1.7 0 0 1 3.4 0v5.6"/><path d="M13 10.8V9.4a1.6 1.6 0 0 1 3.2 0v2.1"/><path d="M16.2 11.2v-.5a1.6 1.6 0 0 1 3.2 0v4.6c0 3.3-2.3 5.7-5.5 5.7h-.8c-2.3 0-3.7-1-4.9-2.8l-3.3-5a1.6 1.6 0 0 1 2.6-1.8l1.7 2"/>',
  spreader:
    '<path d="M3 21l4.5-1.2 13-13.3-2.2-2.2L5.2 16.5 3 21Z"/><path d="M15.8 6.2 18 8.4"/><path d="M6 13.8l4.2 4.2"/>',
  fork:
    '<path d="M12 21V9.5"/><path d="M7 3v6.5c0 2 2 3.5 5 3.5s5-1.5 5-3.5V3"/><path d="M7 6.5h10"/>',
  dropper:
    '<path d="M14.8 2.8 21.2 9.2l-2.1 2.1-6.4-6.4 2.1-2.1Z"/><path d="M15.8 7.8 8.4 15.2l-2.9.7-.7 2.9 4.9-1.7 5.6-5.6"/><path d="M4.2 18.2c-.8.9-.6 2.2.4 2.6.9.4 2 .1 2.6-.9"/>',
  roller:
    '<rect x="2.8" y="6" width="14.2" height="7" rx="3.2"/><path d="M17 9.5h2.2a2 2 0 0 1 2 2V20"/><path d="M3 9.5h11.4"/>',
  scraper:
    '<path d="M4 19 15 4l5 4-8 11H4Z"/><path d="M8 16h9"/><path d="M12.5 8.5 17 12"/>',
  bubbles:
    '<circle cx="9" cy="9" r="5"/><circle cx="17" cy="15.2" r="3.4"/><circle cx="17.6" cy="6.4" r="1.6"/><path d="M6.4 7.5a3 3 0 0 1 2-1.8"/>',
  glitter:
    '<path d="M9 3.5c.5 3.2 1.8 4.5 5 5-3.2.5-4.5 1.8-5 5-.5-3.2-1.8-4.5-5-5 3.2-.5 4.5-1.8 5-5Z"/><path d="M17.5 13c.3 2 1.1 2.8 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.2 2.7-1 3-3Z"/><path d="M17 3.2v3.2M15.4 4.8h3.2"/>',
  mouse:
    '<rect x="6.5" y="3" width="11" height="18" rx="5.5"/><path d="M12 3v6.5"/>',
};

export function icon(name, className = '') {
  const cls = className ? `icon ${className}` : 'icon';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name] || ''}</svg>`;
}
