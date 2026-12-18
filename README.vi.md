<div align="center">

<img src="assets/brand/icon-192.png" width="88" height="88" alt="Logo ORBITA">

# ORBITA

**Your knowledge. Your orbit.**

Ứng dụng web tiến bộ (PWA) ưu tiên di động để học tiếng Anh có lộ trình, từ CEFR Pre-A1 đến C2.

[English](README.md) · **Tiếng Việt**

[Dùng thử](https://orbita-five-ecru.vercel.app) · [Giấy phép MIT](LICENSE) · [Tính năng](#tính-năng) · [Bắt đầu](#bắt-đầu) · [Kiến trúc](#kiến-trúc) · [Bảo mật](#mô-hình-bảo-mật)

</div>

---

## Tổng quan

ORBITA là không gian học tiếng Anh cá nhân. Quản trị viên biên soạn giáo trình
(cấp độ, khoá học, chương, bài học, kèm văn bản, hình ảnh, PDF, audio, từ
vựng, ngữ pháp, bài tập và bài kiểm tra). Học viên ghi danh, học bài, ôn từ
vựng bằng lặp lại ngắt quãng, làm bài được chấm tự động và theo dõi tiến độ.

ORBITA được xây dựng gọn nhẹ và ổn định một cách có chủ đích:

- **Không framework, không bước build.** Chỉ HTML, CSS và ES module thuần, phục vụ dưới dạng file tĩnh.
- **Supabase lo phần backend.** PostgreSQL, Auth, Storage, và Row Level Security trên mọi bảng.
- **Ưu tiên ứng dụng điện thoại.** Thanh tab dưới cùng, bảng trượt từ dưới lên (bottom sheet), kéo để làm mới, rung nhẹ khi thao tác. Trên máy tính bảng hay máy tính, app vẫn giữ nguyên dạng điện thoại trong một cột ở giữa màn hình thay vì biến thành website.
- **Cài đặt được, chạy nhanh.** Service worker lưu sẵn khung ứng dụng (app shell). App chạy toàn màn hình từ màn hình chính trên Android, iOS và máy tính; mục Profile → *Get the app* hướng dẫn cài đặt.
- **Nội dung là trọng tâm.** Không có tính năng AI, mạng xã hội hay thanh toán. App truyền tải bài học và ghi nhận tiến độ thật.
- **Động lực từ việc học thật.** XP, mục tiêu hằng ngày, nhiệm vụ hằng ngày, chuỗi ngày học, cấp Orbit và huy hiệu, tất cả được máy chủ tính từ bài học, bài tập và flashcard thực sự đã làm.
- **Lộ trình theo chuẩn CEFR.** Chọn một cấp độ và đi theo một con đường ngoằn ngoèo gồm các chủ đề, mở dần từng bước khi hoàn thành chủ đề trước. Bài học theo trình tự kỹ năng (từ vựng, ngữ pháp, nghe, đọc, nói, viết, ôn tập); nói và viết được tự đánh giá dựa trên câu trả lời mẫu, không ghi lại hay tải lên gì cả.

## Tính năng

### Dành cho học viên

| Mục | Chức năng |
|---|---|
| **Lộ trình học** | Chọn một cấp độ CEFR; Explore mở ra một con đường ngoằn ngoèo gồm chương và chủ đề của cấp độ đó. Một chủ đề mở ra khi chủ đề trước đã qua (bài đánh giá cuối, hoặc mọi bài học nếu chủ đề không có bài đánh giá); hoàn thành một chương sẽ tự động ghi danh vào chương tiếp theo. Một bảng chủ đề cho xem bài học và bài đánh giá trước khi mở. |
| **Danh mục chương** | Các chương đã xuất bản, nhóm theo cấp độ CEFR, có ô tìm kiếm, bộ lọc theo cấp độ, số bài học, ảnh bìa và nhãn *Enrolled* (đã ghi danh). |
| **Trang chương** | Mô tả, mục tiêu học tập, thời lượng dự kiến và toàn bộ dàn bài (chủ đề, bài học), xem được trước khi ghi danh. Sau khi ghi danh có tiến độ và nút *Continue*. |
| **Trình đọc bài học** | Nội dung bài (từ vựng của bài được tô sáng ngay trong văn bản), hình ảnh, trình phát audio kèm transcript mở rộng được, và PDF mở qua liên kết ký tạm thời. Từ vựng kèm phát âm và, khi có, câu ví dụ tiếng Việt cùng cụm từ đi kèm; chủ đề ngữ pháp; bài tập liên quan; nhãn kỹ năng; *Đánh dấu hoàn thành*, bookmark và chuyển bài trước/sau. |
| **Luyện nói & viết** | Các bài luyện nói và viết của bài học: tự ghi âm hoặc viết vào ô có lưu nháp, rồi xem câu trả lời mẫu của quản trị viên và tự đánh giá. Bản ghi âm và bài viết không rời khỏi thiết bị. |
| **Flashcards** | Lặp lại ngắt quãng theo kiểu Anki. Bộ thẻ có thể là một bài học, một khoá học hoặc toàn bộ từ vựng. Mỗi bộ hiển thị số thẻ *New · Learning · To review* (mới · đang học · cần ôn); lật thẻ xong thì tự đánh giá *Again / Hard / Good / Easy*, mỗi mức ghi sẵn lần ôn tiếp theo. Chạm vào thẻ để lật; có phím tắt. |
| **Bài tập & kiểm tra** | Năm dạng câu hỏi: trắc nghiệm, đúng/sai, điền vào chỗ trống, nối, trả lời ngắn. Thanh tiến độ đếm số câu đã làm, nộp bài luôn có hộp thoại xác nhận, bài có giờ tự nộp khi hết giờ, câu trả lời không mất khi tải lại trang. Kết quả kèm phần xem lại đáp án và giải thích. |
| **Trang chủ** | Lời chào, vòng mục tiêu hôm nay, học tiếp, thẻ đến hạn và bài tập dở dang, nhiệm vụ hằng ngày, chuỗi ngày học trong tuần, từ vừa học, tiến độ khoá học, bài vừa mở và đã hoàn thành, kết quả gần nhất. Mọi con số đều lấy từ dữ liệu thật. |
| **My Learning** | Chương đã ghi danh, tiến độ theo từng kỹ năng, số flashcard đến hạn hôm nay, bài học đã bookmark. |
| **Tài khoản** | Đăng nhập, đăng ký và đặt lại mật khẩu qua email, báo lỗi ngay tại ô nhập, nút hiện/ẩn mật khẩu. Trang Profile có tên, giao diện sáng / tối / theo hệ thống và số flashcard mới mỗi ngày. |

### Dành cho quản trị viên

| Mục | Chức năng |
|---|---|
| **Tổng quan** | Tổng số học viên, khoá học, bài học, lượt làm bài, và hoạt động gần đây. |
| **Giáo trình** | Chỉnh sửa bảy cấp độ CEFR. Tạo, sửa, xoá chương (có upload ảnh bìa), chủ đề (chủ điểm, nút thêm nhanh 8 bài học theo trình tự chuẩn, bài đánh giá cuối) và bài học (có kỹ năng); sắp xếp thứ tự, chuyển giữa bản nháp và đã xuất bản. |
| **Nội dung bài học** | Văn bản bài học (đoạn văn thuần, không bao giờ là HTML), upload hình ảnh / PDF / audio thẳng lên Supabase Storage, transcript cho audio, từ vựng (audio phát âm, câu ví dụ tiếng Việt và cụm từ đi kèm) và chủ đề ngữ pháp. |
| **Luyện nói & viết** | Thêm đề bài kèm audio mẫu (tuỳ chọn) và câu trả lời mẫu; học viên tự đánh giá, không có gì gửi về cho quản trị viên. |
| **Soạn bài đánh giá** | Bài tập và bài kiểm tra với thời gian làm bài, điểm đạt và số lần làm tối đa. Không cho xuất bản khi còn câu hỏi chưa hoàn chỉnh. Xem kết quả theo từng bài, mở được toàn bộ bài làm. |
| **Học viên** | Danh sách tài khoản, khoá và mở lại tài khoản, các khoá đã ghi danh, tiến độ từng khoá và kết quả kiểm tra. |

## Công nghệ

| Tầng | Lựa chọn |
|---|---|
| Giao diện | HTML5, CSS3 (custom properties, Flexbox, Grid), responsive theo hướng mobile-first |
| Logic | JavaScript thuần (ES2020 module), không framework, không bundler |
| Cơ sở dữ liệu | Supabase PostgreSQL |
| Xác thực | Supabase Auth (email + mật khẩu) |
| Lưu trữ file | Supabase Storage: bucket công khai cho ảnh bìa, bucket riêng tư cho tài liệu bài học |
| Phân quyền | Row Level Security trên mọi bảng, cộng các hàm `SECURITY DEFINER` cho phần đánh giá |
| Khung ứng dụng | Web App Manifest, Service Worker, icon tự sinh, trang offline |
| Hosting | Vercel (tĩnh), tự deploy từ nhánh `main` |

## Kiến trúc

```mermaid
flowchart LR
  subgraph browser ["Trình duyệt"]
    P[pages/*.html] --> A[js/app.js<br/>định tuyến theo body data-page]
    A --> M[Các module tính năng<br/>courses · lessons · vocabulary<br/>exercises · progress · admin]
    M --> S[js/supabase.js<br/>supabase-js đóng gói sẵn]
    SW[service-worker.js<br/>cache khung ứng dụng]
  end
  S -- publishable key + JWT người dùng --> SB[(Supabase)]
  SB --- DB[(PostgreSQL + RLS)]
  SB --- ST[(Storage)]
  SB --- RPC[RPC đánh giá<br/>sql/functions.sql]
```

- **Ứng dụng nhiều trang.** Mỗi màn hình là một file HTML trong `pages/`. Mọi trang đều nạp `js/app.js`; file này đọc `body[data-page]` rồi chạy hàm khởi tạo của trang đó. Giao diện quản trị là một trang duy nhất, chuyển view theo hash URL (`#courses`, `#lesson/<id>`, …).
- **Chấm bài tin cậy ở server.** Học viên không bao giờ đọc trực tiếp câu hỏi hay đáp án. Họ gọi các RPC trả về câu hỏi không kèm đáp án; server chấm điểm và chỉ trả phần xem lại sau khi đã nộp bài.
- **Tiến độ được tính, không lưu sẵn.** Phần trăm của một khoá học là tỉ lệ bài đã xuất bản được đánh dấu hoàn thành, tính lúc đọc, không lưu thành con số cố định.
- **Lịch ôn flashcard tính ở trình duyệt.** `js/srs.js` cài đặt thuật toán SM-2 của Anki dưới dạng hàm thuần. Đó là lịch học của riêng học viên nên chạy ở trình duyệt và được lưu theo từng từ.

### Cấu trúc thư mục

```
index.html              trang giới thiệu; người đã đăng nhập vào thẳng Trang chủ
offline.html            trang hiển thị khi mất mạng
manifest.json           Web App Manifest
service-worker.js       cache khung ứng dụng và luồng cập nhật
vercel.json             header bảo mật, CSP, quy tắc cache
assets/
  brand/                icon ứng dụng và ảnh khởi động iOS (sinh bởi tools/make-icons.mjs)
  fonts/                Inter và Manrope, tự host (SIL OFL)
  vendor/               supabase-js đóng gói thành một ES module
css/
  reset · variables (design token) · global · components · responsive
js/
  app.js  entry.js  pwa.js           khởi động, định tuyến, service worker
  config.js  supabase.js  auth.js     cấu hình, client, kiểm soát đăng nhập
  head.js                            theme và hiệu ứng chuyển trang, chạy trước lần vẽ đầu
  navigation.js  utils.js  ui.js      giao diện dùng chung: điều hướng, tiện ích, hộp thoại, toast
  preferences.js                      cài đặt trên thiết bị (theme, số thẻ mới mỗi ngày)
  native.js                           đề nghị cài app, kéo để làm mới
  progress.js  courses.js  lessons.js các trang học viên
  vocabulary.js  srs.js                flashcard và bộ lập lịch
  exercises.js  profile.js
  path.js  practice.js                 lộ trình CEFR, luyện nói/viết
  admin.js  admin-kit.js               giao diện quản trị
  admin-content.js  admin-exercises.js
pages/                  mỗi màn hình một file HTML
sql/
  schema.sql            bảng, index, trigger, bucket lưu trữ
  policies.sql          quyền, RLS và chính sách lưu trữ
  seed.sql              bảy cấp độ CEFR
  functions.sql         dàn bài khoá học và RPC đánh giá
  migrations/           nâng cấp cho cơ sở dữ liệu tạo từ trước
tools/                  sinh icon, ghi chú đóng gói thư viện (không deploy)
```

## Bắt đầu

### Yêu cầu

- Một project [Supabase](https://supabase.com) (gói miễn phí là đủ)
- Bất kỳ static file server nào để chạy ở máy
- Node.js 18+, chỉ cần khi sinh lại icon hoặc cập nhật thư viện đóng gói sẵn

### 1. Clone

```bash
git clone https://github.com/s1gnuh/ORBITA-.git orbita
cd orbita
```

### 2. Tạo cơ sở dữ liệu

Trong Supabase dashboard, mở **SQL Editor** và chạy lần lượt các file sau.
Mỗi file đều chạy lại được an toàn.

| # | File | Mục đích |
|---|---|---|
| 1 | `sql/schema.sql` | Bảng, index, trigger, bucket lưu trữ |
| 2 | `sql/policies.sql` | Quyền, Row Level Security, chính sách lưu trữ |
| 3 | `sql/seed.sql` | Bảy cấp độ CEFR |
| 4 | `sql/functions.sql` | Dàn bài khoá học, API đánh giá, API phần thưởng và API giáo trình |

Với cơ sở dữ liệu tạo trước một thay đổi về sau, chạy thêm các file trong
`sql/migrations/` theo thứ tự số. Cài mới thì không cần.

### 3. Kết nối ứng dụng

Sửa `js/config.js` theo thông tin của project trong
**Project Settings → API**:

```js
export const SUPABASE_URL = 'https://<project-ref>.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_...';
```

> [!WARNING]
> Chỉ dùng key **publishable** (anon). Key `service_role` / secret bỏ qua mọi chính sách bảo mật, tuyệt đối không được commit hay đưa lên trình duyệt.

Nếu deploy với project Supabase của riêng bạn, cập nhật cả địa chỉ Supabase
trong header `Content-Security-Policy` ở `vercel.json`.

### 4. Cấu hình xác thực

Trong **Authentication → URL Configuration**, đặt **Site URL** và
**Redirect URLs** thành tên miền deploy của bạn (thêm `http://localhost:<port>`
khi làm việc ở máy), để liên kết xác nhận đăng ký mở đúng vào ứng dụng. Thêm cả
`https://<tên-miền>/pages/reset-password.html` vào **Redirect URLs**: email đặt
lại mật khẩu dẫn về trang đó.

### 5. Chạy ở máy

Phục vụ thư mục gốc của repository bằng bất kỳ static server nào, ví dụ:

```bash
npx serve .
# hoặc
python -m http.server 8080
```

Mở địa chỉ `http://localhost:…` được in ra. Service worker chỉ đăng ký trên
`localhost` và HTTPS.

### 6. Tạo quản trị viên đầu tiên

Đăng ký một tài khoản trong ứng dụng (mọi tài khoản mới đều là học viên), rồi
chạy một lần trong SQL Editor:

```sql
update public.profiles set role = 'admin' where email = 'you@example.com';
```

Đăng nhập lại, mở **Admin** từ Trang chủ hoặc Profile.

### 7. Deploy lên Vercel

Import repository vào Vercel với framework preset **Other**, không có lệnh
build, thư mục output là thư mục gốc của repository. Mỗi lần push lên `main` sẽ
tự deploy. `vercel.json` áp dụng header bảo mật và quy tắc cache;
`.vercelignore` loại `sql/`, `tools/` và tài liệu ra khỏi bản deploy.

## Mô hình bảo mật

- **Row Level Security trên mọi bảng.** Học viên đọc được danh mục khoá học đã xuất bản, còn nội dung bài học thì chỉ của khoá mình đã ghi danh. Họ chỉ đọc và ghi tiến độ, bookmark và lịch flashcard của chính mình.
- **Đáp án nằm ở server.** Bảng `questions` và `question_options` chỉ quản trị viên truy cập. Học viên đi qua các hàm `SECURITY DEFINER`: các hàm này loại bỏ đáp án, chấm bài, ghi điểm, và chỉ trả phần xem lại sau khi bài đã nộp. Câu trả lời gửi trễ cho bài có giờ bị loại bỏ.
- **Chặn leo thang đặc quyền.** Một trigger ngăn mọi người, trừ quản trị viên, thay đổi `role` hoặc `status` của hồ sơ.
- **Tài liệu riêng tư.** File bài học nằm trong bucket riêng tư, phục vụ qua URL ký có thời hạn ngắn. Chính sách lưu trữ bám theo quy tắc ghi danh.
- **Không có stored XSS.** Văn bản từ cơ sở dữ liệu luôn được hiển thị bằng `textContent`, không bao giờ qua `innerHTML`.
- **Content-Security-Policy nghiêm ngặt.** Script và style chỉ đến từ chính domain của app, không có mã inline. Kết nối mạng giới hạn trong app và project Supabase của nó. Không cho nhúng trong frame.
- **Kiểm tra file upload.** Định dạng và dung lượng được kiểm tra ở trình duyệt và bucket lưu trữ kiểm tra lại một lần nữa.

## Lịch ôn flashcard

ORBITA dùng thuật toán SM-2 với cài đặt mặc định của Anki:

| Thiết lập | Giá trị |
|---|---|
| Các bước học | 1 phút, 10 phút |
| Khoảng cách khi tốt nghiệp / khi chọn Easy | 1 ngày / 4 ngày |
| Hệ số dễ (ease) ban đầu | 250% |
| Hard | ×1.2, ease −15% |
| Easy | ×1.3, ease +15% |
| Quên (Again khi đang ôn) | học lại sau 10 phút, ease −20%, khoảng cách về 1 ngày |
| Thẻ mới mỗi ngày | 20 (tính chung mọi bộ thẻ) |

Phím tắt: <kbd>Space</kbd> để lật thẻ (lật rồi thì tương đương *Good*),
<kbd>1</kbd>–<kbd>4</kbd> để đánh giá.

## PWA và cache

| Loại yêu cầu | Chiến lược |
|---|---|
| Trang (điều hướng) | Ưu tiên mạng, rồi đến trang đã cache, rồi `offline.html` |
| CSS và JavaScript | Ưu tiên mạng, dùng bản cache khi mất mạng |
| `/assets/` (icon, thư viện đóng gói) | Ưu tiên cache; tên file có phiên bản và được phục vụ dạng immutable |
| Supabase (dữ liệu, xác thực, tài liệu ký) | Service worker không bao giờ cache |

Phiên bản mới được cài ngầm và chờ sẵn. App hiện thông báo *"A new version of
ORBITA is ready"* và chỉ chuyển khi người dùng bấm **Reload**, nên bài đang làm
không bao giờ bị ngắt.

## Bảo trì

| Việc | Cách làm |
|---|---|
| Sinh lại icon | `node tools/make-icons.mjs` |
| Chạy kiểm thử trình duyệt | `cd tests && npm install && npm test` (xem `tests/README.md`) |
| Cập nhật supabase-js | Làm theo `tools/README.md`, rồi sửa đường dẫn import trong `js/supabase.js` |
| Thay đổi file khung ứng dụng | Cập nhật `PRECACHE` trong `service-worker.js` và tăng `VERSION` |
| Thay đổi schema | Sửa `sql/schema.sql` cho bản cài mới và thêm file đánh số trong `sql/migrations/` |
| Thay đổi giao diện | Thêm hoặc sửa token trong `css/variables.css`; không bao giờ ghi cứng màu hay font |

## Trình duyệt hỗ trợ

Phiên bản hiện hành của Chrome, Edge, Firefox và Safari (máy tính, Android và
iOS). Yêu cầu hỗ trợ ES module, CSS custom properties và service worker.

## Trạng thái dự án

Bản MVP đã phủ đủ các giai đoạn: nền tảng, quản lý nội dung, trải nghiệm học,
đánh giá và tiến độ, PWA. `project.md` là bản hợp đồng dự án luôn được cập
nhật: phạm vi, ràng buộc, trạng thái từng giai đoạn và nhật ký quyết định.

## Giấy phép

Phát hành theo [Giấy phép MIT](LICENSE).

File đóng gói `assets/vendor/supabase-js-*.js` thuộc bản quyền của Supabase, cũng theo giấy phép MIT.
