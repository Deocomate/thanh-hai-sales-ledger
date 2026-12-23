// Khách trả hàng thì trả luôn hàng đó cho nhà cung cấp đã nhập: tìm phiếu nhập của từng mặt hàng, lập phiếu trả hàng nhập (TN)
// đúng giá nhập của phiếu đó. Phí trả hàng (%) khấu trừ của khách không áp vào phiếu trả nhà cung cấp.
import { fail, one, all, today, asDate, num } from '../lib/context.js';
import { requirePerm, can, once, bookSettings } from './access.js';
import { doSupplierReturn, doCancelSupplierReturn } from './purchases.js';

const EPS = 1e-6;
const fix = (n) => Math.round(n * 1e6) / 1e6;

// Gom phần hàng trả NCC của một lần khách trả
export const newPlan = (b, date) => ({ b, date, lots: new Map(), lines: [], missing: [] });

// Các dòng đã nhập của mặt hàng còn trả được, kèm đơn / hóa đơn bán mà phiếu nhập đó phục vụ
function lotsOf(plan, pid) {
  if (!plan.lots.has(pid)) {
    plan.lots.set(pid, all(`select gl.id, gl.product_id, gl.qty - gl.returned_qty as left, gl.unit_cost, g.po_id, g.receipt_date, g.created_at, po.supplier_id,
        coalesce(g.delivery_id, po.src_delivery_id) as delivery_id, coalesce(d.order_id, sl.order_id, po.sales_order_id, po.src_order_id) as order_id
      from goods_receipt_lines gl join goods_receipts g on g.id = gl.receipt_id and g.cancelled_at is null
      join purchase_orders po on po.id = g.po_id and po.status <> 'huy' and po.supplier_id is not null
      left join purchase_order_lines pl on pl.id = gl.po_line_id left join sales_order_lines sl on sl.id = pl.sales_order_line_id
      left join deliveries d on d.id = coalesce(g.delivery_id, po.src_delivery_id)
      where gl.book_id = ? and gl.product_id = ? and gl.qty > gl.returned_qty and g.receipt_date <= ?`, plan.b, pid, plan.date));
  }
  return plan.lots.get(pid);
}

// Chia một mặt hàng khách trả về các phiếu nhập. Thứ tự: phiếu nhập cho chính hóa đơn đó → cho chính đơn đó → nhập kho chung trước ngày bán
// → nhập kho chung sau ngày bán → nhập cho đơn khác; cùng loại thì phiếu gần nhất trước. Trả về phần không tìm được phiếu nhập.
export function planItem(plan, x) {
  const rank = (l) => (l.delivery_id && l.delivery_id === x.delivery_id ? 0 : l.order_id && l.order_id === x.order_id ? 1
    : l.order_id ? 4 : l.receipt_date <= x.delivery_date ? 2 : 3);
  const lots = [...lotsOf(plan, x.product_id)].sort((a, b) => rank(a) - rank(b) || b.receipt_date.localeCompare(a.receipt_date) || b.created_at.localeCompare(a.created_at));
  let left = fix(x.qty);
  for (const l of lots) {
    if (left <= EPS) break;
    if (l.left <= EPS) continue;
    const q = left >= l.left - EPS ? l.left : left;
    l.left = fix(l.left - q); left = fix(left - q);
    const same = plan.lines.find((y) => y.receipt_line_id === l.id);
    if (same) same.qty = fix(same.qty + q);
    else plan.lines.push({ receipt_line_id: l.id, product_id: x.product_id, qty: q, unit_cost: l.unit_cost, po_id: l.po_id, supplier_id: l.supplier_id });
  }
  if (left <= EPS) return 0;
  const miss = plan.missing.find((y) => y.product_id === x.product_id);
  if (miss) miss.qty = fix(miss.qty + left); else plan.missing.push({ product_id: x.product_id, qty: left });
  return left;
}

// Mỗi phiếu nhập một phiếu trả (công nợ từng phiếu nhập đúng)
export function commitPlan(plan, { salesReturnId, reason, note, skipStock = false }) {
  const byPo = new Map();
  for (const l of plan.lines) { if (!byPo.has(l.po_id)) byPo.set(l.po_id, []); byPo.get(l.po_id).push(l); }
  return [...byPo].map(([poId, lines]) => {
    const po = one(`select * from purchase_orders where id = ?`, poId);
    return doSupplierReturn(plan.b, po, po.supplier_id, { date: plan.date, reason, note,
      lines: lines.map((l) => ({ receipt_line_id: l.receipt_line_id, qty: l.qty, unit_price: l.unit_cost })) }, { salesReturnId, skipStock }).code;
  });
}

const activeOf = (key) => all(`select * from supplier_returns where sales_return_id = ? and cancelled_at is null order by code`, key);
export const cancelLinked = (key, reason) => activeOf(key).map((r) => { doCancelSupplierReturn(r, reason); return r.code; });

// Phiếu khách trả đã lập: hàng đã nhập lại kho (bỏ phần hàng lỗi đã ghi hao hụt)
function planOfReturn(r) {
  const slips = r.group_id ? all(`select * from sales_returns where book_id = ? and group_id = ? order by code`, r.book_id, r.group_id) : [r];
  const plan = newPlan(r.book_id, r.return_date);
  for (const s of slips) {
    for (const m of all(`select m.product_id, m.qty, x.delivery_id, d.order_id, d.delivery_date from stock_moves m join sales_return_lines l on l.id = m.line_id
        join delivery_lines x on x.id = l.delivery_line_id join deliveries d on d.id = x.delivery_id
        where m.doc_type = 'tra_hang' and m.doc_id = ? and m.qty > 0 and l.restock = 1 order by m.id`, s.id)) planItem(plan, m);
  }
  return { plan, slips };
}
const getReturn = (id, b = null) => {
  const r = one(`select * from sales_returns where id = ?`, id);
  if (!r || (b && r.book_id !== b)) fail('Không tìm thấy phiếu trả hàng');
  return r;
};

// Xem trước (không ghi gì): hàng khách trả sẽ trả cho NCC nào, giá bao nhiêu. lines: các dòng sắp trả, hoặc sales_return_id: phiếu đã lập
export function supplier_return_plan(p) {
  let plan;
  if (p.sales_return_id) {
    const r = getReturn(p.sales_return_id);
    requirePerm(r.book_id, 'ban_hang');
    plan = planOfReturn(r).plan;
  } else {
    requirePerm(p.book_id, 'ban_hang');
    plan = newPlan(p.book_id, asDate(p.date) || today());
    for (const ln of p.lines || []) {
      const q = num(ln.qty) ?? 0;
      if (q <= 0) continue;
      for (const m of all(`select m.product_id, -sum(m.qty) / x.qty as per, x.delivery_id, d.order_id, d.delivery_date from delivery_lines x join deliveries d on d.id = x.delivery_id
          join stock_moves m on m.doc_type = 'giao' and m.line_id = x.id and m.qty < 0 where x.id = ? and x.book_id = ? group by m.product_id order by m.product_id`, ln.delivery_line_id, p.book_id)) {
        planItem(plan, { ...m, qty: m.per * q });
      }
    }
  }
  const cost = can(plan.b, 'xem_gia_von');
  const info = (id) => one(`select sku, name, unit from products where id = ?`, id);
  return {
    lines: plan.lines.map((l) => ({ ...info(l.product_id), id: l.receipt_line_id, qty: l.qty, unit_cost: cost ? l.unit_cost : null,
      supplier_name: one(`select name from suppliers where id = ?`, l.supplier_id).name, po_code: one(`select code from purchase_orders where id = ?`, l.po_id).code })),
    missing: plan.missing.map((m) => ({ ...info(m.product_id), qty: m.qty })),
  };
}

export const returnReason = (o, codes) => `Khách ${one(`select name from customers where id = ?`, o.customer_id)?.name ?? 'lẻ'} trả hàng – phiếu ${codes.join(', ')}`;

// Lập phiếu trả NCC cho một phiếu khách trả đã có từ trước
export function sales_return_to_supplier(p) {
  const r = getReturn(p.id);
  requirePerm(r.book_id, 'nhap_hang');
  return once(p, r.book_id, 'sales_return_to_supplier', () => {
    const key = r.group_id || r.id; const old = activeOf(key);
    if (old.length) fail(`Lần trả này đã có phiếu trả nhà cung cấp ${old.map((x) => x.code).join(', ')}`);
    const { plan, slips } = planOfReturn(r);
    if (!plan.lines.length) fail('Không tìm thấy phiếu nhập nào của các mặt hàng này để trả nhà cung cấp');
    // Sổ cho bán âm kho: hàng khách trả vẫn trả NCC được dù tồn trên sổ đang âm (hàng thật đã về tay)
    const codes = commitPlan(plan, { skipStock: bookSettings(r.book_id).allow_oversell === true, salesReturnId: key, reason: returnReason(one(`select customer_id from sales_orders where id = ?`, r.order_id), slips.map((x) => x.code)) });
    return { codes, missing: plan.missing.length };
  });
}
