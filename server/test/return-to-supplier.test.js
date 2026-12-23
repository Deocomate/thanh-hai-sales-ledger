// Kiểm thử khách trả hàng thì tự trả nhà cung cấp theo giá nhập — chạy: node test/return-to-supplier.test.js
import { freshDb, makeApi, suite, finish, rid, daysAgo as D } from './harness.js';

freshDb();
const api = makeApi();
const { G, C, E } = suite();
api.as(await api.user('chu@gomsu.vn'));
const TH = (await api.call('bootstrap')).find((b) => b.short_name === 'TH').id;
const TM = (await api.q('funds', TH))[0].id;
await api.call('import_products', { book_id: TH, request_id: rid(), opening_date: D(30), rows: [
  { sku: 'NGOI', name: 'Ngói', unit: 'Viên', cost: 0, price1: 1000, qty: 0 }, { sku: 'TON', name: 'Hàng tồn đầu kỳ', unit: 'Viên', cost: 100, price1: 400, qty: 50 }] });
const pid = async (sku) => (await api.one('products', TH, [['sku', 'eq', sku]])).id;
const P = await pid('NGOI'); const T = await pid('TON');
const party = async (type, name) => (await api.call('save_party', { book_id: TH, type, name })).id;
const A = await party('kh', 'Anh Linh'); const X = await party('ncc', 'Xưởng X'); const Y = await party('ncc', 'Xưởng Y');
const buy = async (sup, day, qty, price, extra = {}) => (await api.call('save_purchase_order', { book_id: TH, request_id: rid(), mode: 'nhap', supplier_id: sup, order_date: D(day), receive_now: true, lines: [{ product_id: P, qty, unit_price: price }], ...extra })).id;
const sale = async (day, lines) => (await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: A, kind: 'ban_san', order_date: D(day), deliver_now: true, lines })).id;
const prod = async (id) => api.one('products', TH, [['id', 'eq', id]]);
const debt = async (id) => (await api.one('suppliers', TH, [['id', 'eq', id]])).balance;
const dls = async (o) => api.q('delivery_lines', TH, [['order_id', 'eq', o]]);
const rets = async (f = []) => api.q('supplier_returns', TH, [['cancelled_at', 'is_null'], ...f], 'code');

await buy(X, 20, 100, 500);
const o1 = await sale(15, [{ product_id: P, qty: 60, unit_price: 1000 }]);
await buy(Y, 10, 100, 600);
const o2 = await sale(8, [{ product_id: P, qty: 80, unit_price: 1000 }, { product_id: T, qty: 10, unit_price: 400 }]);
const d1 = (await dls(o1))[0]; const d2 = (await dls(o2)).find((x) => x.product_id === P); const dT = (await dls(o2)).find((x) => x.product_id === T);

G('1. Trả một hóa đơn: đúng nhà cung cấp, đúng giá nhập, không trừ phí');
const s0 = await prod(P); const x0 = await debt(X); const y0 = await debt(Y);
const plan = await api.call('supplier_return_plan', { book_id: TH, date: D(0), lines: [{ delivery_line_id: d1.id, qty: 40 }] });
C('Xem trước: phiếu nhập gần nhất trước ngày bán', plan.lines.map((l) => [l.supplier_name, l.qty, l.unit_cost]), [['Xưởng X', 40, 500]]);
C('Xem trước không ghi gì', (await rets()).length, 0);
const r1 = await api.call('sales_return', { book_id: TH, request_id: rid(), order_id: o1, date: D(0), reason: 'Thừa', fee_pct: 10, to_supplier: true, lines: [{ delivery_line_id: d1.id, qty: 40 }] });
C('Khách bị trừ phí 10%', r1.revenue, 36000);
const [t1] = await rets();
C('Phiếu trả NCC: Xưởng X, 40 × 500, không trừ %', [r1.supplier_codes, t1.supplier_name, t1.qty, t1.value], [[t1.code], 'Xưởng X', 40, 20000]);
C('Nợ NCC giảm đúng giá nhập', [await debt(X), await debt(Y)], [x0 - 20000, y0]);
C('Hàng không nằm lại kho', (await prod(P)).on_hand, s0.on_hand);
C('Phiếu khách trả ghi phiếu trả NCC kèm theo', JSON.stringify((await api.one('sales_returns', TH, [['id', 'eq', r1.id]])).supplier_returns).includes(t1.code), true);

G('2. Trả gộp nhiều hóa đơn, hàng lỗi, hàng không có phiếu nhập');
const adj0 = (await api.q('adjustments', TH, [['reason', 'eq', 'hang_tra_loi']])).length;
const r2 = await api.call('sales_return_total', { book_id: TH, request_id: rid(), customer_id: A, date: D(0), to_supplier: true,
  lines: [{ delivery_line_id: d2.id, qty: 80, restock: false }, { delivery_line_id: dT.id, qty: 4 }, { delivery_line_id: d1.id, qty: 20 }] });
const t2 = await rets([['id', 'neq', t1.id]]);
C('Mỗi phiếu nhập một phiếu trả', t2.map((x) => [x.supplier_name, x.qty, x.value]).sort(), [['Xưởng X', 20, 10000], ['Xưởng Y', 80, 48000]]);
C('Hàng lỗi đã trả NCC thì không ghi hao hụt', (await api.q('adjustments', TH, [['reason', 'eq', 'hang_tra_loi']])).length, adj0);
C('Hàng không có phiếu nhập thì nhập lại kho', (await prod(T)).on_hand, 44);
C('Nợ hai NCC', [await debt(X), await debt(Y)], [x0 - 30000, y0 - 48000]);

G('3. Xóa phiếu khách trả thì hủy phiếu trả NCC');
const del = await api.call('delete_sales_return', { book_id: TH, request_id: rid(), id: r2.id });
C('Hủy hai phiếu', del.supplier_codes.length, 2);
C('Nợ NCC, tồn kho trở lại', [await debt(X), await debt(Y), (await prod(P)).on_hand, (await prod(T)).on_hand], [x0 - 20000, y0, s0.on_hand, 40]);
await api.call('delete_sales_return', { book_id: TH, request_id: rid(), id: r1.id });
C('Như chưa từng trả', [await debt(X), (await prod(P)).on_hand, Math.round((await prod(P)).stock_value), (await rets()).length], [x0, s0.on_hand, Math.round(s0.stock_value), 0]);

G('4. Phiếu khách trả lập từ trước: lập phiếu trả NCC sau');
const r4 = await api.call('sales_return', { book_id: TH, request_id: rid(), order_id: o1, date: D(0), lines: [{ delivery_line_id: d1.id, qty: 60 }] });
C('Không chọn thì không lập', [(await rets()).length, r4.supplier_codes], [0, []]);
const later = await api.call('sales_return_to_supplier', { book_id: TH, request_id: rid(), id: r4.id });
C('Lập sau được', [later.codes.length, (await rets())[0].value], [1, 30000]);
await E('Không lập hai lần', () => api.call('sales_return_to_supplier', { book_id: TH, request_id: rid(), id: r4.id }), 'đã có phiếu trả');

G('5. Phiếu nhập gắn với đơn được ưu tiên');
const o5 = await sale(3, [{ product_id: P, qty: 10, unit_price: 1000 }]);
await buy(X, 3, 10, 777, { src_order_id: o5 });
await buy(Y, 2, 10, 999);
const p5 = await api.call('supplier_return_plan', { book_id: TH, date: D(0), lines: [{ delivery_line_id: (await dls(o5))[0].id, qty: 12 }] });
C('Phiếu nhập cho chính đơn đó trước, rồi kho chung', p5.lines.map((l) => [l.qty, l.unit_cost]), [[10, 777], [2, 600]]);

G('6. Lập sau khi sổ đang âm kho');
await api.call('update_book_settings', { book_id: TH, settings: { allow_oversell: true } });
const o6 = await sale(1, [{ product_id: P, qty: 10, unit_price: 1000 }]);
const r6 = await api.call('sales_return', { book_id: TH, request_id: rid(), order_id: o6, date: D(0), lines: [{ delivery_line_id: (await dls(o6))[0].id, qty: 10 }] });
await sale(0, [{ product_id: P, qty: (await prod(P)).on_hand + 30, unit_price: 1000 }]);
await api.call('update_book_settings', { book_id: TH, settings: { allow_oversell: false } });
await E('Sổ không cho âm kho thì chặn', () => api.call('sales_return_to_supplier', { book_id: TH, request_id: rid(), id: r6.id }), 'không đủ để trả');
await api.call('update_book_settings', { book_id: TH, settings: { allow_oversell: true } });
await api.call('sales_return_to_supplier', { book_id: TH, request_id: rid(), id: r6.id });
C('Sổ cho âm kho thì lập được', (await prod(P)).on_hand, -40);

finish('Khách trả hàng → trả nhà cung cấp');
