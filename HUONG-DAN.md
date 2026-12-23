# Sổ Bán Hàng Gốm — hướng dẫn triển khai và sử dụng

Phần mềm quản lý bán hàng cho **Gốm sứ Thanh Hải** và **Anamtile**. Mỗi thương hiệu là **một sổ riêng**: hàng hóa, khách hàng, quỹ tiền và báo cáo không lẫn vào nhau. Một tài khoản chủ có thể chuyển qua lại giữa các sổ. Từ 01/12/2026 sổ **Gốm Vũ Gia** chạy ở một ứng dụng riêng (https://kiot-gvg.thceramics.admirable.site, bộ mã riêng), không còn trong ứng dụng này.

## 1. Trong gói này có gì

| Thư mục / tệp | Nội dung |
|---|---|
| `server/` | Máy chủ API (Node.js + SQLite): toàn bộ quy tắc tính toán, phân quyền, báo cáo, đăng nhập, nhận tiền về SePay, nhận trạng thái vận đơn, thông báo điện thoại, lịch tự động, sao lưu hằng đêm. |
| `server/src/db/` | Cấu trúc cơ sở dữ liệu (`schema.sql`) và các bảng tổng hợp (`views.sql`). Máy chủ tự tạo khi khởi động lần đầu. |
| `server/test/` | Bộ kiểm thử: nghiệp vụ bán hàng (146 phép), vận chuyển · tiền về · thông báo (126), chi phí (34), chia chi phí thương hiệu và chi phí định kỳ (30), chứng từ và trọng lượng (25), dữ liệu mẫu (12), nhập bản sao lưu (14), quy trình báo giá · hợp đồng · hóa đơn (40), HTTP · đăng nhập · webhook (34). |
| `web/` | Giao diện (React + Vite). Khi build Docker, giao diện được dựng sẵn và máy chủ API trả luôn (không cần nginx). |
| `Dockerfile`, `docker-compose.yml` | Đóng gói cả giao diện và API vào **một** container, chạy bằng Docker (Coolify). |
| `.env.example` | Danh sách biến cấu hình (khóa SePay, khóa thông báo…). |
| `mau-excel/` | File mẫu để nhập hàng hóa, khách hàng, nhà cung cấp lần đầu. |

Cơ sở dữ liệu là **một tệp SQLite** (`/data/gomsu.db` trong Docker volume `gomsu-data`), không cần máy chủ cơ sở dữ liệu riêng.

## 2. Đưa lên chạy thật (Coolify, làm một lần)

### Bước 1 — Tạo ứng dụng trên Coolify
1. Đưa thư mục này lên một kho Git (GitHub/GitLab, để chế độ riêng tư).
2. Coolify → **Project → New Resource → Docker Compose**, chọn kho Git vừa tạo. Coolify tự đọc `docker-compose.yml`.
3. Ở dịch vụ **app** (dịch vụ duy nhất), đặt **Domain** kèm cổng 3000, ví dụ `https://so.gomsu.vn:3000` (`:3000` là cổng bên trong container; người dùng vẫn vào bằng https bình thường). Compose dùng `expose`, không chiếm cổng của máy chủ nên không trùng với ứng dụng khác.
4. Mục **Environment Variables**: chép các biến trong `.env.example` và điền giá trị (xem mục 7). Có thể để trống hết lúc đầu; `JWT_SECRET` để trống thì máy chủ tự tạo và lưu trong volume.
5. Bấm **Deploy**. Khi dịch vụ báo "healthy", mở tên miền đã đặt.

> Không dùng Coolify: `cp .env.example .env`, sửa `.env`, rồi `docker compose up -d --build`, và cho reverse proxy (nginx, Caddy, Traefik…) trỏ vào dịch vụ `app` cổng 3000.
>
> **Chạy trên máy Windows, không cần biết code:** bấm đúp tệp `Mo-Ung-Dung.bat` ở thư mục gốc. Một cửa sổ **Bảng điều khiển** hiện ra (mở bằng Edge hoặc Chrome có sẵn trên máy), mọi thao tác đều bấm nút trong đó:
> - **Bật / Tắt / Khởi động lại ứng dụng**, nút **Mở trang bán hàng** (http://localhost:5173). Lần đầu mất khoảng 1 phút: tự cài Node.js nếu máy chưa có, tự cài thư viện, nạp dữ liệu mẫu.
> - **Dữ liệu mẫu (bật/tắt):** bật thì dùng kho mẫu `server/data`, tài khoản chủ lấy theo `ADMIN_EMAIL`, `ADMIN_PASSWORD` trong `.env` (sửa `.env` rồi bấm Khởi động lại là cập nhật), có nút giả lập tiền về, vận đơn. Tắt thì dùng kho sổ riêng `server/data-rieng`, trống; Tổng quản trị lấy theo `ADMIN_EMAIL`, `ADMIN_PASSWORD` trong `.env`. Hai kho không lẫn nhau, đổi qua lại không mất dữ liệu.
> - **Nạp lại dữ liệu mẫu:** làm lại từ đầu. Dữ liệu cũ được cất vào `server/data/truoc-nap-lai`.
> - **Sao lưu ngay**, **Mở thư mục sao lưu**, **Nhật ký** (có nút sao chép để gửi người phụ trách).
> - **Tùy chọn:** tự bật ứng dụng khi mở bảng điều khiển, tự mở trang bán hàng sau khi bật xong.
> - Sửa mã là trình duyệt tự cập nhật: sửa giao diện thì đổi ngay, sửa `server/src` thì máy chủ tự khởi động lại rồi trang tự tải lại.
> - Đóng bảng điều khiển thì ứng dụng tắt theo, không chạy ngầm. Bấm đúp tệp lần nữa khi đang mở thì chỉ mở thêm cửa sổ.
> - Muốn có nút ngoài màn hình: chuột phải tệp → **Send to → Desktop (create shortcut)**.
> - Nếu ứng dụng đã chạy bằng cách khác (`npm run dev`, khung Preview), bảng điều khiển chỉ mở trang được; muốn tắt thì tắt ở nơi đã chạy.
> - Mở thư mục này bằng Claude Code rồi sửa thì xem luôn ở khung Preview (cấu hình `app` trong `.claude/launch.json`, chạy `scripts/start.js`, dùng cùng chế độ dữ liệu với bảng điều khiển).
>
> Chạy bằng lệnh (cần Node.js 20+): ở thư mục gốc chạy `npm run setup` (một lần, cài thư viện cho `server/` và `web/`), sau đó mỗi lần chỉ cần `npm run dev`, nó chạy cùng lúc API (cổng 3000) và giao diện, rồi mở http://localhost:5173. Bấm Ctrl+C để dừng cả hai. Dữ liệu trên máy nằm ở `server/data/gomsu.db`.
>
> **Dữ liệu mẫu theo giấy tờ thật (chỉ trên máy)**: khi các sổ chưa có hàng hóa, chạy `npm run seed:sample` ở thư mục gốc. Lệnh tự sao lưu `server/data/gomsu.db` rồi nạp bảng giá, khách hàng, nhà cung cấp, hợp đồng 1009, hóa đơn, bảng đặt xưởng, báo giá vào cả 3 sổ. Tài khoản chủ theo `ADMIN_EMAIL`, `ADMIN_PASSWORD` trong `.env` (chưa điền thì dùng `chu.cuahang@demo.vn` / `demo1234`); nhân viên `lan.nhanvien@demo.vn` dùng chung mật khẩu đó. Giá vốn, tồn đầu kỳ, số dư quỹ, chi phí, số hóa đơn và cước xe là số giả định vì giấy tờ không có.
>
> **Bản chạy thử có dữ liệu mẫu**: triển khai một bản riêng với `DEMO_MODE=true`, rồi chạy một lần `docker compose exec app npm run seed:demo` (chỉ chạy trên cơ sở dữ liệu trống). Đăng nhập `chu.cuahang@demo.vn` / `demo1234`.

### Bước 2 — Tổng quản trị đầu tiên (làm NGAY sau khi đưa lên)
1. Khai `ADMIN_EMAIL`, `ADMIN_PASSWORD` (ít nhất 8 ký tự, có chữ và số), `APP_URL` (địa chỉ trang web) và Gmail gửi thư `SMTP_USER`, `SMTP_PASS` (xem `.env.example`), rồi khởi động máy chủ.
2. Máy chủ tạo tài khoản **Tổng quản trị** và 2 sổ (Thanh Hải, Anamtile). Việc này chỉ xảy ra khi hệ thống **chưa có Tổng quản trị nào**.
3. Đăng nhập lần đầu, phần mềm **bắt đổi mật khẩu**. Sau đó mật khẩu chỉ chủ tài khoản biết: sửa `.env` hay khởi động lại cũng không đặt lại được. Nên xóa `ADMIN_PASSWORD` khỏi tệp môi trường sau bước này.
4. Bấm tên tài khoản ở góc phải trên → **Tài khoản của tôi**, bấm **Gửi link xác thực email** để xác nhận email quản trị.

Không còn tự đăng ký tài khoản: mọi người dùng đều do Tổng quản trị mời.

### Bước 3 — Mời nhân viên, cấp quyền
1. Tổng quản trị vào **Cài đặt → Người dùng & quyền → Mời người dùng**, nhập email, chọn quyền ở từng sổ:
   - **Không truy cập**: không thấy sổ đó.
   - **Nhân viên (theo quyền)**: chọn một **vai trò mẫu** (Nhân viên bán hàng, Thủ kho, Kế toán, Nhân sự, Chỉ xem), rồi tick thêm / bỏ từng ô nếu người này cần khác vai trò.
   - **Quản lý sổ**: toàn quyền nghiệp vụ trong sổ đó (cài đặt sổ, lương…), nhưng không quản lý người dùng.
   - Ô **Tổng quản trị**: quản lý người dùng, vai trò, nhật ký bảo mật, toàn quyền cả 3 sổ.
2. Nhân viên nhận thư mời, bấm link (hạn 7 ngày) để tự đặt mật khẩu. Bấm link xong là email đã được xác thực. Không ai khác biết mật khẩu của nhân viên.
3. Quyền **xem** tách khỏi quyền **sửa**: ví dụ "Xem đơn bán" mà không có "Tạo / sửa đơn bán" thì chỉ xem. Có quyền sửa thì tự có quyền xem cùng nhóm.
4. Bỏ tick **"Xem giá vốn, lợi nhuận"** thì nhân viên không thấy giá vốn, lợi nhuận, giá trị tồn kho ở bất kỳ màn hình nào. Mọi quyền đều do máy chủ chặn, không chỉ ẩn trên giao diện.
5. **Cài đặt → Vai trò**: sửa quyền của một vai trò thì mọi người đang dùng vai trò đó đổi theo ngay; thêm vai trò mới khi có khâu mới.
6. Trong hộp thoại của từng người: gửi lại lời mời, gửi email đặt lại mật khẩu, đăng xuất người đó khỏi mọi thiết bị, **khóa tài khoản** (người nghỉ việc: khóa là mất quyền ngay, lịch sử chứng từ vẫn giữ tên họ).

### Chấm công: nhân viên tự chấm, chủ xem công và lương
1. Mở **Nhân viên → Danh sách nhân viên**, thêm mới hoặc chọn người đó. Mỗi nhân viên **bắt buộc có email** (tài khoản đăng nhập); mã nhân viên tự lấy theo email, không nhập tay:
   - Đã có tài khoản trong sổ: chọn ở ô **Tài khoản đăng nhập**.
   - Chưa có tài khoản: nhập **Email nhân viên** rồi bấm Lưu. Hệ thống tạo tài khoản (chỉ chấm công, không có quyền nghiệp vụ nào) và gửi thư có link để nhân viên tự đặt mật khẩu, kèm link trang chấm công. Link đặt mật khẩu có hạn 7 ngày. Nếu nhân viên chưa đặt mật khẩu, hồ sơ hiện **Chờ đặt mật khẩu** và có nút **Gửi lại thư mời**. Email đã có tài khoản thì được gắn luôn, không gửi thư.
   - Mỗi tài khoản chỉ gắn được với một nhân viên trong sổ. Muốn cấp thêm quyền (bán hàng, kho…) thì Tổng quản trị chỉnh ở **Người dùng & quyền**.
   - Nhân viên quên link: trang **Chấm công của tôi** và trang **Bảng chấm công** đều có ô **Link chấm công** kèm nút **Sao chép**. Mở link này, đăng nhập xong là vào thẳng trang chấm công.
2. Nhân viên đăng nhập là vào ngay trang **Chấm công của tôi** (trên điện thoại là nút **Chấm công** ở thanh dưới):
   - Thẻ **Hôm nay**: bấm **Đủ công** hoặc **Nửa ngày** là chấm xong; nghỉ thì bấm **Nghỉ / khác…**. Không cần giờ vào, giờ ra.
   - Lưới cả tháng (T2–CN): bấm một ngày để chấm **Đủ công / Nửa ngày / Nghỉ có phép, có lương / Nghỉ có phép, không lương** (bấm là lưu, có **Hoàn tác**), thêm ghi chú hoặc **Xóa chấm công ngày này**. Ngày chưa tới không chấm được.
   - Xem **lương tạm tính** tháng này (lương theo công + phần chia % doanh thu chung + hỗ trợ ăn trưa, có diễn giải từng dòng), số công, ngày nghỉ và các phiếu lương đã lập. Nhân viên chỉ xem được của chính mình.
3. Chủ cửa hàng hoặc người có quyền **Chấm công** mở **Nhân viên → Bảng chấm công**:
   - Tab **Tổng hợp** liệt kê từng người với công tính lương, ngày nghỉ có lương / không lương và **số ngày còn chưa chấm** (T2–T7). Người quản lý lương thấy thêm doanh thu chung, phần được chia, **lương tạm tính** của từng người và tổng quỹ lương.
   - Bấm tên một người (hoặc tab của họ) để xem lưới tháng và chấm. Popup chấm một ngày có ô **Hỗ trợ ăn trưa (số tiền)** để tick hoặc bỏ tick. Ô có chữ **T** là do nhân viên tự chấm.
   - Tab **Doanh thu chung** (người quản lý lương): bấm **Nhập doanh thu** để nhập tay doanh thu chung của cả nhóm theo ngày; bảng **Chia cho từng người** đặt % mỗi người được chia (sửa số rồi bấm Lưu). Lương tạm tính cộng ngay phần được chia = % × doanh thu chung của tháng. Bấm một dòng doanh thu để sửa hoặc xóa; doanh thu trong kỳ lương đã chốt thì bị khóa.
   - **Xuất Excel** để lưu bảng công. **Lập bảng lương** tạo bảng lương kỳ đó.
4. Khi **chốt bảng lương**, mọi ngày trong kỳ bị khóa (biểu tượng ổ khóa), kể cả với chủ cửa hàng. Muốn sửa thì phải hủy bảng lương.
5. Cách tính: lương tháng đã thỏa thuận ÷ ngày công chuẩn = tiền mỗi công; đủ công = 1 công, nửa ngày = 0,5 công, nghỉ có phép có lương vẫn tính 1 công, nghỉ có phép không lương không tính. Lương = tiền mỗi công × số công + % doanh thu chung + hỗ trợ ăn trưa. Mức lương, ngày công chuẩn riêng, % doanh thu chung và mức ăn trưa riêng đặt ở hồ sơ nhân viên › **Thiết lập lương**. Không có ca, lịch làm việc hay giờ vào / ra.

### Tài khoản của mỗi người (bấm tên ở góc phải trên → Tài khoản của tôi)
- Sửa tên, số điện thoại; đổi mật khẩu; đổi email đăng nhập (link xác nhận gửi tới email mới, email cũ nhận thư báo).
- **Đăng xuất mọi thiết bị khác** khi quên đăng xuất ở máy khác hoặc nghi lộ mật khẩu.
- Mỗi lần đổi / đặt lại mật khẩu, đổi email, chủ tài khoản đều nhận thư báo.

### Quên mật khẩu
- Ở trang đăng nhập bấm **Quên mật khẩu?**, nhập email → nhận link đặt mật khẩu mới (hạn 60 phút, dùng 1 lần).
- Tổng quản trị cũng gửi được email đặt lại mật khẩu cho nhân viên trong **Người dùng & quyền**.
- Khẩn cấp (máy chủ chưa gửi được thư): người quản trị máy chủ chạy `npm run reset-password -- email@gmail.com MatKhauTam123`. Lần đăng nhập tới phải đổi mật khẩu, việc này được ghi vào **Nhật ký bảo mật** và báo qua email cho chủ tài khoản.

### Nhật ký bảo mật (Cài đặt → Nhật ký bảo mật, chỉ Tổng quản trị)
Ghi mọi lần đăng nhập (kể cả sai), đổi / đặt lại mật khẩu, đổi email, cấp quyền, khóa tài khoản, kèm thời điểm và IP.

### Dev kiểm thử mà không thấy dữ liệu thật
- Dev **không có tài khoản** trên bản chạy thật. Dev test toàn bộ trên máy mình bằng dữ liệu mẫu (`npm run seed:sample` hoặc bật Dữ liệu mẫu ở Bảng điều khiển): có sẵn tài khoản quản trị mẫu, `lan.nhanvien@demo.vn` và một tài khoản cho mỗi vai trò mẫu (`nhan-vien-ban-hang.mau@demo.vn`, `thu-kho.mau@demo.vn`, `ke-toan.mau@demo.vn`, `nhan-su.mau@demo.vn`, `chi-xem.mau@demo.vn`), cùng mật khẩu với quản trị mẫu.
- Máy dev chưa khai SMTP thì thư (link mời, quên mật khẩu) in ra cửa sổ nhật ký của máy chủ để test. Bản chạy thật không bao giờ in link ra log.
- Mật khẩu quản trị thật chỉ chủ doanh nghiệp biết (xem Bước 2). Dev giữ `.env` cũng không đăng nhập được.
- Giới hạn cần biết: ai có quyền **root trên máy chủ** vẫn đọc được tệp CSDL và bản sao lưu. Phần mềm không chặn được điều đó, chỉ làm cho mọi can thiệp qua ứng dụng đều để lại dấu vết. Muốn kín hoàn toàn thì sau khi bàn giao, chủ doanh nghiệp giữ mật khẩu root / SSH và chỉ cấp cho dev khi cần cập nhật bản mới.

## 3. Nhập dữ liệu ban đầu (một lần, ngày 01/10/2026)

Làm lần lượt trong **từng sổ** (chọn sổ ở thanh trên cùng trước):

1. **Cài đặt → Thông tin sổ**: kiểm tra tên sổ, thuế, tên các mức giá (3 mức bắt buộc, mức 4 và 5 có thể để trống), hàng có đóng gói hay không, địa chỉ và điện thoại in trên phiếu.
2. **Cài đặt → Quỹ tiền**: nhập số dư đầu kỳ của Tiền mặt và Tài khoản ngân hàng (thêm quỹ nếu cần, ví dụ "Ví TikTok").
3. **Sản phẩm → Nhập từ Excel**: dùng file có sẵn của cửa hàng, hoặc nút **Tải file mẫu** (giống `mau-excel/mau-hang-hoa_ThanhHai.xlsx` và `_VuGia`). File mẫu mỗi sổ chỉ có các cột sổ đó dùng: sổ Thanh Hải có chất liệu, định mức, 5 mức giá và các cột đóng gói; sổ Vũ Gia có 4 mức giá Lẻ / Sỉ / CTV / CH và không có cột đóng gói, định mức.
   - Cột **Định mức** ghi kiểu "27 viên/m2" (theo m²) hoặc "5 viên/m dài" (theo mét dài).
   - Mỗi dòng là một biến thể và có một mã SKU riêng. Để trống SKU thì hệ thống tự cấp mã.
   - Số lượng × giá vốn được ghi thành **phiếu Tồn đầu kỳ**. Phiếu này không tính vào doanh thu hay công nợ.
   - Sau khi ghi có **bảng đối chiếu** giữa "Theo file" và "Đã ghi vào sổ" (số mã, tổng số lượng, tổng giá trị), mỗi dòng ghi Khớp hoặc Lệch.
   - File gốc không bị sửa.
4. **Khách hàng → Nhập từ Excel** (`mau-khach-hang.xlsx`): gồm mức giá áp dụng, số ngày được nợ, **nợ đầu kỳ** và hạn trả.
5. **Nhà cung cấp → Nhập từ Excel** (`mau-nha-cung-cap.xlsx`): gồm nợ đầu kỳ với xưởng.
6. Xem lại **Tổng quan**: giá trị tồn kho, khách còn nợ, nợ nhà cung cấp và tồn quỹ phải khớp với sổ cũ.

### Quy trình nhập từ file Excel

Hàng hóa, khách hàng và nhà cung cấp đều nhập theo 3 bước. Đọc được `.xlsx`, `.xls`, `.csv`.

1. **Chọn file.** File nhiều sheet thì phần mềm tự chọn sheet khớp nhiều cột nhất, và tự tìm dòng tiêu đề. Có thể đổi lại cả hai.
2. **Chọn cột.** Mặc định chọn tất cả các cột nhận ra được.
   - Bỏ tick cột nào thì cột đó không được nhập, dữ liệu trong sổ giữ nguyên.
   - Cột chưa nhận ra thì chọn ở ô **Nhập vào**. Mỗi trường chỉ nhận từ một cột.
   - Cảnh báo ở đầu bước: cột trống, cột có ô sai định dạng, cột có dữ liệu nhưng không có chỗ nhập, cột đang ẩn trong Excel, thiếu cột mã.
   - Bị chặn không cho đi tiếp nếu không nhận ra cột nào, hoặc không có cả cột Tên lẫn cột Mã.
3. **Kiểm tra & nhập.** Mỗi dòng có một trạng thái: Mới, Cập nhật (nêu rõ từng giá trị đổi), Không đổi, Nghi trùng, Lỗi. Dòng lỗi bị bỏ qua, các dòng khác vẫn nhập được.

Quy tắc khi nhập:

- **Không dùng cột nào** (ví dụ Mẫu, Màu sắc / men): để trống cả cột, xóa cột, hoặc bỏ tick đều được.
- **Ô trống:** hàng mới để trống, hàng đã có giữ nguyên giá trị cũ. Ô trống không bao giờ xóa dữ liệu trong sổ.
- **Cập nhật một phần:** file chỉ cần cột mã và cột muốn đổi, ví dụ SKU + Giá lẻ để sửa giá hàng loạt.
- **Mã đã có:** chỉ cập nhật thông tin và giá. Tồn kho, giá vốn và nợ đầu kỳ không đổi theo file.
- **Không có mã:** dòng giống hệt dữ liệu trong sổ được đánh dấu Nghi trùng và mặc định bỏ qua. Hàng so theo tên, mẫu, cỡ, màu, ĐVT; khách và nhà cung cấp so theo tên, điện thoại.
- **Nhập lại cùng file** không nhân đôi: mọi dòng báo Không đổi.

File tải về từ nút **Xuất Excel** ở trang Hàng hóa, Khách hàng, Nhà cung cấp nhập lại được ngay: sửa giá hoặc thông tin trong Excel rồi nhập lại. Các cột chỉ để xem như Còn phải thu, Quá hạn sẽ được báo là không nhập.

### Mức giá 4, 5, đóng gói và bán khi chưa có tồn

- **Mức giá 4 và 5:** bật bằng cách đặt tên ở **Cài đặt → Mức giá bán** (muốn dùng mức 5 thì phải có tên mức 4). Sổ Thanh Hải có sẵn 5 mức: Giá lẻ, Giá đại lý I, Giá công trình, Giá đại lý II, Giá công trình lẻ. Sổ Vũ Gia có 4 mức: Giá lẻ, Giá sỉ, Giá CTV, Giá CH. Khi đó sản phẩm, khách hàng, đơn hàng và file Excel đều có thêm các mức này. Muốn bỏ một mức thì xóa tên của nó, sau khi đã đổi mức giá của các khách đang dùng.
- **Hàng có đóng gói (hộp, thùng):** tick trong **Cài đặt → Hàng hóa**. Sổ Thanh Hải bật sẵn, mỗi mã tự chọn đóng theo hộp hoặc theo thùng. Sổ Vũ Gia tắt sẵn: form hàng hóa, màn bán hàng và chứng từ không hiện quy cách, số hộp; trọng lượng mỗi cái vẫn dùng để tính tổng kg khi gửi hàng.
- **Bán khi tồn kho không đủ:** mặc định được bán, kể cả khi tồn thành số âm (ví dụ hàng chưa nhập kho nhưng đã giao cho khách). Chủ cửa hàng và nhân viên có quyền bán hàng đều giao được, không cần tick thêm. Muốn chặn thì bỏ tick **Cho phép bán khi tồn kho không đủ** trong Cài đặt của từng sổ.
- **Khi bán vượt tồn:** tồn kho bị âm và hiện "âm kho" cho đến khi nhập hàng về. Phần chênh lệch được tính vào giá vốn lúc nhập, nên lãi của các đơn đó có thể chưa chính xác.

### Khi cập nhật phần mềm

Nếu bản mới đổi cấu trúc dữ liệu, máy chủ tự sao lưu rồi nâng cấp khi khởi động. Bản sao nằm cạnh file dữ liệu, tên kết thúc bằng `.truoc-nang-cap-v1.bak`.

## 4. Quy tắc tính (đã kiểm thử)

| Nghiệp vụ | Ảnh hưởng |
|---|---|
| Đơn **nháp** | Không giữ hàng, không tính doanh thu |
| Đơn **đã xác nhận** | Giữ hàng (giảm "có thể bán"), chưa tính doanh thu |
| **Giao hàng** | Trừ kho, ghi doanh thu và giá vốn (theo phương pháp đang chọn, lưu cố định), phát sinh công nợ |
| **Tiền cọc** | Không phải doanh thu; hiện là "khách trả trước" |
| **Đặt hàng nhập / đặt xưởng** | Không tăng kho. Chỉ khi **nhận hàng** (hoặc bấm Hoàn thành ở phiếu nhập hàng) mới tăng kho và giá vốn bình quân |
| **Giảm giá khi nhập** | Giảm giá từng dòng và giảm giá cả phiếu đều trừ vào giá nhập, nên giá vốn và nợ nhà cung cấp tính theo số đã giảm |
| **Hủy phiếu nhập** | Xuất lại kho đúng giá trị đã nhập. Phải hủy phiếu chi và phiếu trả hàng nhập của phiếu đó trước |
| **Trả hàng nhập** | Xuất kho (theo giá đã nhập, hoặc giá vốn bình quân nếu lập riêng) và giảm nợ nhà cung cấp theo **giá trả lại** |
| Bước sản xuất | Chờ sản xuất → Đang sản xuất → Đang trong lò → Đã sản xuất, chưa giao hàng → Đang giao về. "Đã nhận một phần / đủ" do phần mềm tự cập nhật |
| **Khách trả hàng** | Đảo doanh thu và giá vốn theo đúng giá lúc giao. Hàng lỗi không nhập lại thì ghi vào hao hụt |
| **Khách trả thì trả luôn nhà cung cấp** | Hộp Trả hàng có sẵn dấu chọn tự lập phiếu trả hàng nhập (TN) cho nhà cung cấp đã nhập món đó, **đúng giá nhập**, không trừ phí trả hàng của khách; công nợ nhà cung cấp giảm theo. Bỏ dấu chọn nếu muốn giữ hàng lại bán. Xóa phiếu khách trả thì phiếu TN kèm theo tự hủy. Phiếu khách trả lập trước đó: mở phiếu, bấm **Lập phiếu trả nhà cung cấp** |
| **Vỡ, lỗi, thất thoát** | Phiếu điều chỉnh kho có lý do; giá trị tính vào chi phí vận hành |
| **TikTok** | Phiếu thu ghi đủ số tiền đơn; phí sàn ghi riêng ở **Chi phí** (nhóm "Phí sàn TMĐT") |
| Xóa / sửa | Không xóa lịch sử. Phiếu sai thì **hủy** (vẫn lưu, có lý do) rồi lập lại. Mọi thay đổi ghi vào Nhật ký |
| Bấm lưu 2 lần | Không ghi trùng (mỗi lần bấm có một mã yêu cầu) |
| Bán vượt tồn | Bị chặn (có thể mở trong Thiết lập) |
| Khóa sổ | Đặt "Khóa sổ đến ngày" sau khi chốt tháng; không ai ghi được chứng từ vào kỳ đã khóa |

Thuế GTGT 1% và thuế TNCN 17% trong phần mềm là **số ước tính để quản trị**, không thay tờ khai. Quy định thuế hộ kinh doanh có thể thay đổi, anh nên đối chiếu với kế toán.

## 5. Sao lưu và khôi phục

- **Tự động:** mỗi đêm lúc 03:00 máy chủ sao lưu nguyên cơ sở dữ liệu vào `/data/backups/gomsu-YYYY-MM-DD.db` (trong volume `gomsu-data`), giữ 14 bản gần nhất (đổi bằng `BACKUP_KEEP_DAYS`). Bản sao lưu nằm cùng máy chủ, nên bật thêm sao lưu volume của Coolify hoặc định kỳ chép thư mục `backups` ra nơi khác.
- **Tự tải:** **Cài đặt → Nhập / sao lưu dữ liệu → Tải bản sao lưu** (Excel để xem, JSON để lưu trữ). Nên tải mỗi tháng, mỗi sổ một bản, cất trên Google Drive hoặc USB.
- **Khôi phục về một ngày cũ:** dừng dịch vụ app, chép tệp `backups/gomsu-<ngày>.db` đè lên `/data/gomsu.db` (xóa kèm `gomsu.db-wal`, `gomsu.db-shm` nếu có), rồi bật lại. Việc này ghi đè toàn bộ dữ liệu hiện tại, nên giữ lại một bản tệp hiện tại trước khi làm.

### Chuyển dữ liệu từ bản cũ (Supabase) sang máy chủ mới
1. Trên **bản cũ**, đăng nhập tài khoản chủ, chọn sổ **Thanh Hải** → **Cài đặt → Nhập / sao lưu dữ liệu → Tải bản sao lưu JSON**. Làm tương tự với sổ **Vũ Gia**. Được 2 tệp `sao-luu_TH_….json` và `sao-luu_VG_….json`.
2. Trên **máy chủ mới**, tạo tài khoản chủ (mục 2, Bước 2). Hai sổ trống được tạo sẵn.
3. Chọn sổ **Gốm sứ Thanh Hải** → **Cài đặt → Nhập / sao lưu dữ liệu → Nhập bản sao lưu JSON** → chọn tệp của Thanh Hải → xem tóm tắt → bấm **Nhập** (bấm 2 lần để xác nhận). Chuyển sang sổ **Gốm Vũ Gia** và nhập tệp của Vũ Gia.
4. Kiểm tra bảng kết quả: số dòng từng loại dữ liệu và dòng "Tồn kho từng mã khớp sổ kho". Đối chiếu Tổng quan với bản cũ.
5. Thêm lại nhân viên trong **Người dùng & quyền** (tài khoản đăng nhập không chuyển theo tệp, nhân viên đăng ký lại bằng email của họ). Thông báo điện thoại cũng phải bật lại trên từng máy.

- Chỉ nhập được vào sổ **chưa có chứng từ**. Danh mục mặc định của sổ trống (2 quỹ, khách lẻ) được thay bằng dữ liệu trong tệp. Mã chứng từ tiếp tục đánh số nối tiếp bản cũ.
- Máy chủ tự sao lưu cơ sở dữ liệu ngay trước mỗi lần nhập (`/data/backups/gomsu-<ngày>-truoc-nhap-….db`).
- Chức năng này cũng dùng để khôi phục một sổ sang máy chủ khác bằng tệp JSON tải từ máy chủ mới.

## 6. Kiểm thử nghiệp vụ

Trong thư mục `server/`: `npm install` rồi `npm test`. Bộ kiểm thử dựng một cơ sở dữ liệu trống trong bộ nhớ và chạy đủ 9 tình huống yêu cầu:
- bán thu đủ, bán nợ, đặt cọc, giao từng phần, nhận từng phần, trả hàng, hủy đơn, hàng vỡ, nhập cùng SKU giá mới;
- thêm: bán theo bộ, chống ghi trùng, phân quyền, sổ Vũ Gia với TikTok và phí sàn, đối chiếu các số tổng, vận chuyển, tiền về, thông báo, chi phí, chứng từ, đăng nhập và webhook qua HTTP.

Kết quả gần nhất: 375 đạt / 0 lỗi.

Hai người bấm lưu đúng cùng lúc trên cùng một mặt hàng không thể làm lệch số: máy chủ xử lý từng thao tác ghi một, trọn vẹn trong một giao dịch.

## 7. Vận chuyển (Shopee Express, BEST Express), tiền về tài khoản, thông báo điện thoại

### 7.1 Đã có ngay (không cần đăng ký thêm)
- **Mã QR chuyển khoản theo đơn** (chuẩn VietQR): hiện trong màn hình đơn hàng và in trên phiếu. Khách quét bằng app ngân hàng nào cũng tự điền số tiền còn phải trả và nội dung **mã sổ + mã đơn** (ví dụ `THHD000012` cho hóa đơn, `VGDH000007` cho đơn đặt hàng). Như KiotViet, hóa đơn bán ngay mang mã `HD…`, đơn đặt hàng mang mã `DH…`. Hai sổ dùng chung một tài khoản Vietcombank, phần mềm phân biệt nhờ mã sổ. Khai báo tài khoản: **Cài đặt → Tài khoản nhận tiền**, làm cho từng sổ.
- **Vận đơn SPX**:
  - Khi giao hàng, tick **Gửi qua Shopee Express** rồi dán mã vận đơn (SPXVN…) và tiền thu hộ (COD). Hoặc mở đơn rồi bấm **Tạo vận đơn SPX**.
  - Trang **Vận chuyển SPX** có các trạng thái giống app SPX: Chờ lấy hàng → Đã lấy hàng → Đang trung chuyển → Đang giao → Giao thành công / Giao thất bại → Đang hoàn → Đã hoàn.
  - Cập nhật trạng thái theo một trong hai cách:
    - **bằng tay**: mở vận đơn rồi chọn trạng thái;
    - **hàng loạt**: tải danh sách đơn từ trang quản lý SPX ra Excel, rồi bấm **Cập nhật từ file SPX**.
- **Hàng hoàn**: khi SPX hoàn hàng, mở vận đơn rồi bấm **Nhận hàng hoàn → nhập lại kho**. Phần mềm lập phiếu khách trả, đưa hàng về kho và đảo doanh thu, công nợ. Hàng vỡ thì bỏ chọn "Nhập lại để bán".
- **Đối soát COD**:
  - Khi giao thành công, tiền COD chuyển sang trạng thái "SPX đang giữ".
  - Khi SPX chuyển tiền gộp về tài khoản, bấm **Đối soát COD** và chọn các vận đơn có trong bảng đối soát của SPX.
  - Mỗi vận đơn được lập một phiếu thu gạch nợ đúng đơn. Phần SPX trừ (cước, phí thu hộ) ghi vào chi phí "Vận chuyển".
- **Chuông thông báo** trong phần mềm, có 5 loại tin:
  - đơn mới;
  - vận chuyển (đã lấy hàng, đang giao, giao thành công / thất bại, hoàn hàng);
  - tiền về;
  - báo cáo cuối ngày;
  - nhắc công nợ.

  Nhân viên chỉ nhận loại tin hợp với quyền của mình: không có quyền thu chi thì không thấy tin tiền về, không có quyền xem giá vốn thì không nhận báo cáo ngày.

### 7.2 Tiền về tự động qua SePay
1. Đăng ký tại https://sepay.vn, thêm tài khoản **Vietcombank hộ kinh doanh**. Từ 06/2026, SePay hỗ trợ tài khoản doanh nghiệp/hộ kinh doanh của Vietcombank qua VCB OneQR; cần liên hệ SePay để kích hoạt. Gói miễn phí được 50 giao dịch/tháng, gói trả phí từ khoảng 70.000–120.000đ/tháng; xem giá mới nhất tại sepay.vn/bang-gia.html.
2. Đặt các biến môi trường của ứng dụng trên Coolify (rồi Deploy lại):
   - `SEPAY_API_KEY` = một chuỗi bí mật anh tự đặt, sau đó nhập đúng chuỗi này trên SePay;
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` = tạo bằng lệnh `npx web-push generate-vapid-keys`;
   - `VAPID_SUBJECT` = `mailto:` + email của anh;
   - `TRACKING_WEBHOOK_SECRET` = chuỗi bí mật, chỉ cần khi nối theo dõi vận đơn tự động.
3. Trên SePay: **WebHooks → Thêm**, URL `https://<tên-miền>/api/hooks/sepay`, kiểu chứng thực **API Key**, dán đúng `SEPAY_API_KEY`. Chọn sự kiện **tiền vào**.
4. Lịch tự động không cần cài: máy chủ tự chạy báo cáo ngày 21:00, nhắc nợ 08:00 và gửi thông báo mỗi phút.
5. Chuyển thử 2.000đ với nội dung là mã một đơn đang nợ, ví dụ `THDH00001`. Trong vài giây, mục **Tiền về TK** phải hiện giao dịch và đơn được gạch nợ.

Cách phần mềm xử lý từng khoản tiền về:
- **Nội dung có mã sổ + mã đơn**: tự lập phiếu thu, gạch nợ đúng đơn. Phần trả dư tính là khách trả trước. Tiền cọc của đơn chưa giao **không** tính vào doanh thu.
- **Không có mã đơn**: vào mục "Chờ xử lý" và gửi thông báo. Anh chọn một trong bốn cách:
  - ghi vào một đơn;
  - ghi vào công nợ của khách (ghi theo ngày, không chia vào đơn nào);
  - đối soát COD SPX;
  - bỏ qua, có ghi lý do.
- **SePay gửi lại cùng giao dịch**: không ghi lần hai.
- **Ghi nhầm**: hủy phiếu thu đó, giao dịch quay lại "Chờ xử lý" để ghi lại.

### 7.3 Thông báo lên điện thoại
1. Đặt `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` như mục 7.2 bước 2. Giao diện tự lấy khóa công khai từ máy chủ, không cần build lại.
2. Lịch tự động chạy sẵn trong máy chủ (giờ Việt Nam):
   - báo cáo ngày lúc 21:00;
   - nhắc nợ lúc 08:00;
   - gửi thông báo mỗi phút (và ngay sau mỗi thao tác tạo thông báo).
3. Trên điện thoại:
   - **Android**: mở phần mềm bằng Chrome → **Cài đặt → Thông báo điện thoại → Bật thông báo trên máy này** → Cho phép.
   - **iPhone** (iOS 16.4 trở lên): mở bằng Safari → nút Chia sẻ → **Thêm vào MH chính** → mở phần mềm từ biểu tượng mới → Cài đặt → bật thông báo.
4. Thông báo được gửi tới **thiết bị đã đăng nhập và bấm bật**, không gửi theo số điện thoại. Mỗi máy bật riêng, và một người có thể bật trên nhiều máy.

### 7.4 Theo dõi vận đơn SPX tự động (làm sau)
Hiện tại trạng thái vận đơn được cập nhật bằng tay hoặc từ file Excel của SPX. Có 2 cách để tự động hoàn toàn:
- **Kết nối chính thức SPX**: SPX cho phần mềm bán hàng kết nối bằng Secret Key lấy tại trang quản trị SPX (Quản lý tài khoản → Hồ sơ shop), nhưng không công bố tài liệu kỹ thuật. Hãy xin nhân viên phụ trách tài khoản SPX tài liệu API hoặc webhook trạng thái đơn. Khi có tài liệu, chỉ cần chuyển dữ liệu SPX gửi sang dạng `{tracking_no, status, detail, at}` rồi gửi vào `https://<tên-miền>/api/hooks/tracking?carrier=SPX&secret=<TRACKING_WEBHOOK_SECRET>`, vì phần ghi sổ, lịch sử và thông báo đã sẵn sàng.
- **Dịch vụ tra vận đơn trả phí** có hỗ trợ SPX Việt Nam, ví dụ TrackingMore: đặt webhook của dịch vụ về `https://<tên-miền>/api/hooks/tracking?secret=<TRACKING_WEBHOOK_SECRET>`. Địa chỉ này đã đọc được định dạng của TrackingMore, nhưng cần thử với tài khoản thật trước khi dựa vào.

### 7.4b Kết nối BEST Express
- **Dùng được ngay:** khi giao hàng, tick **Gửi qua đơn vị vận chuyển**, chọn **BEST Express**, rồi dán mã vận đơn và tiền COD. Hoặc mở đơn rồi bấm **Tạo vận đơn**. Trang **Vận chuyển** lọc được theo hãng. Đối soát COD làm **riêng từng hãng**, vì phần mềm không cho trộn SPX với BEST trong một lần đối soát. Khoản tiền về có chữ "BEST EXPRESS" được gợi ý là tiền COD của BEST.
- **Tự động nhận trạng thái từ BEST:** BEST không công bố tài liệu công khai, nhưng có gửi trạng thái vận đơn về phần mềm của shop qua webhook (đây là cách các phần mềm bán hàng như Getfly đang kết nối). Các bước:
  1. Đặt biến `TRACKING_WEBHOOK_SECRET` trên Coolify (mục 7.2 bước 2). Đã đặt cho SPX rồi thì dùng chung.
  2. Vào **Cài đặt → Đơn vị vận chuyển → BEST Express**, chép địa chỉ `https://<tên-miền>/api/hooks/tracking?carrier=BEST&secret=<khóa>` và gửi cho nhân viên phụ trách tài khoản BEST, đề nghị bật **webhook cập nhật trạng thái vận đơn**.
  3. Xin BEST **danh sách mã trạng thái**. Hiện phần mềm mới biết chắc mã **666 = Giao hàng thành công**; các trạng thái khác được hiểu theo chữ mô tả (Đang giao, Giao không thành công, Hoàn hàng…).
  4. Gửi thử một đơn. Mục **Nhật ký BEST gửi về** (ở cùng trang Cài đặt) hiện từng lần BEST gửi sang. Dòng **"Chưa đọc được"** nghĩa là cần bổ sung cách đọc: gửi lại dòng đó (hoặc danh sách mã của BEST) để chỉnh. Dữ liệu chưa đọc được vẫn được lưu nguyên văn và không gây lỗi.
- **Trong lúc chờ BEST:** cập nhật trạng thái bằng tay ở từng vận đơn, hoặc tải danh sách đơn từ trang quản lý BEST ra Excel rồi dùng **Vận chuyển → Cập nhật từ file Excel**. Phần này đọc được cột "Mã vận đơn / Bill code" và "Trạng thái".
- **Đã thử:** hàm nhận BEST đã chạy trên đúng cơ sở dữ liệu với các kiểu dữ liệu thường gặp (một đơn, danh sách nhiều đơn, dạng form, mã 666). Kết quả: cập nhật đúng trạng thái, BEST gửi lại cùng dữ liệu không bị ghi trùng, mã lạ được lưu vào nhật ký, sai khóa bị chặn. **Chưa thử với BEST thật**, vì chưa có mẫu dữ liệu thật của BEST.

### 7.5 Những phần CHƯA thử được
- **Gửi thông báo tới máy chủ push thật** của Google/Apple và **webhook SePay thật**: cần thử sau khi đưa lên, bằng một giao dịch nhỏ như bước 7.2.5. Webhook SePay và vận đơn đã chạy thử qua HTTP với dữ liệu mẫu: tự gạch nợ đúng, không ghi trùng, sai khóa bị chặn.
- **Định dạng file Excel do SPX xuất**: phần mềm tự dò cột "Mã vận đơn" và "Trạng thái". Nếu file thật có tên cột khác, gửi file để chỉnh.

## 8. Chi phí theo nhóm

**Ghi chi phí:** vào **Chi phí → Ghi chi phí**, chọn **nhóm**, chọn **khoản mục**, nhập số tiền. Nếu khoản cần ghi chưa có trong danh sách, chọn "+ Khoản khác" rồi tự gõ tên.

| Nhóm | Khoản mục có sẵn |
|---|---|
| Mặt bằng | Thuê nhà / cửa hàng · Thuê kho · Phí dịch vụ, an ninh, vệ sinh |
| Điện, nước, internet | Tiền điện · Tiền nước · Internet, điện thoại · Gas, rác thải |
| Công cụ dụng cụ | Kệ, tủ, bàn trưng bày · Thiết bị (máy in, camera, đèn, điện thoại livestream) · Dụng cụ đóng gói, bán hàng · Sửa chữa, bảo trì |
| Marketing | Quảng cáo Facebook · Quảng cáo TikTok · Quảng cáo khác · KOC / KOL, affiliate · Chụp ảnh, quay video, đạo cụ · In ấn, biển bảng · Quà tặng, khuyến mãi, hàng mẫu |
| Chi phí bán hàng | Phí vận chuyển (ship, COD) · Bao bì, đóng gói · Phí sàn TMĐT · Phí ngân hàng, thanh toán · Hoa hồng bán hàng, CTV · Hàng tặng kèm |
| Nhân sự | Lương · Thưởng · Bảo hiểm, phụ cấp · Ăn uống, liên hoan |
| Quản lý & khác | Phần mềm, ứng dụng · Thuế môn bài, lệ phí · Văn phòng phẩm · Tiếp khách · Chi phí khác |

- **Sửa danh mục:** vào **Cài đặt → Danh sách chọn → Danh mục chi phí** để thêm, bớt hoặc đổi tên nhóm và khoản mục. Mỗi sổ có danh mục riêng.
- **Phân bổ dần:** dùng cho khoản trả một lần nhưng dùng nhiều tháng, như kệ, camera, máy in, hoặc tiền nhà trả trước 3–6 tháng. Chọn "Chia đều N tháng". Tiền ra khỏi quỹ một lần, còn lãi lỗ mỗi tháng chỉ tính một phần, nên tháng mua đồ không bị lỗ ảo. Ví dụ: camera 12.000.000 đ chia 12 tháng thì mỗi tháng tính 1.000.000 đ.
- **Phân bổ cho nhiều thương hiệu:** trong form ghi chi phí, khung "Phân bổ cho thương hiệu" cho chia 1 khoản (vd. lương kế toán làm chung) cho Thanh Hải, Anamtile theo %. Kéo thẻ thương hiệu vào thanh màu để thêm, kéo vạch trắng giữa hai đoạn để đổi tỷ lệ, kéo một đoạn lên trên (hoặc bấm ×) để bỏ; ô % bên dưới nhập được số chính xác. Sổ đang mở là sổ trả tiền: giữ đủ số tiền trong quỹ và công nợ nhưng lãi lỗ chỉ tính phần của mình. Mỗi thương hiệu khác tự có 1 khoản "phần chia" (ghi rõ nguồn, không động tới quỹ của sổ đó). Sửa hay hủy khoản gốc thì phần chia đổi theo; phần chia không sửa riêng được. Muốn chia cho sổ nào, tài khoản phải có quyền ghi chi phí ở sổ đó.
- **Chi phí định kỳ hằng tháng:** tab **Chi phí → Định kỳ hằng tháng** dành cho khoản lặp lại như thuê nhà, Claude AI, internet, lương cố định. Bấm một mục ở dòng **Thêm nhanh** (hoặc "Khoản định kỳ mới"), nhập số tiền, tháng bắt đầu, có thể chọn quỹ để tự lập phiếu chi và chia cho nhiều thương hiệu như trên. Đến ngày hẹn phần mềm tự ghi khoản chi phí; máy chủ tắt vài hôm thì kỳ đã qua được ghi bù, không ghi trùng. Ngày 29–31 rơi vào tháng ngắn hơn thì ghi vào ngày cuối tháng. Các khoản được gom theo ngày ghi, chỉ hiện những ngày có khoản chi; dải số 1–31 phía trên tô màu các ngày có khoản, bấm để nhảy tới. Đổi ngày ghi bằng ô chọn ngày ngay trên từng dòng; nút tạm dừng / chạy lại, "Ghi ngay" (ghi kỳ tháng này trước ngày hẹn) và "Sửa" cũng nằm trên dòng đó. Xóa khoản định kỳ không xóa các kỳ đã ghi.
- **Tự ghi, không cần nhập lại:** cước, phí COD bị trừ khi đối soát SPX hoặc BEST, tự vào nhóm "Chi phí bán hàng". Phí sàn TikTok ghi ở mục Chi phí (phiếu thu tiền không còn ô phí sàn).
- **Không ghi ở đây:**
  - tiền nhập hàng, vì đã nằm trong giá vốn;
  - thuế GTGT 1% và thuế TNCN 17%, vì phần mềm tự ước tính trong lãi lỗ.
- **Báo cáo:** vào **Báo cáo → Chi phí**, có hai cách xem:
  - "Theo nhóm & khoản mục": cho biết tiền đi vào đâu;
  - "So sánh theo tháng": nhóm × tháng, ví dụ để xem chi phí Marketing tăng hay giảm qua các tháng.

  Cả hai đều xuất được ra Excel, và tổng luôn khớp với dòng "Chi phí" trong lãi lỗ.

## 9. Xuất chứng từ PDF cho khách

**Mọi giấy tờ của một hóa đơn ở cùng một chỗ:** mở chi tiết hóa đơn (trang Hóa đơn, Đặt hàng, hoặc hồ sơ khách → Lịch sử bán / trả hàng), bấm nút **Giấy tờ** ở cuối, hoặc vào thẻ **Giấy tờ**. Giấy tờ xếp theo trình tự công việc:

- **Bán hàng:** Hóa đơn bán hàng, Đơn đặt hàng (đơn đặt), Phiếu yêu cầu xuất hóa đơn VAT (khách công ty; đầu phiếu luôn là Công ty Thanh Hải vì chỉ công ty mới xuất được hóa đơn; trên hộp in chọn được "Không xuất cước vận chuyển" để bỏ dòng cước khỏi hóa đơn).
- **Đóng & giao hàng:** Phiếu đóng hàng, Biên bản bàn giao, Phiếu xuất kho, Hợp đồng vận chuyển, Giấy chứng nhận xuất xưởng.
- **Đối chiếu sau giao hàng** (khi đơn đã giao): Đối chiếu công nợ, Đối chiếu số lượng.

Thẻ **Giấy tờ** còn có phần **Theo dõi giấy tờ đã ký** (tải bản đã ký, đánh dấu có bản giấy). Trong hộp in / xuất, các thẻ chứng từ cũng xếp theo ba nhóm trên, có vạch ngăn giữa các nhóm.

| Chứng từ | Mở từ đâu | Đơn vị phát hành mặc định |
|---|---|---|
| Hóa đơn bán hàng | Chi tiết đơn → **Giấy tờ** | Hộ kinh doanh |
| Đơn đặt hàng | Chi tiết đơn → **Giấy tờ** → "Đơn đặt hàng" | Hộ kinh doanh |
| Phiếu đóng hàng | Chi tiết đơn → **Giấy tờ** → "Phiếu đóng hàng" | Hộ kinh doanh |
| Biên bản bàn giao hàng hóa | Chi tiết đơn → **Giấy tờ**, hoặc bấm vào một lần giao (tự mở ngay sau khi bấm Giao hàng) | Công ty (có logo) |
| Phiếu xuất kho | Như biên bản, thẻ "Phiếu xuất kho" | Hộ kinh doanh |
| Phiếu thu / phiếu chi | Thu chi → mở phiếu → **Xuất phiếu PDF**; tự mở khi giao hàng có tick "Thu luôn" hoặc thu tiền nhanh trên danh sách | Hộ kinh doanh |

- **Ghi chú của đơn** in trên mọi chứng từ của đơn (hóa đơn, đơn đặt hàng, biên bản bàn giao, phiếu xuất kho, hợp đồng vận chuyển, yêu cầu xuất hóa đơn VAT, giấy chứng nhận xuất xưởng, biên bản đối chiếu), trừ **Phiếu đóng hàng**. Lấy từ ghi chú của đơn; sửa riêng cho một chứng từ ở ô **Ghi chú** trên hộp in. Để trống thì không in dòng ghi chú. Mẫu in riêng đã tự soạn cần thêm biến {Ghi_Chu} nếu muốn in.
- **Sau khi giao hàng:** khung **Xuất chứng từ giao hàng** bên trái cho chọn Hợp đồng vận chuyển, Hóa đơn bán hàng, Biên bản giao hàng (và Phiếu thu nếu vừa thu tiền). Chọn 1 hoặc nhiều rồi bấm **Tải … chứng từ**: mặc định gộp vào một tệp PDF, mỗi chứng từ một trang mới; bỏ tick "Gộp vào một tệp PDF" để tải từng tệp. Lựa chọn được nhớ cho lần sau.
- **Sau khi giao nhiều đợt:** ở chi tiết đơn, mục "Các đợt giao hàng", bấm **Hồ sơ đối chiếu** (trong hợp đồng: **Bộ hồ sơ đối chiếu & giao hàng**). Có hai thẻ:
  - **Đối chiếu công nợ:** từng đợt giao (gộp ô STT, ngày giao, tổng theo đợt), tổng tiền, VAT, tổng thanh toán (1), đã thanh toán (2) kèm từng lần thu (thu trước đợt giao đầu tiên ghi "Đặt cọc"), còn thanh toán (3) và số tiền bằng chữ.
  - **Đối chiếu số lượng:** mỗi ngày giao một hàng, mỗi mặt hàng một cột theo thứ tự trong đơn. Hàng đầu là **Số lượng đặt hàng**, cuối bảng là **Tổng đã giao** và **Còn phải giao**, để khách biết đã giao bao nhiêu, còn bao nhiêu. Bảng gộp nhiều hóa đơn lấy số đặt và còn phải giao theo các đơn của những hóa đơn đó.
  - Đơn có hợp đồng thì ghi "THEO HỢP ĐỒNG SỐ …", chưa có hợp đồng thì ghi "THEO ĐƠN HÀNG SỐ …".
  - Khung **Bộ hồ sơ đối chiếu & giao hàng** bên trái tải một tệp PDF gồm đối chiếu công nợ, đối chiếu số lượng và biên bản bàn giao của từng đợt (theo ngày giao). Bỏ tick phần không cần, hoặc bỏ "Gộp vào một tệp PDF" để tải từng tệp.
  - Đầu bảng đối chiếu in **Tên viết tắt** của đơn vị (vd. CÔNG TY TNHH SX&TM THANH HẢI): khai ở Cài đặt → Mẫu in → Đơn vị phát hành; để trống thì in tên pháp lý.
- **Đối chiếu nhiều hóa đơn của một khách:** Khách hàng → bấm vào khách → thẻ **Giấy tờ đơn hàng** → **Đối chiếu nhiều hóa đơn**. Lọc theo "Còn nợ" hoặc khoảng ngày, tích chọn các hóa đơn (ô tích ở đầu bảng chọn mọi hóa đơn đang hiện), rồi bấm **Đối chiếu công nợ** hoặc **Đối chiếu số lượng**: ra một bảng chung cho tất cả hóa đơn đã chọn.
  - Mỗi hóa đơn một nhóm dòng (ngày và mã hóa đơn); phần đã thanh toán ghi từng lần thu kèm mã hóa đơn. Bảng ghi "THEO HÓA ĐƠN SỐ …" (từ 5 hóa đơn trở lên ghi số hóa đơn và khoảng ngày).
  - Ngày đối chiếu mặc định là hôm nay và không lưu lại; đơn vị đứng tên và đầu trang sửa riêng thì lưu theo khách cho lần sau.
  - Phần **Theo dõi giấy tờ từng đơn** (hợp đồng, biên bản, chứng nhận xuất xưởng, hóa đơn VAT) nằm ngay bên cạnh trong cùng thẻ.
- **Giao nhanh / thu nhanh trên danh sách** mở chứng từ ở tab mới của trình duyệt. Trình duyệt chặn cửa sổ bật lên thì chứng từ mở ngay trong trang đang xem.

### Sửa đơn đã giao, đã thu và lịch sử đơn

- Nút **Sửa** luôn có ở chi tiết đơn (trừ đơn đã hủy), kể cả khi đã giao đủ, đã thu đủ. Sửa giá, chiết khấu, giảm giá, phí vận chuyển thì tiền hàng đã giao tự tính lại; khách còn nợ hay trả dư hiện ngay theo số mới.
- Dòng hàng đã giao không bỏ được, không đổi sang hàng khác và không giảm dưới số đã giao. Đơn đã có phiếu thu thì không đổi được khách. Đơn đã có hàng khách trả lại thì không đổi được tiền hàng đã giao.
- **Giao nhầm:** ở mục "Các đợt giao hàng", bấm **Hủy đợt giao**, ghi lý do. Hàng nhập lại kho đúng giá vốn đã xuất, doanh thu đợt đó bỏ đi, đơn quay lại chờ giao, tiền đã thu thành tiền khách trả trước. Sau đó sửa đơn như đơn chưa giao.
- **Ghi nhầm thông tin phiếu thu / chi** (ngày, số tiền, quỹ, hình thức, khách / nhà cung cấp, nội dung, mã giao dịch, phí sàn, phần trả cho từng đơn / hóa đơn): mở phiếu (Sổ quỹ, hoặc Khách hàng → lịch sử thanh toán) và bấm **Sửa phiếu**. Cần quyền thu chi; phiếu góp / rút vốn, chuyển quỹ chỉ chủ sổ sửa.
  - Phiếu **giữ nguyên mã** (vd. PT01393). Quỹ, công nợ đơn, tiền khách trả trước tính lại giống hệt hủy phiếu rồi lập phiếu mới, với cùng các kiểm tra (không trả quá số còn nợ, tổng trả cho đơn không vượt số tiền phiếu).
  - Không sửa được phiếu đã hủy, phiếu có ngày trong kỳ đã **khóa sổ**, cũng không dời phiếu vào kỳ đã khóa. Sổ bật "không cho đổi thời gian giao dịch thu chi" thì không đổi được ngày.
  - Phiếu ghi tự động từ **tiền về tài khoản** hoặc **đối soát COD**: không đổi số tiền, phí, quỹ, ngày (phải khớp giao dịch gốc); vẫn sửa được khách, nội dung và phần trả cho đơn.
  - Mỗi lần sửa ghi vào mục **Lịch sử sửa phiếu** trong phiếu (ai, lúc nào, lý do, từ bao nhiêu thành bao nhiêu) và vào **Lịch sử đơn hàng** của các đơn được trả.
- **Thu nhầm hẳn (không có khoản tiền đó):** mở phiếu thu và hủy phiếu (quyền chủ sổ).
- Mục **Lịch sử đơn hàng** cuối chi tiết đơn ghi mọi thao tác: ai làm, lúc nào, tạo đơn, sửa gì từ bao nhiêu thành bao nhiêu, giao, hủy đợt giao, thu / hoàn tiền, hủy phiếu, trả hàng, hủy đơn. Ai xem được đơn bán đều xem được lịch sử. Đơn lập trước bản này chỉ có lịch sử từ lúc cập nhật.

- **Cài đặt một lần:** vào **Cài đặt → Mẫu in** (chỉ quản lý sổ).
  - Thẻ **Đơn vị phát hành & phông chữ**: tên, địa chỉ, điện thoại, email, website, dòng số tài khoản, người đại diện, logo. Có thể khai nhiều đơn vị (ví dụ Hộ kinh doanh gốm sứ Mai Hiếu và Công ty TNHH SX&TM Thanh Hải).
  - Thẻ **Quản lý mẫu in**: cột trái là các loại chứng từ, ở giữa là các mẫu của loại đó kèm bản xem trước. Chọn đơn vị phát hành cho từng loại; **Tạo mẫu in**, **Nhân bản**, **Đặt làm mặc định**, **Xóa** (xóa hết thì quay về mẫu gốc của hệ thống).
  - Mỗi sổ (Thanh Hải, Vũ Gia, Anamtile) có mẫu riêng. Sổ mới có sẵn 2 đơn vị đứng tên là Công ty Thanh Hải và HKD Mai Hiếu; khi xuất chứng từ, đổi đơn vị ở mục **Đơn vị đứng tên**.
- **Sửa mẫu in (giống KiotViet):** bấm **Sửa** — trình sửa mở ở tab mới.
  - Bên trái sửa trực tiếp như soạn văn bản: phông, cỡ chữ, đậm / nghiêng / gạch, màu chữ, màu nền, căn lề, danh sách, giãn dòng và khoảng cách đoạn, chèn ảnh, kẻ ngang, ngắt trang. Bảng: chèn bảng, thêm / xóa dòng cột, gộp / tách ô, bật tắt viền, màu nền ô, kéo mép cột để đổi độ rộng.
  - Thông tin tự điền (tên khách, ngày, thành tiền…) hiện dạng thẻ màu. Gõ `/` rồi gõ vài chữ để chèn nhanh, hoặc bấm **chèn thông tin** để chọn theo nhóm, có ô tìm kiếm. Thẻ xanh lá là thông tin hàng hóa: đặt trong một dòng bảng thì dòng đó tự lặp cho từng mặt hàng. Dòng có thông tin trống (chiết khấu bằng 0, VAT 0%, không trả hàng…) tự ẩn khi in.
  - Bên phải là bản xem trước đúng khổ giấy: chọn khổ A4, A5, K80, K58, khổ dọc / ngang, lề giấy, dấu phân cách hàng nghìn, thu phóng; xem bằng dữ liệu mẫu hoặc chọn một đơn / phiếu thật.
  - **Chọn mẫu gợi ý** để lấy lại mẫu gốc, mẫu giấy cuộn K80 (hóa đơn, phiếu thu) hoặc chép từ mẫu khác. **Source** để sửa thẳng mã HTML. **In thử** in ngay mẫu đang soạn. **Đặt lại** bỏ thay đổi chưa lưu. **Lưu mẫu** (Ctrl+S) xong thì các tab khác đang mở dùng mẫu mới ngay.
- **Quy cách đóng gói:** trong sản phẩm, điền "Số viên / hộp" (ví dụ 140) và đơn vị đóng gói (hộp, thùng, kiện…). Khi đó chứng từ tự in dòng "4 hộp x 140 viên + 40 viên" và tự tính tổng số hộp (hộp lẻ tính 1 hộp). File Excel nhập hàng có thêm 2 cột "Số viên/hộp" và "Đơn vị đóng gói".
- **Sửa trước khi tải:** bên trái bản xem trước có các ô sửa được, như ngày trên chứng từ, SĐT và địa chỉ nhận hàng, tổng số hộp, nợ cũ, lái xe, người nhận và tình trạng hàng. Bấm **In** (in thẳng ra máy in) hoặc **Tải PDF** thì phần mềm tự lưu các ô này để lần sau mở lại vẫn còn. Loại chứng từ có nhiều mẫu thì chọn ở ô **Mẫu in**; quản lý sổ có thêm đường dẫn **Sửa mẫu in này**.
- **Số tiền trên hóa đơn:**
  - Nợ cũ = công nợ hiện tại của khách trừ phần của chính đơn này. Ô này sửa được.
  - Tổng giá trị hóa đơn = tiền hàng + nợ cũ + tiền vận chuyển.
  - Còn phải thanh toán = Tổng giá trị hóa đơn − tiền cọc đã nhận − các đợt thanh toán bổ sung (mỗi đợt một dòng có ngày nhận tiền).
  - Số tiền bằng chữ in theo dạng "Mười ba triệu tám trăm nghìn đồng chẵn".
- **Phiếu đóng hàng** (cho kho soạn hàng): tiêu đề PHIẾU ĐÓNG HÀNG, tên khách, ngày đóng hàng (mặc định hôm nay; lập theo một đợt giao thì là ngày giao) và bảng STT · tên hàng kèm quy cách · số lượng · ĐVT · quy cách đóng gói, dòng cuối là tổng số hộp. Sửa tên khách, ngày, tổng số hộp ở ô bên trái. Có thể tick thêm trong khung **Xuất chứng từ giao hàng** (mặc định không tick vì không gửi khách).
- **Biên bản và phiếu xuất kho** lập theo từng lần giao. Nếu chưa giao, chọn "Cả đơn" để in trước, giao cho lái xe mang theo.
- **Phiếu thu, phiếu chi và phiếu xuất kho** có dòng "Mẫu số … Thông tư 88/2021/TT-BTC" ở góc phải. Muốn bỏ dòng này thì sửa mẫu in và xóa ô đó. Nếu đơn vị phát hành là công ty, nên sửa dòng này theo chế độ kế toán công ty đang áp dụng (hỏi kế toán).
- **Phông chữ:**
  - Tất cả chứng từ dùng chung một phông, mặc định Times New Roman, cỡ chữ cơ bản 13: chữ nhỏ hơn 13 trong mẫu được nâng lên 13, tiêu đề lớn giữ nguyên; giấy cuộn K80/K58 giữ cỡ của mẫu. Đổi phông (Arial) hoặc cỡ chữ cơ bản (11–14, hoặc giữ đúng cỡ trong mẫu) ở **Cài đặt → Mẫu in → Đơn vị phát hành & phông chữ**; từng đoạn chữ trong mẫu cũng chọn phông riêng được. Bản xem trước dùng đúng phông và cỡ chữ sẽ in.
- **Hợp đồng vận chuyển** dựng theo mẫu HĐVC của xưởng. Ngoài lái xe, biển số, CMT, các ô sửa được gồm SĐT đại diện bên giao, SĐT bên B, dòng ghi dưới bảng hàng (mặc định "THU VẬN CHUYỂN KHÁCH HÀNG"), **vận chuyển từ ngày** và **đến ngày** (ngày giao hàng; để trống thì tự cộng số ngày vận chuyển tối đa), cân nặng và giá cước, nơi thanh toán cước. Mẫu in tự soạn chèn được các biến tương ứng (nhóm Giao nhận): SĐT đại diện bên giao, SĐT bên B, dòng thu cước, vận chuyển từ ngày, ngày giao hàng, thời gian vận chuyển, Điều II–III và Điều IV. Mẫu riêng đã lưu trước đây không tự đổi: mở **Sửa mẫu in** để chèn thêm các biến này, hoặc xóa mẫu riêng để dùng mẫu mặc định mới.
- **Giấy chứng nhận xuất xưởng** có đầu trang giống biên bản bàn giao (vạch kẻ, logo, tên và liên hệ đơn vị).
- **Tải ảnh** (chủ sổ): mỗi trang chứng từ thành một ảnh PNG đúng khổ giấy như tệp PDF, không nối thành một ảnh dài. Chứng từ một trang tải về một ảnh; nhiều trang (hoặc tải nhiều chứng từ cùng lúc) thì các ảnh gộp trong một tệp .zip, đặt tên theo chứng từ và số trang (…_trang-1.png, …_trang-2.png).
- **Chữ ký:** trong hộp **In / xuất chứng từ**, mục **Chữ ký** ở cột trái. Chủ sổ đặt tên mẫu rồi bấm **Tải chữ ký** (ảnh chữ ký ký trên giấy trắng, chụp hoặc quét): nền trắng được xóa, ảnh cắt sát nét chữ và lưu thành mẫu dùng chung của sổ. Kéo mẫu thả vào trang xem trước, kéo chữ ký trên trang để dời, kéo góc dưới phải để đổi cỡ, bấm dấu × để bỏ; nút **+** đặt nhanh vào trang 1. Vị trí chữ ký lưu theo chứng từ (bấm **Lưu thông tin**, hoặc tự lưu khi In / Tải PDF) và có trong bản in, tệp PDF và ảnh tải về. Khi tải nhiều chứng từ gộp một tệp thì chữ ký không được đặt.
- **Đầu trang (header) sửa theo từng lần xuất:** trong hộp **In / xuất chứng từ**, mở **Đầu trang (header)** để đổi tên, địa chỉ, điện thoại, email, website, mã số thuế, số tài khoản, người đại diện hoặc bỏ logo cho riêng chứng từ đó. Để trống là theo đơn vị phát hành, gõ dấu "-" để bỏ dòng. Phần sửa lưu theo chứng từ, không đổi cài đặt đơn vị.
  - Phông được nhúng sẵn trong PDF, nên mở trên điện thoại, máy tính hay gửi Zalo đều đúng dấu tiếng Việt, và chữ chọn hoặc sao chép được.
  - Phông Times New Roman nhúng trong PDF là bản của Windows (không phải bản thay thế Tinos); Arial dùng Arimo (Apache 2.0).
- **Chỉnh cỡ chữ từng phần khi xuất:** trong hộp **In / xuất chứng từ**, bấm **Chỉnh cỡ chữ từng phần** trên bản xem trước. Bôi đen phần chữ cần đổi (một chữ, một dòng hay một ô bảng), rồi bấm **A−** / **A+** (mỗi lần 1 cỡ) hoặc chọn cỡ cụ thể; phần đã chỉnh có nền vàng nhạt. Bấm **Xong, xem bản in** để xem lại.
  - Chỉ áp dụng cho chứng từ đang xem khi bấm In, Tải PDF, Tải ảnh; không đổi mẫu in và không lưu lại. Bộ hồ sơ / chứng từ giao hàng tải cùng lúc vẫn dùng cỡ chữ theo mẫu.
  - Nên chọn hướng giấy, cỡ chữ tổng thể và thông tin trên chứng từ trước: đổi những thứ đó sau khi chỉnh thì phần chỉnh cỡ chữ bị bỏ để không in lệch nội dung. Muốn bỏ phần đã chỉnh, bấm **Bỏ** cạnh dòng "Đã chỉnh cỡ chữ riêng".
- **Đây không phải hóa đơn điện tử.** "Hóa đơn bán hàng" ở đây là chứng từ nội bộ để giao cho khách, không thay hóa đơn điện tử có mã của cơ quan thuế. Hộ kinh doanh có doanh thu trên 1 tỷ đồng/năm thuộc diện phải dùng hóa đơn điện tử theo quy định hiện hành, nên hỏi lại cán bộ thuế hoặc kế toán để áp dụng cho đúng.

## 10. Màn hình tạo đơn bán (kiểu quầy)

Bấm **Tạo đơn bán** thì màn hình tạo đơn mở toàn màn hình. Không cần bấm "Thêm dòng":

- **Thêm hàng:** gõ tên hoặc mã vào ô tìm kiếm trên cùng (phím **F3**), rồi bấm vào sản phẩm hoặc nhấn Enter. Hàng vào đơn ngay. Chọn lại cùng sản phẩm thì số lượng cộng thêm 1. Máy quét mã vạch dùng được nếu mã vạch trùng mã SKU.
- **Mỗi dòng hàng** có nút −/+ và ô số lượng, đơn giá (tự lấy theo mức giá của khách), chiết khấu %. Nếu sản phẩm có quy cách thì hiện luôn số hộp và trọng lượng, ví dụ "4 thùng x 140 viên + 40 viên · 120 kg" (xem mục 11).
- **Ghi chú cho từng dòng:** ô ngay dưới tên sản phẩm, để ghi đặc điểm hàng (màu men, chọn viên đều màu, yêu cầu đóng gói…). Ghi chú được lưu theo đơn và in nghiêng dưới tên hàng trên hóa đơn, đơn đặt hàng, biên bản bàn giao và phiếu xuất kho.
- **Cột bên phải:**
  - người bán (phần mềm nhớ cho lần sau) và ngày;
  - khách hàng (phím **F4**; nút + để thêm khách mới);
  - kênh bán và ngày hẹn giao;
  - giảm giá, phí vận chuyển, **Khách cần trả**;
  - số tiền khách thanh toán (nút "Đủ") và hình thức trả. Màn hình tự hiện tiền thừa trả khách hoặc số tiền ghi nợ.
- **Nút cuối màn hình:**
  - **THANH TOÁN:** bán và giao ngay (xuất kho, ghi doanh thu, thu tiền).
  - **IN:** làm giống THANH TOÁN, rồi mở luôn hóa đơn PDF.
  - Với đơn **Đặt riêng** (nút gạt trên cùng), nút chính là **XÁC NHẬN ĐƠN** và nút IN mở đơn đặt hàng PDF.
  - "Lưu nháp" và "Chỉ xác nhận, giao sau" nằm ngay phía trên hai nút.
- **Đóng màn hình** bằng nút ✕ góc phải. Đơn mới đang làm dở được giữ lại trên máy này: đóng màn hình, chuyển trang hay tải lại trang rồi bấm **Bán hàng** là đơn vẫn còn nguyên. Muốn bỏ đơn đang làm thì bấm **Bỏ đơn** (cạnh Lưu nháp) hai lần. Khi sửa đơn đã có, nút ✕ phải bấm hai lần để tránh mất thay đổi do bấm nhầm.
- Menu ☰ → **Quản lý** mở trang quản lý ở tab mới, màn hình bán hàng ở tab cũ giữ nguyên.
- **Xử lý đơn đặt hàng (như KiotViet):** ở **Đơn hàng → Đặt hàng**, bấm vào đơn rồi bấm **Xử lý đơn hàng** (hoặc menu ☰ ở màn bán hàng → Xử lý đặt hàng). Màn hình bán hàng riêng của đơn mở ra, tab mang mã `DH…`, các dòng hàng còn phải giao điền sẵn. Sửa số lượng lấy đợt này (bấm ✕ để bỏ dòng khỏi đợt này; lấy nhiều hơn số đặt thì đơn tăng theo), sửa đơn giá / chiết khấu của dòng chưa giao, thêm hàng mới bằng ô tìm kiếm (F3). Nhập **Khách thanh toán** và hình thức trả, rồi bấm **TẠO HÓA ĐƠN** (hoặc **IN** để tạo và mở luôn hóa đơn PDF). Phần mềm ghi các thay đổi vào đơn, tạo hóa đơn mã `HD…` (chung dãy số với hóa đơn bán ngay), trừ kho, ghi doanh thu và lập phiếu thu cho đúng hóa đơn đó; phần còn thiếu tính vào công nợ. Đơn thanh toán trên hóa đơn mà đợt này lấy hết hàng: hóa đơn trừ thẳng tiền cọc và tiền khách đã trả cho đơn. Các trường hợp khác tiền cọc **không** trừ vào hóa đơn: cọc ghi riêng ở đơn đặt hàng và chỉ trừ vào tổng công nợ của khách (màn hình hiện số cọc để tham khảo); đơn theo tiến độ hiện số đến hạn của chuyến này. Hóa đơn này hiện trong **Đơn hàng → Hóa đơn** kèm dòng "từ DH…". Nút **LƯU** chỉ ghi thay đổi vào đơn đặt hàng, chưa tạo hóa đơn. Đơn còn hàng chưa lấy thì xử lý tiếp lần sau. Phiếu tạm được xác nhận luôn khi tạo hóa đơn. Đổi khách hay giảm giá cả đơn thì bấm **Sửa đơn đặt hàng**.
- **Phương thức thanh toán của đơn đặt hàng:** chọn ở màn lập đơn (dưới Hẹn giao) hoặc trong chi tiết đơn (ô **Thanh toán**, rồi bấm **Lưu**). Phần mềm không tự đổi theo giá trị đơn.
  - **Thanh toán trên hóa đơn bán hàng** (mặc định, đơn giao một lần): hóa đơn bán hàng ghi **Tổng giá trị hóa đơn**, **Tiền cọc đã nhận**, từng đợt thanh toán bổ sung (ngày, số tiền) và **Còn phải thanh toán** = giá trị hóa đơn − tiền cọc − các đợt thanh toán. Ví dụ hóa đơn 100 triệu, cọc 30 triệu, chuyển thêm 20 triệu: còn phải thanh toán 50 triệu. Màn **Xử lý đơn hàng** trừ sẵn tiền cọc khi đợt này lấy hết hàng của đơn. Đơn loại này không cần biên bản đối chiếu công nợ. Nếu đơn lỡ giao nhiều chuyến thì mỗi hóa đơn chỉ trừ tiền trả cho đúng hóa đơn đó, tiền cọc ghi riêng như trước.
  - **Thanh toán theo tiến độ giao hàng** (đơn giá trị cao, giao nhiều chuyến): mỗi chuyến đến hạn 70% (đổi được) giá trị hàng thực giao của chính chuyến đó (gồm VAT, trừ hàng trả lại); tiền vận chuyển của chuyến ghi thành dòng riêng và đến hạn đủ. Tiền cọc **không** tự trừ: muốn dùng thì nhập ô **Tiền cọc cấn trừ đợt này** khi thêm đợt thanh toán, hoặc bấm **Cấn trừ tiền cọc** trong sổ công nợ của đơn, nhập ngày và số tiền (một phần hoặc toàn bộ, nhiều lần; không quá số dư cọc và số còn phải thu tại ngày đó; cấn trừ không tạo khoản thu mới). Phần 30% còn lại theo dõi nội bộ; khi quyết toán bấm **Lập đợt quyết toán** để đưa phần chưa đến hạn vào số đến hạn (mỗi khoản chỉ tính một lần). Còn phải thanh toán (lũy kế đến ngày chốt) = tổng số tiền đã đến hạn − tiền khách thực trả cho đơn sau đặt cọc − tiền cọc đã cấn trừ. Ví dụ đơn 1,5 tỷ, cọc 500 triệu, 5 chuyến 800 triệu, khách chuyển thêm 300 triệu: đến hạn 560 triệu, còn 260 triệu; cấn trừ 100 triệu thì còn 160 triệu. Bảng đối chiếu công nợ (PDF / In / ảnh) chỉ ghi tiền cọc cấn trừ đợt này (và các đợt trước nếu có), không in tổng tiền cọc và tiền cọc còn lại; hai số này chỉ hiện ở ô nhập tiền cọc cấn trừ bên cạnh bản xem trước.
- **Sổ công nợ của đơn:** chi tiết đơn → thẻ **Sổ công nợ**. Nút **Thêm đợt thanh toán** ghi từng khoản tiền: loại (tiền đặt cọc / khách trả thêm), ngày nhận tiền, **Số tiền khách trả** (tiền thực nhận thêm), mã giao dịch, ghi chú, quỹ nhận và chuyến giao nếu muốn (một lần chuyển có thể trả cho nhiều chuyến nên để trống là ghi theo đơn). Mã giao dịch đã ghi ở phiếu khác thì không nhận lần nữa. Tiền khách đã trả mà phiếu thu chỉ gắn với khách (chưa gắn đơn): chọn phiếu ở ô **Lấy từ phiếu thu đã có** — số tiền và ngày nhận lấy theo phiếu, không tạo phiếu thu trùng; sửa số tiền nhỏ hơn để chỉ phân bổ một phần cho đơn này (khách có nhiều đơn). Đơn theo tiến độ có thêm ô **Tiền cọc cấn trừ đợt này** (để trống = 0): ví dụ khách trả 300 triệu và nhập cấn trừ 100 triệu thì công nợ giảm 400 triệu, chỉ 300 triệu là khoản thu mới; số cấn trừ không được vượt số dư cọc và số còn phải thu sau khi đã tính khoản khách trả trong đợt. Đơn theo tiến độ xem được lũy kế đến một ngày bất kỳ: từng chuyến với giá trị thực giao và số đến hạn, các khoản cấn trừ cọc / quyết toán (xóa được), cùng hai số chỉ trong sổ nội bộ là **tiền cọc chưa sử dụng** và **giá trị hàng đã giao chưa đến hạn**.
- **Biên bản đối chiếu công nợ của đơn theo tiến độ:** **In / xuất chứng từ** → thẻ **Đối chiếu công nợ**. Ngày trên biên bản là **ngày chốt** (tính lũy kế đến hết ngày này). Biên bản ghi khách hàng, mã đơn, tổng giá trị đơn, ngày chốt; bảng chi tiết hàng giao theo từng hóa đơn (chuyến); các dòng riêng **Tổng giá trị hàng đã giao**, **Tiền vận chuyển**, số tiền đến hạn theo tiến độ và **Tổng số tiền đến hạn**; khoản đến hạn bổ sung khi quyết toán (nếu có); từng khoản khách thực trả (ngày nhận, mã phiếu thu, số tiền — mọi khoản đã ghi cho đơn đến hết ngày chốt, mỗi phiếu tính một lần) và tổng; dòng **Tiền cọc cấn trừ** chỉ khi đã nhập cấn trừ (tiền cọc đã nhận không tự trừ); **Còn phải thanh toán**, hoặc **Khách đã thanh toán dư** khi khách trả vượt. Tiền cọc chưa sử dụng và giá trị hàng chưa đến hạn không bao giờ in lên bản xem trước, bản in hay tệp tải về. Ô **Phương thức thanh toán** trên hộp in cho chọn lại dạng biên bản (theo đơn / bảng tổng hợp / theo tiến độ) và tỷ lệ %; biên bản theo tiến độ chỉ lập cho từng đơn, gộp nhiều đơn thì theo bảng tổng hợp. Mục **Phiếu thu chưa phân bổ vào đơn** trên hộp in liệt kê phiếu thu của khách chưa gắn đơn nào (đến ngày chốt): nhập số tiền rồi bấm **Phân bổ vào đơn** để ghi vào chính phiếu đó; biên bản chỉ tính phần đã phân bổ cho đơn đang đối chiếu.
- **Tạo ngược đơn đặt hàng từ hóa đơn cũ:** hóa đơn bán ngay chưa có đơn đặt hàng thì không phải xóa làm lại. Mở hóa đơn, bấm **Liên kết đơn đặt hàng** (hoặc ở trang **Đặt hàng** bấm **Tạo từ hóa đơn** rồi chọn khách). Phần mềm tự tìm và tích sẵn nhóm hóa đơn liên quan của khách (chung mặt hàng, ngày bán cách nhau không quá 45 ngày); các hóa đơn khác của khách xếp theo tháng để tích thêm hoặc bỏ. Bấm **Tạo đơn đặt hàng**: các hóa đơn gộp thành một đơn `DH…`. Phần đã giao của mỗi hóa đơn thành một đợt giao, giữ nguyên mã `HD…`, ngày, số tiền, tiền đã thu, tồn kho và công nợ. Phần chưa giao (hóa đơn chờ giao, phiếu tạm) thành hàng còn phải giao của đơn, tiền khách đã trả thành tiền cọc; khi giao bằng **Xử lý đơn hàng** sẽ lập hóa đơn `HD…` mới. Gộp phiếu tạm cùng hóa đơn đã xác nhận thì đơn ở trạng thái đã xác nhận; chỉ toàn phiếu tạm thì đơn vẫn là phiếu tạm. Sau đó lập được đối chiếu số lượng, đối chiếu công nợ, hợp đồng theo đơn. Chỉ gộp được hóa đơn cùng khách và cùng thuế suất VAT; các hóa đơn có tối đa một hợp đồng.
- **Lập hóa đơn trước, đặt đơn sau:** mở đơn đặt hàng, bấm **Gắn hóa đơn** (hoặc từ hóa đơn bấm **Liên kết đơn đặt hàng** rồi chọn **Gắn vào DH…**). Phần mềm chọn sẵn các hóa đơn của khách có mặt hàng chung với đơn. Bấm **Gắn vào DH…**: mỗi hóa đơn thành một đợt giao của đơn, giữ nguyên mã `HD…`, ngày, giá đã bán, tiền đã thu; hàng trong hóa đơn trừ vào phần còn phải giao của đơn (cùng mặt hàng) nên đơn không bị tính trùng, lấy quá số đặt thì đơn tăng theo. Hóa đơn phải cùng khách và cùng thuế suất VAT với đơn.
- **Sửa ngày bán:** trong chi tiết hóa đơn, ô **Ngày bán** sửa được rồi bấm **Lưu**; các đợt giao cùng ngày bán cũ đổi ngày theo. Hóa đơn `HD…` của đơn đặt hàng sửa ở thẻ **Lịch sử bán / trả hàng**, cột **Ngày hóa đơn**. Thẻ kho và điểm tích lũy đổi ngày theo, giá vốn giữ nguyên. Không sửa được sang ngày tương lai, vào kỳ đã khóa sổ, hay sau ngày khách trả hàng của hóa đơn đó.

## 11. Tự chia thùng và tính tổng trọng lượng

- **Khai trong sản phẩm** (Hàng hóa → mở sản phẩm → Sửa):
  - "Quy cách: số viên / thùng" và đơn vị đóng gói (hộp, thùng, kiện…);
  - "Trọng lượng 1 thùng (kg)" (ví dụ 28) và/hoặc "Trọng lượng 1 viên (kg)" (ví dụ 0,2). Chỉ cần một trong hai ô; có cả hai thì phần mềm dùng kg/viên.
- **Khi tạo đơn**, gõ số lượng là ngay dưới tên sản phẩm tự hiện cách chia thùng và trọng lượng của dòng đó. Cột bên phải hiện **Tổng trọng lượng** và tổng số thùng của cả đơn (thùng lẻ tính 1 thùng).
- Sản phẩm chưa khai quy cách có nút "+ Khai số viên/thùng" ngay trên dòng hàng. Nếu có mặt hàng chưa khai trọng lượng, phần mềm ghi rõ "thiếu N mặt hàng chưa khai" để không hiểu nhầm là tổng đã đủ.
- Tổng trọng lượng cũng hiện trong chi tiết đơn, trên **biên bản bàn giao** và **phiếu xuất kho**, tiện báo xe và đối chiếu khi bốc hàng.
- **File Excel nhập hàng** có thêm 2 cột "Trọng lượng/thùng (kg)" và "Trọng lượng/viên (kg)" (tiêu đề "Trọng lượng/hộp" cũng được nhận). Ghi kiểu "140 viên/ thùng", "28kg/ thùng", "0,20" cũng đọc được; cột "Quy cách" ghi "140 viên/ thùng" thì phần mềm hiểu là 140 viên mỗi thùng.
- **Máy chủ đang chạy bản cũ:** chỉ cần cập nhật và khởi động lại. Máy chủ tự thêm 2 cột trọng lượng vào cơ sở dữ liệu; dữ liệu cũ giữ nguyên, ô trọng lượng để trống.

## 12. Bố cục màn hình

- **Thanh trên cùng:** tên sổ, nút chuyển sổ Thanh Hải / Anamtile, chuông thông báo, nút Cài đặt và menu tài khoản (đăng xuất).
- **Thanh menu (màu theo logo từng sổ):** Tổng quan · Hàng hóa (danh sách, bảng giá, tồn kho & kiểm kho) · Mua hàng (nhà cung cấp, hóa đơn đầu vào, nhập hàng, đặt hàng nhập, trả hàng nhập, mua dịch vụ) · Báo giá · Hợp đồng · Đơn hàng (đặt hàng, hóa đơn, trả hàng, vận chuyển, lái xe & công nợ) · Khách hàng · Sổ quỹ · Báo cáo · Thuế HKD. Bên phải có **Tạo nhanh** và nút **Bán hàng**.
- **Các trang danh sách** chia hai phần: cột lọc bên trái (trạng thái, nhóm hàng, kênh bán, thời gian…, có số đếm từng mục) và bên phải là ô tìm kiếm, nút Xuất Excel / Thêm mới và bảng. Dòng cuối bảng cộng tổng các cột tiền. Bấm vào một dòng để mở chi tiết.
- **Chi tiết khách hàng:** bấm vào một khách trong danh sách để mở hộp chi tiết của khách đó; đóng hộp là về lại danh sách.
  - **Trả hàng theo tổng số khách đã lấy:** khách lấy lẻ nhiều đợt mà trả nhiều hơn số của từng đợt thì bấm **Trả hàng** ở tab này (hoặc mở **Trả hàng** của một hóa đơn rồi chọn **Theo tổng số khách đã lấy**), nhập một số trả cho mỗi mặt hàng. Phần mềm tự trừ vào từng hóa đơn, đợt lấy gần nhất trước, theo đơn giá của hóa đơn đó; mỗi đơn một phiếu trả nhưng xem, in và xóa chung như một lần trả.
  - Tab **Lịch sử bán / trả hàng**: bấm dòng hóa đơn mở hóa đơn, bấm dòng trả hàng mở chính phiếu trả hàng (hàng trả, phí trả hàng, số giảm công nợ) kèm nút **In hóa đơn trả hàng**; trong hộp in có thêm nút **Tải ảnh** (chủ sổ) để lưu hóa đơn trả hàng thành ảnh PNG gửi khách. Trang **Đơn hàng → Trả hàng** cũng vậy.
  - Tab **Sổ công nợ** ghi lần lượt từng hóa đơn, đợt giao, phiếu trả hàng, phiếu thu và hoàn tiền, kèm dư nợ sau mỗi lần. Bấm vào phiếu thu để xem phiếu đó trả cho những đơn nào. Chọn khoảng thời gian để có dư nợ đầu kỳ và cuối kỳ khi đối chiếu với khách.
  - Tab **Chi tiết đơn** cho biết từng đơn đã giao tới đâu, đã thu bao nhiêu và còn nợ bao nhiêu. Bấm **Còn nợ** để chỉ xem các đơn chưa thu đủ.
  - **Thu nợ nhanh trên Báo cáo → Công nợ:** rê chuột (hoặc chạm, trên điện thoại) vào ô **Còn nợ** hoặc **Tuổi nợ** của một dòng để mở khung thu nợ ngay tại chỗ. Khung cho biết số ngày quá hạn, đã giao, đã thu, còn nợ. Chọn **Thu hết** hoặc **Thu một phần** (gõ số tiền hoặc bấm 30% / 50% / 70%), chọn ngày thu, hình thức **Tiền mặt** (vào quỹ tiền mặt) hoặc **Chuyển khoản** (vào tài khoản ngân hàng; sổ có nhiều tài khoản thì chọn thêm tài khoản), ghi chú rồi bấm **Thu … và lưu** (hoặc nhấn Enter). Phiếu thu được gắn vào đúng chứng từ đó, bảng và các ô tổng quá hạn cập nhật ngay. Tick **Mở phiếu để in** nếu cần in phiếu sau khi lưu. Bên tab **Mình nợ nhà cung cấp**, khung tương tự để trả tiền nhà cung cấp. Cần quyền thu chi.
  - **Ghi phiếu thu:** mỗi lần khách chuyển tiền chỉ cần ghi một phiếu. Phiếu ghi theo ngày nhận tiền và trừ vào tổng công nợ của khách, **không tự chia vào các đơn / hóa đơn**. Muốn trả cho một hóa đơn cụ thể thì bấm **Thu tiền** ngay ở hóa đơn đó (phiếu chỉ trả cho đúng hóa đơn đó, phần dư là khách trả trước). Phiếu thu ở Sổ quỹ cũng không tự chia.
- **Trên điện thoại:** menu nằm ở thanh dưới cùng (Tổng quan, Đơn hàng, Tạo, Thu chi, Thêm). Bộ lọc thành các nút trượt ngang; bấm "Bộ lọc khác" để hiện thêm bộ lọc.

## 13. Quy trình báo giá, hợp đồng, hóa đơn

Ba phân hệ hoạt động độc lập; chứng từ con chỉ sinh trong từng phân hệ. Riêng báo giá có nút **Chuyển sang đơn** do nhân viên tự bấm để sao chép khách và dòng hàng, sau đó hai bên không còn phụ thuộc nhau.

**Báo giá.** Là bước đầu tiên trước khi khách chốt mua: lập báo giá gửi khách, khách chốt thì bấm **Chuyển sang đơn**. Mở ở **Đơn hàng → Báo giá** (nhóm đầu tiên của menu) hoặc nút **Tạo báo giá** ở trang Đặt hàng. Ô tên sản phẩm của mỗi dòng gợi ý tên đầy đủ trong danh mục khi gõ (không cần dấu, không cần đúng thứ tự từ, ví dụ "ngoi xanh"); chọn gợi ý thì tự điền quy cách, đơn vị và giá. Màn lập báo giá toàn màn hình giống màn tạo hóa đơn: gõ tên hoặc mã hàng ở ô tìm kiếm phía trên (F3) là thêm dòng vào nhóm hàng đang chọn; khách, VAT, vận chuyển và tổng tiền ở cột bên phải; nút **IN** lưu rồi mở bản PDF. Chọn mẫu ngói / gốm xây dựng hoặc mẫu tranh mosaic. Mẫu ngói có nhóm hàng I, II, III. Số lượng tự tính theo mẫu báo giá của TH Ceramics: **Diềm** = số m × định mức (diềm tự chọn tính theo mét dài); **Ngói âm** = số m² × định mức − số lượng Diềm âm cùng nhóm; **Ngói dương** trừ Diềm dương; ngói âm dương tính theo cặp trừ diềm âm dương; loại khác = khối lượng × định mức. Đổi khối lượng diềm là ô **Trừ diềm** và số lượng ngói tự nhảy theo. Gõ tay vào Trừ diềm hoặc Số lượng thì giữ số đã gõ; xóa số đó để tính lại. Định mức khai ở từng hàng hóa; cột định mức có thể ẩn khi xuất. Lưu ý cuối báo giá sửa được từng lần; nội dung mặc định sửa ở **Cài đặt → Mẫu in → Đơn vị phát hành & phông chữ**. Báo giá không giữ hàng, không ghi công nợ. Dòng tự nhập không gắn hàng hóa sẽ bị bỏ qua khi chuyển sang đơn.

**Hợp đồng.** Mỗi hợp đồng gắn với một đơn đặt hàng và dùng chung đợt giao, tiền cọc, tồn kho của đơn. Tạo ở mục **Hợp đồng** hoặc nút **Lập hợp đồng** trong đơn đặt hàng. Thứ tự giấy tờ: đề nghị tạm ứng → các đợt giao (mỗi đợt có hóa đơn, biên bản giao hàng, hợp đồng vận chuyển) → đối chiếu số lượng → đối chiếu công nợ → bấm **Hoàn tất đối chiếu** → đề nghị thanh toán. Số thanh toán tính theo số lượng thực giao. Bản scan hợp đồng tải lên trong trang hợp đồng, tối đa 15 MB mỗi tệp, được lưu cùng cơ sở dữ liệu nên có trong bản sao lưu hằng đêm. Riêng tệp đính kèm không nằm trong tệp sao lưu JSON tải về.

**Hóa đơn.** Nút **Thu khác** trên màn bán hàng thêm VAT và tiền vận chuyển. Thuế suất VAT đặt theo từng đơn, mặc định ở **Cài đặt**. Doanh thu báo cáo không gồm VAT của đơn; công nợ khách có gồm VAT. Đã thu của mỗi hóa đơn chỉ gồm tiền thu cho đúng hóa đơn đó; tiền cọc và phiếu thu của khách ghi riêng, chỉ trừ vào tổng công nợ khách. Riêng hóa đơn duy nhất của đơn thanh toán trên hóa đơn bán hàng thì trừ cả tiền cọc và các đợt khách đã trả cho đơn.

**Hóa đơn VAT cho khách công ty.** Khách được coi là công ty khi thuộc một nhóm khách đánh dấu **Nhóm công ty** (vd. nhóm **Công ty**) hoặc đã khai mã số thuế ở thẻ **Thông tin xuất hóa đơn**. Với những khách này, sau khi in hoặc tải biên bản giao hàng, sổ bật hộp **Bước tiếp theo: xuất hóa đơn VAT**. Thẻ **Yêu cầu xuất hóa đơn VAT** trong hộp chứng từ in ra phiếu gửi kế toán: thông tin bên bán và bên mua, dòng hàng theo giá trước thuế, cước vận chuyển và chiết khấu tách dòng riêng, thuế suất, tiền thuế, tổng tiền và số tiền bằng chữ. Kế toán xuất hóa đơn trên phần mềm hóa đơn điện tử rồi bấm **Ghi nhận đã xuất hóa đơn** để nhập số hóa đơn vào sổ. Lời nhắc chỉ hết khi tổng tiền trước thuế đã ghi nhận bằng tiền hàng đã giao, hoặc khi bấm **Khách không lấy hóa đơn**. Đơn chưa xuất hóa đơn còn hiện trong chi tiết đơn và ở **Tổng quan → Cần xử lý**.

**Tài liệu khách hàng.** Mở khách hàng, chọn thẻ **Tài liệu**. Mỗi khách có một kho riêng để lưu hợp đồng, biên bản, đối chiếu và bản vẽ. Có thể tạo thư mục lồng nhau, kéo thả tệp hoặc cả thư mục từ máy vào để tải lên (tối đa 15 MB mỗi tệp), kéo một mục thả vào thư mục khác hoặc lên thanh đường dẫn để di chuyển, và gắn link tài liệu ngoài. Ô **Google Drive của khách** lưu link thư mục Drive riêng của khách đó. Tệp được lưu trong cơ sở dữ liệu nên có trong bản sao lưu hằng đêm, nhưng không nằm trong tệp sao lưu JSON tải về.

**Giấy tờ đơn hàng.** Mỗi đơn cần bốn giấy tờ: hợp đồng, biên bản giao hàng, giấy chứng nhận xuất xưởng và hóa đơn VAT. Hợp đồng và biên bản có hai ô: **Bên mình** (bản mình lập, ký) và **Đối tác ký** (bản đối tác ký, đóng dấu gửi lại). Mỗi ô có trạng thái **Đã tải lên**, **Đã lập** (sổ tự nhận khi hợp đồng đã soạn, đơn đã có đợt giao hoặc đã ghi số hóa đơn VAT), **Có bản giấy** (đánh dấu tay khi chưa scan) hoặc **Còn thiếu**. Không phải đơn nào cũng cần đủ bốn loại: chọn **Giấy tờ cần có cho đơn này** trong mục giấy tờ của đơn, hoặc bấm nút sửa ở cột **Còn thiếu** trên bảng theo dõi; đơn chỉ bị tính thiếu với các giấy tờ được chọn. Khách thường chỉ cần vài loại thì đặt mặc định ở thẻ **Thông tin xuất hóa đơn** của khách (**Giấy tờ khách này thường cần**). Tệp tải lên (PDF, ảnh, Word, Excel, tối đa 15 MB) hoặc link Google Drive bấm vào là xem trước ngay. Xem tất cả ở **Đơn hàng → Giấy tờ đơn hàng** (lọc còn thiếu / đủ, công ty / khách lẻ), trong chi tiết đơn, ở thẻ **Giấy tờ đơn hàng** của khách và ở **Nhóm khách hàng → Tất cả khách công ty (hoặc một nhóm công ty) → Kiểm tra giấy tờ**.

**Nhóm khách hàng.** Nhóm khách cũng là loại khách: mỗi khách thuộc một nhóm (vd. **Khách lẻ**, **Công ty**, **Đại lý**), tự đặt thêm bao nhiêu nhóm cũng được. Bấm **Quản lý nhóm** để tạo, đổi tên, xóa nhóm; trong nhóm chọn **Nhóm công ty / doanh nghiệp** nếu khách trong nhóm cần xuất hóa đơn VAT, lập hợp đồng kinh tế và theo dõi giấy tờ đơn hàng. Nhóm còn dùng cho giảm giá theo nhóm, bảng giá riêng và điều kiện tự xếp nhóm. Chọn nhóm cho khách ở hồ sơ khách (ô **Nhóm khách**, gõ tên mới là tạo nhóm mới) hoặc ngay ở màn bán hàng, ô **Nhóm khách** dưới tên khách. Trang chia khách theo từng nhóm, **Tất cả khách công ty** và **Chưa có nhóm**, xem theo thời gian (tháng này, năm nay, tùy chỉnh…): khách có mua hàng trong kỳ hoặc khách mới tạo trong kỳ, kèm số đơn, doanh số trong kỳ và công nợ. Với khách công ty, cột **Giấy tờ** và thẻ **Kiểm tra giấy tờ** cho thấy ngay đơn nào còn thiếu.

Không phải đơn nào cũng cần theo dõi. Mặc định sổ chỉ theo dõi đơn của khách công ty (thuộc nhóm công ty hoặc có mã số thuế). Đặt **Luôn theo dõi** hoặc **Không theo dõi** cho cả nhóm ở **Nhóm khách hàng**, cho một khách ở thẻ **Thông tin xuất hóa đơn**, hoặc cho riêng một đơn trong mục giấy tờ của đơn. Thứ tự ưu tiên: đơn, rồi khách, rồi nhóm khách, rồi tự động.

**Soạn hợp đồng theo mẫu.** Bấm **Soạn hợp đồng** trong đơn hoặc ở ô Hợp đồng, chọn một trong ba loại: **Hợp đồng kinh tế** (đối tác là công ty), **Hợp đồng cá nhân** (cá nhân, hộ, chùa…) hoặc **Hợp đồng nguyên tắc**. Các trường hiện ra đã điền sẵn từ đơn, khách và đơn vị đứng tên; bảng hàng, VAT, vận chuyển, tổng tiền bằng chữ lấy từ đơn. Thẻ **Sửa trực tiếp** mở trình soạn văn bản để sửa mọi chữ, bảng, định dạng. Thẻ **Google Docs** gắn link cho hợp đồng phức tạp và xem ngay trong sổ (tài liệu phải được chia sẻ cho tài khoản Google đang đăng nhập). Sổ nhớ loại hợp đồng đã chọn cho khách. Số hợp đồng mặc định theo ngày ký (vd. 1911/2026/HĐKT), trùng ngày thì thêm hậu tố -2, -3.

**Lái xe.** Khách trả cùng hóa đơn hoặc cửa hàng chịu phí thì phát sinh một khoản chi phí chưa trả cho lái xe. Khách trả trực tiếp cho lái xe thì không phát sinh công nợ. Trả tiền ở **Đơn hàng → Lái xe & công nợ**, phiếu chi được ghi vào sổ quỹ như mọi chi phí khác.

**Pháp nhân.** Mỗi sổ khai 2 đơn vị đứng tên (Công ty Thanh Hải, HKD Mai Hiếu) ở **Cài đặt → Mẫu in**. Khi xuất chứng từ, đổi ở mục **Đơn vị đứng tên**.

**Thuế HKD.** Hóa đơn đầu vào và đầu ra nằm chung một kho chứng từ. Ở **Thêm hóa đơn đầu ra**, chọn một hóa đơn bán thì số hóa đơn (vd. HD001256), bên mua, mã số thuế, tiền chưa xuất hóa đơn được điền sẵn, vẫn sửa được. **Thuế suất VAT đi theo pháp nhân**: pháp nhân có tên "Hộ kinh doanh…" ghi 0%, pháp nhân công ty lấy thuế suất của đơn (không có thì thuế suất mặc định, 8%); đổi pháp nhân thì thuế suất đổi theo, sau đó vẫn gõ lại được. Trang này đối soát doanh thu trên sổ với hóa đơn đầu ra theo tháng và xuất sổ ra Excel. Số thuế là ước tính để theo dõi, không thay tờ khai.

**Nạp hàng hóa.** Tệp `mau-excel/hang-hoa-thanh-hai-2026.xlsx` được dựng sẵn từ các bảng giá 2026 của Thanh Hải. Xem trang **Ghi chú** trong tệp trước khi nhập.

**Mục tiêu và phễu bán hàng.** Mục tiêu doanh thu tháng đặt ở **Cài đặt**. Phễu lấy khách mới, đã tư vấn (nhân viên chọn trong hồ sơ khách), đã báo giá, đã cọc, đã chốt từ chứng từ trong kỳ.

## 14. Mua hàng: nhập hàng, đặt hàng nhập, trả hàng nhập

Menu **Mua hàng** có ba màn giống KiotViet. Màn tạo phiếu mở toàn màn hình như màn bán hàng: gõ mã hoặc tên hàng vào ô tìm kiếm (**F3**), chọn nhà cung cấp (**F4**, nút + để thêm mới). Muốn thêm nhiều dòng một lúc, bấm **Từ file Excel** và chọn file có cột Mã hàng, Số lượng, Đơn giá, Giảm giá (tải file mẫu ngay trên màn hình). Mã không có trong danh mục được báo lại, không tự thêm.

- **Nhập hàng** (mã PN): dùng khi hàng đã về. Mỗi dòng có Đơn giá và Giảm giá (số tiền trên một đơn vị); cột phải có Số hóa đơn đầu vào, Giảm giá cả phiếu, Cần trả nhà cung cấp, Tiền trả NCC và Tính vào công nợ.
  - **Lưu tạm**: lưu phiếu tạm, chưa vào kho. Mở lại bằng nút **Mở phiếu** trong chi tiết.
  - **Hoàn thành**: nhập kho ngay, tính lại giá vốn và ghi nợ nhà cung cấp.
  - Danh sách hiện cả các đợt nhận hàng (mã NK) của đơn đặt hàng nhập, lọc theo trạng thái Phiếu tạm / Đã nhập hàng / Đã hủy và theo thời gian.
- **Đặt hàng nhập** (mã DN): đặt nhà cung cấp hoặc đặt xưởng sản xuất (nút gạt **Mua hàng / Đặt xưởng**), có Dự kiến ngày nhập, gắn đơn bán và đặt cọc. Trạng thái: Phiếu tạm, Đã xác nhận NCC, Nhập một phần, Hoàn thành, Đã hủy; cột **Số ngày chờ** đếm từ ngày đặt. Hàng về thì bấm **Nhận hàng** trong chi tiết đơn, số lượng tự điền theo phần còn chờ và nhận được nhiều đợt. Đợt nhận nhầm hủy được ở bảng các đợt nhận. Đơn đã giao được một phần (đã nhận hàng về, hoặc xưởng giao thẳng và đã ghi giao cho khách ở đơn bán gắn với đơn đặt) thì **In** và **Xuất file** ghi số lượng còn lại tại lúc xuất (đặt trừ số lớn hơn giữa đã nhận và đã giao khách), thành tiền và tổng tiền hàng theo số còn lại.
- **Trả hàng nhập** (mã TN): lập từ nút **Trả hàng nhập** trong chi tiết phiếu nhập (chỉ trả các dòng đã nhận) hoặc lập riêng ở màn Trả hàng nhập (chọn nhà cung cấp và hàng bất kỳ còn tồn). Mỗi dòng có **Giá trả lại**, mặc định bằng giá nhập. Cột phải có Giảm giá, Nhà cung cấp cần trả, Tiền NCC trả lại; phần chưa trả lại tiền được trừ vào nợ nhà cung cấp.
- **Chi tiết phiếu** có In, Xuất file, **Sao chép** (mở phiếu mới cùng hàng và giá), Trả tiền NCC, Trả hàng nhập và **Hủy** (bắt buộc ghi lý do).
- **Xóa nhà cung cấp:** mở nhà cung cấp → **Xóa NCC**. NCC chưa có chứng từ thì xóa ngay. Còn dữ liệu liên kết thì hộp xác nhận liệt kê từng bước dọn (phiếu trả hàng nhập, phiếu nhập kho, phiếu thu chi của NCC, đơn nhập / đặt xưởng, nợ đầu kỳ; chi phí, hóa đơn đầu vào, khách hàng chỉ bỏ tên NCC) kèm số bản ghi, tồn kho và sổ quỹ sẽ đổi thế nào; đồng ý thì máy chủ sao lưu rồi chạy hết trong một lần (lỗi thì không xóa gì). Chỉ chủ sổ xóa được NCC còn dữ liệu. Muốn giữ số liệu mà chỉ ẩn NCC: bỏ chọn **Đang giao dịch**.
- **Sổ Thanh Hải** hiện quy cách thùng trên từng dòng nhập; sổ Vũ Gia và Anamtile thì không.
- **Máy chủ đang chạy bản cũ:** khi cập nhật, máy chủ tự sao lưu rồi nâng cấp cơ sở dữ liệu. Đơn cũ đã nhập kho ngay lúc lập được chuyển thành phiếu nhập hàng; phiếu trả hàng NCC cũ giữ nguyên số liệu, giá trả lại bằng giá nhập.

## 15. Thiết lập (bánh răng trên thanh trên cùng)

Bấm bánh răng cạnh chuông để mở nhanh một nhóm thiết lập, hoặc **Xem tất cả thiết lập**. Trang Thiết lập chia như KiotViet: cột trái là danh mục (Quản lý · Tiện ích · Cửa hàng · Dữ liệu), giữa là các dòng thiết lập, phải là mục lục. Ô **Tìm kiếm thiết lập** gõ không dấu cũng được. Công tắc lưu ngay khi bật/tắt.

- **Phương pháp tính giá vốn** (Hàng hóa): giá vốn trung bình hoặc giá vốn cố định (mặc định là giá nhập đầu tiên, sửa được ở từng hàng hóa). Khi đổi, chọn *tính lại từ một ngày* hoặc *chỉ chứng từ mới*, bấm **Xem trước thay đổi** để thấy chênh lệch giá vốn, lãi gộp, lợi nhuận từng tháng và từng mã, tích xác nhận rồi mới đổi. Máy chủ tự sao lưu CSDL trước khi đổi (thư mục `backups`, tên có `truoc-doi-gia-von`). Không tính lại được trước ngày khóa sổ.
- **Mã vạch, gợi ý thông tin hàng hóa, bảo hành – bảo trì, phân quyền theo nhóm hàng** (Hàng hóa). Bảo hành bật thì có trang *Đơn hàng → Bảo hành, sửa chữa* để tra hạn bảo hành và lập phiếu sửa chữa; in tem mã vạch ở chi tiết hàng hóa.
- **Chi phí nhập hàng** (Mua hàng): khi nhận hàng thêm phí vận chuyển, bốc xếp…; chia vào giá vốn theo giá trị từng dòng. Phần "NCC thu hộ" cộng vào nợ NCC; phần "Trả bên khác" hãy ghi phiếu chi.
- **Đơn hàng**: xác nhận trước khi hoàn thành đơn, giới hạn số ngày được trả hàng, không cho đổi ngày giao dịch (chọn loại giao dịch), kết ca làm việc (*Sổ quỹ → Kết ca*), chặn sửa/hủy đơn đã có hóa đơn điện tử.
- **Khách hàng**: người phụ trách (có thể cho nhân viên chỉ xem khách của mình), khách đồng thời là NCC, thông tin bắt buộc, tích điểm và đổi điểm, khuyến mại, voucher, coupon (*Khách hàng → Khuyến mại & voucher*). Giảm giá trên đơn do máy chủ tính lại khi lưu.
- **Thuế & Kế toán → Hóa đơn điện tử**: khai thông tin người bán, mẫu số, ký hiệu. Chưa nối thẳng nhà cung cấp HĐĐT: phát hành trên trang nhà cung cấp rồi ghi số hóa đơn ở *Thuế & Kế toán → Hóa đơn đầu ra*.
- **Cửa hàng → Quản lý tiền tệ**: ngoại tệ và tỷ giá (phiếu thu chi nhập bằng ngoại tệ tự quy đổi), số chữ số thập phân của giá.
- **Bảo mật**: xác thực khi xuất file (nhập lại mật khẩu trước khi tải Excel), xác thực 2 lớp cho nhân viên (ứng dụng Google/Microsoft Authenticator; Tổng quản trị đặt lại được khi nhân viên mất điện thoại).
- **Dữ liệu → Xóa dữ liệu gian hàng**: xóa chứng từ đã khép lại đến hết một ngày đã khóa sổ; công nợ, tồn kho, số dư quỹ, điểm được giữ nguyên dưới dạng số dư đầu kỳ. Xóa ngay hoặc đặt lịch 23 giờ; máy chủ sao lưu trước khi xóa.
- **Dữ liệu → Ngắt dữ liệu cũ**: dùng khi những năm đầu nhập liệu chưa đủ (đã thu tiền nhưng không ghi, đơn treo) làm báo cáo, công nợ ra số rất lớn. Mọi chứng từ đến hết một ngày đã khóa sổ (đơn bán, đơn nhập kể cả chưa giao / nhận đủ, thu chi, chi phí kể cả chưa trả, phiếu kho, nợ đầu kỳ) rời khỏi sổ nên không còn trong báo cáo, công nợ, thống kê của mọi phân hệ; chỉ chừa lại chứng từ còn phát sinh giao, trả, thu chi sau ngày đó. Tồn kho, số dư quỹ, điểm giữ nguyên; công nợ cũ mặc định bỏ hẳn, có thể chọn giữ thành nợ đầu kỳ. Bấm *Xem trước* để thấy số chứng từ và phải thu / phải trả trước, sau khi ngắt. Dữ liệu đã ngắt vẫn lưu trên máy chủ: bấm *Tải về .zip* để nhận thư mục `<sổ>_<mã lần ngắt>_du-lieu-ngat_tu-<ngày>_den-<ngày>_tai-<ngày tải>`, mở `index.html` để xem tổng quan, số liệu theo năm, từng chứng từ (bấm một dòng để xem dòng hàng, phiếu giao, phân bổ thu chi); thư mục `du-lieu` chứa dữ liệu gốc JSON. Máy chủ sao lưu trước khi ngắt.
  - Sau khi ngắt, khách tạo trước lần ngắt mà sổ không còn đơn, phiếu thu / chi, nợ đầu kỳ hay báo giá nào thì **được ẩn** ở trang **Khách hàng** và **Nhóm khách hàng**; nhóm khách không còn khách nào cũng ẩn theo. Xem lại ở bộ lọc **Dữ liệu bán hàng** (trang Khách hàng) hoặc tích **Hiện cả … khách không còn dữ liệu** (trang Nhóm khách). Các khách này vẫn chọn được khi lập đơn, báo giá, phiếu thu…; có chứng từ mới là hiện lại. Khách thêm sau khi ngắt luôn hiện.

