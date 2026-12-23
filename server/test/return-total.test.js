// Kiểm thử trả hàng theo tổng số khách đã lấy ở nhiều hóa đơn — chạy: node test/return-total.test.js
import { freshDb, makeApi, suite, finish, rid, daysAgo as D } from './harness.js';
import { groupTaken, allocReturn } from '../../web/src/lib/return-alloc.js';

freshDb();
const api = makeApi();
const { G, C, E } = suite();
api.as(await api.user('chu@gomsu.vn'));
const TH = (await api.call('bootstrap')).find((b) => b.short_name === 'TH').id;
const TM = (await api.q('funds', TH))[0].id;
await api.call('import_products', { book_id: TH, request_id: rid(), opening_date: D(30), rows: [
  { sku: 'NGOI', name: 'Ngói âm', unit: 'Viên', cost: 500, price1: 1000, qty: 1000 },
  { sku: 'GACH', name: 'Gạch', unit: 'Viên', cost: 200, price1: 400, qty: 100 }] });
const pid = async (sku) => (await api.one('products', TH, [['sku', 'eq', sku]])).id;
const P = await pid('NGOI'); const Q = await pid('GACH');
const A = (await api.call('save_party', { book_id: TH, type: 'kh', name: 'Anh Linh' })).id;
const B = (await api.call('save_party', { book_id: TH, type: 'kh', name: 'Chị Lan' })).id;
const sale = async (day, lines, extra = {}) => (await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: A, kind: 'ban_san', order_date: D(day), deliver_now: true, lines, ...extra })).id;
const order = async (id) => api.one('sales_orders', TH, [['id', 'eq', id]]);
const cust = async () => api.one('customers', TH, [['id', 'eq', A]]);
const stock = async (id) => (await api.one('products', TH, [['id', 'eq', id]])).on_hand;
const taken = async (opt) => groupTaken(await api.q('delivery_lines', TH, [['customer_id', 'eq', A]]), { date: D(0), ...opt });
const toLines = (parts) => parts.map((x) => ({ delivery_line_id: x.line.id, qty: x.qty }));
const give = async (lines, top = {}) => api.call('sales_return_total', { book_id: TH, request_id: rid(), customer_id: A, date: D(0), reason: 'Thừa', lines, ...top });

G('1. Gộp các đợt và chia số trả');
const o1 = await sale(9, [{ product_id: P, qty: 100, unit_price: 1000 }, { product_id: Q, qty: 10, unit_price: 400 }]);
const o2 = await sale(5, [{ product_id: P, qty: 50, unit_price: 1100 }]);
const o3 = await sale(2, [{ product_id: P, qty: 30, unit_price: 1200 }], { deposit: { amount: 36000, fund_id: TM } });
const other = await sale(2, [{ product_id: P, qty: 5, unit_price: 1000 }], { customer_id: B });
const g = (await taken()).find((x) => x.sku === 'NGOI');
C('Tổng đã lấy, còn trả được, số đợt (không lẫn khách khác)', [g.taken, g.can, g.times], [180, 180, 3]);
const a = allocReturn(g.lots, 120);
C('Trừ đợt gần nhất trước', a.parts.map((x) => [x.line.order_id === o3 ? 3 : x.line.order_id === o2 ? 2 : 1, x.qty]), [[3, 30], [2, 50], [1, 40]]);
C('Nhập quá thì báo phần vượt', allocReturn(g.lots, 200).left, 20);
C('Hóa đơn đang mở được trừ trước', allocReturn((await taken({ firstOrder: o1 })).find((x) => x.sku === 'NGOI').lots, 10).parts[0].line.order_id, o1);
C('Quá hạn trả thì không tính vào số có thể trả', (await taken({ limitDays: 6 })).find((x) => x.sku === 'NGOI').can, 80);
C('Đợt sau ngày trả thì không tính', (await taken({ date: D(4) })).find((x) => x.sku === 'NGOI').can, 150);

G('2. Lập phiếu trả nhiều hơn số từng đợt');
const before = { stock: await stock(P), bal: (await cust()).balance };
const req = rid();
const r = await give(toLines(a.parts), { request_id: req, refund: { amount: 36000, fund_id: TM } });
C('Mỗi đơn một phiếu', r.codes.length, 3);
C('Giá trị trả theo đơn giá từng hóa đơn', r.revenue, 30 * 1200 + 50 * 1100 + 40 * 1000);
C('Gửi lại cùng yêu cầu không ghi hai lần', (await give(toLines(a.parts), { request_id: req })).codes, r.codes);
C('Kho nhận lại 120', await stock(P), before.stock + 120);
C('Dư nợ khách giảm đúng (cộng tiền đã hoàn)', (await cust()).balance, before.bal - 131000 + 36000);
C('Công nợ từng đơn', [(await order(o1)).receivable, (await order(o2)).receivable, (await order(o3)).receivable], [64000, 0, 0]);
const slips = (await api.q('sales_returns', TH, [['customer_id', 'eq', A]]));
C('Các phiếu chung một lần trả', [slips.length, new Set(slips.map((x) => x.group_id)).size, !!slips[0].group_id], [3, 1, true]);
C('Đã trả 120, còn trả được 60', await taken().then((l) => l.find((x) => x.sku === 'NGOI')).then((x) => [x.returned, x.can]), [120, 60]);

G('3. Chặn sai');
const own = (await api.q('delivery_lines', TH, [['order_id', 'eq', other]]))[0];
const mine = (await api.q('delivery_lines', TH, [['order_id', 'eq', o1], ['product_id', 'eq', P]]))[0];
await E('Không trả lẫn hàng của khách khác', () => give([{ delivery_line_id: mine.id, qty: 1 }, { delivery_line_id: own.id, qty: 1 }]), 'một khách hàng');
await E('Vượt số còn lại bị chặn', () => give([{ delivery_line_id: mine.id, qty: 61 }]), 'vượt số đã giao');
await E('Hoàn tiền vượt phần trả thừa bị chặn', () => give([{ delivery_line_id: mine.id, qty: 1 }], { refund: { amount: 1000, fund_id: TM } }), 'trả thừa');
await E('Chưa nhập số', () => give([]), 'Chưa nhập');
C('Lỗi thì không ghi gì', (await api.q('sales_returns', TH, [['customer_id', 'eq', A]])).length, 3);

G('4. Xóa một phiếu là xóa cả lần trả');
const del = await api.call('delete_sales_return', { book_id: TH, request_id: rid(), id: slips[1].id });
C('Hủy kèm phiếu hoàn tiền', [del.ok, del.refunds], [true, 1]);
C('Không còn phiếu trả', (await api.q('sales_returns', TH, [['customer_id', 'eq', A]])).length, 0);
C('Kho và dư nợ về như trước', [await stock(P), (await cust()).balance], [before.stock, before.bal]);
const single = await give([{ delivery_line_id: mine.id, qty: 2 }], { fee_pct: 10 });
C('Chỉ một đơn thì là phiếu trả bình thường, có phí', [single.codes.length, single.revenue, (await api.one('sales_returns', TH, [['id', 'eq', single.id]])).group_id], [1, 1800, null]);

finish('Trả hàng theo tổng số đã lấy');
