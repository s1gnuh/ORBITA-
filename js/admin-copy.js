/* ORBITA — duplicate a lesson
 *
 * Copies the lesson with its vocabulary, grammar, speaking and writing tasks,
 * and exercises with their questions and options, as a draft at the end of
 * the same topic. Files (images, PDFs, audio) are not copied: they are
 * Storage objects, and two rows sharing one path would delete each other's
 * file. If anything fails part-way, the half-made copy is removed.
 */

import { supabase } from './supabase.js';

/* A row without what the database fills in or what must not be shared. */
const fresh = ({ id, created_at, updated_at, audio_path, ...rest }) => rest;

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function duplicateLesson(lessonId, curriculum) {
  const source = await must(supabase.from('lessons').select('*').eq('id', lessonId).single());
  const siblings = await must(supabase.from('lessons').select('id').eq('module_id', source.module_id));

  const copy = await must(
    supabase
      .from('lessons')
      .insert({ ...fresh(source), title: `${source.title} (bản sao)`.slice(0, 160), is_published: false, sort_order: siblings.length })
      .select('id')
      .single(),
  );

  try {
    const [vocabulary, grammar, tasks, exercises] = await Promise.all([
      must(supabase.from('vocabulary').select('*').eq('lesson_id', lessonId).order('sort_order')),
      must(supabase.from('grammar_topics').select('*').eq('lesson_id', lessonId).order('sort_order')),
      curriculum ? must(supabase.from('practice_tasks').select('*').eq('lesson_id', lessonId).order('sort_order')) : [],
      must(supabase.from('exercises').select('*, questions(*, question_options(*))').eq('lesson_id', lessonId).order('sort_order')),
    ]);

    const inLesson = (rows) => rows.map((row, index) => ({ ...fresh(row), lesson_id: copy.id, sort_order: index }));
    if (vocabulary.length) await must(supabase.from('vocabulary').insert(inLesson(vocabulary)));
    if (grammar.length) await must(supabase.from('grammar_topics').insert(inLesson(grammar)));
    if (tasks.length) await must(supabase.from('practice_tasks').insert(inLesson(tasks)));

    for (const exercise of exercises) {
      const { questions, ...settings } = exercise;
      /* A copy starts as a draft, so it cannot reach students before it is checked. */
      const [created] = await must(
        supabase.from('exercises').insert({ ...fresh(settings), lesson_id: copy.id, is_published: false }).select('id'),
      );
      const ordered = [...questions].sort((a, b) => a.sort_order - b.sort_order);
      if (!ordered.length) continue;

      const made = await must(
        supabase
          .from('questions')
          .insert(ordered.map(({ question_options, ...question }, index) => ({ ...fresh(question), exercise_id: created.id, sort_order: index })))
          .select('id, sort_order'),
      );
      const idAt = new Map(made.map((row) => [row.sort_order, row.id]));
      const options = ordered.flatMap((question, index) => [...question.question_options]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((option, order) => ({ ...fresh(option), question_id: idAt.get(index), sort_order: order })));
      if (options.length) await must(supabase.from('question_options').insert(options));
    }
  } catch (error) {
    /* Vocabulary and grammar only lose their lesson link when it is deleted,
     * so they are removed first; the rest cascades. */
    await supabase.from('vocabulary').delete().eq('lesson_id', copy.id);
    await supabase.from('grammar_topics').delete().eq('lesson_id', copy.id);
    await supabase.from('lessons').delete().eq('id', copy.id);
    throw error;
  }
  return copy.id;
}
