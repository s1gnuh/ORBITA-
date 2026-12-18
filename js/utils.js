/* ORBITA — shared helpers */

export const qs = (selector, root = document) => root.querySelector(selector);
export const qsa = (selector, root = document) => [...root.querySelectorAll(selector)];

/* Builds an element without ever handing database text to innerHTML.
 * `text` is always set via textContent, so content authored in the admin
 * interface cannot inject markup into a student's page. */
export function el(tag, { className, text, attrs, children } = {}) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === false || value === null || value === undefined) continue;
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  if (children) {
    for (const child of children.flat()) {
      if (child) node.append(child);
    }
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/* Renders admin-authored lesson text as paragraphs. Blank lines separate
 * paragraphs; nothing is interpreted as markup. */
export function renderParagraphs(target, text) {
  clear(target);
  const blocks = String(text ?? '')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);
  for (const block of blocks) {
    target.append(el('p', { text: block }));
  }
  return blocks.length;
}

export function param(name, search = window.location.search) {
  return new URLSearchParams(search).get(name);
}

export function setMessage(node, text, variant = 'error') {
  if (!node) return;
  node.textContent = text ?? '';
  node.hidden = !text;
  node.className = text ? `alert alert--${variant}` : 'alert';
}

export function setBusy(button, busy, busyLabel = 'Đang xử lý…') {
  if (!button) return;
  if (busy) {
    button.dataset.label = button.textContent;
    button.textContent = busyLabel;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  } else {
    if (button.dataset.label) button.textContent = button.dataset.label;
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

export function formatDate(value) {
  if (!value) return '';
  return new Date(value).toLocaleDateString('vi-VN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDuration(minutes) {
  const total = Number(minutes);
  if (!Number.isFinite(total) || total <= 0) return '';
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (!hours) return `${mins} phút`;
  return mins ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
}

export function formatBytes(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function percent(done, total) {
  if (!total) return 0;
  return Math.round((done / total) * 100);
}

export function initials(name, email) {
  const source = (name || email || '').trim();
  if (!source) return '?';
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('');
}

export function validateFile(file, limit) {
  if (!file) return 'Hãy chọn một tệp trước.';
  if (!limit.mime.includes(file.type)) return 'Loại tệp này không được phép.';
  if (file.size > limit.bytes) {
    return `Tệp quá lớn. Tối đa ${Math.round(limit.bytes / 1024 / 1024)} MB.`;
  }
  return null;
}

export function skeletonList(count = 3, className = 'skeleton skeleton--card') {
  return Array.from({ length: count }, () => el('div', { className }));
}

export function emptyState(target, { title, text, action }) {
  clear(target);
  target.append(
    el('div', {
      className: 'empty',
      children: [
        el('p', { className: 'empty__title', text: title }),
        text ? el('p', { className: 'empty__text', text }) : null,
        action
          ? el('div', {
              className: 'empty__action',
              children: [
                el('a', {
                  className: 'btn btn--primary',
                  text: action.label,
                  attrs: { href: action.href },
                }),
              ],
            })
          : null,
      ],
    }),
  );
}

/* Lower-cases and strips accents (đ included), so "da nang" finds "Đà Nẵng". */
export const fold = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');

/* A score as a whole percentage; 0 when there is nothing to score against. */
export function scorePct(score, max) {
  return Number(max) > 0 ? Math.round((Number(score) / Number(max)) * 100) : 0;
}

export function byOrder(a, b) {
  return a.sort_order - b.sort_order || String(a.created_at).localeCompare(String(b.created_at));
}

/* The › at the end of a tappable row. */
export const chevron = () => el('span', { className: 'row__chevron', text: '›', attrs: { 'aria-hidden': 'true' } });
