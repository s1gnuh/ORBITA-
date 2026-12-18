-- ORBITA — reference data
-- Run after sql/policies.sql. Safe to re-run.
-- Only the CEFR levels (named in Vietnamese; codes stay Pre-A1 … C2): every course, lesson and question is authored by an
-- administrator through the application, never seeded.

insert into public.levels (code, name, description, sort_order) values
  ('Pre-A1', 'Nền tảng',      'Những bước đầu làm quen với tiếng Anh: bảng chữ cái, âm thanh, số đếm và một số từ thông dụng.', 1),
  ('A1',     'Sơ cấp',        'Hiểu và dùng các cách diễn đạt quen thuộc hằng ngày cùng những câu rất đơn giản.',                 2),
  ('A2',     'Cơ bản',        'Xử lý được các trao đổi đơn giản, quen thuộc về những chủ đề gần gũi.',                            3),
  ('B1',     'Trung cấp',     'Xử lý được hầu hết tình huống khi đi du lịch, mô tả trải nghiệm và kế hoạch.',                     4),
  ('B2',     'Trung cao cấp', 'Giao tiếp trôi chảy, tự nhiên và trình bày quan điểm một cách chi tiết.',                          5),
  ('C1',     'Cao cấp',       'Diễn đạt ý tưởng trôi chảy và chính xác, dùng ngôn ngữ linh hoạt trong học thuật.',                6),
  ('C2',     'Thành thạo',    'Hiểu gần như mọi điều nghe hoặc đọc được, và diễn đạt chính xác các sắc thái nghĩa.',              7)
on conflict (code) do update
  set name        = excluded.name,
      description = excluded.description,
      sort_order  = excluded.sort_order;

-- Promoting the first administrator
-- ---------------------------------
-- Accounts are created through the normal signup screen, which always produces
-- a student. Register your own account first, then run this once with your
-- email to gain access to the admin interface:
--
--   update public.profiles set role = 'admin' where email = 'you@example.com';
