// Trả hàng theo tổng số khách đã lấy: gộp mọi đợt giao theo mặt hàng, rồi chia số trả về từng hóa đơn.
const fix = (n) => Math.round(n * 1e6) / 1e6;
const dayNo = (d) => Date.parse(`${d}T00:00:00Z`) / 864e5;

// lines: dòng hàng đã giao (v_delivery_lines) của khách. date: ngày trả; limitDays: số ngày được trả (0 = không giới hạn);
// firstDelivery / firstOrder: hóa đơn đang mở, trừ vào trước. Mỗi mặt hàng: taken = tổng đã lấy, returned = đã trả, can = còn trả được,
// lots = các đợt còn trả được theo thứ tự trừ (hóa đơn đang mở, rồi đợt lấy gần nhất trước).
export function groupTaken(lines, { date, limitDays = 0, firstDelivery, firstOrder } = {}) {
  const by = new Map();
  for (const l of lines || []) {
    if (l.order_status === 'huy') continue;
    let g = by.get(l.product_id);
    if (!g) by.set(l.product_id, g = { id: l.product_id, sku: l.sku, product_name: l.product_name, unit: l.unit, taken: 0, returned: 0, can: 0, times: new Set(), lots: [] });
    g.taken = fix(g.taken + l.qty); g.returned = fix(g.returned + l.returned_qty); g.times.add(l.delivery_id);
    const ok = l.returnable_qty > 0 && (!date || l.delivery_date <= date) && (!limitDays || !date || dayNo(date) - dayNo(l.delivery_date) <= limitDays);
    if (ok) { g.can = fix(g.can + l.returnable_qty); g.lots.push(l); }
  }
  const rank = (l) => (firstDelivery && l.delivery_id === firstDelivery ? 0 : firstOrder && l.order_id === firstOrder ? 1 : 2);
  const out = [...by.values()].map((g) => ({ ...g, times: g.times.size,
    lots: g.lots.sort((a, b) => rank(a) - rank(b) || b.delivery_date.localeCompare(a.delivery_date) || String(b.delivery_code).localeCompare(String(a.delivery_code))) }));
  return out.sort((a, b) => String(a.sku).localeCompare(String(b.sku)));
}

// Chia số trả vào các đợt; left > 0 nghĩa là nhập quá số còn trả được
export function allocReturn(lots, qty) {
  let left = Number(qty) || 0; const parts = [];
  for (const l of lots) {
    if (left <= 1e-6) break;
    const q = left >= l.returnable_qty - 1e-6 ? l.returnable_qty : fix(left);
    parts.push({ line: l, qty: q }); left = fix(left - q);
  }
  return { parts, left: Math.max(0, left) };
}
