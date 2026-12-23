// Kiểm thử: quy cách đóng gói + thông tin chứng từ — chạy: node test/documents.test.js
import { freshDb, makeApi, suite, finish, rid } from './harness.js';

freshDb();
const api = makeApi();
const { G, C: C0, E } = suite();
const C = (name, a, e, tol) => C0(name, sortKeys(a), sortKeys(e), tol);
const sortKeys = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const owner = await api.user('chu@gomsu.vn'); const staff = await api.user('nv@gomsu.vn'); const kt = await api.user('kt@gomsu.vn');
api.as(owner);
const books = await api.call('bootstrap');
const TH = books.find((b) => b.short_name === 'TH').id; const VG = books.find((b) => b.short_name === 'VG').id;
await api.call('upsert_member', { book_id: TH, email: 'nv@gomsu.vn', role: 'staff', perms: { ban_hang: true } });
await api.call('upsert_member', { book_id: TH, email: 'kt@gomsu.vn', role: 'staff', perms: { thu_chi: true } });

G('1. Quy cách đóng gói sản phẩm');
const p1 = await api.call('save_product', { book_id: TH, name: 'Ngói âm 80 đỏ cờ', unit: 'Viên', price1: 10000, units_per_pack: 140, pack_unit: 'hộp' });
let pr = await api.one('products', TH, [['id', 'eq', p1.id]]);
C('Lưu 140 viên / hộp', [pr.units_per_pack, pr.pack_unit], [140, 'hộp']);
await api.call('save_product', { book_id: TH, id: p1.id, name: 'Ngói âm 80 đỏ cờ', unit: 'Viên', price1: 10000, units_per_pack: 150, pack_unit: 'thùng' });
pr = await api.one('products', TH, [['id', 'eq', p1.id]]);
C('Sửa quy cách', [pr.units_per_pack, pr.pack_unit], [150, 'thùng']);
await E('Số lượng mỗi hộp phải > 0', () => api.call('save_product', { book_id: TH, name: 'X', units_per_pack: 0 }), 'lớn hơn 0');
const p2 = await api.call('save_product', { book_id: TH, name: 'Đèn vườn', unit: 'Cái' });
C('Không có quy cách: để trống, đơn vị đóng gói mặc định “hộp”', [(await api.one('products', TH, [['id', 'eq', p2.id]])).units_per_pack, (await api.one('products', TH, [['id', 'eq', p2.id]])).pack_unit], [null, 'hộp']);
await api.call('import_products', { book_id: TH, request_id: rid(), rows: [
  { sku: 'NGD-80', name: 'Ngói dương 80 đỏ cờ', unit: 'Viên', cost: 6000, price1: 10000, qty: 3000, units_per_pack: 170 },
  { sku: 'DA-80', name: 'Diềm âm 80 đỏ cờ hổ phù', unit: 'Viên', cost: 12000, price1: 20000, qty: 1000, units_per_pack: 100, pack_unit: 'thùng' }] });
const im = await api.q('products', TH, [['sku', 'in', ['NGD-80', 'DA-80']]], 'sku');
C('Nhập Excel kèm quy cách', im.map((x) => [x.sku, x.units_per_pack, x.pack_unit]), [['DA-80', 100, 'thùng'], ['NGD-80', 170, 'hộp']]);
await api.call('import_products', { book_id: TH, request_id: rid(), rows: [{ sku: 'NGD-80', name: 'Ngói dương 80 đỏ cờ', price1: 11000 }] });
C('Nhập lại không có cột quy cách: giữ quy cách cũ', (await api.one('products', TH, [['sku', 'eq', 'NGD-80']])).units_per_pack, 170);
const w1 = await api.call('save_product', { book_id: TH, name: 'Ngói âm 80 gốm', unit: 'Viên', price1: 10000, units_per_pack: 140, pack_unit: 'thùng', pack_weight: 28 });
let wp = await api.one('products', TH, [['id', 'eq', w1.id]]);
C('Nhập 28 kg / thùng 140 viên → 0,2 kg / viên', [wp.pack_weight, wp.unit_weight, wp.weight_per_unit], [28, null, 0.2]);
await api.call('save_product', { book_id: TH, id: w1.id, name: 'Ngói âm 80 gốm', unit: 'Viên', price1: 10000, units_per_pack: 140, pack_unit: 'thùng', pack_weight: 28, unit_weight: 0.21 });
wp = await api.one('products', TH, [['id', 'eq', w1.id]]);
C('Có kg / viên thì ưu tiên kg / viên', wp.weight_per_unit, 0.21);
const h1 = await api.call('save_product', { book_id: TH, name: 'Ngói âm 80 gốm khoan 1 lỗ', unit: 'Viên', price1: 12000 });
const h2 = await api.call('save_product', { book_id: TH, name: 'Ngói âm 80 gốm có lỗ - L180 x W190', unit: 'Viên', price1: 12000 });
const h3 = await api.call('save_product', { book_id: TH, name: 'Ngói âm 80 gốm khoan lỗ', unit: 'Viên', price1: 12000, unit_weight: 0.18 });
const hw = Object.fromEntries((await api.q('products', TH, [['id', 'in', [h1.id, h2.id, h3.id]]])).map((x) => [x.id, x.weight_per_unit]));
C('Hàng khoan lỗ / có lỗ lấy cân của mã gốc (kể cả đã khai riêng)', [hw[h1.id], hw[h2.id], hw[h3.id]], [0.21, 0.21, 0.21]);
const hp = Object.fromEntries((await api.q('products', TH, [['id', 'in', [h1.id, w1.id]]])).map((x) => [x.id, [x.units_per_pack, x.pack_per_auto, x.pack_unit_auto]]));
C('Hàng khoan lỗ lấy quy cách đóng gói của mã gốc để chia thùng', [hp[h1.id], hp[w1.id]], [[140, 140, 'thùng'], [140, 140, 'thùng']]);
await E('Trọng lượng âm bị chặn', () => api.call('save_product', { book_id: TH, name: 'X', pack_weight: -1 }), 'không được âm');
await api.call('import_products', { book_id: TH, request_id: rid(), rows: [{ sku: 'DD-80G', name: 'Diềm dương 80 gốm', unit: 'Viên', price1: 20000, units_per_pack: 144, pack_unit: 'thùng', pack_weight: 29, unit_weight: 0.2 }] });
wp = await api.one('products', TH, [['sku', 'eq', 'DD-80G']]);
C('Nhập Excel kèm trọng lượng', [wp.pack_weight, wp.unit_weight, wp.weight_per_unit], [29, 0.2, 0.2]);
await api.call('import_products', { book_id: TH, request_id: rid(), rows: [{ sku: 'DD-80G', name: 'Diềm dương 80 gốm' }] });
C('Nhập lại không có cột trọng lượng: giữ trọng lượng cũ', (await api.one('products', TH, [['sku', 'eq', 'DD-80G']])).pack_weight, 29);

G('2. Thông tin riêng của chứng từ');
const kh = (await api.call('save_party', { book_id: TH, type: 'kh', name: 'Chú Dũng', phone: '0976389811', address: 'Cầu Trà Lý - Tiền Hải - Thái Bình' })).id;
const ngd = im.find((x) => x.sku === 'NGD-80').id;
const o = await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: kh, lines: [{ product_id: ngd, qty: 600, unit_price: 10000 }], deliver_now: true });
const dl = (await api.q('deliveries', TH, [['order_id', 'eq', o.id]]))[0];
C('Chưa lưu gì: trả về rỗng', await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id }), {});
await api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { recv_phone: '0982197099', recv_address: 'Cầu Trà Lý', box_total: '13', hacker: 'x' } });
C('Lưu SĐT, địa chỉ nhận, số hộp; bỏ trường lạ', await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id }), { recv_phone: '0982197099', recv_address: 'Cầu Trà Lý', box_total: '13' });
await api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { box_total: '14' } });
C('Lưu tiếp chỉ đổi trường gửi lên', await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id }), { recv_phone: '0982197099', recv_address: 'Cầu Trà Lý', box_total: '14' });
await api.call('save_doc_info', { book_id: TH, ref_type: 'delivery', ref_id: dl.id, data: { driver_name: 'Nguyễn An Giang', driver_phone: '0977937690', goods_condition: 'Hàng nguyên kiện, không sứt vỡ' } });
C('Biên bản giao hàng: lái xe, tình trạng hàng', (await api.call('get_doc_info', { book_id: TH, ref_type: 'delivery', ref_id: dl.id })).driver_name, 'Nguyễn An Giang');
await api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { date_hoa_don: '2026-10-25', date_don_dat_hang: '2026-10-17' } });
const di = await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id });
C('Ngày riêng cho hóa đơn và đơn đặt hàng', [di.date_hoa_don, di.date_don_dat_hang], ['2026-10-25', '2026-10-17']);
await api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { hdr_hoa_don_address: 'Chi nhánh Hưng Yên', hdr_hoa_don_website: '-', hdr_hoa_don_bank_owner: 'Nguyễn Văn A', hdr_hoa_don_hack: 'x' } });
const hd = await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id });
C('Đầu trang sửa riêng theo chứng từ; bỏ trường lạ', [hd.hdr_hoa_don_address, hd.hdr_hoa_don_website, hd.hdr_hoa_don_bank_owner, hd.hdr_hoa_don_hack], ['Chi nhánh Hưng Yên', '-', 'Nguyễn Văn A', undefined]);
await api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { pack_123: '7 hộp x 50 viên + 10 viên', 'pack_x y': 'z' } });
const pk = await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id });
C('Quy cách đóng gói sửa tay từng dòng hàng', [pk.pack_123, pk['pack_x y']], ['7 hộp x 50 viên + 10 viên', undefined]);
await E('Không lưu được vào chứng từ của sổ khác', () => api.call('save_doc_info', { book_id: VG, ref_type: 'order', ref_id: o.id, data: { note: 'x' } }), 'Không tìm thấy');
await E('Loại chứng từ lạ bị chặn', () => api.call('save_doc_info', { book_id: TH, ref_type: 'xyz', ref_id: o.id, data: {} }), 'Không tìm thấy');
await api.call('save_doc_info', { book_id: TH, ref_type: 'customer', ref_id: kh, data: { profile_doi_chieu_tt: 'p2', hdr_doi_chieu_tt_phone: '0912345678' } });
C('Bảng đối chiếu gộp nhiều hóa đơn: lưu theo khách', await api.call('get_doc_info', { book_id: TH, ref_type: 'customer', ref_id: kh }), { profile_doi_chieu_tt: 'p2', hdr_doi_chieu_tt_phone: '0912345678' });
await E('Không lưu được vào khách của sổ khác', () => api.call('save_doc_info', { book_id: VG, ref_type: 'customer', ref_id: kh, data: { note: 'x' } }), 'Không tìm thấy');
api.as(staff);
await api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { note: 'Giao giờ hành chính' } });
C('Nhân viên bán hàng lưu được thông tin đơn', (await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id })).note, 'Giao giờ hành chính');
api.as(kt);
await E('Nhân viên không có quyền bán hàng không sửa thông tin đơn', () => api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { note: 'x' } }), 'quyền');
const outsider = await api.user('la@gomsu.vn'); api.as(outsider);
await E('Người ngoài không đọc được', () => api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id }), 'quyền');
api.as(owner);
const big = 'x'.repeat(2000);
await api.call('save_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id, data: { note: big } });
C('Giới hạn 500 ký tự mỗi trường', (await api.call('get_doc_info', { book_id: TH, ref_type: 'order', ref_id: o.id })).note.length, 500);
// Hợp đồng vận chuyển: SĐT hai bên, thời gian vận chuyển, dòng thu cước; chữ ký đặt trên chứng từ
await api.call('save_doc_info', { book_id: TH, ref_type: 'delivery', ref_id: dl.id, data: { handover_phone: '0913381021', carrier_phone: '0934338887', transit_from: '2024-12-01',
  transit_to: '2024-12-04', freight_collect: 'THU VẬN CHUYỂN KHÁCH HÀNG', signs_hd_van_chuyen: JSON.stringify([{ s: 'sA', p: 1, x: 80.25, y: 700, w: 110, extra: 1 }]) } });
{
  const v = await api.call('get_doc_info', { book_id: TH, ref_type: 'delivery', ref_id: dl.id });
  C('Lưu các ô mới của hợp đồng vận chuyển', [v.handover_phone, v.carrier_phone, v.transit_from, v.transit_to, v.freight_collect], ['0913381021', '0934338887', '2024-12-01', '2024-12-04', 'THU VẬN CHUYỂN KHÁCH HÀNG']);
  C('Vị trí chữ ký lưu gọn, bỏ trường lạ', JSON.parse(v.signs_hd_van_chuyen), [{ s: 'sA', p: 1, x: 80.3, y: 700, w: 110 }]);
}
await E('Vị trí chữ ký hỏng bị chặn', () => api.call('save_doc_info', { book_id: TH, ref_type: 'delivery', ref_id: dl.id, data: { signs_bien_ban: '[{"s":"a b","p":1,"x":1,"y":1,"w":50}]' } }), 'không hợp lệ');
await api.call('save_doc_info', { book_id: TH, ref_type: 'delivery', ref_id: dl.id, data: { signs_hd_van_chuyen: '' } });
C('Bỏ hết chữ ký trên chứng từ', (await api.call('get_doc_info', { book_id: TH, ref_type: 'delivery', ref_id: dl.id })).signs_hd_van_chuyen, null);
// Mẫu chữ ký của sổ (chủ sổ lưu)
{
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  await api.call('update_book_settings', { book_id: TH, settings: { doc_signatures: [{ id: 'sA', name: 'Giám đốc', img: png, ar: 0.4 }] } });
  const sigs = (await api.call('my_books')).find((b) => b.id === TH).settings.doc_signatures;
  C('Lưu mẫu chữ ký vào cài đặt sổ', sigs.map((x) => [x.id, x.name]), [['sA', 'Giám đốc']]);
  await E('Ảnh chữ ký không phải PNG bị chặn', () => api.call('update_book_settings', { book_id: TH, settings: { doc_signatures: [{ id: 'sB', name: 'X', img: 'data:image/svg+xml;base64,PHN2Zz4=', ar: 1 }] } }), 'PNG');
  await E('Trùng mã mẫu chữ ký bị chặn', () => api.call('update_book_settings', { book_id: TH, settings: { doc_signatures: [{ id: 'sA', name: 'A', img: png, ar: 1 }, { id: 'sA', name: 'B', img: png, ar: 1 }] } }), 'không hợp lệ');
  api.as(staff);
  await E('Nhân viên không sửa được mẫu chữ ký', () => api.call('update_book_settings', { book_id: TH, settings: { doc_signatures: [] } }), '');
  api.as(owner);
  await api.call('update_book_settings', { book_id: TH, settings: { doc_signatures: [] } });
}

G('3. Mẫu chứng từ trong cài đặt sổ');
const docs = { profiles: [{ id: 'hkd', name: 'HỘ KINH DOANH GỐM SỨ MAI HIẾU', address: 'Số 18 Thôn 2 Giang Cao - Xã Bát Tràng - Hà Nội' }], use: { hoa_don: 'hkd' }, thousand_sep: ',' };
await api.call('update_book_settings', { book_id: TH, settings: { docs } });
C('Lưu mẫu chứng từ vào cài đặt sổ', (await api.call('my_books')).find((b) => b.id === TH).settings.docs.profiles[0].name, 'HỘ KINH DOANH GỐM SỨ MAI HIẾU');
api.as(staff);
await E('Nhân viên không sửa được mẫu chứng từ', () => api.call('update_book_settings', { book_id: TH, settings: { docs: {} } }), 'chủ');
api.as(owner);

G('4. Mẫu in sửa trực quan');
{
  api.as(owner);
  const tpl = (id, x = {}) => ({ id, name: `Mẫu ${id}`, html: '<p>{Khach_Hang}</p>', paper: 'A4', ...x });
  const r = await api.call('save_print_templates', { book_id: TH, doc_type: 'hoa_don', templates: [tpl('a'), tpl('b', { paper: 'K80', orient: 'landscape', margin: { top: 2 } })] });
  C('Lưu 2 mẫu, mẫu đầu thành mặc định', r.templates.map((t) => [t.id, t.is_default, t.paper]), [['a', true, 'A4'], ['b', false, 'K80']]);
  C('Lề thiếu lấy mặc định', r.templates[1].margin, { top: 2, right: 14, bottom: 10, left: 14 });
  const st = async () => (await api.call('my_books')).find((b) => b.id === TH).settings.docs;
  C('Mẫu nằm trong cài đặt sổ', (await st()).templates.hoa_don.length, 2);
  const docs = await st();
  await api.call('update_book_settings', { book_id: TH, settings: { docs: { profiles: docs.profiles, types: docs.types, font: 'Tinos' } } });
  C('Lưu phông / đơn vị phát hành không làm mất mẫu in', [(await st()).font, (await st()).templates.hoa_don.length], ['Tinos', 2]);
  await api.call('save_print_templates', { book_id: TH, doc_type: 'bien_ban', templates: [tpl('x', { is_default: false }), tpl('y', { is_default: true })] });
  C('Chọn mẫu mặc định khác', (await st()).templates.bien_ban.map((t) => t.is_default), [false, true]);
  await api.call('save_print_templates', { book_id: TH, doc_type: 'bien_ban', templates: [] });
  C('Xóa hết mẫu riêng: quay về mẫu mặc định', (await st()).templates.bien_ban, undefined);
  for (const t of ['yeu_cau_vat', 'cn_xuat_xuong', 'phieu_dong_hang']) await api.call('save_print_templates', { book_id: TH, doc_type: t, templates: [tpl('v')] });
  { const tp = (await st()).templates; C('Lưu được mẫu riêng cho phiếu yêu cầu xuất VAT, chứng nhận xuất xưởng, phiếu đóng hàng', [tp.yeu_cau_vat?.length, tp.cn_xuat_xuong?.length, tp.phieu_dong_hang?.length], [1, 1, 1]); }
  for (const t of ['yeu_cau_vat', 'cn_xuat_xuong', 'phieu_dong_hang']) await api.call('save_print_templates', { book_id: TH, doc_type: t, templates: [] });
  await E('Loại chứng từ lạ bị chặn', () => api.call('save_print_templates', { book_id: TH, doc_type: 'xyz', templates: [] }), 'không hợp lệ');
  await E('Mẫu trống bị chặn', () => api.call('save_print_templates', { book_id: TH, doc_type: 'hoa_don', templates: [tpl('a', { html: ' ' })] }), 'trống');
  await E('Trùng mã mẫu bị chặn', () => api.call('save_print_templates', { book_id: TH, doc_type: 'hoa_don', templates: [tpl('a'), tpl('a')] }), 'Trùng');
  await E('Mẫu quá lớn bị chặn', () => api.call('save_print_templates', { book_id: TH, doc_type: 'hoa_don', templates: [tpl('a', { html: 'x'.repeat(700000) })] }), 'quá lớn');
  api.as(staff);
  await E('Nhân viên không sửa được mẫu in', () => api.call('save_print_templates', { book_id: TH, doc_type: 'hoa_don', templates: [tpl('z')] }), '');
  api.as(owner);
  C('Mẫu cũ còn nguyên sau các lần bị chặn', (await st()).templates.hoa_don.map((t) => t.id), ['a', 'b']);
}

G('5. CSDL tạo từ bản cũ (chưa có cột trọng lượng)');
{
  const { openDb } = await import('../src/db/index.js');
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gomsu-')), 'old.db');
  let db = openDb(file);
  db.prepare(`insert into books (id, name, short_name, settings, created_at) values ('b1', 'Sổ cũ', 'C', '{}', '2026-01-01')`).run();
  db.prepare(`insert into products (id, book_id, sku, name, created_at, updated_at) values ('p1', 'b1', 'OLD', 'Sản phẩm cũ', '2026-01-01', '2026-01-01')`).run();
  for (const r of db.prepare(`select type, name from sqlite_master where type in ('view', 'trigger')`).all()) db.exec(`drop ${r.type} if exists ${r.name}`);
  db.exec('alter table products drop column pack_weight; alter table products drop column unit_weight');
  db.close();
  db = openDb(file); openDb(file).close();
  const r = db.prepare(`select name, pack_unit, units_per_pack, pack_weight, weight_per_unit from v_products`).all();
  C('Sản phẩm cũ còn nguyên, có thêm cột trọng lượng (mở 2 lần không lỗi)', [r.length, r[0].name, r[0].pack_unit, r[0].pack_weight, r[0].weight_per_unit], [1, 'Sản phẩm cũ', 'hộp', null, null]);
  db.close();
}


finish('Chứng từ in');
