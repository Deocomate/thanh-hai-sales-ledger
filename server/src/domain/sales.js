// Bán hàng: đơn bán (bán sẵn / đặt riêng), xác nhận, hủy, giao hàng (trừ kho, ghi doanh thu + giá vốn), trả hàng.
import { ctx, fail, one, all, run, insert, uuid, nowIso, num, bool, nz, trimNz, rnd, asDate, today, vnd } from '../lib/context.js';
import { requirePerm, isOwner, checkDate, nextCode, salesOrderCode, once, bookSettings } from './access.js';
import { postMove, doAdjust, lineUnit } from './stock.js';
import { dropDocMoves } from './costing.js';
import { checkPriceBook, priceLevel } from './price-books.js';
import { doPayment, moveDocPayments, void_payment, logPayEdit, paySnapshot } from './cash.js';
import { notifyOrderConfirmed } from './notify.js';
import { saveOrderTrip } from './drivers.js';
import { logOrder, orderSnapshot, describeChanges, deliveryLinesText } from './order-log.js';
import { applyPromos, revertPromos, earnPoints, returnPoints, cancelPoints } from './loyalty.js';
import { checkTxnDate, checkReturnLimit, checkEinvoiceLock } from './order-rules.js';
import { doReceive, doCancelReceipt } from './purchases.js';
import { newPlan, planItem, commitPlan, cancelLinked, returnReason } from './return-to-supplier.js';

export function availabilityWarnings(orderId) {
  return all(`select p.sku, p.name, max(p.on_hand - coalesce(rs.reserved, 0) + x.need, 0) as avail, x.need
    from (select product_id, sum(qty) as need from v_reserve where order_id = ? group by product_id) x
    join products p on p.id = x.product_id left join v_reserve_sum rs on rs.product_id = p.id
    where p.on_hand - coalesce(rs.reserved, 0) < 0`, orderId)
    .map((r) => `${r.sku} – ${r.name}: còn có thể bán ${r.avail}, đơn cần ${r.need}`);
}

// NCC / xưởng giao thẳng cho khách: phần giao đi lấy từ đơn đặt NCC giữ hàng cho đơn này mà chưa nhận về kho thì tự lập phiếu nhập hàng
// cùng ngày, đúng số lượng giao đi (tồn kho, giá vốn, công nợ phải trả NCC đều có). Hàng đã nhận về kho trước đó thì không nhập thêm.
// Đã giao của dòng đặt NCC tính như v_po_line_sent: chia lần lượt cho các dòng đặt cùng mặt hàng theo thứ tự đặt.
function directReceipts(o, req, date, redo) {
  const used = new Map(); const byPo = new Map();
  for (const { sl, q } of req) {
    let left = q;
    const cands = all(`select pl.id, pl.po_id, pl.qty - pl.cancelled_qty as eff, pl.received_qty as rec, coalesce(s.so_delivered_qty, 0) as sd
      from purchase_order_lines pl join purchase_orders po on po.id = pl.po_id and po.status = 'xac_nhan' and po.mode = 'dat'
      left join sales_order_lines x on x.id = pl.sales_order_line_id left join v_po_line_sent s on s.po_line_id = pl.id
      where pl.product_id = ? and coalesce(x.order_id, po.sales_order_id) = ? order by po.order_date, po.created_at, pl.line_no, pl.id`, sl.product_id, o.id);
    for (const c of cands) {
      if (left <= 1e-9) break;
      const sd = c.sd + (used.get(c.id) || 0);
      const inc = Math.min(left, Math.max(c.eff - sd, 0));
      if (inc <= 1e-9) continue;
      used.set(c.id, (used.get(c.id) || 0) + inc); left -= inc;
      const auto = Math.min(c.eff, sd + inc) - Math.max(c.rec, sd);
      if (auto <= 1e-9) continue;
      const m = byPo.get(c.po_id) || new Map(); m.set(c.id, (m.get(c.id) || 0) + auto); byPo.set(c.po_id, m);
    }
  }
  return [...byPo].map(([poId, m]) => doReceive(poId, date, [...m].map(([po_line_id, qty]) => ({ po_line_id, qty: rnd(qty, 4) })),
    `Tự nhập: NCC / xưởng giao thẳng cho khách theo đơn ${o.code}`, null, redo));
}

// keep: sửa lại một hóa đơn đã có (edit_delivery) — giữ nguyên id, mã HD, thời điểm tạo của hóa đơn cũ
export function doDeliver(orderId, date, lines, ship, note, override, depositUsed, redo = false, keep = null) {
  const o = one(`select * from sales_orders where id = ?`, orderId);
  if (!o) fail('Không tìm thấy đơn hàng');
  if (o.status === 'nhap') fail(`Đơn ${o.code} đang là nháp — hãy xác nhận đơn trước khi giao`);
  if (o.status === 'huy') fail(`Đơn ${o.code} đã hủy`);
  checkDate(o.book_id, date);
  checkTxnDate(o.book_id, 'ban_hang', date, redo ? date : null);   // giao lại sau khi tự hủy để sửa: giữ ngày giao cũ
  // Sổ cho bán vượt tồn thì ai có quyền giao hàng cũng giao được, tồn có thể âm; override giữ lại để bản giao diện cũ gửi lên không lỗi
  const allow = bookSettings(o.book_id).allow_oversell === true;

  // kiểm tra số lượng giao từng dòng
  const req = [];
  for (const ln of lines || []) {
    const q = num(ln.qty) ?? 0;
    if (q < 0) fail('Số lượng giao không được âm');
    if (q === 0) continue;
    const sl = one(`select * from sales_order_lines where id = ? and order_id = ?`, ln.order_line_id, o.id);
    if (!sl) fail(`Dòng hàng không thuộc đơn ${o.code}`);
    if (q > sl.qty - sl.cancelled_qty - sl.delivered_qty) fail(`Giao vượt số lượng còn phải giao (dòng ${sl.line_no}: còn ${sl.qty - sl.cancelled_qty - sl.delivered_qty})`);
    if (one(`select 1 from products where id = ? and is_kit = 1`, sl.product_id) && !one(`select 1 from kit_items where kit_id = ?`, sl.product_id)) {
      fail(`Bộ sản phẩm ở dòng ${sl.line_no} chưa khai báo thành phần`);
    }
    req.push({ sl, q });
  }
  if (!req.length) fail('Chưa nhập số lượng giao');
  // Nhập trước khi kiểm tồn và xuất kho: hàng NCC giao thẳng không bị báo thiếu, giá vốn xuất theo giá nhập của NCC
  const direct = directReceipts(o, req, date, redo);

  // kiểm tra tồn có thể bán (đã trừ hàng giữ cho đơn khác)
  const need = new Map();
  for (const { sl, q } of req) {
    if (one(`select 1 from products where id = ? and product_type = 'dich_vu'`, sl.product_id)) continue;
    const comps = all(`select k.component_id as pid, k.qty from kit_items k join products p on p.id = k.kit_id and p.is_kit = 1 where k.kit_id = ?`, sl.product_id);
    for (const c of comps.length ? comps : [{ pid: sl.product_id, qty: 1 }]) need.set(c.pid, (need.get(c.pid) || 0) + q * c.qty);
  }
  for (const pid of [...need.keys()].sort()) {
    const pr = one(`select * from products where id = ?`, pid);
    const avail = pr.on_hand - one(`select coalesce(sum(qty), 0) as r from v_reserve where product_id = ? and order_id <> ?`, pid, o.id).r;
    if (need.get(pid) > avail && !allow) {
      fail(`Không đủ hàng để giao: ${pr.sku} – ${pr.name} cần ${need.get(pid)}, chỉ còn ${Math.max(avail, 0)} ${pr.unit} có thể bán (đã trừ hàng giữ cho đơn khác)`);
    }
  }

  const gross = one(`select sum((qty - cancelled_qty) * unit_price * (1 - discount_pct / 100.0)) as g from sales_order_lines where order_id = ?`, o.id).g;
  const factor = (gross ?? 0) > 0 ? Math.max(0, 1 - o.discount / gross) : 1;
  const shipped = one(`select coalesce(sum(shipping_fee), 0) as s from deliveries where order_id = ?`, o.id).s;

  const dep = rnd(num(depositUsed) ?? 0);
  if (dep < 0) fail('Tiền cọc khấu trừ không được âm');
  if (dep > 0) {
    const v = one(`select paid_net, deposit_used from v_sales_orders where id = ?`, o.id);
    if (dep > v.paid_net - v.deposit_used) fail(`Tiền cọc còn lại chỉ ${Math.max(v.paid_net - v.deposit_used, 0)}`);
  }

  // Như KiotViet: xử lý đơn đặt hàng tạo hóa đơn mã HD… (chung dãy với hóa đơn bán ngay); hóa đơn bán ngay chỉ có một mã HD,
  // phiếu giao của nó mang luôn mã hóa đơn (giao thêm đợt sau thì thêm hậu tố -2, -3…), không sinh mã phiếu giao riêng
  const nDel = one(`select count(*) as n from deliveries where order_id = ?`, o.id).n;
  const dcode = keep?.code || (o.kind === 'dat_hang' ? salesOrderCode(o.book_id, 'ban_san') : nDel ? `${o.code}-${nDel + 1}` : o.code); const dlv = keep?.id || uuid();
  insert('deliveries', { id: dlv, book_id: o.book_id, code: dcode, order_id: o.id, delivery_date: date,
    shipping_fee: rnd(ship ?? Math.max(o.shipping_fee - shipped, 0)), note: note ?? null, deposit_used: dep, created_by: keep ? keep.created_by : ctx.uid, created_at: keep?.created_at || nowIso() });
  if (direct.length) run(`update goods_receipts set delivery_id = ? where id in (select value from json_each(?))`, dlv, JSON.stringify(direct.map((g) => g.id)));

  let lastDl = null;
  for (const { sl, q } of req.sort((a, b) => a.sl.line_no - b.sl.line_no)) {
    const unet = rnd(sl.unit_price * (1 - sl.discount_pct / 100) * factor, 4);
    const dlid = uuid();
    insert('delivery_lines', { id: dlid, delivery_id: dlv, book_id: o.book_id, order_line_id: sl.id, product_id: sl.product_id, qty: q,
      unit_price_net: unet, revenue: rnd(q * unet), cogs: 0 });
    let cg = 0;
    const sp = one(`select is_kit, product_type, last_cost from products where id = ?`, sl.product_id);
    if (sp.product_type === 'dich_vu') {
      cg = rnd(q * sp.last_cost);                                  // dịch vụ: không trừ kho, giá vốn theo giá vốn khai ở danh mục
    } else if (sp.is_kit) {
      for (const kc of all(`select component_id, qty from kit_items where kit_id = ? order by component_id`, sl.product_id)) {
        cg -= postMove(o.book_id, kc.component_id, date, -(q * kc.qty), null, 'giao', dlv, dcode, dlid, 'Thành phần bộ');
      }
    } else {
      cg = -postMove(o.book_id, sl.product_id, date, -q, null, 'giao', dlv, dcode, dlid, null);
    }
    run(`update delivery_lines set cogs = ? where id = ?`, cg, dlid);
    run(`update sales_order_lines set delivered_qty = delivered_qty + ? where id = ?`, q, sl.id);
    lastDl = dlid;
  }

  // Giao xong toàn bộ đơn: làm tròn để tổng doanh thu đúng bằng tiền hàng của đơn
  if (!one(`select 1 from sales_order_lines where order_id = ? and qty - cancelled_qty - delivered_qty > 0`, o.id)) {
    const total = one(`select coalesce(sum(x.revenue), 0) as t from delivery_lines x join deliveries d on d.id = x.delivery_id where d.order_id = ?`, o.id).t;
    const diff = Math.max(rnd(gross - o.discount), 0) - total;
    if (diff !== 0) run(`update delivery_lines set revenue = revenue + ? where id = ? and revenue + ? >= 0`, diff, lastDl, diff);
  }
  const dd = one(`select shipping_fee from deliveries where id = ?`, dlv);
  if (!keep) logOrder(o.id, 'giao', `Giao hàng – phiếu ${dcode}, ngày ${date.split('-').reverse().join('/')}`, [
    ...deliveryLinesText(dlv), direct.length ? `Tự lập phiếu nhập hàng ${direct.map((g) => g.code).join(', ')} (NCC / xưởng giao thẳng cho khách)` : null,
    dd.shipping_fee ? `Phí vận chuyển: ${vnd(dd.shipping_fee)}` : null, dep ? `Khấu trừ tiền cọc: ${vnd(dep)}` : null, note ? `Ghi chú: ${note}` : null].filter(Boolean));
  earnPoints(o.book_id, o.customer_id, one(`select coalesce(sum(revenue), 0) as r from delivery_lines where delivery_id = ?`, dlv).r, 'giao', dlv, dcode, date);
  return { id: dlv, code: dcode, receipts: direct.map((g) => g.code) };
}

// Đơn đã giao được sửa: tính lại giá, doanh thu từng dòng đã giao theo giá / chiết khấu / giảm giá mới (cùng công thức lúc giao).
// Đơn đã giao đủ thì phí vận chuyển các đợt giao cũng được chỉnh cho khớp phí trên đơn.
// Đơn đã có phiếu trả hàng thì không đổi được doanh thu phần đã giao (phiếu trả tính theo doanh thu cũ).
function repriceDelivered(orderId) {
  const o = one(`select * from sales_orders where id = ?`, orderId);
  const gross = one(`select sum((qty - cancelled_qty) * unit_price * (1 - discount_pct / 100.0)) as g from sales_order_lines where order_id = ?`, o.id).g ?? 0;
  const factor = gross > 0 ? Math.max(0, 1 - o.discount / gross) : 1;
  const sls = Object.fromEntries(all(`select * from sales_order_lines where order_id = ?`, o.id).map((l) => [l.id, l]));
  const dls = all(`select x.*, d.delivery_date from delivery_lines x join deliveries d on d.id = x.delivery_id where d.order_id = ? order by d.created_at, x.rowid`, o.id);
  const next = dls.map((x) => { const sl = sls[x.order_line_id]; const unet = rnd(sl.unit_price * (1 - sl.discount_pct / 100) * factor, 4); return { x, unet, rev: rnd(x.qty * unet) }; });
  const done = !one(`select 1 from sales_order_lines where order_id = ? and qty - cancelled_qty - delivered_qty > 0`, o.id);
  if (done && next.length) {
    const diff = Math.max(rnd(gross - o.discount), 0) - next.reduce((s, n) => s + n.rev, 0);
    const last = next[next.length - 1];
    if (diff !== 0 && last.rev + diff >= 0) last.rev = rnd(last.rev + diff);
  }
  const changed = next.filter((n) => n.unet !== n.x.unit_price_net || n.rev !== n.x.revenue);
  if (changed.length && dls.some((x) => x.returned_qty > 0)) fail(`Đơn ${o.code} đã có phiếu trả hàng nên không đổi được giá, chiết khấu, giảm giá hay số lượng làm thay đổi tiền hàng đã giao`);
  for (const n of changed) {
    checkDate(o.book_id, n.x.delivery_date);
    run(`update delivery_lines set unit_price_net = ?, revenue = ? where id = ?`, n.unet, n.rev, n.x.id);
  }
  if (done) {
    let diff = rnd(o.shipping_fee - one(`select coalesce(sum(shipping_fee), 0) as s from deliveries where order_id = ?`, o.id).s);
    for (const d of all(`select * from deliveries where order_id = ? order by created_at desc`, o.id)) {
      if (diff === 0) break;
      const nf = Math.max(0, rnd(d.shipping_fee + diff));
      if (nf === d.shipping_fee) continue;
      checkDate(o.book_id, d.delivery_date);
      run(`update deliveries set shipping_fee = ? where id = ?`, nf, d.id);
      diff = rnd(diff - (nf - d.shipping_fee));
    }
  }
}

// Giấy tờ đã gửi ra ngoài (đơn đặt NCC, vận đơn COD, hóa đơn VAT, hợp đồng đã soạn tay) không tự sửa theo đơn — chỉ báo
// để người dùng xử lý tiếp; phần tự tính được (phiếu giao, doanh thu, công nợ, ngày trả dự kiến của NCC) đã cập nhật ở trên.
function linkedDocNotices(o, prev, droppedPo) {
  const out = [...droppedPo];
  const total = one(`select order_total from v_sales_orders where id = ?`, o.id).order_total;
  const lines = all(`select l.id, l.product_id, (l.qty - l.cancelled_qty) * l.unit_conv as q, x.sku from sales_order_lines l join products x on x.id = l.product_id where l.order_id = ?`, o.id);
  const changed = lines.filter((l) => { const b = prev.lines.get(l.id); return !b || b.product_id !== l.product_id || Math.abs(b.q - l.q) > 1e-9; });
  for (const l of changed) {
    for (const pl of all(`select pl.id, pl.product_id, (pl.qty - pl.cancelled_qty) * pl.unit_conv as q, po.code from purchase_order_lines pl
        join purchase_orders po on po.id = pl.po_id where pl.sales_order_line_id = ? and po.status <> 'huy'`, l.id)) {
      if (pl.product_id !== l.product_id) {
        run(`update purchase_order_lines set sales_order_line_id = null where id = ?`, pl.id);
        out.push(`Đơn đặt NCC ${pl.code}: dòng giữ hàng cho ${o.code} đã đổi sang ${l.sku} nên bỏ liên kết — kiểm tra lại đơn NCC`);
      } else if (Math.abs(pl.q - l.q) > 1e-9) {
        out.push(`Đơn đặt NCC ${pl.code}: ${l.sku} đang đặt ${rnd(pl.q, 3)}, đơn khách nay cần ${rnd(l.q, 3)} — sửa đơn NCC nếu cần`);
      }
    }
  }
  if (Math.abs(total - prev.total) < 0.5) return out;
  for (const s of all(`select tracking_no, cod_amount from shipments where order_id = ? and cod_amount > 0 and cod_status = 'chua_thu'
      and status not in ('giao_thanh_cong', 'da_huy', 'da_hoan', 'dang_hoan')`, o.id)) {
    out.push(`Vận đơn ${s.tracking_no} đang thu hộ COD ${vnd(s.cod_amount)} — tổng đơn đổi từ ${vnd(prev.total)} sang ${vnd(total)}, sửa COD nếu cần`);
  }
  for (const t of all(`select inv_no, amount + vat_amount as v from tax_invoices where order_id = ? and direction = 'ra' and voided = 0`, o.id)) {
    out.push(`Hóa đơn VAT số ${t.inv_no} (${vnd(t.v)}) lập theo tổng cũ — tổng đơn nay ${vnd(total)}, cần điều chỉnh / lập lại hóa đơn VAT`);
  }
  const k = one(`select code from contracts where order_id = ? and (body_html is not null or gdoc_url is not null)`, o.id);
  if (k) out.push(`Hợp đồng ${k.code} đã soạn / sửa tay nên không tự đổi theo đơn — tổng đơn nay ${vnd(total)}, soạn lại hợp đồng nếu cần`);
  return out;
}

// Sửa đơn: đưa tiền đã thu của đơn về target. Ít hơn số đã thu thì bớt dần các phiếu thu chỉ dành riêng cho đơn này (mới nhất trước,
// bớt hết thì hủy phiếu). Trả về số tiền cần thu thêm (target lớn hơn số đã thu), 0 nếu không cần.
function adjustOrderPaid(b, o, target, notices) {
  if (target == null || target < 0) fail('Số tiền khách trả không hợp lệ');
  const v = one(`select paid_net, deposit_used from v_sales_orders where id = ?`, o.id);
  const paid = rnd(v.paid_net || 0);
  if (target >= paid) return target - paid;
  if (target < (v.deposit_used || 0)) fail(`Đơn ${o.code} đã trừ ${vnd(v.deposit_used)} tiền cọc vào hóa đơn giao hàng — không giảm tiền khách trả xuống dưới số này được`);
  let need = paid - target;
  const own = all(`select p.* from payments p where p.book_id = ? and p.kind = 'thu_khach' and p.voided = 0
      and exists (select 1 from payment_allocations a where a.payment_id = p.id and a.doc_type = 'don_ban' and a.doc_id = ?)
      and not exists (select 1 from payment_allocations a where a.payment_id = p.id and not (a.doc_type = 'don_ban' and a.doc_id = ?))
      and not exists (select 1 from bank_txns t where t.book_id = p.book_id and exists (select 1 from json_each(t.payment_ids) where value = p.id))
      and not exists (select 1 from shipments s where s.book_id = p.book_id and exists (select 1 from json_each(s.cod_payment_ids) where value = p.id))
      order by p.pay_date desc, p.created_at desc`, b, o.id, o.id);
  for (const pay of own) {
    if (need <= 0) break;
    const has = one(`select coalesce(sum(amount), 0) as t from payment_allocations where payment_id = ?`, pay.id).t;
    checkDate(b, pay.pay_date);
    if (need >= has && has === pay.amount) {
      run(`update payments set voided = 1, void_reason = ?, voided_at = ? where id = ?`, `Bớt tiền khách trả khi sửa đơn ${o.code}`, nowIso(), pay.id);
      run(`update expenses set voided = 1, void_reason = ? where settled_payment_id = ?`, 'Hủy theo phiếu ' + pay.code, pay.id);
      logOrder(o.id, 'huy_phieu', `Hủy phiếu ${pay.code} (${vnd(pay.amount)}) khi sửa tiền khách trả`, []);
      notices.push(`Đã hủy phiếu thu ${pay.code} (${vnd(pay.amount)})`);
      need -= has;
      continue;
    }
    const cut = Math.min(need, has, pay.amount - (pay.fee || 0) - 1);
    if (cut <= 0) continue;
    const amt = pay.amount - cut;
    let left = has - cut;
    const al = all(`select delivery_id, amount, purpose from payment_allocations where payment_id = ? order by amount desc`, pay.id)
      .map((a) => { const x = Math.min(a.amount, left); left -= x; return { doc_type: a.delivery_id ? 'hoa_don' : 'don_ban', doc_id: a.delivery_id || o.id, amount: x, purpose: a.purpose }; })
      .filter((a) => a.amount > 0);
    const before = paySnapshot(pay.id);
    doPayment(b, { kind: pay.kind, date: pay.pay_date, fund_id: pay.fund_id, party_id: pay.party_id, amount: amt, fee: pay.fee, method: pay.method,
      note: pay.note, ref_no: pay.ref_no, allocations: al }, pay);
    logPayEdit(pay, before, `Sửa tiền khách trả khi sửa đơn ${o.code}`);
    notices.push(`Phiếu thu ${pay.code}: ${vnd(pay.amount)} → ${vnd(amt)}`);
    need -= cut;
  }
  if (need > 0) fail(`Đơn ${o.code} đã thu ${vnd(paid)}. Không tự bớt thêm ${vnd(need)} được (phiếu thu chung với đơn khác / từ ngân hàng / COD) — hãy sửa hoặc hủy phiếu thu trong Sổ quỹ`);
  return 0;
}

export function save_sales_order(p) {
  const b = p.book_id;
  requirePerm(b, 'ban_hang');
  return once(p, b, 'save_sales_order', () => {
    const d = asDate(p.order_date) || today();
    checkDate(b, d);
    if (!nz(p.id)) checkTxnDate(b, 'ban_hang', d);
    const cust = one(`select * from customers where id = ? and book_id = ?`, p.customer_id, b);
    if (!cust) fail('Chưa chọn khách hàng');
    const kind = nz(p.kind) || 'ban_san';
    if (!['ban_san', 'dat_hang'].includes(kind)) fail('Loại đơn không hợp lệ');
    if ((num(p.discount) ?? 0) < 0 || (num(p.shipping_fee) ?? 0) < 0) fail('Giảm giá / phí vận chuyển không được âm');
    const vat = num(p.vat_rate) ?? 0;
    if (vat < 0 || vat > 100) fail('Thuế suất VAT không hợp lệ');
    if (!(p.lines || []).length) fail('Đơn hàng chưa có sản phẩm');
    const deliverNow = bool(p.deliver_now) ?? false;
    const st = deliverNow || p.status === 'xac_nhan' ? 'xac_nhan' : 'nhap';
    const head = { customer_id: cust.id, channel: p.channel ?? null, order_date: d, due_date: asDate(p.due_date), staff: p.staff ?? null,
      discount: rnd(num(p.discount) ?? 0), shipping_fee: rnd(num(p.shipping_fee) ?? 0), note: p.note ?? null, vat_rate: vat,
      price_book_id: checkPriceBook(b, nz(p.price_book_id), cust, d, (p.lines || []).map((l) => l.product_id)), price_level: priceLevel(b, p.price_level),
      ...payTermOf(p, nz(p.id) ? one(`select pay_term, pay_ratio from sales_orders where id = ? and book_id = ?`, p.id, b) : null) };
    let o; let wasConfirmed = false; let delivered = false; let before = null; let redo = null; let prev = null; const notices = []; const droppedPo = [];
    if (!nz(p.id)) {
      const id = uuid();
      insert('sales_orders', { id, book_id: b, code: salesOrderCode(b, kind), kind, status: st, ...head, created_by: ctx.uid, created_at: nowIso(),
        confirmed_at: st === 'xac_nhan' ? nowIso() : null });
      o = one(`select * from sales_orders where id = ?`, id);
    } else {
      o = one(`select * from sales_orders where id = ? and book_id = ?`, p.id, b);
      if (!o) fail('Không tìm thấy đơn hàng');
      if (o.status === 'huy') fail('Đơn đã hủy, không thể sửa');
      prev = { total: one(`select order_total from v_sales_orders where id = ?`, o.id).order_total,
        lines: new Map(all(`select id, product_id, (qty - cancelled_qty) * unit_conv as q from sales_order_lines where order_id = ?`, o.id).map((l) => [l.id, l])) };
      checkDate(b, o.order_date);
      checkTxnDate(b, 'ban_hang', d, o.order_date);
      checkEinvoiceLock(o);
      // Đổi khách: tự chuyển phiếu thu / hoàn tiền và điểm của đơn sang khách mới, không bắt người dùng hủy phiếu trước
      if (cust.id !== o.customer_id) notices.push(...moveOrderCustomer(o, cust.id));
      // Đơn đã giao sửa giá, thêm hàng, ghi chú… thì giữ nguyên phiếu giao, chỉ tính lại doanh thu.
      // Bỏ dòng đã giao, đổi sang hàng khác hay giảm dưới số đã giao thì (như KiotViet) tự hủy các phiếu giao cũ rồi giao lại theo đơn mới.
      delivered = !!one(`select 1 from deliveries where order_id = ?`, o.id);
      if (delivered) {
        const sent = new Map((p.lines || []).filter((l) => nz(l.id)).map((l) => [l.id, l]));
        const conflicts = [];
        for (const sl of all(`select l.*, x.sku from sales_order_lines l join products x on x.id = l.product_id where l.order_id = ? and l.delivered_qty > 0`, o.id)) {
          const ln = sent.get(sl.id);
          if (!ln) { conflicts.push(`bỏ ${sl.sku}`); continue; }
          if (ln.product_id !== sl.product_id) { conflicts.push(`đổi ${sl.sku} sang hàng khác`); continue; }
          const conv = lineUnit(one(`select * from products where id = ?`, sl.product_id), ln.unit_name).unit_conv;
          if ((num(ln.qty) ?? 0) * conv < sl.delivered_qty - 1e-9) conflicts.push(`giảm ${sl.sku} dưới số đã giao (${sl.delivered_qty})`);
        }
        if (conflicts.length) {
          if (one(`select 1 from sales_returns where order_id = ?`, o.id)) fail(`Đơn ${o.code} đã có phiếu trả hàng nên không ${conflicts.join(', ')} được. Hãy dùng "Trả hàng" cho phần khách trả lại.`);
          const dels = all(`select * from deliveries where order_id = ? order by created_at`, o.id);
          redo = { full: (nz(p.kind) || o.kind) === 'ban_san' && !one(`select 1 from sales_order_lines where order_id = ? and qty - cancelled_qty - delivered_qty > 0`, o.id),
            old: new Map(all(`select id, delivered_qty from sales_order_lines where order_id = ?`, o.id).map((r) => [r.id, r.delivered_qty])),
            date: dels[dels.length - 1].delivery_date, ship: rnd(dels.reduce((t, x) => t + x.shipping_fee, 0)), dep: rnd(dels.reduce((t, x) => t + x.deposit_used, 0)),
            codes: dels.map((x) => x.code), shipments: [], trips: [] };
          for (const x of dels) {
            const u = undoDelivery(x, `Tự hủy để sửa đơn (${conflicts.join(', ')})`);
            redo.shipments.push(...u.shipments); redo.trips.push(...u.trips);
          }
          delivered = false;
        }
      }
      before = orderSnapshot(o.id);
      wasConfirmed = o.status === 'xac_nhan';
      const keys = Object.keys(head);
      run(`update sales_orders set ${keys.map((k) => `${k} = ?`).join(', ')}, kind = ?,
          status = case when ? = 'xac_nhan' then 'xac_nhan' else status end,
          confirmed_at = case when ? = 'xac_nhan' and confirmed_at is null then ? else confirmed_at end where id = ?`,
        ...keys.map((k) => head[k]), nz(p.kind) || o.kind, st, st, nowIso(), o.id);
      // Đổi ngày hẹn giao khách thì các đơn đặt NCC / xưởng giữ hàng cho đơn này đổi ngày trả dự kiến theo
      if (head.due_date && head.due_date !== o.due_date) {
        const n = run(`update purchase_orders set expected_date = ? where book_id = ? and status <> 'huy' and (sales_order_id = ?
          or id in (select pl.po_id from purchase_order_lines pl join sales_order_lines sl on sl.id = pl.sales_order_line_id where sl.order_id = ?))`,
        head.due_date, b, o.id, o.id).changes;
        if (n) notices.push(`Đã đổi ngày trả dự kiến của ${n} đơn đặt NCC theo ngày hẹn giao mới`);
      }
      o = one(`select * from sales_orders where id = ?`, o.id);
    }

    const keep = [];
    let i = 0;
    for (const ln of p.lines) {
      i++;
      const pr = one(`select * from products where id = ? and book_id = ?`, ln.product_id, b);
      if (!pr) fail(`Dòng ${i}: chưa chọn sản phẩm`);
      const q = num(ln.qty) ?? 0;
      if (q <= 0) fail(`Dòng ${i} (${pr.sku}): số lượng phải lớn hơn 0`);
      const un = lineUnit(pr, ln.unit_name);
      const price = num(ln.unit_price) ?? pr[`price${cust.price_tier}`];
      if (price < 0) fail(`Dòng ${i}: đơn giá không được âm`);
      const disc = num(ln.discount_pct) ?? 0;
      if (disc < 0 || disc > 100) fail(`Dòng ${i}: chiết khấu phải từ 0 đến 100%`);
      const polid = nz(ln.po_line_id);
      const cp = ln.custom_price ? 1 : 0;
      const pn = String(ln.pack_note ?? '').trim().slice(0, 200) || null;
      if (polid && pr.is_kit) fail(`Dòng ${i}: bộ sản phẩm không gắn trực tiếp với đơn đặt xưởng`);
      let lid = nz(ln.id);
      if (lid && one(`select 1 from sales_order_lines where id = ? and order_id = ?`, lid, o.id)) {
        run(`update sales_order_lines set line_no = ?, product_id = ?, qty = ?, unit_price = ?, discount_pct = ?, cancelled_qty = 0, po_line_id = ?, note = ?, unit_name = ?, unit_conv = ?, custom_price = ?, pack_note = ? where id = ?`,
          i, pr.id, q, price, disc, polid, ln.note ?? null, un.unit_name, un.unit_conv, cp, pn, lid);
      } else {
        lid = uuid();
        insert('sales_order_lines', { id: lid, order_id: o.id, book_id: b, line_no: i, product_id: pr.id, qty: q, unit_price: price, discount_pct: disc,
          po_line_id: polid, note: ln.note ?? null, ...un, custom_price: cp, pack_note: pn });
      }
      keep.push(lid);
    }
    const ks = JSON.stringify(keep);
    for (const r of all(`select po.code, x.sku from purchase_order_lines pl join purchase_orders po on po.id = pl.po_id join sales_order_lines sl on sl.id = pl.sales_order_line_id
        join products x on x.id = sl.product_id where sl.order_id = ? and po.status <> 'huy' and sl.id not in (select value from json_each(?))`, o.id, ks)) {
      droppedPo.push(`Đơn đặt NCC ${r.code}: ${r.sku} đã bỏ khỏi đơn ${o.code} — hàng NCC giao về sẽ thành hàng tồn, sửa / hủy dòng NCC nếu cần`);
    }
    run(`update purchase_order_lines set sales_order_line_id = null where sales_order_line_id in
      (select id from sales_order_lines where order_id = ? and id not in (select value from json_each(?)))`, o.id, ks);
    run(`delete from sales_order_lines where order_id = ? and id not in (select value from json_each(?))`, o.id, ks);

    // Khuyến mại, voucher, coupon, đổi điểm: máy chủ tự tính, tổng giảm của đơn = giảm tay + các khoản này
    if (p.promos !== undefined) { applyPromos(b, o, rnd(num(p.discount) ?? 0), Array.isArray(p.promos) ? p.promos : []); o = one(`select * from sales_orders where id = ?`, o.id); }
    if (redo) {
      const req = all(`select id, qty - cancelled_qty - delivered_qty as rem from sales_order_lines where order_id = ? order by line_no`, o.id)
        .map((l) => ({ order_line_id: l.id, qty: redo.full ? l.rem : Math.min(l.rem, redo.old.get(l.id) || 0) })).filter((l) => l.qty > 0);
      if (req.length) {
        if (o.status === 'nhap') { run(`update sales_orders set status = 'xac_nhan', confirmed_at = coalesce(confirmed_at, ?) where id = ?`, nowIso(), o.id); o = one(`select * from sales_orders where id = ?`, o.id); }
        const v = one(`select paid_net, deposit_used from v_sales_orders where id = ?`, o.id);
        const g = doDeliver(o.id, redo.date, req, redo.full ? null : redo.ship, null, false, Math.min(redo.dep, Math.max(rnd(v.paid_net - v.deposit_used), 0)), true);
        if (redo.shipments.length) run(`update shipments set delivery_id = ? where id in (select value from json_each(?))`, g.id, JSON.stringify(redo.shipments));
        if (redo.trips.length) run(`update driver_trips set delivery_id = ? where id in (select value from json_each(?))`, g.id, JSON.stringify(redo.trips));
        notices.push(`Đã tự hủy phiếu giao ${redo.codes.join(', ')} và giao lại theo đơn mới (phiếu ${g.code})`);
        delivered = true;
      } else notices.push(`Đã tự hủy phiếu giao ${redo.codes.join(', ')} — hàng đã nhập lại kho`);
    }
    // Phí vận chuyển riêng từng đợt giao (mỗi hóa đơn HD một chuyến): ghi thẳng vào phiếu giao; phí cả đơn (shipping_fee) là tổng các đợt
    if (delivered && !redo && Array.isArray(p.delivery_ships)) {
      for (const x of p.delivery_ships) {
        const dd = one(`select * from deliveries where id = ? and order_id = ?`, x.id, o.id);
        if (!dd) continue;
        const fee = rnd(num(x.shipping_fee) ?? 0);
        if (fee < 0) fail('Phí vận chuyển không được âm');
        if (fee === dd.shipping_fee) continue;
        checkDate(b, dd.delivery_date);
        run(`update deliveries set shipping_fee = ? where id = ?`, fee, dd.id);
        notices.push(`Phí vận chuyển hóa đơn ${dd.code}: ${vnd(dd.shipping_fee)} → ${vnd(fee)}`);
      }
    }
    if (delivered) repriceDelivered(o.id);
    const checks = prev ? linkedDocNotices(o, prev, droppedPo) : [];
    if (before) {
      const ch = describeChanges(before, orderSnapshot(o.id));
      if (ch.length) logOrder(o.id, 'sua', `Sửa đơn${delivered ? ' (đơn đã giao)' : ''}`, ch);
    } else {
      const snap = orderSnapshot(o.id);
      logOrder(o.id, 'tao', `Tạo ${kind === 'dat_hang' ? 'đơn đặt hàng' : 'hóa đơn'} ${o.code}${st === 'xac_nhan' ? ' (đã xác nhận)' : ' (phiếu tạm)'} – tổng ${vnd(snap.total)}`,
        snap.lines.map((l) => `${l.sku} · ${l.name}: ${l.qty} ${l.unit} × ${vnd(l.unit_price)}`));
    }
    if (p.transport !== undefined) saveOrderTrip(b, o, d, p.transport);
    if (nz(p.quote_id)) {
      if (!run(`update quotes set order_id = ?, status = 'chot', updated_at = ? where id = ? and book_id = ?`, o.id, nowIso(), p.quote_id, b).changes) fail('Không tìm thấy báo giá');
    }

    let dep = null, dlv = null;
    let depAmt = num(p.deposit?.amount) ?? 0;
    // Sửa đơn: ô "Khách đặt cọc / thanh toán" là TỔNG tiền khách đã trả cho đơn — nhiều hơn số đã thu thì thu thêm phần chênh, ít hơn thì giảm phiếu thu của đơn
    if (prev && p.deposit && num(p.deposit.total) != null) {
      requirePerm(b, 'thu_tien');
      depAmt = adjustOrderPaid(b, o, rnd(num(p.deposit.total)), notices);
    }
    if (depAmt > 0) {
      requirePerm(b, 'thu_tien');
      dep = doPayment(b, { kind: 'thu_khach', date: d, fund_id: p.deposit.fund_id, party_id: cust.id, amount: depAmt, fee: p.deposit.fee,
        method: p.deposit.method, note: (deliverNow ? 'Thu tiền đơn ' : 'Đặt cọc đơn ') + o.code,
        allocations: [{ doc_type: 'don_ban', doc_id: o.id, amount: depAmt }] });
    }
    if (deliverNow) {
      const rem = all(`select id as order_line_id, qty - cancelled_qty - delivered_qty as qty from sales_order_lines where order_id = ?`, o.id);
      if (rem.some((r) => r.qty > 0)) dlv = doDeliver(o.id, asDate(p.deliver_date) || d, rem, null, null, bool(p.override) ?? false);
    }
    if (o.status === 'xac_nhan' && !wasConfirmed) notifyOrderConfirmed(o.id);
    if (notices.length) logOrder(o.id, 'sua', 'Tự động xử lý khi sửa đơn', notices);
    if (checks.length) logOrder(o.id, 'sua', 'Giấy tờ liên quan cần kiểm tra sau khi sửa đơn', checks);
    return { id: o.id, code: o.code, payment_code: dep?.code ?? null, delivery_code: dlv?.code ?? null, notices, checks,
      warnings: st === 'xac_nhan' && !deliverNow ? availabilityWarnings(o.id) : [] };
  });
}

export function confirm_sales_order(p) {
  const o = one(`select * from sales_orders where id = ?`, p.id);
  if (!o) fail('Không tìm thấy đơn hàng');
  requirePerm(o.book_id, 'ban_hang');
  if (o.status === 'xac_nhan') return { ok: true, warnings: availabilityWarnings(o.id) };
  if (o.status !== 'nhap') fail('Đơn đã hủy');
  run(`update sales_orders set status = 'xac_nhan', confirmed_at = ? where id = ?`, nowIso(), o.id);
  logOrder(o.id, 'xac_nhan', 'Xác nhận đơn');
  notifyOrderConfirmed(o.id);
  return { ok: true, warnings: availabilityWarnings(o.id) };
}

// Nút "Lưu" trong chi tiết hóa đơn: sửa nhanh ghi chú, người bán, kênh bán mà không mở màn hình sửa đơn
export function update_order_info(p) {
  const o = one(`select * from sales_orders where id = ?`, p.id);
  if (!o) fail('Không tìm thấy đơn hàng');
  requirePerm(o.book_id, 'ban_hang');
  if (o.status === 'huy') fail('Đơn đã hủy, không thể sửa');
  const next = { note: trimNz(p.note), staff: trimNz(p.staff), channel: trimNz(p.channel), ...payTermOf(p, o) };
  const label = { note: 'Ghi chú', staff: 'Người bán', channel: 'Kênh bán', order_date: o.kind === 'dat_hang' ? 'Ngày đặt' : 'Ngày bán', pay_term: 'Phương thức thanh toán', pay_ratio: 'Tỷ lệ đến hạn mỗi chuyến (%)' };
  if (p.order_date !== undefined) next.order_date = asDate(p.order_date) || fail('Ngày không hợp lệ');
  const ch = Object.keys(next).filter((k) => (o[k] ?? null) !== next[k]);
  if (!ch.length) return { ok: true, changed: 0 };
  const moved = [];
  if (ch.includes('order_date')) {
    checkDateChange(o.book_id, o.order_date, next.order_date);
    // Hóa đơn bán ngay: các đợt giao cùng ngày bán cũ (giao ngay lúc bán) đổi ngày theo; đợt giao ngày khác giữ nguyên
    if (o.kind === 'ban_san') {
      for (const d of all(`select * from deliveries where order_id = ? and delivery_date = ?`, o.id, o.order_date)) { moveDeliveryDate(d, next.order_date); moved.push(d.code); }
    }
  }
  run(`update sales_orders set ${ch.map((k) => `${k} = ?`).join(', ')} where id = ?`, ...ch.map((k) => next[k]), o.id);
  const fmt = (k, x) => (k === 'order_date' ? x.split('-').reverse().join('/') : k === 'pay_term' ? (x === 'don_lon' ? 'Theo tiến độ giao hàng' : 'Trên hóa đơn bán hàng') : x);
  logOrder(o.id, 'sua', 'Sửa thông tin hóa đơn', [...ch.map((k) => `${label[k]}: ${o[k] ? fmt(k, o[k]) : '—'} → ${next[k] ? fmt(k, next[k]) : '—'}`),
    ...(moved.length ? [`Đổi ngày giao ${moved.join(', ')} theo ngày bán`] : [])]);
  return { ok: true, changed: ch.length };
}

// Nút "Lưu" trong chi tiết hóa đơn HD lập từ đơn đặt hàng: ghi chú riêng của hóa đơn (người bán, kênh bán theo đơn — sửa qua update_order_info)
export function update_delivery_info(p) {
  const d = one(`select d.*, o.book_id as ob, o.status as ost from deliveries d join sales_orders o on o.id = d.order_id where d.id = ?`, p.id);
  if (!d) fail('Không tìm thấy hóa đơn');
  requirePerm(d.ob, 'ban_hang');
  if (d.ost === 'huy') fail('Đơn đã hủy, không thể sửa');
  const note = trimNz(p.note);
  if ((d.note ?? null) === note) return { ok: true, changed: 0 };
  run(`update deliveries set note = ? where id = ?`, note, d.id);
  logOrder(d.order_id, 'sua', `Sửa ghi chú hóa đơn ${d.code}`, [`${d.note || '—'} → ${note || '—'}`]);
  return { ok: true, changed: 1 };
}

// Đổi ngày chứng từ đã ghi: không vào kỳ đã khóa (cả ngày cũ lẫn ngày mới), không sang ngày tương lai, tôn trọng thiết lập khóa thời gian giao dịch
function checkDateChange(b, oldDate, date) {
  if (date > today()) fail('Ngày không được ở tương lai');
  checkDate(b, oldDate); checkDate(b, date);
  checkTxnDate(b, 'ban_hang', date, oldDate);
}

// Đổi ngày một đợt giao (hóa đơn HD): sổ kho, điểm tích lũy theo ngày mới. Sổ kho tính giá vốn theo thứ tự ghi nên giá vốn không đổi.
function moveDeliveryDate(d, date) {
  const ret = one(`select min(r.return_date) as d from sales_returns r join sales_return_lines rl on rl.return_id = r.id
    join delivery_lines x on x.id = rl.delivery_line_id where x.delivery_id = ?`, d.id)?.d;
  if (ret && date > ret) fail(`Phiếu giao ${d.code} đã có hàng trả ngày ${ret.split('-').reverse().join('/')} — ngày giao không được sau ngày trả`);
  run(`update deliveries set delivery_date = ? where id = ?`, date, d.id);
  run(`update stock_moves set move_date = ? where doc_id = ? and doc_type = 'giao'`, date, d.id);
  run(`update point_moves set move_date = ? where doc_id = ?`, date, d.id);
}

// Sửa ngày của một hóa đơn HD (đợt giao). Hóa đơn bán ngay có một đợt giao mang chính mã hóa đơn thì ngày bán đổi theo.
export function set_delivery_date(p) {
  const d = one(`select * from deliveries where id = ?`, p.id);
  if (!d) fail('Không tìm thấy hóa đơn / phiếu giao');
  const o = one(`select * from sales_orders where id = ?`, d.order_id);
  requirePerm(o.book_id, 'ban_hang');
  if (o.status === 'huy') fail('Đơn đã hủy, không thể sửa');
  const date = asDate(p.date) || fail('Ngày không hợp lệ');
  if (date === d.delivery_date) return { ok: true, changed: 0 };
  checkDateChange(o.book_id, d.delivery_date, date);
  moveDeliveryDate(d, date);
  const solo = o.kind === 'ban_san' && d.code === o.code && one(`select count(*) as n from deliveries where order_id = ?`, o.id).n === 1;
  if (solo) run(`update sales_orders set order_date = ? where id = ?`, date, o.id);
  logOrder(o.id, 'sua', `Sửa ngày hóa đơn ${d.code}`, [`${d.delivery_date.split('-').reverse().join('/')} → ${date.split('-').reverse().join('/')}`]);
  return { ok: true, changed: 1 };
}

// Phương thức thanh toán gửi lên (không gửi thì giữ như cũ / mặc định): 'mac_dinh' thanh toán trên hóa đơn bán hàng,
// 'don_lon' thanh toán theo tiến độ giao hàng, mỗi chuyến đến hạn pay_ratio % giá trị thực giao
function payTermOf(p, o = null) {
  const term = p.pay_term === undefined ? (o?.pay_term ?? 'mac_dinh') : p.pay_term;
  if (!['mac_dinh', 'don_lon'].includes(term)) fail('Phương thức thanh toán không hợp lệ');
  const ratio = p.pay_ratio === undefined || p.pay_ratio === null || p.pay_ratio === '' ? (o?.pay_ratio ?? 70) : num(p.pay_ratio);
  if (!(ratio > 0 && ratio <= 100)) fail('Tỷ lệ đến hạn mỗi chuyến phải từ 1 đến 100%');
  return { pay_term: term, pay_ratio: ratio };
}

export function cancel_sales_order(p) {
  const o = one(`select * from sales_orders where id = ?`, p.id);
  if (!o) fail('Không tìm thấy đơn hàng');
  requirePerm(o.book_id, 'ban_hang');
  if (o.status === 'huy') return { ok: true };
  checkEinvoiceLock(o);
  // Như KiotViet: hủy hóa đơn đã giao thì tự hủy các phiếu giao (hàng nhập lại kho, bỏ doanh thu) rồi hủy đơn.
  // Đơn đã có phiếu trả hàng thì phải giữ lịch sử trả nên không hủy được.
  const dels = all(`select * from deliveries where order_id = ? order by created_at desc`, o.id);
  if (dels.length && one(`select 1 from sales_returns where order_id = ?`, o.id)) {
    fail(`Đơn ${o.code} đã có phiếu trả hàng nên không hủy được. Phần khách còn giữ: dùng "Trả hàng".`);
  }
  for (const d of dels) undoDelivery(d, trimNz(p.reason) ? `Hủy đơn: ${p.reason}` : 'Hủy đơn');
  run(`update sales_orders set status = 'huy', cancel_reason = ?, cancelled_at = ? where id = ?`, trimNz(p.reason), nowIso(), o.id);
  revertPromos(o.id);
  logOrder(o.id, 'huy', 'Hủy đơn', trimNz(p.reason) ? [`Lý do: ${p.reason}`] : []);
  run(`update sales_order_lines set po_line_id = null where order_id = ?`, o.id);
  run(`update purchase_order_lines set sales_order_line_id = null where sales_order_line_id in (select id from sales_order_lines where order_id = ?)`, o.id);
  const paid = one(`select paid_net from v_doc_paid where doc_id = ?`, o.id);
  return { ok: true, paid: paid?.paid_net ?? 0, deliveries: dels.map((d) => d.code) };
}

// Hủy phần chưa giao (từng dòng hoặc toàn bộ)
export function cancel_remaining(p) {
  const o = one(`select * from sales_orders where id = ?`, p.id);
  if (!o) fail('Không tìm thấy đơn hàng');
  requirePerm(o.book_id, 'ban_hang');
  if (o.status !== 'xac_nhan') fail('Chỉ áp dụng cho đơn đã xác nhận');
  let n = 0;
  if (!(p.lines || []).length) {
    n = run(`update sales_order_lines set cancelled_qty = qty - delivered_qty where order_id = ? and qty - cancelled_qty - delivered_qty > 0`, o.id).changes;
  } else {
    for (const ln of p.lines) {
      const q = num(ln.qty) ?? 0;
      if (q <= 0) continue;
      const sl = one(`select * from sales_order_lines where id = ? and order_id = ?`, ln.order_line_id, o.id);
      if (!sl) fail('Dòng không thuộc đơn');
      if (q > sl.qty - sl.cancelled_qty - sl.delivered_qty) fail(`Số lượng hủy vượt phần chưa giao (dòng ${sl.line_no})`);
      run(`update sales_order_lines set cancelled_qty = cancelled_qty + ? where id = ?`, q, sl.id);
      n++;
    }
  }
  if (!n) fail('Không còn phần nào chưa giao để hủy');
  logOrder(o.id, 'huy_con_lai', 'Hủy phần chưa giao', p.reason ? [`Lý do: ${p.reason}`] : []);
  run(`update sales_orders set note = ? where id = ?`, [o.note, (trimNz(p.reason) ? 'Hủy phần chưa giao: ' + p.reason : 'Hủy phần chưa giao')].filter((x) => x != null).join('\n'), o.id);
  return { ok: true, lines: n };
}

export function deliver(p) {
  const o = one(`select * from sales_orders where id = ?`, p.order_id);
  if (!o) fail('Không tìm thấy đơn hàng');
  requirePerm(o.book_id, 'ban_hang');
  // Tiền cọc ghi riêng ở đơn, chỉ trừ vào tổng công nợ khách: lập hóa đơn không khấu trừ cọc (bỏ qua deposit_used gửi lên)
  return once(p, o.book_id, 'deliver', () => doDeliver(o.id, asDate(p.date) || today(), p.lines || [], num(p.shipping_fee), p.note ?? null, bool(p.override) ?? false, 0));
}

// Hủy một đợt giao (giao nhầm): hàng nhập lại kho đúng giá vốn đã xuất, số đã giao của đơn giảm theo, doanh thu đợt đó bỏ đi.
// Đợt giao đã có hàng khách trả thì không hủy được. Vận đơn, chuyến lái xe gắn với đợt này được giữ lại cho đơn.
export function cancel_delivery(p) {
  const d = one(`select * from deliveries where id = ?`, p.id);
  if (!d) fail('Không tìm thấy phiếu giao');
  requirePerm(d.book_id, 'ban_hang');
  return once(p, d.book_id, 'cancel_delivery', () => {
    checkEinvoiceLock(one(`select * from sales_orders where id = ?`, d.order_id));
    undoDelivery(d, p.reason);
    return { ok: true, code: d.code };
  });
}

// Nút "Chỉnh sửa" ở chi tiết hóa đơn HD của đơn đặt hàng: sửa riêng hóa đơn này (số lượng từng dòng, thêm / bỏ dòng của đơn, ngày,
// phí vận chuyển, ghi chú). Giữ nguyên mã HD; hàng nhập lại kho rồi xuất lại theo số mới; khoản thu đã trừ vào hóa đơn, vận đơn, chuyến xe,
// thông tin in vẫn gắn với hóa đơn. Hàng thêm mới / lấy vượt số đặt: giao diện ghi vào đơn đặt (save_sales_order) trước rồi mới gọi lệnh này.
// Đổi đơn giá / chiết khấu (unit_price theo đơn vị cơ bản, discount_pct): chỉ áp dụng cho hóa đơn này, xem priceForInvoice.
export function edit_delivery(p) {
  const d = one(`select * from deliveries where id = ?`, p.id);
  if (!d) fail('Không tìm thấy hóa đơn');
  requirePerm(d.book_id, 'ban_hang');
  return once(p, d.book_id, 'edit_delivery', () => {
    const o = one(`select * from sales_orders where id = ?`, d.order_id);
    if (o.status === 'huy') fail('Đơn đã hủy, không thể sửa');
    checkEinvoiceLock(o);
    if (one(`select 1 from delivery_lines where delivery_id = ? and returned_qty > 0`, d.id)) fail(`Hóa đơn ${d.code} đã có hàng khách trả lại nên không sửa được — dùng "Trả hàng" cho phần khách trả`);
    if (!(p.lines || []).some((l) => (num(l.qty) ?? 0) > 0)) fail('Hóa đơn phải còn ít nhất một mặt hàng — muốn bỏ cả hóa đơn thì dùng "Hủy"');
    const date = asDate(p.date) || d.delivery_date;
    if (date !== d.delivery_date) checkDateChange(o.book_id, d.delivery_date, date);
    const ship = p.shipping_fee === undefined ? d.shipping_fee : rnd(num(p.shipping_fee) ?? 0);
    if (ship < 0) fail('Phí vận chuyển không được âm');
    const note = p.note === undefined ? d.note : trimNz(p.note);
    const before = deliveryLinesText(d.id);
    const allocs = all(`select id from payment_allocations where delivery_id = ?`, d.id).map((r) => r.id);
    const u = undoDelivery(d, null, true);
    const priced = priceForInvoice(o, p.lines);
    const v = one(`select paid_net, deposit_used from v_sales_orders where id = ?`, o.id);
    const g = doDeliver(o.id, date, priced.lines, ship, note, false, Math.min(d.deposit_used, Math.max(rnd(v.paid_net - v.deposit_used), 0)), true,
      { id: d.id, code: d.code, created_at: d.created_at, created_by: d.created_by });
    if (allocs.length) run(`update payment_allocations set delivery_id = ? where id in (select value from json_each(?))`, d.id, JSON.stringify(allocs));
    if (u.shipments.length) run(`update shipments set delivery_id = ? where id in (select value from json_each(?))`, d.id, JSON.stringify(u.shipments));
    if (u.trips.length) run(`update driver_trips set delivery_id = ? where id in (select value from json_each(?))`, d.id, JSON.stringify(u.trips));
    const after = deliveryLinesText(d.id);
    const fmt = (x) => x.split('-').reverse().join('/');
    logOrder(o.id, 'sua', `Sửa hóa đơn ${d.code}`, [
      ...(before.join('|') !== after.join('|') ? ['Trước: ' + before.join('; '), 'Sau: ' + after.join('; ')] : []),
      ...priced.log,
      date !== d.delivery_date ? `Ngày: ${fmt(d.delivery_date)} → ${fmt(date)}` : null,
      ship !== d.shipping_fee ? `Phí vận chuyển: ${vnd(d.shipping_fee)} → ${vnd(ship)}` : null,
      (note ?? null) !== (d.note ?? null) ? `Ghi chú: ${d.note || '—'} → ${note || '—'}` : null,
      g.receipts.length ? `Tự lập phiếu nhập hàng ${g.receipts.join(', ')} (NCC / xưởng giao thẳng cho khách)` : null].filter(Boolean));
    return { id: d.id, code: d.code, receipts: g.receipts };
  });
}

// Giá riêng của một hóa đơn đang sửa (gọi sau khi đã tháo hóa đơn). Giá nằm ở dòng của đơn đặt, nên:
// - dòng chỉ hóa đơn này lấy: đổi giá ngay trên dòng;
// - dòng đã giao ở hóa đơn khác: tách đúng số lượng của hóa đơn này thành dòng mới mang giá mới, dòng cũ và các hóa đơn khác giữ nguyên giá.
// Trả về các dòng để giao lại (đã trỏ sang dòng tách) và nội dung ghi lịch sử.
function priceForInvoice(o, lines) {
  const log = [];
  const out = lines.map((ln) => {
    const q = num(ln.qty) ?? 0;
    const sl = q > 0 ? one(`select l.*, x.sku from sales_order_lines l join products x on x.id = l.product_id where l.id = ? and l.order_id = ?`, ln.order_line_id, o.id) : null;
    if (!sl) return ln;
    const price = num(ln.unit_price) ?? sl.unit_price;
    const disc = num(ln.discount_pct) ?? sl.discount_pct;
    if (Math.abs(price - sl.unit_price) < 1e-6 && Math.abs(disc - sl.discount_pct) < 1e-9) return ln;
    if (price < 0) fail(`${sl.sku}: đơn giá không được âm`);
    if (disc < 0 || disc > 100) fail(`${sl.sku}: chiết khấu phải từ 0 đến 100%`);
    const text = (pr, dc) => `${vnd(pr * (sl.unit_conv || 1))}${dc ? ` (CK ${dc}%)` : ''}`;
    log.push(`Giá ${sl.sku}: ${text(sl.unit_price, sl.discount_pct)} → ${text(price, disc)}`);
    if (!(sl.delivered_qty > 0)) {
      run(`update sales_order_lines set unit_price = ?, discount_pct = ?, custom_price = 1 where id = ?`, price, disc, sl.id);
      return ln;
    }
    const rem = sl.qty - sl.cancelled_qty - sl.delivered_qty;
    if (q > rem) fail(`Giao vượt số lượng còn phải giao (dòng ${sl.line_no}: còn ${rem})`);
    run(`update sales_order_lines set qty = qty - ? where id = ?`, q, sl.id);
    const id = uuid();
    insert('sales_order_lines', { id, order_id: o.id, book_id: o.book_id, line_no: one(`select max(line_no) as n from sales_order_lines where order_id = ?`, o.id).n + 1,
      product_id: sl.product_id, qty: q, unit_price: price, discount_pct: disc, note: sl.note, unit_name: sl.unit_name, unit_conv: sl.unit_conv, custom_price: 1 });
    return { ...ln, order_line_id: id };
  });
  return { lines: out, log };
}

// Hủy hẳn một phiếu giao: hàng nhập lại kho đúng giá vốn đã xuất, số đã giao của đơn giảm, điểm tích của đợt bị trừ.
// Vận đơn / chuyến lái xe được tách ra (trả về để gắn lại nếu giao lại ngay).
// edit: tháo tạm để sửa hóa đơn (edit_delivery ghi lại ngay cùng mã) — giữ thông tin in, bỏ hẳn điểm tích cũ, không ghi lịch sử hủy
function undoDelivery(d, reason, edit = false) {
  checkDate(d.book_id, d.delivery_date);
  if (one(`select 1 from delivery_lines where delivery_id = ? and returned_qty > 0`, d.id)) fail(`Phiếu giao ${d.code} đã có hàng khách trả lại — không hủy được`);
  const text = deliveryLinesText(d.id);
  for (const x of all(`select * from delivery_lines where delivery_id = ?`, d.id)) {
    run(`update sales_order_lines set delivered_qty = delivered_qty - ? where id = ?`, x.qty, x.order_line_id);
  }
  // Như KiotViet: hóa đơn / phiếu giao đã hủy không còn trên thẻ kho, hàng coi như chưa từng xuất (kể cả tồn ở các ngày trước)
  dropDocMoves(d.book_id, 'giao', [d.id], d.delivery_date);
  // Phiếu nhập tự lập khi NCC giao thẳng cho khách: hủy theo hóa đơn (hàng coi như NCC chưa giao)
  const autoIn = all(`select * from goods_receipts where delivery_id = ? and cancelled_at is null`, d.id);
  for (const g of autoIn) doCancelReceipt(g, `Tự hủy theo hóa đơn ${d.code}`, true);
  const shipments = all(`select id from shipments where delivery_id = ?`, d.id).map((r) => r.id);
  const trips = all(`select id from driver_trips where delivery_id = ?`, d.id).map((r) => r.id);
  run(`update shipments set delivery_id = null where delivery_id = ?`, d.id);
  run(`update driver_trips set delivery_id = null where delivery_id = ?`, d.id);
  if (!edit) run(`delete from doc_info where ref_type = 'delivery' and ref_id = ?`, d.id);
  if (edit) run(`delete from point_moves where doc_id = ?`, d.id); else cancelPoints(d.id, today());
  run(`update payment_allocations set delivery_id = null where delivery_id = ?`, d.id); // tiền đã thu quay về đơn đặt
  run(`delete from deliveries where id = ?`, d.id);
  if (!edit) logOrder(d.order_id, 'huy_giao', `Hủy phiếu giao ${d.code} (giao ngày ${d.delivery_date.split('-').reverse().join('/')})`,
    [...(trimNz(reason) ? [`Lý do: ${reason}`] : []), ...text, 'Hàng đã nhập lại kho, doanh thu đợt này đã bỏ',
      ...(autoIn.length ? [`Đã hủy phiếu nhập ${autoIn.map((g) => g.code).join(', ')} lập kèm (NCC giao thẳng)`] : [])]);
  return { shipments, trips };
}

// Đổi khách của đơn: các phiếu thu / hoàn tiền gắn với đơn chuyển sang khách mới (phiếu còn gắn đơn khác thì tách riêng
// phần của đơn này thành phiếu mới), điểm tích / đổi điểm của đơn cũng chuyển theo. Trả về các dòng mô tả để báo người dùng.
function moveOrderCustomer(o, newCid) {
  const notes = moveDocPayments(o.book_id, 'don_ban', o.id, o.code, newCid, 'khách');
  const docs = [o.id, ...all(`select id from deliveries where order_id = ?`, o.id).map((r) => r.id),
    ...all(`select id from sales_returns where order_id = ?`, o.id).map((r) => r.id)];
  const pts = run(`update point_moves set customer_id = ? where doc_id in (select value from json_each(?))`, newCid, JSON.stringify(docs)).changes;
  if (pts) notes.push('Điểm tích lũy của đơn chuyển sang khách mới');
  return notes;
}

// Trả hàng: nhận hàng về (theo giá vốn lúc giao), giảm doanh thu, giảm công nợ, hoàn tiền nếu có
export function sales_return(p) {
  const o = one(`select * from sales_orders where id = ?`, p.order_id);
  if (!o) fail('Không tìm thấy đơn hàng');
  requirePerm(o.book_id, 'ban_hang');
  return once(p, o.book_id, 'sales_return', () => {
    const plan = bool(p.to_supplier) ? newPlan(o.book_id, asDate(p.date) || today()) : null;
    const r = doSalesReturn(o, p, null, plan);
    return { ...r, supplier_codes: returnToSuppliers(plan, r.id, o, [r.code], p) };
  });
}

// to_supplier: hàng khách trả được trả luôn cho nhà cung cấp đã nhập, đúng giá nhập (không trừ phí trả hàng của khách)
function returnToSuppliers(plan, key, o, codes, p) {
  return plan?.lines.length ? commitPlan(plan, { salesReturnId: key, reason: returnReason(o, codes), note: trimNz(p.reason), skipStock: true }) : [];
}

// Lập một phiếu trả cho một đơn. groupId: phiếu thuộc một lần trả gộp nhiều hóa đơn (sales_return_total)
// plan: gom phần hàng trả luôn cho nhà cung cấp; phần đó không còn là hàng lỗi phải ghi hao hụt
function doSalesReturn(o, p, groupId = null, plan = null) {
  const d = asDate(p.date) || today();
  checkDate(o.book_id, d);
  checkTxnDate(o.book_id, 'tra_hang', d);
  const rc = nextCode(o.book_id, 'TL'); const rid = uuid();
  insert('sales_returns', { id: rid, book_id: o.book_id, code: rc, order_id: o.id, return_date: d, reason: p.reason ?? null, note: p.note ?? null, group_id: groupId,
    created_by: ctx.uid, created_at: nowIso() });
  const loss = []; let n = 0;
  for (const ln of p.lines || []) {
    const q = num(ln.qty) ?? 0;
    if (q <= 0) continue;
    const restock = bool(ln.restock) ?? true;
    const dl = one(`select x.*, dd.delivery_date, sl.unit_price * (1 - sl.discount_pct / 100.0) as invoice_price from delivery_lines x
      join deliveries dd on dd.id = x.delivery_id join sales_order_lines sl on sl.id = x.order_line_id where x.id = ? and dd.order_id = ?`, ln.delivery_line_id, o.id);
    if (!dl) fail(`Dòng giao hàng không thuộc đơn ${o.code}`);
    if (q > dl.qty - dl.returned_qty) fail(`Số lượng trả vượt số đã giao chưa trả (còn ${dl.qty - dl.returned_qty})`);
    const full = q === dl.qty - dl.returned_qty;
    // Hàng trả tính theo đơn giá trên hóa đơn bán (sau chiết khấu dòng), không chia lại phần giảm giá cả đơn
    const rev = rnd(q * dl.invoice_price);
    const rlid = uuid();
    insert('sales_return_lines', { id: rlid, return_id: rid, book_id: o.book_id, delivery_line_id: dl.id, product_id: dl.product_id, qty: q,
      revenue: rev, cogs: 0, restock: restock ? 1 : 0 });
    let cg = 0;
    for (const m of all(`select product_id, sum(qty) as qty, sum(value) as value from stock_moves
        where doc_type = 'giao' and line_id = ? and qty < 0 group by product_id order by product_id`, dl.id)) {
      const cq = -m.qty * q / dl.qty;
      let cv;
      if (full) {
        const prev = one(`select coalesce(sum(sm.value), 0) as s from stock_moves sm join sales_return_lines srl on srl.id = sm.line_id
          where sm.doc_type = 'tra_hang' and srl.delivery_line_id = ? and sm.product_id = ? and srl.id <> ?`, dl.id, m.product_id, rlid).s;
        cv = -m.value - prev;
      } else cv = rnd(-m.value * q / dl.qty);
      const v = postMove(o.book_id, m.product_id, d, cq, null, 'tra_hang', rid, rc, rlid, p.reason ?? null, cv);
      cg += v;
      const keep = plan ? planItem(plan, { product_id: m.product_id, qty: cq, delivery_id: dl.delivery_id, order_id: o.id, delivery_date: dl.delivery_date }) : cq;
      if (!restock && keep > 0) loss.push({ product_id: m.product_id, qty_delta: -keep, value: keep === cq ? v : rnd(v * keep / cq) });
    }
    if (one(`select 1 from products where id = ? and product_type = 'dich_vu'`, dl.product_id)) cg = full ? dl.cogs - one(`select coalesce(sum(cogs), 0) as s from sales_return_lines where delivery_line_id = ? and id <> ?`, dl.id, rlid).s : rnd(dl.cogs * q / dl.qty);
    run(`update sales_return_lines set cogs = ? where id = ?`, cg, rlid);
    run(`update delivery_lines set returned_qty = returned_qty + ? where id = ?`, q, dl.id);
    run(`update sales_order_lines set returned_qty = returned_qty + ? where id = ?`, q, dl.order_line_id);
    n++;
  }
  if (!n) fail('Chưa nhập số lượng trả');
  checkReturnLimit(o.book_id, rid, d);
  // Phí trả hàng: cửa hàng giữ lại, khách được ghi giảm ít hơn. Trừ vào doanh thu giảm của từng dòng theo tỷ lệ,
  // nên doanh thu thuần, công nợ và báo cáo tự đúng mà không cần tính riêng khoản phí.
  // Nhập theo % trên tổng tiền hàng trả (fee_pct) hoặc số tiền (fee)
  const rl = all(`select id, revenue from sales_return_lines where return_id = ? order by rowid`, rid);
  const tot = rl.reduce((s, x) => s + x.revenue, 0);
  const pct = num(p.fee_pct);
  if (pct != null && (pct < 0 || pct > 100)) fail('Phí trả hàng phải từ 0 đến 100%');
  const fee = pct != null ? rnd(tot * pct / 100) : rnd(num(p.fee) ?? 0);
  if (fee < 0) fail('Phí trả hàng không được âm');
  if (fee > 0) {
    if (fee > tot) fail(`Phí trả hàng (${fee}) lớn hơn giá trị hàng trả (${tot})`);
    let acc = 0;
    rl.forEach((x, i) => {
      const cut = i === rl.length - 1 ? fee - acc : rnd(fee * x.revenue / tot);
      acc += cut;
      run(`update sales_return_lines set revenue = revenue - ?, fee = ? where id = ?`, cut, cut, x.id);
    });
    run(`update sales_returns set fee = ? where id = ?`, fee, rid);
  }
  returnPoints(o.book_id, o.customer_id, one(`select coalesce(sum(revenue), 0) as r from sales_return_lines where return_id = ?`, rid).r, rid, rc, d);
  const adj = loss.length ? doAdjust(o.book_id, d, 'hang_tra_loi', 'Hàng khách trả bị lỗi, không nhập lại kho – phiếu ' + rc, loss, false) : null;
  let pay = null;
  const refund = num(p.refund?.amount) ?? 0;
  if (refund > 0) {
    requirePerm(o.book_id, 'thu_chi');
    pay = doPayment(o.book_id, { kind: 'hoan_khach', date: d, fund_id: p.refund.fund_id, party_id: o.customer_id, amount: refund, method: p.refund.method,
      note: 'Hoàn tiền trả hàng ' + rc, allocations: [{ doc_type: 'don_ban', doc_id: o.id, amount: refund }] });
  }
  logOrder(o.id, 'tra_hang', `Khách trả hàng – phiếu ${rc}`, [
    ...all(`select p.sku, p.name, p.unit, l.qty, l.restock from sales_return_lines l join products p on p.id = l.product_id where l.return_id = ?`, rid)
      .map((r) => `${r.sku} · ${r.name}: ${r.qty} ${r.unit}${r.restock ? '' : ' (hàng lỗi, không nhập kho)'}`),
    fee > 0 ? `Phí trả hàng: ${vnd(fee)}` : null, p.reason ? `Lý do: ${p.reason}` : null].filter(Boolean));
  return { id: rid, code: rc, refund_code: pay?.code ?? null, loss_code: adj?.code ?? null,
    revenue: one(`select sum(revenue) as s from sales_return_lines where return_id = ?`, rid).s };
}

// Trả theo tổng số khách đã lấy: khách lấy lẻ tẻ nhiều đợt, số trả lớn hơn số của từng đợt. Các dòng giao thuộc nhiều đơn của cùng một khách
// được lập mỗi đơn một phiếu trả (công nợ, thuế, giá vốn vẫn đúng theo từng hóa đơn), chung group_id để xem, in và xóa như một lần trả.
export function sales_return_total(p) {
  const b = p.book_id;
  requirePerm(b, 'ban_hang');
  return once(p, b, 'sales_return_total', () => {
    const byOrder = new Map();
    for (const ln of p.lines || []) {
      if (!((num(ln.qty) ?? 0) > 0)) continue;
      const oid = one(`select d.order_id from delivery_lines x join deliveries d on d.id = x.delivery_id where x.id = ? and x.book_id = ?`, ln.delivery_line_id, b)?.order_id;
      if (!oid) fail('Không tìm thấy dòng hàng đã giao');
      if (!byOrder.has(oid)) byOrder.set(oid, []);
      byOrder.get(oid).push(ln);
    }
    if (!byOrder.size) fail('Chưa nhập số lượng trả');
    const orders = [...byOrder.keys()].map((id) => one(`select * from sales_orders where id = ?`, id));
    if (!p.customer_id || orders.some((o) => o.customer_id !== p.customer_id)) fail('Hàng trả phải cùng của một khách hàng');
    const group = orders.length > 1 ? uuid() : null;
    const base = { date: p.date, reason: p.reason, note: p.note, fee_pct: num(p.fee_pct) ?? 0 };
    const plan = bool(p.to_supplier) ? newPlan(b, asDate(p.date) || today()) : null;
    const slips = orders.map((o) => doSalesReturn(o, { ...base, lines: byOrder.get(o.id) }, group, plan));
    const supplier_codes = returnToSuppliers(plan, group || slips[0].id, orders[0], slips.map((x) => x.code), p);
    // Hoàn tiền: một phiếu chi, trừ vào phần khách đã trả thừa của từng đơn vừa trả hàng
    let left = rnd(num(p.refund?.amount) ?? 0); let pay = null;
    if (left > 0) {
      requirePerm(b, 'thu_chi');
      const amount = left; const allocations = [];
      for (const o of orders) {
        const v = one(`select paid_net - delivered_value as over from v_sales_orders where id = ?`, o.id);
        const a = Math.min(left, Math.max(0, rnd(v.over)));
        if (a > 0) { allocations.push({ doc_type: 'don_ban', doc_id: o.id, amount: a }); left -= a; }
      }
      if (left > 0) fail(`Số tiền hoàn vượt phần khách đã trả thừa ${vnd(left)}`);
      pay = doPayment(b, { kind: 'hoan_khach', date: asDate(p.date) || today(), fund_id: p.refund.fund_id, party_id: p.customer_id, amount, method: p.refund.method,
        note: 'Hoàn tiền trả hàng ' + slips[0].code, allocations });
    }
    return { id: slips[0].id, code: slips.map((x) => x.code).join(', '), codes: slips.map((x) => x.code), refund_code: pay?.code ?? null, supplier_codes,
      revenue: slips.reduce((t, x) => t + x.revenue, 0) };
  });
}

// Xóa phiếu trả hàng lập nhầm: như chưa từng trả. Hàng bỏ khỏi kho (và phiếu xuất hủy hàng lỗi đi kèm), số đã trả của hóa đơn giảm,
// doanh thu / công nợ / điểm tích lũy trở lại như trước, phiếu chi hoàn tiền của phiếu này (nếu có) được hủy theo.
// Phiếu thuộc một lần trả gộp nhiều hóa đơn thì xóa cả lần trả. Phiếu trả nhà cung cấp lập kèm được hủy theo.
export function delete_sales_return(p) {
  const r = one(`select * from sales_returns where id = ?`, p.id);
  if (!r) fail('Không tìm thấy phiếu trả hàng');
  requirePerm(r.book_id, 'ban_hang');
  return once(p, r.book_id, 'delete_sales_return', () => {
    const group = r.group_id ? all(`select * from sales_returns where book_id = ? and group_id = ? order by code`, r.book_id, r.group_id) : [r];
    const supplier_codes = cancelLinked(r.group_id || r.id, `Xóa phiếu khách trả hàng ${group.map((x) => x.code).join(', ')}`);
    const refunds = group.reduce((t, x) => t + dropSalesReturn(x, p.reason), 0);
    return { ok: true, code: group.map((x) => x.code).join(', '), refunds, supplier_codes };
  });
}

function dropSalesReturn(r, reason) {
  const o = one(`select * from sales_orders where id = ?`, r.order_id);
  checkDate(r.book_id, r.return_date);
  checkEinvoiceLock(o);
  const lines = all(`select l.*, x.order_line_id from sales_return_lines l join delivery_lines x on x.id = l.delivery_line_id where l.return_id = ?`, r.id);
  const products = [...new Set(all(`select product_id from stock_moves where doc_type in ('tra_hang', 'dieu_chinh') and doc_id = ?`, r.id).map((x) => x.product_id))];
  const refunds = all(`select id from payments where book_id = ? and kind = 'hoan_khach' and voided = 0 and note = ?`, r.book_id, 'Hoàn tiền trả hàng ' + r.code);
  for (const f of refunds) void_payment({ id: f.id, reason: `Xóa phiếu trả hàng ${r.code}` });
  // Phiếu xuất hủy hàng lỗi sinh ra cùng phiếu trả (hàng lỗi không nhập lại kho)
  const loss = one(`select id, adj_date from stock_adjustments where book_id = ? and reason = 'hang_tra_loi' and note = ?`, r.book_id, 'Hàng khách trả bị lỗi, không nhập lại kho – phiếu ' + r.code);
  if (loss) {
    products.push(...all(`select product_id from stock_adjustment_lines where adjustment_id = ?`, loss.id).map((x) => x.product_id));
    dropDocMoves(r.book_id, 'dieu_chinh', [loss.id], loss.adj_date);
    run(`delete from stock_adjustments where id = ?`, loss.id);
  }
  dropDocMoves(r.book_id, 'tra_hang', [r.id], r.return_date);
  // Hàng trả đã nhập kho rồi bán tiếp thì bỏ phiếu trả sẽ làm tồn kho âm
  if (!bookSettings(r.book_id).allow_oversell) {
    for (const x of all(`select sku, name, on_hand from products where id in (select value from json_each(?)) and on_hand < 0`, JSON.stringify(products))) {
      fail(`Không xóa được: ${x.sku} – ${x.name} đã bán bớt phần hàng khách trả, xóa phiếu sẽ làm tồn kho âm ${-x.on_hand}.`);
    }
  }
  for (const l of lines) {
    run(`update delivery_lines set returned_qty = returned_qty - ? where id = ?`, l.qty, l.delivery_line_id);
    run(`update sales_order_lines set returned_qty = returned_qty - ? where id = ?`, l.qty, l.order_line_id);
  }
  const text = all(`select p.sku, p.name, p.unit, l.qty from sales_return_lines l join products p on p.id = l.product_id where l.return_id = ?`, r.id)
    .map((x) => `${x.sku} · ${x.name}: ${x.qty} ${x.unit}`);
  cancelPoints(r.id, today());
  run(`delete from sales_returns where id = ?`, r.id);
  logOrder(r.order_id, 'xoa_tra_hang', `Xóa phiếu trả hàng ${r.code} (trả ngày ${r.return_date.split('-').reverse().join('/')})`,
    [...text, ...(trimNz(reason) ? [`Lý do: ${reason}`] : []), 'Hàng trả đã bỏ khỏi kho, doanh thu và công nợ trở lại như trước khi trả']);
  return refunds.length;
}

// Lập bù phiếu nhập cho hàng NCC / xưởng đã giao thẳng cho khách trước khi có tính năng tự nhập (chủ sổ chạy một lần).
// Đi lại các hóa đơn của từng đơn bán theo thứ tự ngày; phần giao đi vượt số đã nhận về kho (phiếu nhập thường) của dòng đặt NCC
// thì lập phiếu nhập cùng ngày hóa đơn, gắn với hóa đơn đó — y như lúc giao mà đã có tính năng. dry_run: chỉ liệt kê, không ghi.
export function backfill_direct_receipts(p) {
  const b = p.book_id;
  if (!isOwner(b)) fail('Chỉ chủ sổ được lập bù phiếu nhập');
  const dry = p.dry_run !== false;
  const orders = all(`select distinct coalesce(x.order_id, po.sales_order_id) as id from purchase_order_lines pl
    join purchase_orders po on po.id = pl.po_id and po.status = 'xac_nhan' and po.mode = 'dat' and po.book_id = ?
    left join sales_order_lines x on x.id = pl.sales_order_line_id where coalesce(x.order_id, po.sales_order_id) is not null`, b).map((r) => r.id);
  const plan = []; const skipped = [];
  for (const oid of orders) {
    const o = one(`select * from sales_orders where id = ? and status <> 'huy'`, oid);
    if (!o) continue;
    const pls = all(`select pl.id, pl.po_id, po.code as po_code, pl.product_id, pl.qty - pl.cancelled_qty as eff,
        coalesce((select sum(gl.qty) from goods_receipt_lines gl join goods_receipts g on g.id = gl.receipt_id where gl.po_line_id = pl.id and g.cancelled_at is null and g.delivery_id is null), 0) as rec
      from purchase_order_lines pl join purchase_orders po on po.id = pl.po_id and po.status = 'xac_nhan' and po.mode = 'dat'
      left join sales_order_lines x on x.id = pl.sales_order_line_id where coalesce(x.order_id, po.sales_order_id) = ?
      order by po.order_date, po.created_at, pl.line_no, pl.id`, o.id).map((l) => ({ ...l, sd: 0, auto: 0 }));
    for (const d of all(`select * from deliveries where order_id = ? order by delivery_date, created_at, id`, o.id)) {
      const hasAuto = !!one(`select 1 from goods_receipts where delivery_id = ?`, d.id);
      const byPo = new Map();
      for (const dl of all(`select product_id, sum(qty) as q from delivery_lines where delivery_id = ? group by product_id`, d.id)) {
        let left = dl.q;
        for (const c of pls.filter((l) => l.product_id === dl.product_id)) {
          if (left <= 1e-9) break;
          const inc = Math.min(left, Math.max(c.eff - c.sd, 0));
          if (inc <= 1e-9) continue;
          const auto = Math.min(c.eff, c.sd + inc) - Math.max(c.rec + c.auto, c.sd);
          c.sd += inc; left -= inc;
          if (auto <= 1e-9) continue;
          c.auto += auto;
          if (hasAuto) continue;   // hóa đơn lập sau khi có tính năng đã có phiếu nhập kèm
          const m = byPo.get(c.po_id) || { code: c.po_code, lines: new Map() }; m.lines.set(c.id, (m.lines.get(c.id) || 0) + auto); byPo.set(c.po_id, m);
        }
      }
      for (const [poId, m] of byPo) {
        const lines = [...m.lines].map(([po_line_id, qty]) => ({ po_line_id, qty: rnd(qty, 4) }));
        const item = { order: o.code, invoice: d.code, date: d.delivery_date, po: m.code, qty: rnd(lines.reduce((s, l) => s + l.qty, 0), 4) };
        if (dry) { plan.push(item); continue; }
        try {
          // mỗi phiếu một điểm lưu: phiếu nào lỗi (vd. kỳ đã khóa sổ) thì bỏ riêng phiếu đó, các phiếu khác vẫn lập
          const g = ctx.db.transaction(() => { const r = doReceive(poId, d.delivery_date, lines, `Lập bù: NCC / xưởng giao thẳng cho khách theo hóa đơn ${d.code} (đơn ${o.code})`, null, true);
            run(`update goods_receipts set delivery_id = ? where id = ?`, d.id, r.id); return r; })();
          logOrder(o.id, 'sua', `Lập bù phiếu nhập ${g.code} cho hóa đơn ${d.code}`, [`Đơn đặt NCC ${m.code}: ${item.qty} (NCC / xưởng giao thẳng cho khách)`]);
          plan.push({ ...item, receipt: g.code });
        } catch (e) { skipped.push({ ...item, reason: e.message }); }
      }
    }
  }
  return { dry_run: dry, count: plan.length, items: plan, skipped, backup_file: p.backup_file ?? null };
}

// Giá lần gần nhất đã bán cho một khách, theo từng mặt hàng: lên đơn mới cho khách quen thì tự lấy lại giá cũ.
// Bỏ qua khách lẻ (KL, nhiều người khác nhau) và đơn đã hủy / dòng đã hủy hết. Giá trả về theo đơn vị cơ bản (chưa trừ chiết khấu dòng).
export function last_prices(p) {
  const c = one(`select id, book_id, code from customers where id = ?`, p.customer_id);
  if (!c) return [];
  requirePerm(c.book_id, 'ban_hang');
  if (c.code === 'KL') return [];
  return all(`select product_id, unit_price, discount_pct, unit_name, unit_conv, order_date, order_code from (
      select l.product_id, l.unit_price, l.discount_pct, l.unit_name, l.unit_conv, o.order_date, o.code as order_code,
        row_number() over (partition by l.product_id order by o.order_date desc, o.created_at desc, l.line_no desc) as rn
      from sales_order_lines l join sales_orders o on o.id = l.order_id
      where o.customer_id = ? and o.book_id = ? and o.status <> 'huy' and l.qty - l.cancelled_qty > 0 and o.id is not ?)
    where rn = 1`, c.id, c.book_id, p.except_order_id || null);
}
