/* ORBITA — administration
 *
 * One page, several views, switched by the URL hash so refresh and the back
 * button behave. Every write here is checked again by RLS: this interface is
 * convenience, the policies are the enforcement.
 *
 *   #overview          counts and recent learning activity
 *   #courses           every chapter (a course), drafts included
 *   #course/new        create a chapter
 *   #course/<id>       chapter details, cover, topics (modules) and lessons
 *   #lesson/<id>       lesson content, files, vocabulary, grammar, speaking
 *                      and writing tasks, exercises
 *
 * Course = chapter and module = topic in everything an admin reads; the
 * tables keep their names (migration 004).
 *   #exercise/<id>     exercise settings, questions, results (admin-exercises.js)
 *   #levels            the seven CEFR levels
 *   #students          accounts
 *   #student/<id>      one student's enrolments, progress and results
 */

import { supabase, describeError, coverUrl, openSigned } from './supabase.js';
import { BUCKETS, STORAGE_PATH, UPLOAD_LIMITS, CEFR_LEVELS, SKILLS, ROUTES, skillInfo } from './config.js';
import { confirmDialog } from './ui.js';
import { curriculumReady } from './path.js';
import { levelChip } from './progress.js';
import { requireAuth } from './auth.js';
import { renderNav, setActiveNav } from './navigation.js';
import {
  qs, el, clear, emptyState, setMessage, formatDate, formatDuration,
  formatBytes, validateFile, skeletonList, percent, scorePct,
} from './utils.js';
import {
  registerRefresh, paint, setTitle, collapsible, formMessage, intro, sectionHead, backLink,
  field, textInput, textArea, selectInput, checkbox, button, smallButton, deleteButton,
  stat, actions, inlineCreate, dangerZone, onSubmit, onAction, invalid,
  orderButtons, normalizedMime, kindFromMime, uploadBody, storageName, removeFiles,
  lessonFilePaths, confirmDelete, filterBox,
} from './admin-kit.js';
import {
  loadLessonVocabulary, vocabularySection, loadLessonGrammar, grammarSection,
  loadLessonTasks, tasksSection,
} from './admin-content.js';
import { loadLessonExercises, exercisesSection, viewExercise } from './admin-exercises.js';
import { duplicateLesson } from './admin-copy.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const VIEWS = [
  { pattern: /^#overview$/, nav: 'admin-overview', render: viewOverview },
  { pattern: /^#courses$/, nav: 'admin-courses', render: viewCourses },
  { pattern: new RegExp(`^#course/(new|${UUID})$`), nav: 'admin-courses', render: viewCourse },
  { pattern: new RegExp(`^#lesson/(${UUID})$`), nav: 'admin-courses', render: viewLesson },
  { pattern: new RegExp(`^#exercise/(${UUID})$`), nav: 'admin-courses', render: viewExercise },
  { pattern: /^#levels$/, nav: 'admin-levels', render: viewLevels },
  { pattern: /^#students$/, nav: 'admin-students', render: viewStudents },
  { pattern: new RegExp(`^#student/(${UUID})$`), nav: 'admin-students', render: viewStudent },
];

let me = null;
let renderId = 0;

export async function initAdmin() {
  ({ profile: me } = await requireAuth({ role: 'admin' }));
  renderNav({ variant: 'admin' });
  registerRefresh(() => route({ refresh: true }));
  window.addEventListener('hashchange', () => route());
  await route();
}

/* --- Routing ------------------------------------------------------------
 * A navigation clears the view and scrolls to the top. A refresh after an
 * edit keeps the scroll position, so reordering lesson 9 does not throw the
 * admin back to the top of the page.
 */

async function route({ refresh = false } = {}) {
  const hash = window.location.hash || '#overview';
  let view = null;
  let match = null;
  for (const candidate of VIEWS) {
    match = hash.match(candidate.pattern);
    if (match) {
      view = candidate;
      break;
    }
  }

  if (!view) {
    window.location.replace('#overview');
    return;
  }

  setActiveNav(view.nav);
  const id = ++renderId;
  const host = qs('#admin-view');
  const ctx = { host, stale: () => id !== renderId };

  /* A new view rises in; a refresh after an edit swaps in place. */
  host.toggleAttribute('data-enter', !refresh);
  if (!refresh) {
    clear(host);
    host.append(el('div', { className: 'stack', children: skeletonList(2) }));
    window.scrollTo(0, 0);
  }

  try {
    await view.render(ctx, ...match.slice(1));
  } catch (error) {
    if (ctx.stale()) return;
    clear(host);
    host.append(el('p', { className: 'alert alert--error', text: describeError(error) }));
  }
}

const refreshView = () => route({ refresh: true });

/* --- Overview ----------------------------------------------------------- */

async function viewOverview(ctx) {
  setTitle('Tổng quan');

  const count = (table, filter = (query) => query) =>
    filter(supabase.from(table).select('id', { count: 'exact', head: true }));

  const [students, courses, published, lessons, attempts, activity] = await Promise.all([
    count('profiles', (query) => query.eq('role', 'student')),
    count('courses'),
    count('courses', (query) => query.eq('is_published', true)),
    count('lessons'),
    count('exercise_attempts', (query) => query.not('submitted_at', 'is', null)),
    supabase
      .from('lesson_progress')
      .select('status, last_viewed_at, student_id, profiles(full_name, email), lessons(title)')
      .order('last_viewed_at', { ascending: false })
      .limit(10),
  ]);

  for (const result of [students, courses, published, lessons, attempts, activity]) {
    if (result.error) throw result.error;
  }

  const feed = el('div', { className: 'stack stack--tight' });
  if (!activity.data.length) {
    emptyState(feed, {
      title: 'Chưa có hoạt động học tập',
      text: 'Các bài học học viên mở và hoàn thành sẽ hiện ở đây.',
    });
  } else {
    for (const row of activity.data) {
      const who = row.profiles?.full_name || row.profiles?.email || 'Một học viên';
      feed.append(
        el('a', {
          className: 'row row--interactive',
          attrs: { href: `#student/${row.student_id}` },
          children: [
            el('div', {
              className: 'row__body',
              children: [
                el('p', { className: 'row__title', text: row.lessons?.title ?? 'Bài học' }),
                el('p', { className: 'row__sub', text: `${who} · ${formatDate(row.last_viewed_at)}` }),
              ],
            }),
            el('span', {
              className: `badge${row.status === 'completed' ? ' badge--success' : ''}`,
              text: row.status === 'completed' ? 'Đã hoàn thành' : 'Đã xem',
            }),
          ],
        }),
      );
    }
  }

  paint(
    ctx,
    intro('Tổng quan', 'Nội dung và tài khoản'),
    el('div', {
      className: 'stat-row stat-row--four section',
      children: [
        stat(String(students.count ?? 0), 'Học viên'),
        stat(String(courses.count ?? 0), 'Chương', `${published.count ?? 0} đã xuất bản`),
        stat(String(lessons.count ?? 0), 'Bài học'),
        stat(String(attempts.count ?? 0), 'Lượt làm bài', 'đã nộp'),
      ],
    }),
    el('section', { className: 'section', children: [sectionHead('Hoạt động gần đây'), feed] }),
  );
}

/* --- Courses list ------------------------------------------------------- */

async function viewCourses(ctx) {
  setTitle('Chương');

  const { data, error } = await supabase
    .from('courses')
    .select('id, title, is_published, estimated_minutes, sort_order, levels(code, sort_order), course_modules(count)');
  if (error) throw error;

  /* Path order: level, then the chapter's position in it. */
  data.sort(
    (a, b) =>
      (a.levels?.sort_order ?? 99) - (b.levels?.sort_order ?? 99) || a.sort_order - b.sort_order || a.title.localeCompare(b.title),
  );

  const list = el('div', { className: data.length ? 'list' : 'stack' });
  if (!data.length) {
    emptyState(list, {
      title: 'Chưa có chương nào',
      text: 'Hãy tạo chương đầu tiên của một cấp độ, rồi thêm chủ đề và bài học vào đó.',
      action: { label: 'Chương mới', href: '#course/new' },
    });
  } else {
    for (const course of data) {
      const modules = course.course_modules?.[0]?.count ?? 0;
      const meta = [`Chương ${course.sort_order + 1}`, `${modules} chủ đề`, formatDuration(course.estimated_minutes)]
        .filter(Boolean)
        .join(' · ');
      list.append(
        el('a', {
          className: 'row row--interactive',
          attrs: { href: `#course/${course.id}` },
          children: [
            course.levels ? levelChip(course.levels.code) : null,
            el('div', {
              className: 'row__body',
              children: [
                el('p', { className: 'row__title', text: course.title }),
                el('p', { className: 'row__sub', text: meta }),
              ],
            }),
            el('span', {
              className: `badge${course.is_published ? ' badge--success' : ''}`,
              text: course.is_published ? 'Đã xuất bản' : 'Bản nháp',
            }),
          ],
        }),
      );
    }
  }

  paint(
    ctx,
    el('div', {
      className: 'toolbar',
      children: [
        intro('Nội dung', 'Chương', 'Mỗi cấp độ là một lộ trình gồm các chương; mỗi chương có các chủ đề, mỗi chủ đề có các bài học. Bản nháp chỉ hiển thị ở đây.'),
        el('a', { className: 'btn btn--primary', text: 'Chương mới', attrs: { href: '#course/new' } }),
      ],
    }),
    data.length > 5 ? filterBox(list, { label: 'Tìm chương', placeholder: 'Tìm theo tiêu đề hoặc cấp độ' }) : null,
    list,
  );
}

/* --- Course editor ------------------------------------------------------ */

async function viewCourse(ctx, id) {
  const isNew = id === 'new';

  const [levelsResult, courseResult] = await Promise.all([
    supabase.from('levels').select('id, code, name').order('sort_order'),
    isNew
      ? Promise.resolve({ data: null, error: null })
      : supabase
          .from('courses')
          .select('id, title, description, objectives, cover_path, estimated_minutes, is_published, level_id, sort_order')
          .eq('id', id)
          .single(),
  ]);
  if (levelsResult.error) throw levelsResult.error;
  if (courseResult.error) throw courseResult.error;

  const course = courseResult.data;
  setTitle(isNew ? 'Chương mới' : course.title);

  if (!levelsResult.data.length) {
    paint(
      ctx,
      backLink('#courses', 'Tất cả các chương'),
      el('p', {
        className: 'alert alert--error',
        text: 'Chưa có cấp độ CEFR nào. Hãy chạy sql/seed.sql trong trình soạn SQL của Supabase trước.',
      }),
    );
    return;
  }

  if (isNew) {
    paint(ctx, backLink('#courses', 'Tất cả các chương'), courseForm(null, levelsResult.data));
    return;
  }

  const curriculum = await curriculumReady();
  const modules = await loadModules(course.id, curriculum);

  paint(
    ctx,
    backLink('#courses', 'Tất cả các chương'),
    el('a', {
      className: 'btn btn--secondary btn--sm section-gap',
      text: 'Xem như học viên',
      attrs: { href: `course.html?id=${course.id}`, target: '_blank', rel: 'noopener' },
    }),
    courseForm(course, levelsResult.data),
    coverSection(course),
    modulesSection(course, modules, curriculum),
    dangerZone(
      'Xóa chương',
      'Thao tác này xóa chương cùng mọi chủ đề, bài học, bài tập và tệp tải lên trong đó, cùng mọi kết quả của học viên gắn với chương. Không thể hoàn tác.',
      () => deleteCourse(course, modules),
    ),
  );
}

function courseForm(course, levels) {
  const message = formMessage();
  const title = textInput('title', course?.title, { maxlength: 160 });
  const level = selectInput(
    'level',
    [{ value: '', label: 'Chọn cấp độ' }, ...levels.map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` }))],
    course?.level_id,
  );
  const description = textArea('description', course?.description, 4);
  const objectives = textArea('objectives', course?.objectives, 4);
  const minutes = textInput('minutes', course?.estimated_minutes, {
    type: 'number', min: 1, step: 1, inputmode: 'numeric',
  });
  const position = textInput('position', course ? course.sort_order + 1 : 1, {
    type: 'number', min: 1, step: 1, inputmode: 'numeric',
  });
  const published = checkbox('Đã xuất bản — thuộc lộ trình của cấp độ và danh mục', course?.is_published);
  const save = button(course ? 'Lưu chương' : 'Tạo chương', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: course ? 'Chi tiết' : 'Chương mới' }),
      message,
      field('Tiêu đề', title),
      field('Cấp độ CEFR', level),
      field('Số thứ tự chương', position, 'Vị trí trong lộ trình của cấp độ: chương 1 mở trước, rồi đến chương 2, v.v.'),
      field('Mô tả', description),
      field('Mục tiêu học tập', objectives, 'Mỗi dòng một mục tiêu.'),
      field('Thời lượng dự kiến (phút)', minutes),
      published.node,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    const duration = minutes.value.trim() ? Number(minutes.value) : null;
    const place = Number(position.value);
    if (!(Number.isInteger(place) && place > 0)) throw invalid('Số thứ tự chương phải là số nguyên từ 1 trở lên.');
    const payload = {
      sort_order: place - 1,
      title: title.value.trim(),
      level_id: level.value || null,
      description: description.value.trim() || null,
      objectives: objectives.value.trim() || null,
      estimated_minutes: duration,
      is_published: published.input.checked,
    };

    if (!payload.title) throw invalid('Hãy đặt tiêu đề cho chương.');
    if (!payload.level_id) throw invalid('Hãy chọn cấp độ CEFR.');
    if (duration !== null && !(Number.isInteger(duration) && duration > 0)) {
      throw invalid('Thời lượng phải là số phút nguyên.');
    }

    if (!course) {
      const { data, error } = await supabase
        .from('courses')
        .insert({ ...payload, created_by: me.id })
        .select('id')
        .single();
      if (error) throw error;
      window.location.hash = `#course/${data.id}`;
      return null;
    }

    const { error } = await supabase.from('courses').update(payload).eq('id', course.id);
    if (error) throw error;
    setTitle(payload.title);
    return 'Đã lưu.';
  });

  return form;
}

function coverSection(course) {
  const message = formMessage();
  let current = course.cover_path;

  const preview = el('img', { className: 'cover-preview', attrs: { alt: '', hidden: !current } });
  if (current) preview.src = coverUrl(current);
  const empty = el('p', { className: 'cover-empty', text: 'Chưa có ảnh bìa.', attrs: { hidden: Boolean(current) } });
  const file = el('input', {
    className: 'file-input',
    attrs: { type: 'file', accept: UPLOAD_LIMITS.cover.mime.join(','), 'aria-label': 'Tệp ảnh bìa' },
  });
  const upload = button(current ? 'Thay ảnh bìa' : 'Tải ảnh bìa lên');
  const remove = button('Gỡ ảnh bìa', 'quiet', { hidden: !current });

  const show = (path) => {
    current = path;
    preview.hidden = !path;
    empty.hidden = Boolean(path);
    remove.hidden = !path;
    upload.textContent = path ? 'Thay ảnh bìa' : 'Tải ảnh bìa lên';
    upload.dataset.label = upload.textContent;
    if (path) preview.src = coverUrl(path);
    else preview.removeAttribute('src');
  };

  onAction(upload, message, 'Đang tải lên…', async () => {
    const chosen = file.files[0];
    const problem = validateFile(chosen, UPLOAD_LIMITS.cover);
    if (problem) throw invalid(problem);

    const path = STORAGE_PATH.cover(course.id, storageName(chosen.name));
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.covers)
      .upload(path, chosen, { contentType: chosen.type, upsert: false });
    if (uploadError) throw uploadError;

    const { error } = await supabase.from('courses').update({ cover_path: path }).eq('id', course.id);
    if (error) {
      await removeFiles(BUCKETS.covers, [path]);
      throw error;
    }

    await removeFiles(BUCKETS.covers, [current]);
    show(path);
    file.value = '';
    setMessage(message, 'Đã cập nhật ảnh bìa.', 'success');
  });

  onAction(remove, message, 'Đang gỡ…', async () => {
    if (!(await confirmDelete('Gỡ ảnh bìa?', 'Chương sẽ dùng lại ảnh bìa theo màu của cấp độ.', 'Gỡ'))) return;
    const { error } = await supabase.from('courses').update({ cover_path: null }).eq('id', course.id);
    if (error) throw error;
    await removeFiles(BUCKETS.covers, [current]);
    show(null);
    setMessage(message, 'Đã gỡ ảnh bìa.', 'success');
  });

  return el('section', {
    className: 'card stack section',
    children: [
      el('h2', { className: 'section__title', text: 'Ảnh bìa' }),
      message,
      preview,
      empty,
      field('Tệp ảnh', file, 'PNG, JPEG hoặc WebP, tối đa 5 MB. Hiển thị tỉ lệ 16:9.'),
      actions(upload, remove),
    ],
  });
}

async function loadModules(courseId, curriculum = false) {
  const { data, error } = await supabase
    .from('course_modules')
    .select(curriculum
      ? 'id, title, description, subject, assessment_exercise_id, sort_order, lessons(id, title, is_published, sort_order, skill, exercises(id, title, kind))'
      : 'id, title, description, sort_order, lessons(id, title, is_published, sort_order)')
    .eq('course_id', courseId)
    .order('sort_order')
    .order('created_at');
  if (error) throw error;
  for (const module of data) {
    module.lessons.sort((a, b) => a.sort_order - b.sort_order);
  }
  return data;
}

function modulesSection(course, modules, curriculum) {
  const message = formMessage();
  const list = el('div', { className: 'stack' });

  if (!modules.length) {
    list.append(
      el('p', {
        className: 'text-muted text-sm',
        text: 'Chưa có chủ đề nào. Một chương được chia thành các chủ đề, mỗi chủ đề gồm các bài học.',
      }),
    );
  }
  modules.forEach((module, index) => list.append(moduleCard(module, index, modules, message, curriculum)));

  const add = inlineCreate('Tiêu đề chủ đề mới', 'Thêm chủ đề', async (title) => {
    const { error } = await supabase
      .from('course_modules')
      .insert({ course_id: course.id, title, sort_order: modules.length });
    if (error) throw error;
    await refreshView();
  });

  return el('section', {
    className: 'section stack',
    children: [sectionHead('Chủ đề và bài học'), message, list, add],
  });
}

function moduleCard(module, index, modules, message, curriculum) {
  const edit = smallButton('Sửa');
  const remove = deleteButton();
  const editor = moduleEditor(module, curriculum);
  collapsible(`module:${module.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    const lessonCount = module.lessons.length;
    const ok = await confirmDelete(
      `Xóa “${module.title}”?`,
      lessonCount
        ? `${lessonCount} bài học của chủ đề, cùng tệp, bài tập và kết quả của học viên cũng bị xóa. Không thể hoàn tác.`
        : 'Chủ đề này đang trống.',
    );
    if (!ok) return;

    const paths = await lessonFilePaths(module.lessons.map((lesson) => lesson.id));
    const { error } = await supabase.from('course_modules').delete().eq('id', module.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, paths);
    await refreshView();
  });

  const lessons = el('ol', { className: 'lesson-list', attrs: { role: 'list' } });
  module.lessons.forEach((lesson, lessonIndex) => {
    lessons.append(lessonRow(lesson, lessonIndex, module.lessons, message));
  });

  /* An empty topic can start from the suggested sequence: one draft lesson
   * per stage, titled by stage, with nothing in it. */
  const sequence = curriculum && !module.lessons.length ? smallButton('Thêm chuỗi bài học chuẩn', 'secondary') : null;
  if (sequence) {
    onAction(sequence, message, 'Đang thêm…', async () => {
      const rows = SKILLS.map((skill, i) => ({ module_id: module.id, title: skill.long, skill: skill.key, sort_order: i, is_published: false }));
      const { error } = await supabase.from('lessons').insert(rows);
      if (error) throw error;
      await refreshView();
    });
  }
  const assessment = curriculum && module.assessment_exercise_id
    ? module.lessons.flatMap((l) => l.exercises ?? []).find((x) => x.id === module.assessment_exercise_id)
    : null;

  const addLesson = inlineCreate('Bài học mới', 'Thêm bài học', async (title) => {
    /* New lessons start as drafts so a half-written lesson never reaches a
     * student in an already published course. */
    const { data, error } = await supabase
      .from('lessons')
      .insert({ module_id: module.id, title, sort_order: module.lessons.length, is_published: false })
      .select('id')
      .single();
    if (error) throw error;
    window.location.hash = `#lesson/${data.id}`;
  });

  return el('article', {
    className: 'card module',
    children: [
      el('div', {
        className: 'module__head',
        children: [
          el('div', {
            className: 'module__heading',
            children: [
              el('p', { className: 'module__eyebrow', text: `Chủ đề ${index + 1}${module.subject ? ` · ${module.subject}` : ''}` }),
              el('h3', { className: 'module__title', text: module.title }),
            ],
          }),
          ...orderButtons('course_modules', modules, index, message, 'chủ đề'),
        ],
      }),
      module.description ? el('p', { className: 'text-muted text-sm', text: module.description }) : null,
      curriculum
        ? el('p', {
            className: `text-sm ${assessment ? 'text-muted' : 'text-subtle'}`,
            text: assessment
              ? `Đánh giá cuối: ${assessment.title}. Học viên vượt qua bài này để mở chủ đề tiếp theo.`
              : 'Không có đánh giá cuối: chủ đề tiếp theo mở khi mọi bài học ở đây đã hoàn thành.',
          })
        : null,
      actions(edit, remove),
      editor,
      module.lessons.length
        ? lessons
        : el('p', { className: 'text-subtle text-sm', text: 'Chủ đề này chưa có bài học nào.' }),
      sequence,
      addLesson,
    ],
  });
}

function moduleEditor(module, curriculum) {
  const message = formMessage();
  const title = textInput('title', module.title, { maxlength: 160 });
  const subject = curriculum ? textInput('subject', module.subject, { maxlength: 80, placeholder: 'Gia đình, Ẩm thực, Du lịch…' }) : null;
  const description = textArea('description', module.description, 2);
  const exercises = curriculum ? module.lessons.flatMap((l) => (l.exercises ?? []).map((x) => ({ ...x, lesson: l.title }))) : [];
  const assessment = curriculum
    ? selectInput(
        'assessment',
        [
          { value: '', label: 'Không có — mở chủ đề tiếp theo khi mọi bài học đã xong' },
          ...exercises.map((x) => ({ value: x.id, label: `${x.title} (${x.kind === 'test' ? 'bài kiểm tra' : 'bài tập'} trong “${x.lesson}”)` })),
        ],
        module.assessment_exercise_id,
      )
    : null;
  const save = smallButton('Lưu chủ đề', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'module__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Tiêu đề chủ đề', title),
      subject ? field('Chủ điểm', subject, 'Chủ đề nói về điều gì, hiển thị trên lộ trình.') : null,
      field('Mô tả', description),
      assessment
        ? field('Đánh giá cuối', assessment, exercises.length
          ? 'Vượt qua bài này (đạt điểm đạt của bài) sẽ mở chủ đề tiếp theo. Thường là một bài kiểm tra trong bài Ôn tập.'
          : 'Hãy thêm một bài tập hoặc bài kiểm tra vào một bài học của chủ đề này để chọn ở đây.')
        : null,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    if (!title.value.trim()) throw invalid('Chủ đề cần có tiêu đề.');
    const payload = { title: title.value.trim(), description: description.value.trim() || null };
    if (curriculum) {
      payload.subject = subject.value.trim() || null;
      payload.assessment_exercise_id = assessment.value || null;
    }
    const { error } = await supabase
      .from('course_modules')
      .update(payload)
      .eq('id', module.id);
    if (error) throw error;
    await refreshView();
    return 'Đã lưu.';
  });
  return form;
}

function lessonRow(lesson, index, lessons, message) {
  return el('li', {
    className: 'row',
    children: [
      el('a', {
        className: 'row__body',
        attrs: { href: `#lesson/${lesson.id}` },
        children: [
          el('p', { className: 'row__title', text: lesson.title }),
          el('p', { className: 'row__sub', text: [`Bài ${index + 1}`, skillInfo(lesson.skill)?.long].filter(Boolean).join(' · ') }),
        ],
      }),
      lesson.is_published ? null : el('span', { className: 'badge badge--warning', text: 'Bản nháp' }),
      ...orderButtons('lessons', lessons, index, message, 'bài học'),
    ],
  });
}

async function deleteCourse(course, modules) {
  const lessonIds = modules.flatMap((module) => module.lessons.map((lesson) => lesson.id));
  const paths = await lessonFilePaths(lessonIds);
  const { error } = await supabase.from('courses').delete().eq('id', course.id);
  if (error) throw error;
  await removeFiles(BUCKETS.media, paths);
  await removeFiles(BUCKETS.covers, [course.cover_path]);
  window.location.hash = '#courses';
}

/* --- Lesson editor ------------------------------------------------------ */

async function viewLesson(ctx, id) {
  const curriculum = await curriculumReady();
  const [lessonResult, attachmentsResult, vocabulary, grammar, exercises, tasks] = await Promise.all([
    supabase
      .from('lessons')
      .select(`id, title, description, content, is_published, ${curriculum ? 'skill, ' : ''}module_id, course_modules(id, title, course_id, courses(id, title, level_id))`)
      .eq('id', id)
      .single(),
    supabase
      .from('lesson_attachments')
      .select('id, kind, storage_path, file_name, mime_type, size_bytes, title, transcript, sort_order')
      .eq('lesson_id', id)
      .order('sort_order')
      .order('created_at'),
    loadLessonVocabulary(id, curriculum),
    loadLessonGrammar(id),
    loadLessonExercises(id),
    curriculum ? loadLessonTasks(id) : Promise.resolve(null),
  ]);
  if (lessonResult.error) throw lessonResult.error;
  if (attachmentsResult.error) throw attachmentsResult.error;

  const lesson = lessonResult.data;
  const module = lesson.course_modules;
  const course = module?.courses;
  setTitle(lesson.title);

  paint(
    ctx,
    backLink(`#course/${course.id}`, course.title),
    el('p', { className: 'text-muted text-sm section-gap', text: `Chủ đề: ${module.title}` }),
    curriculum ? null : el('p', {
      className: 'alert alert--info section-gap',
      text: 'Hãy chạy sql/migrations/004_cefr_curriculum.sql để thêm kỹ năng cho bài học, bài tập nói và viết, ví dụ tiếng Việt và cụm từ đi cùng.',
    }),
    lessonTools(lesson, curriculum),
    el('nav', {
      className: 'jump-links section-gap',
      attrs: { 'aria-label': 'Các phần của bài học' },
      children: [
        ['#lesson-content', 'Nội dung'],
        ['#lesson-files', 'Tệp'],
        ['#lesson-vocabulary', 'Từ vựng'],
        ['#lesson-grammar', 'Ngữ pháp'],
        tasks ? ['#lesson-tasks', 'Nói và viết'] : null,
        ['#lesson-exercises', 'Bài tập'],
      ].filter(Boolean).map(([target, label]) => jumpLink(target, label)),
    }),
    anchor('lesson-content', lessonForm(lesson, curriculum)),
    anchor('lesson-files', attachmentsSection(lesson, attachmentsResult.data)),
    anchor('lesson-vocabulary', vocabularySection(lesson, course.level_id, vocabulary, curriculum)),
    anchor('lesson-grammar', grammarSection(lesson, course.level_id, grammar)),
    tasks ? anchor('lesson-tasks', tasksSection(lesson, tasks)) : null,
    anchor('lesson-exercises', exercisesSection(lesson, exercises)),
    dangerZone(
      'Xóa bài học',
      'Thao tác này xóa bài học cùng tệp, từ vựng, ngữ pháp, bài tập và mọi kết quả của học viên. Không thể hoàn tác.',
      async () => {
        const paths = await lessonFilePaths([lesson.id]);
        const { error } = await supabase.from('lessons').delete().eq('id', lesson.id);
        if (error) throw error;
        await removeFiles(BUCKETS.media, paths);
        window.location.hash = `#course/${course.id}`;
      },
    ),
  );
}

/* Open the lesson the way a student sees it, or make a draft copy of it. */
function lessonTools(lesson, curriculum) {
  const message = formMessage();
  const preview = el('a', {
    className: 'btn btn--secondary btn--sm',
    text: 'Xem như học viên',
    attrs: { href: `${ROUTES.lesson}?id=${lesson.id}`, target: '_blank', rel: 'noopener' },
  });
  const copy = smallButton('Nhân đôi bài học', 'secondary');
  onAction(copy, message, 'Đang nhân đôi…', async () => {
    const ok = await confirmDialog({
      title: 'Nhân đôi bài học này?',
      body: 'Bản sao là bản nháp ở cuối chủ đề, gồm nội dung, từ vựng, ngữ pháp, bài tập nói và viết, bài tập cùng câu hỏi. Tệp đính kèm và âm thanh không được sao chép.',
      confirmLabel: 'Nhân đôi',
    });
    if (!ok) return;
    const id = await duplicateLesson(lesson.id, curriculum);
    window.location.hash = `#lesson/${id}`;
  });
  return el('div', { className: 'section-gap stack stack--tight', children: [message, actions(preview, copy)] });
}

/* The lesson editor is long; these jump within it without touching the
 * hash, which drives routing. */
function jumpLink(target, label) {
  const link = el('a', { className: 'chip', text: label, attrs: { href: target } });
  link.addEventListener('click', (event) => {
    event.preventDefault();
    document.getElementById(target.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  return link;
}

function anchor(id, node) {
  node.id = id;
  node.classList.add('scroll-target');
  return node;
}

function lessonForm(lesson, curriculum) {
  const message = formMessage();
  const title = textInput('title', lesson.title, { maxlength: 160 });
  const skill = curriculum
    ? selectInput('skill', [{ value: '', label: 'Chưa đặt' }, ...SKILLS.map((s) => ({ value: s.key, label: s.long }))], lesson.skill)
    : null;
  const description = textArea('description', lesson.description, 2);
  const content = textArea('content', lesson.content, 14);
  content.classList.add('textarea--prose');
  const published = checkbox('Đã xuất bản — học viên đã đăng ký xem được', lesson.is_published);
  const save = button('Lưu bài học', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: 'Bài học' }),
      message,
      field('Tiêu đề', title),
      skill ? field('Kỹ năng', skill, 'Vị trí của bài trong chủ đề. Hiển thị trên lộ trình và được tính vào tiến độ theo kỹ năng của học viên.') : null,
      field('Mô tả ngắn', description),
      field(
        'Nội dung bài học',
        content,
        'Văn bản thuần — bài đọc cũng nhập ở đây. Cách nhau một dòng trống giữa các đoạn.',
      ),
      published.node,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    if (!title.value.trim()) throw invalid('Bài học cần có tiêu đề.');
    const { error } = await supabase
      .from('lessons')
      .update({
        title: title.value.trim(),
        description: description.value.trim() || null,
        content: content.value.trim() || null,
        is_published: published.input.checked,
        ...(skill ? { skill: skill.value || null } : {}),
      })
      .eq('id', lesson.id);
    if (error) throw error;
    setTitle(title.value.trim());
    return 'Đã lưu.';
  });
  return form;
}

const KIND_LABEL = { image: 'Hình ảnh', pdf: 'PDF', audio: 'Âm thanh' };

function attachmentsSection(lesson, attachments) {
  const message = formMessage();
  const list = el('div', { className: 'stack stack--tight' });

  if (!attachments.length) {
    list.append(el('p', { className: 'text-muted text-sm', text: 'Bài học này chưa có tệp nào.' }));
  }
  attachments.forEach((attachment, index) => {
    list.append(attachmentRow(attachment, index, attachments, message));
  });

  const file = el('input', {
    className: 'file-input',
    attrs: {
      type: 'file',
      'aria-label': 'Tệp của bài học',
      accept: [...UPLOAD_LIMITS.image.mime, ...UPLOAD_LIMITS.pdf.mime, ...UPLOAD_LIMITS.audio.mime,
        '.mp3', '.m4a', '.wav'].join(','),
    },
  });
  const title = textInput('title', '', { maxlength: 160, placeholder: 'Tùy chọn — mặc định là tên tệp' });
  const upload = button('Tải tệp lên', 'primary');

  onAction(upload, message, 'Đang tải lên…', async () => {
    const chosen = file.files[0];
    if (!chosen) throw invalid('Hãy chọn một tệp trước.');

    const mime = normalizedMime(chosen);
    const kind = kindFromMime(mime);
    if (!kind) throw invalid('Hãy tải lên hình ảnh (PNG, JPEG, WebP), PDF hoặc âm thanh (MP3, M4A, OGG, WAV, WebM).');
    const problem = validateFile({ type: mime, size: chosen.size }, UPLOAD_LIMITS[kind]);
    if (problem) throw invalid(problem);

    const path = STORAGE_PATH.lesson(lesson.id, storageName(chosen.name));
    const { error: uploadError } = await supabase.storage
      .from(BUCKETS.media)
      .upload(path, uploadBody(chosen, mime), { contentType: mime, upsert: false });
    if (uploadError) throw uploadError;

    const { error } = await supabase.from('lesson_attachments').insert({
      lesson_id: lesson.id,
      kind,
      storage_path: path,
      file_name: chosen.name,
      mime_type: mime,
      size_bytes: chosen.size,
      title: title.value.trim() || null,
      sort_order: attachments.length,
    });
    if (error) {
      await removeFiles(BUCKETS.media, [path]);
      throw error;
    }
    await refreshView();
  });

  return el('section', {
    className: 'card stack section',
    children: [
      el('h2', { className: 'section__title', text: 'Tệp' }),
      el('p', {
        className: 'text-muted text-sm',
        text: 'Hình ảnh và âm thanh hiển thị ngay trong bài học; PDF mở riêng. Hình ảnh tối đa 5 MB, PDF tối đa 20 MB, âm thanh tối đa 50 MB. Chỉ học viên đã đăng ký mới mở được.',
      }),
      message,
      list,
      el('div', {
        className: 'upload-box stack',
        children: [field('Tệp', file), field('Tiêu đề', title), actions(upload)],
      }),
    ],
  });
}

function attachmentRow(attachment, index, attachments, message) {
  const open = smallButton('Mở');
  open.addEventListener('click', () => openSigned(BUCKETS.media, attachment.storage_path, message));
  const edit = smallButton('Sửa');
  const remove = deleteButton();
  const editor = attachmentEditor(attachment);
  collapsible(`attachment:${attachment.id}`, editor, edit);

  onAction(remove, message, '…', async () => {
    if (!(await confirmDelete(`Xóa “${attachment.title || attachment.file_name}”?`, 'Tệp sẽ bị gỡ khỏi bài học và khỏi bộ lưu trữ.'))) return;
    const { error } = await supabase.from('lesson_attachments').delete().eq('id', attachment.id);
    if (error) throw error;
    await removeFiles(BUCKETS.media, [attachment.storage_path]);
    await refreshView();
  });

  const detail = [attachment.title ? attachment.file_name : null, formatBytes(attachment.size_bytes)]
    .filter(Boolean)
    .join(' · ');

  return el('article', {
    className: 'entry',
    children: [
      el('div', {
        className: 'entry__head',
        children: [
          el('span', { className: 'badge', text: KIND_LABEL[attachment.kind] ?? attachment.kind }),
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: attachment.title || attachment.file_name }),
              detail ? el('p', { className: 'row__sub', text: detail }) : null,
            ],
          }),
          ...orderButtons('lesson_attachments', attachments, index, message, 'tệp'),
        ],
      }),
      actions(open, edit, remove),
      editor,
    ],
  });
}

function attachmentEditor(attachment) {
  const message = formMessage();
  const title = textInput('title', attachment.title, { maxlength: 160 });
  const transcript = attachment.kind === 'audio' ? textArea('transcript', attachment.transcript, 6) : null;
  const save = smallButton('Lưu', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'entry__editor stack',
    attrs: { novalidate: true },
    children: [
      message,
      field('Tiêu đề', title),
      transcript ? field('Bản ghi lời thoại', transcript, 'Hiển thị bên dưới trình phát âm thanh cho học viên.') : null,
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    const update = { title: title.value.trim() || null };
    if (transcript) update.transcript = transcript.value.trim() || null;
    const { error } = await supabase.from('lesson_attachments').update(update).eq('id', attachment.id);
    if (error) throw error;
    await refreshView();
    return 'Đã lưu.';
  });
  return form;
}

/* --- Levels ------------------------------------------------------------- */

async function viewLevels(ctx) {
  setTitle('Cấp độ');

  const { data, error } = await supabase
    .from('levels')
    .select('id, code, name, description, sort_order, courses(count)')
    .order('sort_order');
  if (error) throw error;

  const missing = CEFR_LEVELS.filter((code) => !data.some((level) => level.code === code));

  paint(
    ctx,
    intro(
      'Nội dung',
      'Cấp độ CEFR',
      'Bảy cấp độ được cố định theo khung CEFR. Bạn có thể đổi tên hoặc chỉnh mô tả ở đây.',
    ),
    el('div', { className: 'stack', children: data.map(levelCard) }),
    missing.length ? addLevelForm(missing) : null,
  );
}

function levelCard(level) {
  const message = formMessage();
  const name = textInput('name', level.name, { maxlength: 80 });
  const description = textArea('description', level.description, 3);
  const save = smallButton('Lưu', 'primary', { type: 'submit' });
  const courses = level.courses?.[0]?.count ?? 0;

  const form = el('form', {
    className: 'card stack',
    attrs: { novalidate: true },
    children: [
      el('div', {
        className: 'module__head',
        children: [
          levelChip(level.code),
          el('span', { className: 'text-muted text-sm', text: `${courses} chương` }),
        ],
      }),
      message,
      field('Tên', name),
      field('Mô tả', description),
      actions(save),
    ],
  });

  onSubmit(form, save, message, 'Đang lưu…', async () => {
    if (!name.value.trim()) throw invalid('Cấp độ cần có tên.');
    const { error } = await supabase
      .from('levels')
      .update({ name: name.value.trim(), description: description.value.trim() || null })
      .eq('id', level.id);
    if (error) throw error;
    return `Đã lưu ${level.code}.`;
  });
  return form;
}

/* Only reachable if a level was deleted directly in the database: the CHECK
 * constraint allows nothing but the seven CEFR codes. */
function addLevelForm(missing) {
  const message = formMessage();
  const code = selectInput('code', missing.map((c) => ({ value: c, label: c })), missing[0]);
  const name = textInput('name', '', { maxlength: 80 });
  const create = button('Thêm cấp độ', 'primary', { type: 'submit' });

  const form = el('form', {
    className: 'card stack section',
    attrs: { novalidate: true },
    children: [
      el('h2', { className: 'section__title', text: 'Cấp độ còn thiếu' }),
      message,
      field('Cấp độ', code),
      field('Tên', name),
      actions(create),
    ],
  });

  onSubmit(form, create, message, 'Đang thêm…', async () => {
    if (!name.value.trim()) throw invalid('Cấp độ cần có tên.');
    const { error } = await supabase.from('levels').insert({
      code: code.value,
      name: name.value.trim(),
      sort_order: CEFR_LEVELS.indexOf(code.value) + 1,
    });
    if (error) throw error;
    await refreshView();
    return null;
  });
  return form;
}

/* --- Students ----------------------------------------------------------- */

function accountBadge(account) {
  if (account.role === 'admin') return el('span', { className: 'badge', text: 'Quản trị viên' });
  if (account.status === 'suspended') return el('span', { className: 'badge badge--danger', text: 'Tạm khóa' });
  return el('span', { className: 'badge', text: 'Học viên' });
}

async function viewStudents(ctx) {
  setTitle('Học viên');

  const [profiles, enrolments] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, email, full_name, role, status, created_at')
      .order('created_at', { ascending: false }),
    supabase.from('course_enrollments').select('student_id'),
  ]);
  if (profiles.error) throw profiles.error;
  if (enrolments.error) throw enrolments.error;

  const enrolled = new Map();
  for (const row of enrolments.data) enrolled.set(row.student_id, (enrolled.get(row.student_id) ?? 0) + 1);

  const list = el('div', { className: profiles.data.length ? 'list' : 'stack' });
  if (!profiles.data.length) {
    emptyState(list, { title: 'Chưa có tài khoản nào', text: 'Tài khoản sẽ hiện ở đây sau khi có người đăng ký.' });
  }

  for (const account of profiles.data) {
    const courses = enrolled.get(account.id) ?? 0;
    list.append(
      el('a', {
        className: 'row row--interactive',
        attrs: { href: `#student/${account.id}` },
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: account.full_name || account.email }),
              el('p', {
                className: 'row__sub',
                text: `${account.email} · ${courses} chương · tham gia ${formatDate(account.created_at)}`,
              }),
            ],
          }),
          accountBadge(account),
        ],
      }),
    );
  }

  paint(
    ctx,
    intro('Tài khoản', 'Học viên'),
    profiles.data.length > 5 ? filterBox(list, { label: 'Tìm học viên', placeholder: 'Tìm theo tên hoặc email' }) : null,
    list,
  );
}

async function viewStudent(ctx, id) {
  const [profileResult, enrolmentsResult, progressResult, attemptsResult] = await Promise.all([
    supabase.from('profiles').select('id, email, full_name, role, status, created_at').eq('id', id).single(),
    supabase
      .from('course_enrollments')
      .select('enrolled_at, completed_at, courses(id, title, levels(code), course_modules(lessons(id, is_published)))')
      .eq('student_id', id)
      .order('enrolled_at', { ascending: false }),
    supabase
      .from('lesson_progress')
      .select('lesson_id, status, last_viewed_at, completed_at, lessons(title)')
      .eq('student_id', id)
      .order('last_viewed_at', { ascending: false }),
    supabase
      .from('exercise_attempts')
      .select('id, submitted_at, score, max_score, passed, exercises(title, kind)')
      .eq('student_id', id)
      .not('submitted_at', 'is', null)
      .order('submitted_at', { ascending: false })
      .limit(30),
  ]);
  for (const result of [profileResult, enrolmentsResult, progressResult, attemptsResult]) {
    if (result.error) throw result.error;
  }

  const account = profileResult.data;
  setTitle(account.full_name || account.email);

  const completed = new Set(
    progressResult.data.filter((row) => row.status === 'completed').map((row) => row.lesson_id),
  );

  /* Account status */
  const statusMessage = formMessage();
  const isSelf = account.id === me.id;
  const suspended = account.status === 'suspended';
  const toggle = button(suspended ? 'Kích hoạt tài khoản' : 'Tạm khóa tài khoản', suspended ? 'secondary' : 'danger', {
    disabled: isSelf,
    title: isSelf ? 'Bạn không thể tự tạm khóa tài khoản của mình' : null,
  });
  onAction(toggle, statusMessage, '…', async () => {
    if (!suspended && !(await confirmDelete(`Tạm khóa ${account.full_name || account.email}?`, 'Họ sẽ bị đăng xuất ở lần truy cập tiếp theo và không đăng nhập được cho đến khi được kích hoạt lại.', 'Tạm khóa'))) {
      return;
    }
    const { error } = await supabase
      .from('profiles')
      .update({ status: suspended ? 'active' : 'suspended' })
      .eq('id', account.id);
    if (error) throw error;
    await refreshView();
  });

  /* Enrolments with progress */
  const courses = el('div', { className: 'stack stack--tight' });
  if (!enrolmentsResult.data.length) {
    courses.append(el('p', { className: 'text-muted text-sm', text: 'Chưa đăng ký chương nào.' }));
  }
  for (const row of enrolmentsResult.data) {
    if (!row.courses) continue;
    const lessonIds = row.courses.course_modules
      .flatMap((module) => module.lessons)
      .filter((lesson) => lesson.is_published)
      .map((lesson) => lesson.id);
    const done = lessonIds.filter((lessonId) => completed.has(lessonId)).length;
    const pct = percent(done, lessonIds.length);
    const fill = el('div', { className: 'progress__fill' });
    fill.style.width = `${pct}%`;
    courses.append(
      el('div', {
        className: 'card stack stack--tight',
        children: [
          el('div', {
            className: 'module__head',
            children: [
              row.courses.levels ? levelChip(row.courses.levels.code) : null,
              el('a', {
                className: 'row__title module__heading',
                text: row.courses.title,
                attrs: { href: `#course/${row.courses.id}` },
              }),
            ],
          }),
          el('div', { className: 'progress', attrs: { role: 'presentation' }, children: [fill] }),
          el('div', {
            className: 'progress-meta',
            children: [
              el('span', { text: `${done}/${lessonIds.length} bài học` }),
              el('span', { text: `Đăng ký ${formatDate(row.enrolled_at)}` }),
            ],
          }),
        ],
      }),
    );
  }

  /* Results */
  const results = el('div', { className: 'stack stack--tight' });
  if (!attemptsResult.data.length) {
    results.append(el('p', { className: 'text-muted text-sm', text: 'Chưa nộp bài tập hay bài kiểm tra nào.' }));
  }
  for (const attempt of attemptsResult.data) {
    const pct = scorePct(attempt.score, attempt.max_score);
    results.append(
      el('a', {
        className: 'row row--interactive',
        attrs: { href: `exercise.html?attempt=${attempt.id}`, target: '_blank', rel: 'noopener' },
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: attempt.exercises?.title ?? 'Bài tập' }),
              el('p', {
                className: 'row__sub',
                text: `${attempt.exercises?.kind === 'test' ? 'Bài kiểm tra' : 'Bài tập'} · ${formatDate(attempt.submitted_at)} · ${Number(attempt.score)} / ${Number(attempt.max_score)}`,
              }),
            ],
          }),
          el('span', { className: `badge ${attempt.passed ? 'badge--success' : 'badge--danger'}`, text: `${pct}%` }),
        ],
      }),
    );
  }

  /* Recent lessons */
  const recent = el('div', { className: 'stack stack--tight' });
  const recentRows = progressResult.data.slice(0, 8);
  if (!recentRows.length) {
    recent.append(el('p', { className: 'text-muted text-sm', text: 'Chưa mở bài học nào.' }));
  }
  for (const row of recentRows) {
    recent.append(
      el('div', {
        className: 'row',
        children: [
          el('div', {
            className: 'row__body',
            children: [
              el('p', { className: 'row__title', text: row.lessons?.title ?? 'Bài học' }),
              el('p', { className: 'row__sub', text: formatDate(row.last_viewed_at) }),
            ],
          }),
          el('span', {
            className: `badge${row.status === 'completed' ? ' badge--success' : ''}`,
            text: row.status === 'completed' ? 'Đã hoàn thành' : 'Đang học',
          }),
        ],
      }),
    );
  }

  paint(
    ctx,
    backLink('#students', 'Tất cả học viên'),
    el('section', {
      className: 'card stack section',
      children: [
        el('div', {
          className: 'module__head',
          children: [
            el('div', {
              className: 'module__heading',
              children: [
                el('h1', { className: 'module__title', text: account.full_name || 'Chưa nhập tên' }),
                el('p', { className: 'text-muted text-sm', text: `${account.email} · tham gia ${formatDate(account.created_at)}` }),
              ],
            }),
            accountBadge(account),
          ],
        }),
        statusMessage,
        account.role === 'admin' ? null : actions(toggle),
      ],
    }),
    el('div', {
      className: 'stat-row section',
      children: [
        stat(String(enrolmentsResult.data.length), 'Chương'),
        stat(String(completed.size), 'Bài học', 'đã hoàn thành'),
        stat(String(attemptsResult.data.length), 'Lượt làm bài', 'đã nộp'),
      ],
    }),
    el('section', { className: 'section', children: [sectionHead('Chương và tiến độ'), courses] }),
    el('section', { className: 'section', children: [sectionHead('Kết quả bài tập và bài kiểm tra'), results] }),
    el('section', { className: 'section', children: [sectionHead('Bài học gần đây'), recent] }),
  );
}
