// Kiểm thử phương thức thanh toán của đơn hàng — chạy: node test/pay-term.test.js
// - Thanh toán trên hóa đơn bán hàng (đơn giao một lần): hóa đơn trừ tiền cọc và các đợt thanh toán bổ sung.
// - Thanh toán theo tiến độ giao hàng: mỗi chuyến đến hạn 70% giá trị thực giao, cấn trừ cọc thủ công, quyết toán, biên bản đối chiếu.
import { freshDb, makeApi, suite, finish, rid, daysAgo as D } from './harness.js';
import { progressStatement, invoiceMoney, tripDue } from '../../web/src/lib/pay-term.js';
import { tokenValues } from '../../web/src/lib/docs/tokens.js';
import { docSettings, defaults, fmtNum, loadDocData, reconcileOrder } from '../../web/src/lib/docs/model.js';

freshDb();
const api = makeApi();
const { G, C, E } = suite();

const owner = await api.user('chu@gomsu.vn');
api.as(owner);
const books = await api.call('bootstrap');
const TH = books.find((b) => b.short_name === 'TH').id;
const TM = (await api.q('funds', TH))[0].id;
await api.call('import_products', { book_id: TH, request_id: rid(), opening_date: D(40), rows: [
  { sku: 'NGOI', name: 'Ngói', unit: 'Viên', cost: 500, price1: 1000, qty: 10000000 }] });
const P = (await api.one('products', TH, [['sku', 'eq', 'NGOI']])).id;
const A = (await api.call('save_party', { book_id: TH, type: 'kh', name: 'Chủ đầu tư' })).id;
const order = async (id) => api.one('sales_orders', TH, [['id', 'eq', id]]);
const M = 1000000;
const pay = (o, purpose, amount, date, x = {}) => api.call('add_order_payment', { book_id: TH, request_id: rid(), order_id: o, purpose, amount, date, fund_id: TM, ...x });
const adjust = (o, kind, amount, date) => api.call('add_order_adjustment', { book_id: TH, order_id: o, kind, amount, date });
const ledger = async (id, cutoff) => {
  const od = await order(id);
  return progressStatement({ ratio: od.pay_ratio, invoices: await api.q('order_invoices', TH, [['order_id', 'eq', id]]),
    pays: await api.q('doc_payments', TH, [['doc_id', 'eq', id]]), adjustments: await api.q('order_adjustments', TH, [['order_id', 'eq', id]]), cutoff });
};

G('1. Phương thức thanh toán lưu trên đơn, mặc định thanh toán trên hóa đơn');
const big = await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: A, kind: 'dat_hang', status: 'xac_nhan', order_date: D(30),
  pay_term: 'don_lon', pay_ratio: 70, lines: [{ product_id: P, qty: 1500000, unit_price: 1000 }] });
let od = await order(big.id);
C('Đơn 1,5 tỷ thanh toán theo tiến độ, 70% mỗi chuyến', [od.pay_term, od.pay_ratio, od.order_total], ['don_lon', 70, 1500 * M]);
await E('Tỷ lệ phải từ 1 đến 100%', () => api.call('update_order_info', { book_id: TH, id: big.id, pay_ratio: 0 }), /1 đến 100/);
const line = (await api.q('sales_order_lines', TH, [['order_id', 'eq', big.id]]))[0];
await api.call('save_sales_order', { book_id: TH, request_id: rid(), id: big.id, customer_id: A, kind: 'dat_hang', status: 'xac_nhan', order_date: D(30),
  lines: [{ id: line.id, product_id: P, qty: 1500000, unit_price: 1000 }] });
od = await order(big.id);
C('Lưu lại đơn không gửi phương thức: giữ nguyên', [od.pay_term, od.pay_ratio], ['don_lon', 70]);
const plain = await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: A, kind: 'dat_hang', status: 'xac_nhan', order_date: D(30),
  lines: [{ product_id: P, qty: 100000, unit_price: 1000 }] });
C('Đơn mới mặc định thanh toán trên hóa đơn', (await order(plain.id)).pay_term, 'mac_dinh');

G('2. Đơn giao một lần: hóa đơn 100 triệu, cọc 30 triệu, chuyển thêm 20 triệu → còn 50 triệu');
await pay(plain.id, 'coc', 30 * M, D(25), { ref_no: 'FT-COC-01' });
const pl = (await api.q('sales_order_lines', TH, [['order_id', 'eq', plain.id]]))[0];
const g0 = await api.call('deliver', { book_id: TH, request_id: rid(), order_id: plain.id, date: D(20), lines: [{ order_line_id: pl.id, qty: 100000 }] });
await pay(plain.id, 'thanh_toan', 20 * M, D(18), { ref_no: 'FT-TT-01', note: 'Chuyển khoản đợt 2' });
const inv0 = await api.one('order_invoices', TH, [['id', 'eq', g0.id]]);
C('Hóa đơn: tổng 100, đã trả 50, còn phải thanh toán 50 (triệu)', [inv0.total, inv0.paid, inv0.debt].map((x) => x / M), [100, 50, 50]);
const pays0 = await api.q('doc_payments', TH, [['doc_id', 'eq', plain.id]]);
const m0 = invoiceMoney(pays0, { whole: true });
C('Trên hóa đơn: tiền cọc 30, một đợt thanh toán bổ sung 20 (triệu)', [m0.deposit / M, m0.payments.map((p) => [p.amount / M, p.ref_no])], [30, [[20, 'FT-TT-01']]]);
await E('Mỗi giao dịch chỉ ghi nhận một lần', () => pay(plain.id, 'thanh_toan', 1 * M, D(17), { ref_no: 'ft-tt-01' }), /chỉ ghi nhận một lần/);
await E('Đơn thanh toán trên hóa đơn không cấn trừ cọc', () => adjust(plain.id, 'can_tru_coc', M, D(1)), /tiến độ/);
// Sửa phiếu (đổi ghi chú) không mất phân loại đặt cọc
const cocPay = pays0.find((p) => p.purpose === 'coc');
await api.call('update_payment', { book_id: TH, id: cocPay.payment_id, date: cocPay.pay_date, fund_id: TM, party_id: A, amount: 30 * M, note: 'Cọc lần 1',
  allocations: [{ doc_type: 'don_ban', doc_id: plain.id, amount: 30 * M }] });
C('Sửa phiếu cọc vẫn là tiền đặt cọc', (await api.q('doc_payments', TH, [['payment_id', 'eq', cocPay.payment_id]]))[0].purpose, 'coc');
const ds = docSettings(books.find((b) => b.id === TH), {});
const invDoc = tokenValues('hoa_don', { kind: 'delivery', o: await order(plain.id), d: { ...g0, id: g0.id, vat: 0, shipping_fee: 0 },
  dlines: await api.q('delivery_lines', TH, [['delivery_id', 'eq', g0.id]]), lines: [], prods: {}, pays: pays0, cust: {} }, ds, { old_debt: '0' });
C('Mẫu hóa đơn: tiền cọc 30.000.000, đợt thanh toán 20.000.000, còn 50.000.000',
  [invDoc.v.Tien_Coc_Da_Nhan, invDoc.pays.map((p) => p.Tien_Dot_Thanh_Toan), invDoc.v.Con_Thanh_Toan], ['30,000,000', ['20,000,000'], '50,000,000']);

G('3. Đơn 1,5 tỷ, cọc 500 triệu, 5 chuyến 800 triệu, khách chuyển thêm 300 triệu');
await pay(big.id, 'coc', 500 * M, D(28), { ref_no: 'FT-COC-BIG' });
const values = [100, 150, 200, 170, 180];
for (let i = 0; i < 5; i++) {
  await api.call('deliver', { book_id: TH, request_id: rid(), order_id: big.id, date: D(25 - i * 3), lines: [{ order_line_id: line.id, qty: values[i] * 1000 }] });
}
await pay(big.id, 'thanh_toan', 300 * M, D(9), { ref_no: 'FT-BIG-300' });
let st = await ledger(big.id, D(0));
C('Đến hạn từng chuyến = 70% giá trị thực giao (triệu)', st.trips.map((t) => t.due / M), [70, 105, 140, 119, 126]);
C('Đã giao 800, đến hạn 560, đã chuyển thêm 300 (triệu)', [st.delivered, st.due, st.paid].map((x) => x / M), [800, 560, 300]);
C('Chưa cấn trừ cọc: còn phải thanh toán 260 triệu', st.remaining / M, 260);
C('Chuyến đến hạn làm tròn theo từng chuyến', tripDue(333, 70), 233);
await E('Cấn trừ không vượt số còn phải thu', () => adjust(big.id, 'can_tru_coc', 261 * M, D(0)), /còn phải thu/);
await E('Cấn trừ trước khi khách chuyển thêm không vượt số còn phải thu ngày đó', () => adjust(big.id, 'can_tru_coc', 300 * M, D(20)), /còn phải thu/);
await adjust(big.id, 'can_tru_coc', 100 * M, D(5));
st = await ledger(big.id, D(0));
C('Cấn trừ 100 triệu: còn phải thanh toán 160 triệu', [st.offset / M, st.remaining / M], [100, 160]);
C('Số dư cọc 400 triệu, chưa đến hạn 240 triệu (chỉ trong sổ nội bộ)', [st.depositLeft / M, st.notDue / M], [400, 240]);
C('Ngày chốt trước ngày cấn trừ: chưa có cấn trừ', (await ledger(big.id, D(6))).offset, 0);
od = await order(big.id);
C('Cấn trừ cọc không tạo khoản thu: tiền đã nhận của đơn vẫn 800 triệu', od.paid_net / M, 800);

G('4. Biên bản đối chiếu công nợ: hiện cấn trừ, ẩn số dư cọc và phần chưa đến hạn');
const docData = { kind: 'order', o: od, lines: [], prods: {}, cust: {}, allDl: [], pays: await api.q('doc_payments', TH, [['doc_id', 'eq', big.id]]),
  payBase: { term: 'don_lon', ratio: 70, total: od.order_total, order_code: od.code, invoices: await api.q('order_invoices', TH, [['order_id', 'eq', big.id]]),
    pays: await api.q('doc_payments', TH, [['doc_id', 'eq', big.id]]), adjustments: await api.q('order_adjustments', TH, [['order_id', 'eq', big.id]]) } };
const rec = tokenValues('doi_chieu_tt', docData, ds, { date_doi_chieu_tt: D(0) });
const html = rec.v.Bang_Doi_Chieu_Cong_No.h;
C('Có dòng tiền cọc cấn trừ 100.000.000', /Tiền cọc (khấu trừ đợt này|đã khấu trừ các đợt trước) \(3a?\)/.test(html) && html.includes('100,000,000'), true);
C('Còn phải thanh toán 160.000.000', /Còn thanh toán/.test(html) && html.includes('160,000,000'), true);
C('Theo mẫu: không có dòng mã đơn hàng, 5 chuyến (STT + ngày giao)',
  [html.includes('Mã đơn hàng'), (html.match(/>\d<\/p><\/td><td[^>]*><p style="text-align:center">\d\d\/\d\d\/\d{4}</g) || []).length], [false, 5]);
C('Không in tổng tiền cọc, tiền cọc còn lại và phần chưa đến hạn 240 triệu', [/tổng tiền cọc|tiền cọc còn lại/i.test(html), html.includes('240,000,000'), /chưa sử dụng|chưa đến hạn/i.test(html)], [false, false, false]);
C('Dòng bằng chữ theo số còn phải thanh toán', rec.v.Con_No_Doi_Chieu_Bang_Chu, 'Một trăm sáu mươi triệu đồng chẵn');
C('Cuối bảng có dòng bằng chữ của số còn thanh toán', /Bằng chữ: Một trăm sáu mươi triệu đồng/.test(html), true);
// Giấy đề nghị thanh toán lập từ bảng đối chiếu: cùng số còn thanh toán, căn cứ theo bảng đối chiếu ngày chốt
const req = tokenValues('de_nghi_tt', docData, ds, { date_doi_chieu_tt: D(0), date_de_nghi_tt: D(0) }).v;
C('Đề nghị thanh toán theo bảng đối chiếu: còn lại 160.000.000, bằng chữ khớp', [req.Con_Lai_Can_TT, req.So_Tien_De_Nghi_Bang_Chu], ['160,000,000', 'Một trăm sáu mươi triệu đồng chẵn']);
C('Đề nghị thanh toán: (1) − (2) = còn lại, căn cứ bảng đối chiếu công nợ', [Number(req.Gia_Tri_Da_Giao.replace(/,/g, '')) - Number(req.Da_Tam_Ung.replace(/,/g, '')), /Bảng đối chiếu công nợ ngày/.test(req.Can_Cu_De_Nghi.h)], [160000000, true]);
// Giấy đề nghị tạm ứng theo đơn đặt hàng (chưa có hợp đồng): căn cứ đơn đặt hàng, mặc định 30% giá trị đơn; nhập tay số tiền thì theo số đó
const adv = tokenValues('de_nghi_tam_ung', docData, ds, { date_de_nghi_tam_ung: D(0) }).v;
C('Đề nghị tạm ứng theo đơn: căn cứ đơn đặt hàng, 30% giá trị đơn', [new RegExp(`Đơn đặt hàng số <strong>${od.code}`).test(adv.Can_Cu_De_Nghi.h), adv.Theo_De_Nghi, adv.So_Tien_Tam_Ung, adv.Noi_Dung_Tam_Ung],
  [true, 'đơn đặt hàng', fmtNum(Math.round(od.order_total * 0.3)), ' (30% giá trị đơn hàng)']);
const adv2 = tokenValues('de_nghi_tam_ung', docData, ds, { adv_pct: '50', adv_amount: '123000000' }).v;
C('Đề nghị tạm ứng theo đơn: số tiền nhập tay, bằng chữ khớp', [adv2.So_Tien_Tam_Ung, adv2.Noi_Dung_Tam_Ung, adv2.So_Tien_De_Nghi_Bang_Chu], ['123,000,000', '', 'Một trăm hai mươi ba triệu đồng chẵn']);
const before = tokenValues('doi_chieu_tt', docData, ds, { date_doi_chieu_tt: D(6) }).v.Bang_Doi_Chieu_Cong_No.h;
C('Ngày chốt trước khi cấn trừ: cấn trừ 0, còn 260 triệu', [/khấu trừ đợt này \(3\)/.test(before) && !/các đợt trước/.test(before), before.includes('260,000,000')], [true, true]);

G('5. Quyết toán và khách thanh toán dư');
await E('Quyết toán không vượt phần chưa đến hạn', () => adjust(big.id, 'quyet_toan', 241 * M, D(0)), /chưa đến hạn/);
const q1 = await adjust(big.id, 'quyet_toan', 240 * M, D(1));
st = await ledger(big.id, D(0));
C('Quyết toán 240 triệu vào số đến hạn: đến hạn 800, còn 400 (triệu)', [st.due / M, st.notDue, st.remaining / M], [800, 0, 400]);
await E('Mỗi khoản chỉ tính một lần', () => adjust(big.id, 'quyet_toan', 1 * M, D(0)), /chưa đến hạn/);
await pay(big.id, 'thanh_toan', 450 * M, D(0), { ref_no: 'FT-BIG-450' });
st = await ledger(big.id, D(0));
C('Khách trả vượt: thanh toán dư 50 triệu', st.remaining / M, -50);
const over = tokenValues('doi_chieu_tt', { ...docData, payBase: { ...docData.payBase, pays: await api.q('doc_payments', TH, [['doc_id', 'eq', big.id]]),
  adjustments: await api.q('order_adjustments', TH, [['order_id', 'eq', big.id]]) } }, ds, { date_doi_chieu_tt: D(0) }).v.Bang_Doi_Chieu_Cong_No.h;
C('Biên bản ghi "Khách đã thanh toán dư" 50 triệu', /Khách đã thanh toán dư/.test(over) && over.includes('50,000,000'), true);
await api.call('delete_order_adjustment', { book_id: TH, id: q1.id });
C('Xóa đợt quyết toán: chưa đến hạn trở lại 240 triệu', (await ledger(big.id, D(0))).notDue / M, 240);

G('6. Nợ cũ trên hóa đơn một chuyến của đơn giao nhiều chuyến (cọc của đơn + phiếu thu không gắn đơn)');
const B = (await api.call('save_party', { book_id: TH, type: 'kh', name: 'Khách nhiều chuyến' })).id;
const mo = await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: B, kind: 'dat_hang', status: 'xac_nhan', order_date: D(30),
  lines: [{ product_id: P, qty: 1100000, unit_price: 1000 }] });
const ml = (await api.q('sales_order_lines', TH, [['order_id', 'eq', mo.id]]))[0];
await pay(mo.id, 'coc', 500 * M, D(29));
await api.call('deliver', { book_id: TH, request_id: rid(), order_id: mo.id, date: D(20), lines: [{ order_line_id: ml.id, qty: 900000 }] });
await api.call('create_payment', { book_id: TH, request_id: rid(), kind: 'thu_khach', date: D(15), fund_id: TM, party_id: B, amount: 300 * M });
const g2 = await api.call('deliver', { book_id: TH, request_id: rid(), order_id: mo.id, date: D(10), lines: [{ order_line_id: ml.id, qty: 200000 }] });
const cb = await api.one('customers', TH, [['id', 'eq', B]]);
const dv = await api.one('deliveries', TH, [['id', 'eq', g2.id]]);
const dd = { kind: 'delivery', o: await order(mo.id), d: dv, dlines: await api.q('delivery_lines', TH, [['delivery_id', 'eq', g2.id]]), lines: [], prods: {}, cust: cb, pays: await api.q('doc_payments', TH, [['doc_id', 'eq', mo.id]]) };
const info2 = defaults('hoa_don', dd, ds);
C('Khách còn nợ 300 triệu (giao 1.100, đã trả 800)', cb.balance / M, 300);
C('Nợ cũ của hóa đơn chuyến 2 = công nợ khách − nợ của chính hóa đơn này (100 triệu, không phải −300)', Number(info2.old_debt) / M, 100);
const v2 = tokenValues('hoa_don', dd, ds, info2).v;
C('Còn phải thanh toán trên hóa đơn = công nợ hiện tại của khách', v2.Con_Thanh_Toan, '300,000,000');

G('7. Theo tiến độ: tiền khách trả và tiền cọc cấn trừ cùng đợt, phiếu thu đã có, tiền vận chuyển riêng');
const K = (await api.call('save_party', { book_id: TH, type: 'kh', name: 'Khách hai đơn' })).id;
const pk = await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: K, kind: 'dat_hang', status: 'xac_nhan', order_date: D(30),
  pay_term: 'don_lon', pay_ratio: 70, lines: [{ product_id: P, qty: 2000000, unit_price: 1000 }] });
const other = await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: K, kind: 'dat_hang', status: 'xac_nhan', order_date: D(30),
  lines: [{ product_id: P, qty: 100000, unit_price: 1000 }] });
const kl = (await api.q('sales_order_lines', TH, [['order_id', 'eq', pk.id]]))[0];
await pay(pk.id, 'coc', 500 * M, D(28));
await api.call('deliver', { book_id: TH, request_id: rid(), order_id: pk.id, date: D(25), lines: [{ order_line_id: kl.id, qty: 600000 }], shipping_fee: 2 * M });
await api.call('deliver', { book_id: TH, request_id: rid(), order_id: pk.id, date: D(22), lines: [{ order_line_id: kl.id, qty: 400000 }] });
st = await ledger(pk.id, D(0));
C('Đến hạn = 70% giá trị hàng + tiền vận chuyển: chuyến 1 = 420 + 2 (triệu)', st.trips.map((t) => [t.goods / M, t.ship / M, t.due / M]), [[600, 2, 422], [400, 0, 280]]);
C('Tổng giá trị hàng đã giao 1.000, vận chuyển 2, đến hạn 702 (triệu)', [st.goods, st.ship, st.due].map((x) => x / M), [1000, 2, 702]);
// Phiếu thu chỉ gắn với khách (không gắn đơn): biên bản chưa tính; phân bổ một phần vào đơn đang đối chiếu
const loose = await api.call('create_payment', { book_id: TH, request_id: rid(), kind: 'thu_khach', date: D(20), fund_id: TM, party_id: K, amount: 350 * M });
C('Phiếu thu chưa phân bổ chưa vào sổ công nợ của đơn', (await ledger(pk.id, D(0))).paid, 0);
await E('Không phân bổ quá phần chưa phân bổ của phiếu', () => api.call('allocate_receipt', { book_id: TH, request_id: rid(), order_id: pk.id, payment_id: loose.id, amount: 351 * M }), /chưa phân bổ/);
await E('Phiếu của khách khác không phân bổ được', () => api.call('allocate_receipt', { book_id: TH, request_id: rid(), order_id: big.id, payment_id: loose.id, amount: M }), /không phải của khách/);
await api.call('allocate_receipt', { book_id: TH, request_id: rid(), order_id: pk.id, payment_id: loose.id, amount: 300 * M });
await api.call('allocate_receipt', { book_id: TH, request_id: rid(), order_id: other.id, payment_id: loose.id, amount: 50 * M });
st = await ledger(pk.id, D(0));
C('Khách nhiều đơn: chỉ phần phân bổ cho đơn này (300 triệu) được tính, phiếu không tách thành phiếu mới',
  [st.paid / M, st.payments.map((p) => p.code), (await api.one('payments', TH, [['id', 'eq', loose.id]])).unallocated], [300, [loose.code], 0]);
C('Tiền cọc 500 triệu chưa cấn trừ: không trừ vào số còn phải thanh toán (702 − 300 = 402)', st.remaining / M, 402);
C('Phân bổ ghi vào lịch sử sửa phiếu', /Phân bổ vào đơn/.test(JSON.stringify((await api.one('payments', TH, [['id', 'eq', loose.id]])).edit_log)), true);
await E('Cấn cọc cùng đợt không vượt số còn phải thu sau khoản khách trả', () => pay(pk.id, 'thanh_toan', 300 * M, D(10), { offset: 103 * M }), /còn phải thu/);
C('Lỗi cấn trừ không để lại khoản thu', (await ledger(pk.id, D(0))).paid / M, 300);
await E('Đơn thanh toán trên hóa đơn không cấn cọc cùng đợt', () => pay(other.id, 'thanh_toan', M, D(10), { offset: M }), /tiến độ/);
await E('Để trống cả hai ô thì không ghi', () => pay(pk.id, 'thanh_toan', 0, D(10)), /Nhập số tiền/);
const both = await pay(pk.id, 'thanh_toan', 300 * M, D(10), { offset: 100 * M });
st = await ledger(pk.id, D(0));
C('Khách trả 300 + cấn cọc 100: công nợ giảm 400, chỉ 300 là khoản thu mới', [st.paid / M, st.offset / M, st.remaining / M, both.amount / M, both.offset / M], [600, 100, 2, 300, 100]);
C('Khoản cấn trừ cùng ngày với khoản thu', st.offsets.map((x) => x.date), [D(10)]);
await E('Cấn cọc không vượt số dư cọc', () => adjust(pk.id, 'can_tru_coc', 401 * M, D(0)), /Số dư tiền cọc|còn phải thu/);
C('Tiền đã nhận của đơn = cọc 500 + 300 + 300 (cấn trừ không tạo khoản thu)', (await order(pk.id)).paid_net / M, 1100);
const pkData = async (offsetLess) => { const odk = await order(pk.id); const pays = await api.q('doc_payments', TH, [['doc_id', 'eq', pk.id]]);
  return { kind: 'order', o: odk, lines: [], prods: {}, cust: {}, allDl: await api.q('delivery_lines', TH, [['order_id', 'eq', pk.id]]), pays,
    payBase: { term: 'don_lon', ratio: 70, total: odk.order_total, order_code: odk.code, invoices: await api.q('order_invoices', TH, [['order_id', 'eq', pk.id]]), pays,
      adjustments: offsetLess ? [] : await api.q('order_adjustments', TH, [['order_id', 'eq', pk.id]]) } }; };
const recK = tokenValues('doi_chieu_tt', await pkData(false), ds, { date_doi_chieu_tt: D(0) }).v.Bang_Doi_Chieu_Cong_No.h;
const plainText = recK.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
C('Biên bản: bảng hàng theo hóa đơn có tên hàng và giá trị hàng từng chuyến', [plainText.includes('Ngói'), plainText.includes('600,000,000'), plainText.includes('400,000,000')], [true, true, true]);
C('Biên bản: dòng vận chuyển trong chuyến, tổng cộng chuyến gồm vận chuyển, tổng giá trị đã giao và số tiền đến hạn (1)',
  [/Vận chuyển 1 chuyến 2,000,000 2,000,000/.test(plainText), plainText.includes('602,000,000'), /Tổng giá trị hàng đã giao 1,002,000,000/.test(plainText),
    /TT 70% giá trị hàng \+ tiền vận chuyển \(1\) 702,000,000/.test(plainText)], [true, true, true, true]);
C('Biên bản: từng khoản khách trả theo ngày nhận, số tiền; tổng (2) = 600 triệu',
  [plainText.includes(`Đã TT ngày ${D(20).split('-').reverse().join('/')} 300,000,000`), /Tổng đã thanh toán \(2\) 600,000,000/.test(plainText)], [true, true]);
C('Biên bản: chỉ in cấn trừ 100 triệu (không in tổng cọc, cọc còn lại), còn phải thanh toán 2 triệu',
  [/TỔNG TIỀN CỌC|Tổng tiền cọc/.test(plainText), /Tiền cọc (khấu trừ đợt này \(3\)|đã khấu trừ các đợt trước \(3a\)) 100,000,000/.test(plainText),
    /cọc còn lại/i.test(plainText), /Còn thanh toán = \(1\) − \(2\) − \(3a?\)( − \(3b\))? 2,000,000/.test(plainText)], [false, true, false, true]);
const recNo = tokenValues('doi_chieu_tt', await pkData(true), ds, { date_doi_chieu_tt: D(0) }).v.Bang_Doi_Chieu_Cong_No.h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
C('Chưa cấn trừ: cấn trừ đợt này 0, còn = đến hạn − khách trả (702 − 600 = 102)', [/Tiền cọc khấu trừ đợt này \(3\) 0 /.test(recNo), /Còn thanh toán = \(1\) − \(2\) − \(3\) 102,000,000/.test(recNo)], [true, true]);
// Phiếu thu đã có lấy qua "Thêm đợt thanh toán" (số tiền và ngày theo phiếu), kèm cấn cọc cùng đợt
const loose2 = await api.call('create_payment', { book_id: TH, request_id: rid(), kind: 'thu_khach', date: D(5), fund_id: TM, party_id: K, amount: 1 * M });
const viaForm = await pay(pk.id, 'thanh_toan', undefined, undefined, { payment_id: loose2.id, offset: 1 * M });
st = await ledger(pk.id, D(0));
C('Chọn phiếu đã có: lấy đủ số tiền, ngày nhận theo phiếu, cấn cọc cùng ngày; không tạo phiếu mới',
  [viaForm.code, viaForm.date, st.paid / M, st.offset / M, st.remaining], [loose2.code, D(5), 601, 101, 0]);

G('Đối chiếu gộp nhiều hóa đơn: nhận đúng đơn để cảnh báo và phân bổ phiếu thu chưa gắn đơn');
const keys = (await api.q('order_invoices', TH, [['order_id', 'eq', pk.id]])).map((x) => `d:${x.id}`);
const loadInv = (ks) => loadDocData((t, f, ...r) => api.q(t, TH, f, ...r), (fn, a) => api.call(fn, { book_id: TH, ...a }), { kind: 'invoices', id: K, keys: ks });
const all = reconcileOrder(await loadInv(keys));
C('Đủ hóa đơn của một đơn: ra đúng đơn đặt hàng và khách', [all.id, all.code, all.customer_id], [pk.id, (await order(pk.id)).code, K]);
const part = reconcileOrder(await loadInv(keys.slice(0, 1)));
C('Chỉ một phần hóa đơn: vẫn biết khách để cảnh báo, không chọn đơn để phân bổ', [part.id, part.customer_id], [null, K]);

finish('Phương thức thanh toán của đơn hàng');
