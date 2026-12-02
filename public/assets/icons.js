// Icônes au trait (encre) et tampon postal, en SVG.

const svg = body => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  // Une photo : cadre, montagnes, soleil.
  souvenirs: svg('<rect x="4" y="6" width="24" height="20" rx="1.5"/><path d="M4 22l7-7 5 5 4-4 8 8"/><circle cx="21" cy="12" r="2.2"/>'),
  // Deux photos posées l'une sur l'autre.
  mixte: svg('<rect x="9" y="5" width="17" height="14" rx="1" transform="rotate(8 17 12)"/><rect x="5" y="12" width="17" height="14" rx="1" transform="rotate(-6 13 19)"/>'),
  // Boussole.
  where: svg('<circle cx="16" cy="16" r="11"/><path d="M19.5 12.5l-2.2 4.8-4.8 2.2 2.2-4.8z"/><path d="M16 3.5v2M16 26.5v2M3.5 16h2M26.5 16h2"/>'),
  // Calendrier.
  when: svg('<rect x="5" y="7" width="22" height="20" rx="1.5"/><path d="M5 13h22M11 4v5M21 4v5"/><path d="M10 18h3M15 18h3M20 18h2M10 22h3M15 22h3"/>'),
  // Sablier.
  chrono: svg('<path d="M9 4h14M9 28h14M10 4c0 7 12 7 12 12s-12 5-12 12M22 4c0 7-12 7-12 12s12 5 12 12"/><path d="M13 25h6"/>'),
  // Guirlande de fête.
  event: svg('<path d="M3 7c8 6 18 6 26 0"/><path d="M7 9.5l1.5 6 3-5M13.5 11.2l2.5 5.8 2.5-5.8M20.5 10.5l3 5 1.5-6"/>'),
  // Portrait dans un médaillon.
  who: svg('<ellipse cx="16" cy="16" rx="10" ry="12.5"/><circle cx="16" cy="13" r="3.6"/><path d="M9.5 24c1.5-4 4-5.5 6.5-5.5s5 1.5 6.5 5.5"/>'),
};

/** Tampon d'oblitération : texte circulaire (lieu) et date au centre. */
export function postmark(top, center, id) {
  const t = String(top || '').toUpperCase().slice(0, 22);
  const c = String(center || '');
  return `<svg class="postmark" viewBox="0 0 220 120" aria-hidden="true">
    <defs><path id="pm-${id}" d="M 25 62 A 35 35 0 1 1 95 62"/></defs>
    <circle cx="60" cy="60" r="52" fill="#fbf7ef" fill-opacity=".55" stroke="currentColor" stroke-width="3"/>
    <circle cx="60" cy="60" r="44" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <text font-size="${t.length > 14 ? 11 : 15}" font-weight="600" letter-spacing="1" fill="currentColor">
      <textPath href="#pm-${id}" startOffset="50%" text-anchor="middle">${escXml(t)}</textPath></text>
    <text x="60" y="${c ? 70 : 66}" text-anchor="middle" font-size="${c.length > 8 ? 17 : 22}" font-weight="700"
      fill="currentColor">${escXml(c || '✶')}</text>
    <path d="M60 84 l-4 6 h8z" fill="currentColor"/>
    ${[0, 1, 2, 3].map(i => `<path d="M118 ${36 + i * 16} q12 -7 24 0 t24 0 t24 0 t24 0" fill="none"
      stroke="currentColor" stroke-width="3"/>`).join('')}
  </svg>`;
}

function escXml(s) {
  return String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
}
