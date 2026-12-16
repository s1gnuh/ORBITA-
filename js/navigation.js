/* ORBITA — navigation
 *
 * The nav markup lives here rather than in each page, so the four sections stay
 * identical everywhere. It is a bottom tab bar on every screen size; on a
 * wide screen it sits at the foot of the centred app column.
 */

import { ROUTES } from './config.js';
import { el, qs, qsa } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/* Line icons, drawn on a 24px grid to match --bottom-nav sizing. */
const ICONS = {
  home: ['M3 10.2 12 3.6l9 6.6', 'M5.4 8.9V20h13.2V8.9', 'M9.8 20v-6.2h4.4V20'],
  explore: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M15.3 8.7l-2 4.6-4.6 2 2-4.6 4.6-2Z'],
  learning: [
    'M4 5.2A1.2 1.2 0 0 1 5.2 4h4.3A2.5 2.5 0 0 1 12 6.5V20a2 2 0 0 0-2-2H5.2A1.2 1.2 0 0 1 4 16.8V5.2Z',
    'M20 5.2A1.2 1.2 0 0 0 18.8 4h-4.3A2.5 2.5 0 0 0 12 6.5V20a2 2 0 0 1 2-2h4.8a1.2 1.2 0 0 0 1.2-1.2V5.2Z',
  ],
  profile: ['M12 11.4a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4Z', 'M4.8 20.4a7.2 7.2 0 0 1 14.4 0'],
  overview: ['M4 4h7v7H4V4Z', 'M13 4h7v4.6h-7V4Z', 'M13 10.6h7V20h-7v-9.4Z', 'M4 13h7v7H4v-7Z'],
  students: [
    'M9.2 11a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8Z',
    'M2.8 19.8a6.4 6.4 0 0 1 12.8 0',
    'M16.4 11.4a2.8 2.8 0 1 0 0-5.6',
    'M17.6 19.8h3.6a5 5 0 0 0-3.1-4.6',
  ],
  courses: ['M4 7.5h16V20H4V7.5Z', 'M6.5 4h11', 'M9 12h6', 'M9 15.5h4'],
  levels: ['M4 20h16', 'M6.5 20v-4', 'M11 20v-8', 'M15.5 20V8', 'M20 20V4.5'],
  bookmark: ['M6.5 4h11a1 1 0 0 1 1 1v15.2l-6.5-4.4-6.5 4.4V5a1 1 0 0 1 1-1Z'],
  check: ['M5 12.5l4.2 4.2L19 7'],
  play: ['M8 5.5v13l10.5-6.5L8 5.5Z'],
  chevron: ['M9.5 5.5 16 12l-6.5 6.5'],
  pencil: ['M4.5 19.5h4l10-10a2.8 2.8 0 0 0-4-4l-10 10v4Z', 'M13 7l4 4'],
  cards: ['M7 7.5h11a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 18 20H7a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 7 7.5Z', 'M8.5 4h10A2.5 2.5 0 0 1 21 6.5V15'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7.5V12l3 2'],
  target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z', 'M12 12.6a.6.6 0 1 0 0-1.2.6.6 0 0 0 0 1.2Z'],
  trophy: ['M8 4h8v5a4 4 0 0 1-8 0V4Z', 'M8 5.5H5.2a3 3 0 0 0 2.9 4', 'M16 5.5h2.8a3 3 0 0 1-2.9 4', 'M12 13v3.5', 'M8.5 20h7', 'M10 16.5h4V20h-4z'],
  star: ['M12 3.8l2.5 5.1 5.6.8-4 3.9.9 5.6L12 16.6l-5 2.6.9-5.6-4-3.9 5.6-.8L12 3.8Z'],
  bolt: ['M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z'],
  lock: ['M6.5 11h11v9h-11v-9Z', 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3'],
  headphones: ['M4 15v-3a8 8 0 0 1 16 0v3', 'M4 15h3v5H5.5A1.5 1.5 0 0 1 4 18.5V15Z', 'M20 15h-3v5h1.5a1.5 1.5 0 0 0 1.5-1.5V15Z'],
  mic: ['M12 14.5a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5.5a3 3 0 0 0 3 3Z', 'M6 11.5a6 6 0 0 0 12 0', 'M12 17.5V21', 'M9 21h6'],
  grammar: ['M5 6h14', 'M5 10.5h9', 'M5 15h14', 'M5 19.5h6'],
  stop: ['M7 7h10v10H7V7Z'],
  comet: ['M9 21a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z', 'M12.4 13.4 20 5.8', 'M10.3 11.6 15.2 6.7', 'M14.4 15.7l4.9-4.9'],
};

const STUDENT_NAV = [
  { key: 'home', label: 'Home', href: ROUTES.home, icon: 'home' },
  { key: 'explore', label: 'Explore', href: ROUTES.explore, icon: 'explore' },
  { key: 'my-learning', label: 'My Learning', href: ROUTES.myLearning, icon: 'learning' },
  { key: 'profile', label: 'Profile', href: ROUTES.profile, icon: 'profile' },
];

/* Administration is a separate interface with its own navigation. Leaving it
 * is a header action, which keeps this bar to four sections like the
 * student one. */
const ADMIN_NAV = [
  { key: 'admin-overview', label: 'Overview', href: '#overview', icon: 'overview' },
  { key: 'admin-courses', label: 'Chapters', href: '#courses', icon: 'courses' },
  { key: 'admin-levels', label: 'Levels', href: '#levels', icon: 'levels' },
  { key: 'admin-students', label: 'Students', href: '#students', icon: 'students' },
];

/* Line icon from the set above, drawn with currentColor. */
export function icon(name, className) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  if (className) svg.setAttribute('class', className);
  for (const d of ICONS[name] ?? []) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function navItem({ key, label, href, icon: iconName }, activeKey) {
  return el('a', {
    className: 'bottom-nav__item',
    attrs: {
      href,
      'data-key': key,
      ...(key === activeKey ? { 'aria-current': 'page' } : {}),
    },
    children: [el('span', { className: 'bottom-nav__icon', children: [icon(iconName)] }), el('span', { text: label })],
  });
}

/* The admin page switches views by hash without reloading, so it moves the
 * highlight itself. */
export function setActiveNav(key) {
  for (const item of qsa('.bottom-nav__item')) {
    if (item.dataset.key === key) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
}

/* Renders into <nav class="bottom-nav"> and marks the active item from
 * body[data-nav], falling back to body[data-page]. A page below a section,
 * such as a course under Explore, sets data-nav to its parent section. */
export function renderNav({ variant = 'student' } = {}) {
  const host = qs('.bottom-nav');
  if (!host) return;

  const items = variant === 'admin' ? ADMIN_NAV : STUDENT_NAV;
  const activeKey = document.body.dataset.nav || document.body.dataset.page;

  host.setAttribute('aria-label', variant === 'admin' ? 'Administration' : 'Sections');
  for (const item of items) {
    host.append(navItem(item, activeKey));
  }
}

/* Back control for pages that sit below a section, such as a lesson. */
export function initBackButton() {
  const button = qs('[data-action="back"]');
  if (!button) return;
  button.addEventListener('click', (event) => {
    event.preventDefault();
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.assign(ROUTES.home);
    }
  });
}
