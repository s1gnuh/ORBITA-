-- ORBITA — migration 005: Vietnamese names for the seven CEFR levels
--
-- The interface is Vietnamese, so the level names and descriptions that
-- sql/seed.sql used to create in English become Vietnamese. Only a name or
-- description that still equals the old English default is replaced: anything
-- an administrator has already renamed or rewritten is left alone.
--
-- Optional (the app works without it; Pre-A1…C2 codes are unchanged) and safe
-- to run more than once. A fresh install gets Vietnamese from sql/seed.sql.

update public.levels as l
set name = v.new_name
from (values
  ('Pre-A1', 'Foundation',         'Nền tảng'),
  ('A1',     'Beginner',           'Sơ cấp'),
  ('A2',     'Elementary',         'Cơ bản'),
  ('B1',     'Intermediate',       'Trung cấp'),
  ('B2',     'Upper Intermediate', 'Trung cao cấp'),
  ('C1',     'Advanced',           'Cao cấp'),
  ('C2',     'Proficiency',        'Thành thạo')
) as v(code, old_name, new_name)
where l.code = v.code and l.name = v.old_name;

update public.levels as l
set description = v.new_description
from (values
  ('Pre-A1', 'First contact with English: the alphabet, sounds, numbers and a handful of everyday words.',
            'Những bước đầu làm quen với tiếng Anh: bảng chữ cái, âm thanh, số đếm và một số từ thông dụng.'),
  ('A1',     'Understands and uses familiar everyday expressions and very simple phrases.',
            'Hiểu và dùng các cách diễn đạt quen thuộc hằng ngày cùng những câu rất đơn giản.'),
  ('A2',     'Handles simple, routine exchanges about familiar matters.',
            'Xử lý được các trao đổi đơn giản, quen thuộc về những chủ đề gần gũi.'),
  ('B1',     'Copes with most situations while travelling, and describes experiences and plans.',
            'Xử lý được hầu hết tình huống khi đi du lịch, mô tả trải nghiệm và kế hoạch.'),
  ('B2',     'Interacts with fluency and spontaneity, and argues a point of view in detail.',
            'Giao tiếp trôi chảy, tự nhiên và trình bày quan điểm một cách chi tiết.'),
  ('C1',     'Expresses ideas fluently and precisely, and uses language flexibly for academic work.',
            'Diễn đạt ý tưởng trôi chảy và chính xác, dùng ngôn ngữ linh hoạt trong học thuật.'),
  ('C2',     'Understands virtually everything heard or read, and expresses shades of meaning precisely.',
            'Hiểu gần như mọi điều nghe hoặc đọc được, và diễn đạt chính xác các sắc thái nghĩa.')
) as v(code, old_description, new_description)
where l.code = v.code and l.description = v.old_description;
