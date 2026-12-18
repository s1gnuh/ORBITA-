/* ORBITA — administration toolkit
 *
 * Builders and helpers shared by the admin views in admin.js,
 * admin-content.js and admin-exercises.js. Nothing here touches the router
 * except through the hooks that admin.js registers.
 */

import { supabase, describeError } from './supabase.js';
import { UPLOAD_LIMITS } from './config.js';
import { qs, el, clear, setMessage, setBusy } from './utils.js';
import { confirmDialog, debounce } from './ui.js';

/* --- Router hooks -------------------------------------------------------
 * admin.js owns routing; views in other modules only need to repaint and
 * re-run the current view after an edit.
 */

let refreshHook = async () => {};

export function registerRefresh(fn) {
  refreshHook = fn;
}

export function refresh() {
  return refreshHook();
}

/* Replaces the view only if no newer navigation started meanwhile. */
export function paint(ctx, ...nodes) {
  if (ctx.stale()) return;
  clear(ctx.host);
  ctx.host.append(...nodes.filter(Boolean));
}

export function setTitle(text) {
  qs('#admin-title').textContent = text;
  document.title = `${text} · Quản trị ORBITA`;
}

/* Editors that were open before a refresh stay open after it, so saving one
 * vocabulary entry does not collapse the one being typed into next. */
const expanded = new Set();

export function collapsible(key, editor, toggle) {
  editor.hidden = !expanded.has(key);
  toggle.setAttribute('aria-expanded', String(!editor.hidden));
  toggle.addEventListener('click', () => {
    editor.hidden = !editor.hidden;
    if (editor.hidden) expanded.delete(key);
    else expanded.add(key);
    toggle.setAttribute('aria-expanded', String(!editor.hidden));
  });
}

export function expand(key) {
  expanded.add(key);
}

/* --- Builders ----------------------------------------------------------- */

let fieldCount = 0;

export function formMessage() {
  return el('p', { className: 'alert', attrs: { hidden: true, role: 'status' } });
}

export function intro(eyebrow, heading, lead) {
  return el('div', {
    className: 'page-intro',
    children: [
      el('span', { className: 'page-intro__eyebrow', text: eyebrow }),
      el('h1', { className: 'page-intro__title', text: heading }),
      lead ? el('p', { className: 'page-intro__lead', text: lead }) : null,
    ],
  });
}

export function sectionHead(text, action) {
  return el('div', {
    className: 'section__head',
    children: [el('h2', { className: 'section__title', text }), action ?? null],
  });
}

export function backLink(href, label) {
  return el('a', { className: 'back-link', attrs: { href }, text: `← ${label}` });
}

export function field(label, control, hint) {
  if (!control.id) control.id = `field-${++fieldCount}`;
  return el('div', {
    className: 'field',
    children: [
      el('label', { className: 'field__label', text: label, attrs: { for: control.id } }),
      control,
      hint ? el('p', { className: 'field__hint', text: hint }) : null,
    ],
  });
}

export function textInput(name, value, attrs = {}) {
  const input = el('input', { className: 'input', attrs: { name, type: 'text', ...attrs } });
  input.value = value ?? '';
  return input;
}

export function textArea(name, value, rows = 4) {
  const area = el('textarea', { className: 'textarea', attrs: { name, rows } });
  area.value = value ?? '';
  return area;
}

export function selectInput(name, options, value) {
  const select = el('select', { className: 'select', attrs: { name } });
  for (const option of options) {
    select.append(el('option', { text: option.label, attrs: { value: option.value } }));
  }
  select.value = value ?? '';
  return select;
}

export function checkbox(label, checked) {
  const input = el('input', { attrs: { type: 'checkbox' } });
  input.checked = Boolean(checked);
  const node = el('label', { className: 'checkbox', children: [input, el('span', { text: label })] });
  return { node, input };
}

export function button(text, variant = 'secondary', attrs = {}) {
  return el('button', { className: `btn btn--${variant}`, text, attrs: { type: 'button', ...attrs } });
}

export function smallButton(text, variant = 'quiet', attrs = {}) {
  const node = button(text, variant, attrs);
  node.classList.add('btn--sm');
  return node;
}

export function deleteButton(text = 'Xóa') {
  const node = smallButton(text, 'quiet');
  node.classList.add('btn--quiet-danger');
  return node;
}

export function iconButton(symbol, label, disabled) {
  return el('button', {
    className: 'icon-btn',
    text: symbol,
    attrs: { type: 'button', 'aria-label': label, title: label, disabled },
  });
}

export function levelChip(code) {
  return el('span', { className: 'level-chip', text: code, attrs: { 'data-level': code } });
}

export function stat(value, label, sub) {
  return el('div', {
    className: 'stat',
    children: [
      el('p', { className: 'stat__value', text: value }),
      el('p', { className: 'stat__label', text: label }),
      sub ? el('p', { className: 'stat__sub', text: sub }) : null,
    ],
  });
}

export function actions(...nodes) {
  return el('div', { className: 'form-actions', children: nodes });
}

/* A one-field form for adding something by title. */
export function inlineCreate(placeholder, label, onCreate) {
  const message = formMessage();
  const input = textInput('title', '', { placeholder, maxlength: 160, 'aria-label': placeholder });
  const submit = button(label, 'secondary', { type: 'submit' });
  const form = el('form', {
    className: 'stack stack--tight',
    attrs: { novalidate: true },
    children: [message, el('div', { className: 'inline-form', children: [input, submit] })],
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = input.value.trim();
    if (!title) {
      setMessage(message, 'Hãy nhập tiêu đề trước.');
      return;
    }
    setBusy(submit, true, 'Đang thêm…');
    try {
      await onCreate(title);
    } catch (error) {
      setBusy(submit, false);
      setMessage(message, describeError(error));
    }
  });
  return form;
}

export function dangerZone(label, explanation, action) {
  const message = formMessage();
  const trigger = button(label, 'danger');
  trigger.addEventListener('click', async () => {
    if (!(await confirmDelete(`${label}?`, explanation, label))) return;
    setBusy(trigger, true, 'Đang xóa…');
    try {
      await action();
    } catch (error) {
      setBusy(trigger, false);
      setMessage(message, describeError(error));
    }
  });
  return el('section', {
    className: 'danger-zone stack',
    children: [
      el('h2', { className: 'section__title', text: 'Vùng nguy hiểm' }),
      el('p', { className: 'text-muted text-sm', text: explanation }),
      message,
      actions(trigger),
    ],
  });
}

/* Wraps an async click handler with busy state and error reporting. */
export function onAction(trigger, message, busyLabel, handler) {
  trigger.addEventListener('click', async () => {
    setMessage(message, '');
    setBusy(trigger, true, busyLabel);
    try {
      await handler();
    } catch (error) {
      setMessage(message, describeError(error));
    } finally {
      if (trigger.isConnected) setBusy(trigger, false);
    }
  });
}

/* Wraps an async submit handler the same way. The handler may return a
 * string to show as a success message. */
export function onSubmit(form, submit, message, busyLabel, handler) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(message, '');
    setBusy(submit, true, busyLabel);
    try {
      const done = await handler();
      if (typeof done === 'string' && form.isConnected) setMessage(message, done, 'success');
    } catch (error) {
      if (form.isConnected) setMessage(message, error.userMessage ?? describeError(error));
    } finally {
      if (submit.isConnected) setBusy(submit, false);
    }
  });
}

/* A validation failure the admin can fix, as opposed to a server error. */
export function invalid(text) {
  const error = new Error(text);
  error.userMessage = text;
  return error;
}

/* --- Ordering -----------------------------------------------------------
 * Rows are created with sort_order = list length, but deletions or an old
 * default can leave gaps and ties. Rewriting the list as 0..n-1 on every move
 * keeps the order total without a separate repair step.
 */

export function moved(items, index, delta) {
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item);
  return next;
}

export async function persistOrder(table, items) {
  const writes = items
    .map((item, index) => ({ item, index }))
    .filter(({ item, index }) => item.sort_order !== index)
    .map(({ item, index }) => supabase.from(table).update({ sort_order: index }).eq('id', item.id));
  const results = await Promise.all(writes);
  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;
}

export async function reorder(table, items, index, delta, message) {
  const target = index + delta;
  if (target < 0 || target >= items.length) return;
  try {
    await persistOrder(table, moved(items, index, delta));
    await refresh();
  } catch (error) {
    setMessage(message, describeError(error));
  }
}

export function orderButtons(table, items, index, message, noun) {
  const up = iconButton('↑', `Chuyển ${noun} lên`, index === 0);
  const down = iconButton('↓', `Chuyển ${noun} xuống`, index === items.length - 1);
  up.addEventListener('click', () => reorder(table, items, index, -1, message));
  down.addEventListener('click', () => reorder(table, items, index, 1, message));
  return [up, down];
}

/* --- Storage ------------------------------------------------------------
 * Deleting a row cascades through the database but never through Storage, so
 * file paths are collected first and removed after the row is gone. Row
 * first: a failed file removal leaves an invisible orphan, whereas the reverse
 * order could leave content pointing at a file that no longer exists.
 */

/* Browsers report some audio under legacy names that the bucket would refuse. */
const MIME_ALIASES = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
};

export function normalizedMime(file) {
  return MIME_ALIASES[file.type] ?? file.type;
}

export function kindFromMime(mime) {
  if (UPLOAD_LIMITS.image.mime.includes(mime)) return 'image';
  if (UPLOAD_LIMITS.pdf.mime.includes(mime)) return 'pdf';
  if (UPLOAD_LIMITS.audio.mime.includes(mime)) return 'audio';
  return null;
}

/* supabase-js sends a File as multipart, where the part carries the file's
 * own type, so applying an alias needs a re-typed copy. */
export function uploadBody(file, mime) {
  return mime === file.type ? file : new File([file], file.name, { type: mime });
}

/* Storage keys must be predictable ASCII. The original name is kept in a
 * column for display. */
export function storageName(name) {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'file';
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : '';
  return `${crypto.randomUUID()}-${base}${ext ? `.${ext}` : ''}`;
}

export async function removeFiles(bucket, paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return;
  const { error } = await supabase.storage.from(bucket).remove(list);
  if (error) console.warn('ORBITA: storage cleanup failed', error);
}

/* Every Storage path that hangs off these lessons: their attachments and the
 * pronunciation audio of their vocabulary. */
export async function lessonFilePaths(lessonIds) {
  if (!lessonIds.length) return [];
  const [attachments, vocabulary, tasks] = await Promise.all([
    supabase.from('lesson_attachments').select('storage_path').in('lesson_id', lessonIds),
    supabase.from('vocabulary').select('audio_path').in('lesson_id', lessonIds).not('audio_path', 'is', null),
    supabase.from('practice_tasks').select('audio_path').in('lesson_id', lessonIds).not('audio_path', 'is', null),
  ]);
  if (attachments.error) throw attachments.error;
  if (vocabulary.error) throw vocabulary.error;
  return [
    ...attachments.data.map((row) => row.storage_path),
    ...vocabulary.data.map((row) => row.audio_path),
    /* practice_tasks exists once migration 004 has run */
    ...(tasks.error ? [] : tasks.data.map((row) => row.audio_path)),
  ];
}

/* Destructive confirmations share one wording pattern: the question as the
 * title, the consequence as the body, a red action, and focus on Cancel. */
export function confirmDelete(title, body, confirmLabel = 'Xóa') {
  return confirmDialog({ title, body, confirmLabel, danger: true });
}

/* A search box that filters a list in place by its visible text. For lists
 * of a few hundred rows this is instant and needs no extra query. */
export function filterBox(list, { label, placeholder }) {
  const fold = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const input = el('input', {
    className: 'input search__input',
    attrs: { type: 'search', placeholder, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' },
  });
  const status = el('p', { className: 'text-subtle text-sm', attrs: { role: 'status', 'aria-live': 'polite' } });
  const empty = el('p', { className: 'empty__text filter-empty', text: 'Không có kết quả nào khớp.', attrs: { hidden: true } });
  input.addEventListener('input', debounce(() => {
    const words = fold(input.value.trim()).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const row of list.children) {
      const hit = words.every((word) => fold(row.textContent).includes(word));
      row.hidden = !hit;
      if (hit) shown += 1;
    }
    empty.hidden = shown > 0;
    status.textContent = words.length ? `Hiển thị ${shown}/${list.children.length}` : '';
  }, 150));
  return el('div', { className: 'search filter-box', attrs: { role: 'search' }, children: [input, status, empty] });
}
