-- =====================================================================
--  CÁC BẢNG TỔNG HỢP (VIEW) – mọi con số đều tính từ chứng từ gốc.
--  Ứng dụng đọc qua RPC q(); cột giá vốn/lợi nhuận bị ẩn nếu không có quyền.
--  Hàm tự định nghĩa (server/src/db/index.js): today(), vn_date(ts), days(a, b),
--  can_cost(book_id), ship_status_label(s), cod_status_label(s), carrier_name(c).
--  Tệp này được chạy lại mỗi lần khởi động (drop + create), không đụng dữ liệu.
-- =====================================================================

drop view if exists v_price_book_items;
drop view if exists v_price_books;
drop view if exists v_tax_invoices;
drop view if exists v_attachments;
drop view if exists v_contracts;
drop view if exists v_quotes;
drop view if exists v_drivers;
drop view if exists v_driver_trips;
drop view if exists v_audit;
drop view if exists v_order_events;
drop view if exists v_members;
drop view if exists v_bank_txns;
drop view if exists v_shipments;
drop view if exists v_kh_debts;
drop view if exists v_open_docs;
drop view if exists v_order_invoices;
drop view if exists v_doc_payments;
drop view if exists v_order_adjustments;
drop view if exists v_payments;
drop view if exists v_funds;
drop view if exists v_fund_moves;
drop view if exists v_suppliers;
drop view if exists v_expense_alloc;
drop view if exists v_expenses;
drop view if exists v_expense_recurring;
drop view if exists v_customers;
drop view if exists v_opening_debts;
drop view if exists v_paysheet_lines;
drop view if exists v_paysheets;
drop view if exists v_commission_tables;
drop view if exists v_timesheets;
drop view if exists v_work_schedules;
drop view if exists v_shifts;
drop view if exists v_employees;
drop view if exists v_bom_items;
drop view if exists v_productions;
drop view if exists v_adjustments;
drop view if exists v_stock_moves;
drop view if exists v_supplier_returns;
drop view if exists v_receipts;
drop view if exists v_purchase_order_lines;
drop view if exists v_purchase_orders;
drop view if exists v_po_line_sent;
drop view if exists v_sales_returns;
drop view if exists v_delivery_lines;
drop view if exists v_deliveries;
drop view if exists v_sales_order_lines;
drop view if exists v_sales_orders;
drop view if exists v_order_po;
drop view if exists v_order_values;
drop view if exists v_products;
drop view if exists v_incoming;
drop view if exists v_reserve_sum;
drop view if exists v_reserve;
drop view if exists v_doc_paid;
drop view if exists v_alloc_signed;
drop view if exists v_pay_signed;

-- Thanh toán còn hiệu lực, có dấu theo chiều công nợ
create view v_pay_signed as
select p.*,
  case when p.kind in ('thu_khach','tra_ncc','chi_phi') then p.amount
       when p.kind in ('hoan_khach','ncc_hoan') then -p.amount else 0 end as debt_amount
from payments p where p.voided = 0;

-- Phân bổ còn hiệu lực, có dấu (+ trả nợ/cọc, − hoàn tiền)
create view v_alloc_signed as
select a.*, p.kind, p.pay_date, p.code as pay_code, p.party_id,
  case when p.kind in ('hoan_khach','ncc_hoan') then -a.amount else a.amount end as signed_amount
from payment_allocations a join payments p on p.id = a.payment_id and p.voided = 0;

create view v_doc_paid as
select doc_id, sum(signed_amount) as paid_net, max(pay_date) as last_pay_date
from v_alloc_signed group by doc_id;

-- Hàng đang giữ cho đơn đã xác nhận nhưng chưa giao.
-- Dòng đơn gắn với đơn đặt xưởng/NCC chỉ giữ phần hàng của đơn đặt đó đã về kho.
create view v_reserve as
select l.book_id, l.order_id, l.id as order_line_id,
  coalesce(k.component_id, l.product_id) as product_id,
  (case when l.po_line_id is null then l.qty - l.cancelled_qty - l.delivered_qty
        else min(l.qty - l.cancelled_qty - l.delivered_qty,
                 max(coalesce(pl.received_qty - pl.returned_qty, 0) - l.delivered_qty, 0)) end)
    * coalesce(k.qty, 1) as qty
from sales_order_lines l
join sales_orders o on o.id = l.order_id and o.status = 'xac_nhan'
join products p on p.id = l.product_id
left join kit_items k on p.is_kit = 1 and k.kit_id = p.id
left join purchase_order_lines pl on pl.id = l.po_line_id
where l.qty - l.cancelled_qty - l.delivered_qty > 0 and p.product_type <> 'dich_vu';

create view v_reserve_sum as
select product_id, sum(qty) as reserved from v_reserve group by product_id;

-- Hàng đang về (đơn đặt NCC đã xác nhận, chưa nhận đủ)
create view v_incoming as
select pl.product_id, sum(pl.qty - pl.cancelled_qty - pl.received_qty) as incoming
from purchase_order_lines pl join purchase_orders po on po.id = pl.po_id and po.status = 'xac_nhan'
where pl.qty - pl.cancelled_qty - pl.received_qty > 0 group by pl.product_id;

-- ---------- SẢN PHẨM & TỒN KHO ----------
create view v_products as
with base as (
  select p.*, coalesce(r.reserved, 0) as reserved, coalesce(i.incoming, 0) as incoming
  from products p
  left join v_reserve_sum r on r.product_id = p.id
  left join v_incoming i on i.product_id = p.id
), hole as (
  -- Mã gốc của hàng khoan lỗ / có lỗ: cùng tên bỏ chữ "khoan … lỗ" / "có lỗ", cùng đơn vị, có khai cân hoặc quy cách
  select b.id, (select s.id from products s
      where s.book_id = b.book_id and s.id <> b.id and s.unit is b.unit and s.name not like '%lỗ%'
        and (coalesce(s.unit_weight, s.pack_weight / nullif(s.units_per_pack, 0)) > 0 or s.units_per_pack > 0)
        and s.name in (trim(substr(b.name, 1, instr(b.name, ' khoan') - 1)), trim(substr(b.name, 1, instr(b.name, ' có lỗ') - 1)),
          trim(replace(replace(replace(b.name, ' khoan 1 lỗ', ''), ' khoan lỗ', ''), ' có lỗ', '')))
      order by s.active desc, s.units_per_pack > 0 desc limit 1) as src_id
  from products b where b.name like '%lỗ%'
), kit as (
  select k.kit_id,
    floor(min(c.on_hand / k.qty)) as on_hand,
    floor(min((c.on_hand - c.reserved) / k.qty)) as available,
    sum((case when c.on_hand > 0 then c.stock_value / c.on_hand else c.last_cost end) * k.qty) as avg_cost,
    json_group_array(json_object('product_id', c.id, 'sku', c.sku, 'name', c.name, 'unit', c.unit, 'qty', k.qty,
                                 'on_hand', c.on_hand) order by c.sku) as components
  from kit_items k join base c on c.id = k.component_id group by k.kit_id
), sold as (
  -- bán 30 ngày gần nhất (đã giao, kể cả qua bộ) để ước số ngày còn đủ hàng
  select m.product_id, -sum(m.qty) as qty from stock_moves m
  where m.doc_type = 'giao' and m.move_date >= date(today(), '-29 days') group by m.product_id
), units as (
  select product_id, json_group_array(json_object('id', id, 'name', name, 'conv', conv, 'prices', json(prices), 'sell_direct', sell_direct) order by sort, conv) as units
  from product_units group by product_id
), bom as (
  select bi.product_id, json_group_array(json_object('product_id', c.id, 'sku', c.sku, 'name', c.name, 'unit', c.unit, 'qty', bi.qty)) as bom
  from bom_items bi join products c on c.id = bi.component_id group by bi.product_id
)
select b.id, b.book_id, b.sku, b.name, b.category, b.pattern, b.size, b.color, b.unit, b.image_url,
  b.price1, b.price2, b.price3, b.price4, b.price5, b.brand, b.low_stock, b.is_kit, b.active, b.note, b.created_at, b.updated_at,
  case when b.is_kit then coalesce(kit.on_hand, 0) else b.on_hand end as on_hand,
  case when b.is_kit then 0 else b.reserved end as reserved,
  case when b.is_kit then coalesce(kit.available, 0) else b.on_hand - b.reserved end as available,
  b.incoming,
  case when can_cost(b.book_id) then
    case when b.is_kit then coalesce(kit.avg_cost, 0) else case when b.on_hand > 0 then b.stock_value / b.on_hand else b.last_cost end end end as avg_cost,
  case when can_cost(b.book_id) then case when b.is_kit then 0 else b.stock_value end end as stock_value,
  case when can_cost(b.book_id) then b.fixed_cost end as fixed_cost,
  coalesce(kit.components, '[]') as components,
  (not b.is_kit and b.product_type <> 'dich_vu' and b.active and b.on_hand - b.reserved <= b.low_stock) as is_low,
  b.pack_unit, b.units_per_pack, b.pack_weight, b.unit_weight, b.material, b.norm_m2, b.norm_m,
  -- Hàng khoan lỗ / có lỗ chưa khai cân / quy cách: lấy của mã gốc (hole)
  coalesce(b.unit_weight, round(b.pack_weight / nullif(b.units_per_pack, 0), 4),
    hs.unit_weight, round(hs.pack_weight / nullif(hs.units_per_pack, 0), 4)) as weight_per_unit,
  coalesce(nullif(b.units_per_pack, 0), nullif(hs.units_per_pack, 0)) as pack_per_auto,
  case when nullif(b.units_per_pack, 0) is null and hs.units_per_pack > 0 then hs.pack_unit else b.pack_unit end as pack_unit_auto,
  b.product_type, b.product_type = 'dich_vu' as is_service, b.description, b.order_note, b.max_stock, b.location, b.width, b.length, b.dim_unit,
  b.sell_direct, b.images, b.barcode, b.warranty_months, b.maintenance_months, case when can_cost(b.book_id) then b.last_cost end as last_cost,
  case when can_cost(b.book_id) then (select g.unit_cost from goods_receipt_lines g join goods_receipts r on r.id = g.receipt_id
    where g.product_id = b.id and r.cancelled_at is null order by r.receipt_date desc, r.created_at desc limit 1) end as last_in_cost,
  coalesce(units.units, '[]') as units, coalesce(bom.bom, '[]') as bom,
  coalesce(sold.qty, 0) as sold_30d,
  case when b.is_kit or b.product_type = 'dich_vu' or coalesce(sold.qty, 0) <= 0 then null
       else cast(max(b.on_hand, 0) * 30 / sold.qty as integer) end as days_left
from base b left join kit on kit.kit_id = b.id left join hole on hole.id = b.id left join products hs on hs.id = hole.src_id
left join sold on sold.product_id = b.id
left join units on units.product_id = b.id left join bom on bom.product_id = b.id;

-- ---------- GIÁ TRỊ TỪNG ĐƠN BÁN ----------
create view v_order_values as
with l as (
  select order_id,
    sum((qty - cancelled_qty) * unit_price * (1 - discount_pct / 100.0)) as goods_gross,
    sum(qty - cancelled_qty) as eff_qty, sum(delivered_qty) as delivered_qty, sum(returned_qty) as returned_qty,
    sum(max(qty - cancelled_qty - delivered_qty, 0)) as remaining_qty,
    count(*) as line_count
  from sales_order_lines group by order_id
), d as (
  select order_id, sum(shipping_fee) as ship_billed, max(delivery_date) as last_delivery_date, min(delivery_date) as first_delivery_date, count(*) as delivery_count, sum(deposit_used) as deposit_used
  from deliveries group by order_id
), dl as (
  select d.order_id, sum(x.revenue) as goods_delivered, sum(x.cogs) as cogs_delivered
  from delivery_lines x join deliveries d on d.id = x.delivery_id group by d.order_id
), rt as (
  select r.order_id, sum(x.revenue) as returned_value, sum(x.cogs) as returned_cogs
  from sales_return_lines x join sales_returns r on r.id = x.return_id group by r.order_id
)
select o.id as order_id,
  coalesce(l.goods_gross, 0) as goods_gross,
  case when o.status = 'huy' then 0 else max(round(coalesce(l.goods_gross, 0) - o.discount), 0) end as goods_total,
  case when o.status = 'huy' then 0 else round(max(round(coalesce(l.goods_gross, 0) - o.discount), 0) * o.vat_rate / 100.0) end as vat_total,
  case when o.status = 'huy' then 0 else max(round(coalesce(l.goods_gross, 0) - o.discount), 0)
       + round(max(round(coalesce(l.goods_gross, 0) - o.discount), 0) * o.vat_rate / 100.0)
       + max(o.shipping_fee, coalesce(d.ship_billed, 0)) end as order_total,
  coalesce(l.eff_qty, 0) as eff_qty, coalesce(l.delivered_qty, 0) as delivered_qty,
  coalesce(l.returned_qty, 0) as returned_qty, coalesce(l.remaining_qty, 0) as remaining_qty,
  coalesce(l.line_count, 0) as line_count,
  coalesce(dl.goods_delivered, 0) as goods_delivered, coalesce(d.ship_billed, 0) as ship_billed,
  coalesce(rt.returned_value, 0) + round(coalesce(rt.returned_value, 0) * o.vat_rate / 100.0) as returned_value,
  round(coalesce(dl.goods_delivered, 0) * o.vat_rate / 100.0) - round(coalesce(rt.returned_value, 0) * o.vat_rate / 100.0) as vat_net,
  coalesce(dl.goods_delivered, 0) + round(coalesce(dl.goods_delivered, 0) * o.vat_rate / 100.0) + coalesce(d.ship_billed, 0)
    - coalesce(rt.returned_value, 0) - round(coalesce(rt.returned_value, 0) * o.vat_rate / 100.0) as delivered_value,
  coalesce(dl.cogs_delivered, 0) - coalesce(rt.returned_cogs, 0) as cogs_net,
  coalesce(pd.paid_net, 0) as paid_net, pd.last_pay_date,
  d.last_delivery_date, d.first_delivery_date, coalesce(d.delivery_count, 0) as delivery_count, coalesce(d.deposit_used, 0) as deposit_used
from sales_orders o
left join l on l.order_id = o.id
left join d on d.order_id = o.id
left join dl on dl.order_id = o.id
left join rt on rt.order_id = o.id
left join v_doc_paid pd on pd.doc_id = o.id;

-- Tiến độ đơn đặt riêng: tính tự động từ đơn đặt xưởng, phiếu giao và thanh toán
create view v_order_po as
select po.sales_order_id as order_id,
  count(*) as po_count,
  min(coalesce(x.remaining, 0) <= 0) as all_received,
  max(coalesce(x.received, 0) > 0) as any_received,
  group_concat(po.code || coalesce(' – ' || po.prod_step, ''), '; ' order by po.code) as po_summary,
  min(po.expected_date) as po_expected
from purchase_orders po
left join (select po_id, sum(qty - cancelled_qty - received_qty) as remaining, sum(received_qty) as received
           from purchase_order_lines group by po_id) x on x.po_id = po.id
where po.sales_order_id is not null and po.status <> 'huy'
group by po.sales_order_id;

create view v_sales_orders as
select o.id, o.book_id, o.code, o.kind, o.status, o.customer_id, c.code as customer_code, c.name as customer_name,
  c.phone as customer_phone, c.address as customer_address, c.price_tier,
  o.channel, o.order_date, o.due_date, o.staff, o.discount, o.shipping_fee, o.note, o.cancel_reason,
  o.created_at, o.confirmed_at, o.cancelled_at, o.vat_rate, o.price_book_id, o.price_level, o.pay_term, o.pay_ratio, v.vat_total, v.vat_net, v.deposit_used,
  v.goods_gross, v.goods_total, v.order_total, v.eff_qty, v.delivered_qty, v.returned_qty, v.remaining_qty, v.line_count,
  v.delivered_value, v.returned_value, v.ship_billed, v.paid_net, v.last_pay_date, v.last_delivery_date, v.first_delivery_date, v.delivery_count,
  v.order_total - v.returned_value as net_total,
  max(v.delivered_value - v.paid_net, 0) as receivable,
  max(v.paid_net - v.delivered_value, 0) as prepaid,
  v.order_total - v.returned_value - v.paid_net as remaining_to_pay,
  case when can_cost(o.book_id) then v.cogs_net end as cogs,
  case when can_cost(o.book_id) then round((v.delivered_value - v.vat_net) * (case when o.vat_rate > 0 then 1 else 1 - coalesce(json_extract(b.settings, '$.vat_rate'), 0) end)) - v.cogs_net end as gross_profit,
  case
    when o.status = 'nhap' then 'nhap'
    when o.status = 'huy' then 'da_huy'
    when v.delivered_qty = 0 then 'chua_giao'
    when v.remaining_qty > 0 then 'giao_mot_phan'
    else 'da_giao_du' end as delivery_status,
  case
    when v.paid_net > v.order_total - v.returned_value and v.paid_net > 0 then 'thua_tien'
    when v.paid_net <= 0 and v.order_total - v.returned_value > 0 then 'chua_thanh_toan'
    when v.paid_net >= v.order_total - v.returned_value then 'da_thanh_toan_du'
    when v.delivered_value = 0 then 'da_dat_coc'
    else 'thanh_toan_mot_phan' end as payment_status,
  case
    when o.status = 'nhap' then 'Mới nhận'
    when o.status = 'huy' then 'Đã hủy'
    when v.remaining_qty = 0 and v.paid_net >= v.order_total - v.returned_value then 'Hoàn tất'
    when v.remaining_qty = 0 then 'Đã giao đủ – chờ thu tiền'
    when v.delivered_qty > 0 then 'Giao một phần'
    when op.po_count > 0 and not op.all_received then 'Đang sản xuất / chờ hàng về'
    when op.po_count > 0 then 'Hàng về – chờ giao'
    else 'Đã xác nhận' end as progress,
  op.po_summary, op.po_count,
  (o.status = 'xac_nhan' and v.remaining_qty > 0 and o.due_date is not null and o.due_date < today()) as is_late,
  case when o.status = 'xac_nhan' and v.remaining_qty > 0 and o.due_date is not null then days(o.due_date, today()) end as days_to_due,
  case when v.delivered_value - v.paid_net > 0 and v.last_delivery_date is not null
       then date(v.last_delivery_date, '+' || c.credit_days || ' days') end as pay_due_date,
  case when v.delivered_value - v.paid_net > 0 and v.last_delivery_date is not null
            and date(v.last_delivery_date, '+' || c.credit_days || ' days') < today()
       then days(today(), date(v.last_delivery_date, '+' || c.credit_days || ' days')) else 0 end as overdue_days
from sales_orders o
join v_order_values v on v.order_id = o.id
join books b on b.id = o.book_id
left join customers c on c.id = o.customer_id
left join v_order_po op on op.order_id = o.id;

create view v_sales_order_lines as
select l.id, l.book_id, l.order_id, o.code as order_code, o.status as order_status, l.line_no, l.product_id,
  p.sku, p.name as product_name, p.unit, p.is_kit, p.image_url,
  l.qty, l.unit_price, l.discount_pct, l.cancelled_qty, l.delivered_qty, l.returned_qty,
  l.qty - l.cancelled_qty as eff_qty,
  max(l.qty - l.cancelled_qty - l.delivered_qty, 0) as remaining_qty,
  round((l.qty - l.cancelled_qty) * l.unit_price * (1 - l.discount_pct / 100.0)) as line_total,
  l.po_line_id, po.code as po_code, po.id as po_id, po.prod_step as po_step,
  pl.received_qty - pl.returned_qty as po_received, l.note, l.unit_name, l.unit_conv, l.custom_price, p.product_type, l.pack_note
from sales_order_lines l
join sales_orders o on o.id = l.order_id
join products p on p.id = l.product_id
left join purchase_order_lines pl on pl.id = l.po_line_id
left join purchase_orders po on po.id = pl.po_id;

create view v_deliveries as
select d.id, d.book_id, d.code, d.order_id, o.code as order_code, o.kind as order_kind, o.status as order_status, o.staff, o.channel,
  o.customer_id, c.code as customer_code, c.name as customer_name, c.phone as customer_phone,
  c.address as customer_address, d.delivery_date, d.shipping_fee, d.note, d.created_at, d.deposit_used, o.vat_rate,
  coalesce(x.revenue, 0) as goods_revenue, round(coalesce(x.revenue, 0) * o.vat_rate / 100.0) as vat,
  coalesce(x.revenue, 0) + round(coalesce(x.revenue, 0) * o.vat_rate / 100.0) + d.shipping_fee as total,
  case when can_cost(d.book_id) then x.cogs end as cogs
from deliveries d join sales_orders o on o.id = d.order_id
left join customers c on c.id = o.customer_id
left join (select delivery_id, sum(revenue) as revenue, sum(cogs) as cogs from delivery_lines group by delivery_id) x on x.delivery_id = d.id;

-- Hóa đơn HD lập từ đơn đặt hàng (mỗi phiếu giao một hóa đơn, như KiotViet), mỗi hóa đơn có số đã thu / còn nợ riêng.
-- Đã thu của hóa đơn chỉ gồm tiền thu cho đúng hóa đơn đó (payment_allocations.delivery_id, vd. khách trả lúc lập hóa đơn).
-- Tiền cọc của đơn và phiếu thu của khách ghi riêng, chỉ trừ vào tổng công nợ khách, không tự trừ vào hóa đơn nào.
-- Riêng đơn thanh toán trên hóa đơn bán hàng (pay_term 'mac_dinh') giao một lần: hóa đơn duy nhất của đơn trừ thẳng tiền cọc
-- và mọi đợt khách đã trả cho đơn (còn phải thanh toán = giá trị hóa đơn − tiền cọc − các đợt thanh toán).
-- Giá trị hóa đơn đã trừ hàng khách trả; phần chênh do làm tròn VAT theo cả đơn dồn vào hóa đơn mới nhất.
create view v_order_invoices as
with dv as (
  select d.id, d.book_id, d.code, d.order_id, d.delivery_date, d.created_at, d.deposit_used, d.shipping_fee, d.note,
    coalesce((select sum(x.revenue) from delivery_lines x where x.delivery_id = d.id), 0) as goods,
    coalesce((select sum(rl.revenue) from sales_return_lines rl join delivery_lines x on x.id = rl.delivery_line_id where x.delivery_id = d.id), 0) as goods_back,
    coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id and p.voided = 0 and p.kind = 'thu_khach'
      where a.delivery_id = d.id), 0) as paid_direct
  from deliveries d join sales_orders o on o.id = d.order_id where o.kind = 'dat_hang'
), t as (
  select dv.*, dv.goods + round(dv.goods * o.vat_rate / 100.0) + dv.shipping_fee - dv.goods_back - round(dv.goods_back * o.vat_rate / 100.0) as raw_total,
    row_number() over (partition by dv.order_id order by dv.delivery_date desc, dv.created_at desc, dv.id desc) as rn_last
  from dv join sales_orders o on o.id = dv.order_id
), t2 as (
  select t.*, case when so.pay_term = 'mac_dinh' and so.delivery_count = 1 then so.paid_net else t.paid_direct end as paid,
    t.raw_total + case when t.rn_last = 1 then so.delivered_value - sum(t.raw_total) over (partition by t.order_id) else 0 end as total
  from t join v_sales_orders so on so.id = t.order_id
)
select t2.id, t2.book_id, t2.code, t2.order_id, so.code as order_code, so.status as order_status, so.customer_id, so.customer_code, so.customer_name,
  so.customer_phone, so.staff, so.channel, so.vat_rate, t2.delivery_date, t2.created_at, t2.note, t2.shipping_fee, t2.deposit_used,
  t2.total, t2.paid, max(t2.total - t2.paid, 0) as debt, t2.rn_last = 1 as is_last,
  t2.goods_back + round(t2.goods_back * so.vat_rate / 100.0) as returned_value,
  (select coalesce(m.display_name, u.name, u.email) from deliveries dd left join users u on u.id = dd.created_by
    left join book_members m on m.user_id = dd.created_by and m.book_id = dd.book_id where dd.id = t2.id) as created_by_name,
  case when t2.total - t2.paid > 0 then date(t2.delivery_date, '+' || coalesce(c.credit_days, 0) || ' days') end as due_date,
  case when t2.total - t2.paid > 0 and date(t2.delivery_date, '+' || coalesce(c.credit_days, 0) || ' days') < today()
       then days(today(), date(t2.delivery_date, '+' || coalesce(c.credit_days, 0) || ' days')) else 0 end as overdue_days
from t2 join v_sales_orders so on so.id = t2.order_id left join customers c on c.id = so.customer_id;

create view v_delivery_lines as
select x.id, x.book_id, x.delivery_id, d.code as delivery_code, d.delivery_date, d.order_id, x.order_line_id,
  o.customer_id, o.status as order_status, case when o.kind = 'dat_hang' then d.code else o.code end as invoice_code,
  x.product_id, p.sku, p.name as product_name, p.unit, x.qty, x.returned_qty, x.qty - x.returned_qty as returnable_qty,
  x.unit_price_net, x.revenue,
  -- Đơn giá trên hóa đơn bán (sau chiết khấu dòng, chưa chia giảm giá cả đơn): giá tính tiền khi khách trả hàng
  round(sl.unit_price * (1 - sl.discount_pct / 100.0), 4) as invoice_price,
  case when can_cost(x.book_id) then x.cogs end as cogs,
  sl.unit_price, sl.discount_pct, sl.unit_conv, sl.unit_name, sl.note as line_note, sl.pack_note
from delivery_lines x join deliveries d on d.id = x.delivery_id join products p on p.id = x.product_id
join sales_order_lines sl on sl.id = x.order_line_id join sales_orders o on o.id = d.order_id;

create view v_sales_returns as
select r.id, r.book_id, r.code, r.order_id, o.code as order_code, o.kind as order_kind, o.customer_id, c.name as customer_name, c.code as customer_code,
  c.phone as customer_phone, c.address as customer_address, r.return_date, r.reason, r.note, r.fee, r.group_id,
  r.created_at, coalesce(x.revenue, 0) as revenue,
  case when can_cost(r.book_id) then x.cogs end as cogs, x.lines,
  -- Hóa đơn bị trả: đơn đặt hàng thì là hóa đơn HD lập khi giao (phiếu giao), đơn bán ngay thì chính mã đơn
  case when o.kind = 'dat_hang' then (select d.code from sales_return_lines l join delivery_lines dl on dl.id = l.delivery_line_id
    join deliveries d on d.id = dl.delivery_id where l.return_id = r.id order by d.delivery_date desc limit 1) end as invoice_code,
  case when o.kind = 'dat_hang' then (select d.id from sales_return_lines l join delivery_lines dl on dl.id = l.delivery_line_id
    join deliveries d on d.id = dl.delivery_id where l.return_id = r.id order by d.delivery_date desc limit 1) end as invoice_id,
  -- Mọi hóa đơn có hàng trong phiếu trả (một đơn đặt hàng có thể giao nhiều hóa đơn)
  case when o.kind = 'dat_hang' then (select group_concat(code, ', ') from (select distinct d.code from sales_return_lines l
    join delivery_lines dl on dl.id = l.delivery_line_id join deliveries d on d.id = dl.delivery_id where l.return_id = r.id order by d.code)) else o.code end as invoice_codes,
  -- Phiếu trả nhà cung cấp lập kèm lần khách trả này
  (select json_group_array(json_object('id', t.id, 'code', t.code, 'supplier_name', s.name,
      'value', case when can_cost(r.book_id) then (select sum(tl.value) from supplier_return_lines tl where tl.return_id = t.id) end) order by t.code)
    from supplier_returns t join suppliers s on s.id = t.supplier_id where t.sales_return_id = coalesce(r.group_id, r.id) and t.cancelled_at is null) as supplier_returns
from sales_returns r join sales_orders o on o.id = r.order_id left join customers c on c.id = o.customer_id
left join (select l.return_id, sum(l.revenue) as revenue, sum(l.cogs) as cogs,
   json_group_array(json_object('sku', p.sku, 'name', p.name, 'unit', p.unit, 'qty', l.qty, 'revenue', l.revenue, 'fee', l.fee,
     'restock', json(case when l.restock then 'true' else 'false' end))) as lines
   from sales_return_lines l join products p on p.id = l.product_id group by l.return_id) x on x.return_id = r.id;

-- ---------- MUA HÀNG ----------
-- Đã giao cho khách của từng dòng đặt NCC giữ hàng cho đơn bán: cộng mọi dòng cùng mặt hàng của đơn bán đó (đơn gộp nhiều hóa đơn
-- có nhiều dòng cùng một mặt hàng), rồi chia lần lượt cho các dòng đặt cùng mặt hàng của đơn bán theo thứ tự đặt, mỗi dòng tối đa số đặt.
create view v_po_line_sent as
with x as (
  select l.id, l.product_id, l.qty - l.cancelled_qty as eff, coalesce(sl.order_id, po.sales_order_id) as so_id, po.order_date, po.created_at, l.line_no
  from purchase_order_lines l join purchase_orders po on po.id = l.po_id and po.status <> 'huy'
  left join sales_order_lines sl on sl.id = l.sales_order_line_id
  where coalesce(sl.order_id, po.sales_order_id) is not null
), d as (
  select sl.order_id, sl.product_id, sum(sl.delivered_qty) as dq
  from sales_order_lines sl join sales_orders so on so.id = sl.order_id and so.status <> 'huy'
  where sl.order_id in (select so_id from x) group by sl.order_id, sl.product_id
), y as (
  select x.id, x.eff, coalesce(d.dq, 0) as dq,
    coalesce(sum(x.eff) over (partition by x.so_id, x.product_id order by x.order_date, x.created_at, x.line_no, x.id
      rows between unbounded preceding and 1 preceding), 0) as prev
  from x left join d on d.order_id = x.so_id and d.product_id = x.product_id
)
select id as po_line_id, max(min(eff, dq - prev), 0) as so_delivered_qty from y;

create view v_purchase_orders as
with l as (
  select pl.po_id, sum((qty - cancelled_qty) * unit_cost) as order_total, sum(qty - cancelled_qty) as eff_qty,
    sum((qty - cancelled_qty) * (coalesce(unit_price, unit_cost) - discount)) as goods_total,
    sum(received_qty) as received_qty, sum(returned_qty) as returned_qty,
    sum(max(qty - cancelled_qty - received_qty, 0)) as remaining_qty, count(*) as line_count,
    -- Tiến độ giao của đơn đặt: đã giao = số lớn hơn giữa đã nhận từ NCC và đã xuất cho khách; còn phải giao = đặt − đã giao
    sum(min(max(received_qty, coalesce(s.so_delivered_qty, 0)), qty - cancelled_qty)) as sent_qty,
    sum(max(qty - cancelled_qty - max(received_qty, coalesce(s.so_delivered_qty, 0)), 0)) as open_qty
  from purchase_order_lines pl left join v_po_line_sent s on s.po_line_id = pl.id group by pl.po_id
), r as (
  select g.po_id, sum(x.value) as received_value, max(g.receipt_date) as last_receipt_date
  from goods_receipt_lines x join goods_receipts g on g.id = x.receipt_id where g.cancelled_at is null group by g.po_id
), rt as (
  select s.po_id, sum(x.value) as returned_value, count(distinct s.id) as return_count
  from supplier_return_lines x join supplier_returns s on s.id = x.return_id where s.cancelled_at is null and s.po_id is not null group by s.po_id
), base as (
  select po.*, coalesce(l.order_total, 0) as l_total, coalesce(l.goods_total, 0) as goods_total, coalesce(rt.return_count, 0) as return_count, coalesce(l.eff_qty, 0) as eff_qty, coalesce(l.received_qty, 0) as received_qty,
    coalesce(l.returned_qty, 0) as returned_qty, coalesce(l.remaining_qty, 0) as remaining_qty, coalesce(l.line_count, 0) as line_count,
    coalesce(l.sent_qty, 0) as sent_qty, coalesce(l.open_qty, 0) as open_qty,
    coalesce(r.received_value, 0) - coalesce(rt.returned_value, 0) as received_value, coalesce(rt.returned_value, 0) as returned_value,
    coalesce(pd.paid_net, 0) as paid_net, r.last_receipt_date
  from purchase_orders po
  left join l on l.po_id = po.id left join r on r.po_id = po.id left join rt on rt.po_id = po.id
  left join v_doc_paid pd on pd.doc_id = po.id
)
select po.id, po.book_id, po.code, po.kind, po.mode, po.status, po.supplier_id, s.code as supplier_code, s.name as supplier_name,
  s.phone as supplier_phone, po.discount, po.invoice_no, po.created_by, u.name as created_by_name, po.return_count,
  case when po.status = 'huy' then 0 else round(po.goods_total) end as goods_total, po.order_date, coalesce(po.expected_date, so.due_date) as expected_date, po.prod_step, po.prod_step_at, po.sales_order_id,
  po.src_order_id, po.src_delivery_id,
  so.code as sales_order_code, sc.name as sales_customer_name, po.note, po.cancel_reason, po.created_at,
  case when po.status = 'huy' then 0 else round(po.l_total) end as order_total,
  po.eff_qty, po.received_qty, po.returned_qty, po.remaining_qty, po.line_count, po.sent_qty, po.open_qty,
  po.received_value, po.paid_net, po.last_receipt_date,
  max(po.received_value - po.paid_net, 0) as payable,
  max(po.paid_net - po.received_value, 0) as prepaid,
  case when po.status = 'huy' then 0 else round(po.l_total) end - po.returned_value as net_total,
  case when po.status = 'huy' then 0 else round(po.l_total) end - po.returned_value - po.paid_net as remaining_to_pay,
  case
    when po.status = 'nhap' then 'nhap'
    when po.status = 'huy' then 'da_huy'
    when po.received_qty = 0 then 'chua_nhan'
    when po.remaining_qty > 0 then 'nhan_mot_phan'
    else 'da_nhan_du' end as receive_status,
  case
    when po.status = 'nhap' then 'Nháp'
    when po.status = 'huy' then 'Đã hủy'
    when po.remaining_qty = 0 then 'Đã nhận đủ'
    when po.received_qty > 0 then 'Đã nhận một phần' || coalesce(' · ' || po.prod_step, '')
    else coalesce(po.prod_step, 'Đã đặt – chờ hàng') end as progress,
  case
    when po.status = 'nhap' then 'Phiếu tạm'
    when po.status = 'huy' then 'Đã hủy'
    when po.mode = 'nhap' then 'Đã nhập hàng'
    when po.remaining_qty = 0 then 'Hoàn thành'
    when po.received_qty > 0 then 'Nhập một phần'
    else 'Đã xác nhận NCC' end as status_label,
  case when po.status = 'xac_nhan' and po.open_qty > 0 then days(today(), po.order_date) end as wait_days,
  (po.status = 'xac_nhan' and po.open_qty > 0 and coalesce(po.expected_date, so.due_date) < today()) as is_late,
  case when po.received_value - po.paid_net > 0 and po.last_receipt_date is not null
       then date(po.last_receipt_date, '+' || s.credit_days || ' days') end as pay_due_date,
  case when po.received_value - po.paid_net > 0 and po.last_receipt_date is not null
            and date(po.last_receipt_date, '+' || s.credit_days || ' days') < today()
       then days(today(), date(po.last_receipt_date, '+' || s.credit_days || ' days')) else 0 end as overdue_days
from base po
left join suppliers s on s.id = po.supplier_id
left join users u on u.id = po.created_by
left join sales_orders so on so.id = po.sales_order_id
left join customers sc on sc.id = so.customer_id;

create view v_purchase_order_lines as
select l.id, l.book_id, l.po_id, po.code as po_code, l.line_no, l.product_id, p.sku, p.name as product_name, p.unit,
  l.qty, l.unit_cost, coalesce(l.unit_price, l.unit_cost) as unit_price, l.discount, coalesce(l.unit_price, l.unit_cost) - l.discount as price_net,
  round((l.qty - l.cancelled_qty) * (coalesce(l.unit_price, l.unit_cost) - l.discount)) as goods_total, l.cancelled_qty, l.received_qty, l.returned_qty, l.qty - l.cancelled_qty as eff_qty,
  max(l.qty - l.cancelled_qty - l.received_qty, 0) as remaining_qty,
  round((l.qty - l.cancelled_qty) * l.unit_cost) as line_total, l.sales_order_line_id, so.code as sales_order_code, l.note, l.unit_name, l.unit_conv,
  -- Đã giao cho khách của đơn bán giữ hàng này (cùng mặt hàng, xem v_po_line_sent); số còn phải giao của dòng đặt trừ số lớn hơn giữa
  -- đã nhận từ NCC và đã giao cho khách (xưởng giao thẳng cho khách thì chỉ ghi giao ở đơn bán)
  coalesce(s.so_delivered_qty, 0) as so_delivered_qty,
  max(l.qty - l.cancelled_qty - max(l.received_qty, coalesce(s.so_delivered_qty, 0)), 0) as open_qty
from purchase_order_lines l join purchase_orders po on po.id = l.po_id join products p on p.id = l.product_id
left join sales_order_lines sl on sl.id = l.sales_order_line_id left join sales_orders so on so.id = sl.order_id
left join v_po_line_sent s on s.po_line_id = l.id;

create view v_receipts as
select g.id, g.book_id, g.code, g.po_id, po.code as po_code, po.mode as po_mode, po.status as po_status, po.invoice_no,
  po.supplier_id, s.code as supplier_code, s.name as supplier_name, g.receipt_date, g.note, g.created_at, g.created_by, u.name as created_by_name,
  g.cancelled_at, g.cancel_reason, case when g.cancelled_at is null then 'Đã nhập hàng' else 'Đã hủy' end as status_label, g.delivery_id,
  x.value, x.qty, x.returned_qty, x.lines, po.kind as po_kind, s.phone as supplier_phone,
  dv.code as delivery_code, dv.order_id as delivery_order_id, so.code as sales_order_code
from goods_receipts g join purchase_orders po on po.id = g.po_id left join suppliers s on s.id = po.supplier_id
left join users u on u.id = g.created_by
left join deliveries dv on dv.id = g.delivery_id left join sales_orders so on so.id = coalesce(dv.order_id, po.sales_order_id)
left join (select l.receipt_id, sum(l.value) as value, sum(l.qty) as qty, sum(l.returned_qty) as returned_qty,
    json_group_array(json_object('id', l.id, 'sku', p.sku, 'name', p.name, 'unit', p.unit,
    'qty', l.qty, 'unit_cost', l.unit_cost, 'value', l.value, 'returned_qty', l.returned_qty, 'product_id', l.product_id, 'po_line_id', l.po_line_id) order by p.sku) as lines
  from goods_receipt_lines l join products p on p.id = l.product_id group by l.receipt_id) x on x.receipt_id = g.id;

create view v_supplier_returns as
select r.id, r.book_id, r.code, r.po_id, po.code as po_code, r.supplier_id, s.code as supplier_code, s.name as supplier_name,
  r.return_date, r.reason, r.note, r.created_at, r.created_by, u.name as created_by_name, r.discount, r.sales_return_id,
  r.cancelled_at, r.cancel_reason, case when r.cancelled_at is null then 'Đã trả hàng' else 'Đã hủy' end as status_label,
  r.refund_payment_id, rp.code as refund_code, case when rp.voided = 0 then rp.amount else 0 end as refunded,
  x.goods_total, x.value, x.qty, x.lines,
  case when can_cost(r.book_id) then x.cost_value end as cost_value
from supplier_returns r left join purchase_orders po on po.id = r.po_id left join suppliers s on s.id = r.supplier_id
left join users u on u.id = r.created_by left join payments rp on rp.id = r.refund_payment_id
left join (select l.return_id, sum(l.value) as value, sum(l.qty) as qty, round(sum(l.qty * l.unit_price)) as goods_total, sum(l.cost_value) as cost_value,
    json_group_array(json_object('id', l.id, 'product_id', l.product_id, 'sku', p.sku, 'name', p.name, 'unit', p.unit, 'qty', l.qty,
      'unit_price', l.unit_price, 'unit_cost', case when can_cost(l.book_id) then l.unit_cost end, 'value', l.value, 'receipt_line_id', l.receipt_line_id)) as lines
  from supplier_return_lines l join products p on p.id = l.product_id group by l.return_id) x on x.return_id = r.id;

-- ---------- SỔ KHO ----------
create view v_stock_moves as
select m.id, m.book_id, m.product_id, p.sku, p.name as product_name, p.unit, m.move_date, m.qty, m.balance_qty,
  case when can_cost(m.book_id) then m.value end as value,
  case when can_cost(m.book_id) then m.unit_cost end as unit_cost,
  case when can_cost(m.book_id) then m.balance_value end as balance_value,
  m.doc_type,
  case m.doc_type when 'dau_ky' then 'Tồn đầu kỳ' when 'nhap' then 'Nhập hàng' when 'tra_ncc' then 'Trả nhà cung cấp'
    when 'giao' then 'Giao hàng (bán)' when 'tra_hang' then 'Khách trả hàng' when 'dieu_chinh' then 'Điều chỉnh kho'
    when 'san_xuat' then case when m.qty > 0 then 'Sản xuất (thành phẩm)' else 'Sản xuất (xuất nguyên liệu)' end
    when 'chenh_lech' then 'Chênh lệch giá vốn' when 'danh_gia_lai' then 'Đánh giá lại tồn kho' when 'sua_gia_von' then 'Sửa giá vốn' else m.doc_type end as doc_label,
  m.doc_id, m.doc_code, m.line_id, m.note, m.created_at,
  coalesce(so.code, po.code) as order_code, so.id as order_id, po.id as po_id, coalesce(c.name, s.name) as party_name, sa.reason as adj_reason
from stock_moves m join products p on p.id = m.product_id
left join deliveries d on m.doc_type = 'giao' and d.id = m.doc_id
left join sales_returns sr on m.doc_type = 'tra_hang' and sr.id = m.doc_id
left join sales_orders so on so.id = coalesce(d.order_id, sr.order_id)
left join customers c on c.id = so.customer_id
left join goods_receipts g on m.doc_type = 'nhap' and g.id = m.doc_id
left join supplier_returns spr on m.doc_type = 'tra_ncc' and spr.id = m.doc_id
left join purchase_orders po on po.id = coalesce(g.po_id, spr.po_id)
left join suppliers s on s.id = coalesce(po.supplier_id, spr.supplier_id)
left join stock_adjustments sa on m.doc_type in ('dieu_chinh','dau_ky') and sa.id = m.doc_id;

create view v_adjustments as
select a.id, a.book_id, a.code, a.adj_date, a.reason,
  case a.reason when 'dau_ky' then 'Tồn đầu kỳ' when 'vo' then 'Hàng vỡ' when 'loi' then 'Hàng lỗi'
    when 'that_thoat' then 'Thất thoát / mất' when 'kiem_ke' then 'Kiểm kê chênh lệch'
    when 'hang_tra_loi' then 'Hàng khách trả bị lỗi (không nhập lại)' when 'noi_bo' then 'Xuất dùng nội bộ' else 'Khác' end as reason_label,
  a.note, a.purpose, a.created_at, a.created_by, u.name as created_by_name,
  case when can_cost(a.book_id) then x.value end as value, x.lines
from stock_adjustments a left join users u on u.id = a.created_by
left join (select l.adjustment_id, sum(l.value) as value, json_group_array(json_object('sku', p.sku, 'name', p.name, 'unit', p.unit, 'qty', l.qty_delta,
    'value', case when can_cost(l.book_id) then l.value end) order by p.sku) as lines
  from stock_adjustment_lines l join products p on p.id = l.product_id group by l.adjustment_id) x on x.adjustment_id = a.id;

create view v_productions as
select x.id, x.book_id, x.code, x.prod_date, x.product_id, p.sku, p.name, p.unit, x.qty, x.note, x.created_at,
  case when can_cost(x.book_id) then x.value end as value,
  case when can_cost(x.book_id) then x.value / x.qty end as unit_cost,
  (select json_group_array(json_object('product_id', l.product_id, 'sku', q.sku, 'name', q.name, 'unit', q.unit, 'qty', l.qty,
      'value', case when can_cost(l.book_id) then l.value end) order by q.sku)
    from production_lines l join products q on q.id = l.product_id where l.production_id = x.id) as lines
from productions x join products p on p.id = x.product_id;

create view v_bom_items as
select b.book_id, b.product_id, b.component_id, b.qty, p.sku, p.name, p.unit, p.on_hand
from bom_items b join products p on p.id = b.component_id;

-- ---------- KHÁCH HÀNG & CÔNG NỢ ----------
create view v_opening_debts as
select d.id, d.book_id, d.code, d.party_type, d.party_id, coalesce(c.name, s.name) as party_name, coalesce(c.code, s.code) as party_code,
  d.amount, d.debt_date, d.due_date, d.note, d.created_at, coalesce(pd.paid_net, 0) as paid_net,
  d.amount - coalesce(pd.paid_net, 0) as remaining,
  case when d.amount - coalesce(pd.paid_net, 0) > 0 and d.due_date < today() then days(today(), d.due_date) else 0 end as overdue_days
from opening_debts d
left join customers c on d.party_type = 'kh' and c.id = d.party_id
left join suppliers s on d.party_type = 'ncc' and s.id = d.party_id
left join v_doc_paid pd on pd.doc_id = d.id;

create view v_customers as
with od as (
  select party_id, sum(amount) as opening, sum(max(remaining, 0)) filter (where overdue_days > 0) as overdue,
    max(overdue_days) as max_overdue
  from v_opening_debts where party_type = 'kh' group by party_id
), so as (
  select customer_id, sum(delivered_value) as delivered,
    sum(order_total) filter (where status = 'xac_nhan' and remaining_qty > 0) as open_value,
    count(*) filter (where status = 'xac_nhan' and remaining_qty > 0) as open_orders,
    sum(receivable) filter (where overdue_days > 0) as overdue, max(overdue_days) as max_overdue,
    sum(delivered_value) filter (where status <> 'huy') as total_bought, max(order_date) as last_order_date
  from v_sales_orders group by customer_id
), pay as (
  select party_id, sum(debt_amount) as paid from v_pay_signed where party_type = 'kh' group by party_id
), t as (
  select c.*, coalesce(od.opening, 0) as opening, coalesce(so.delivered, 0) as delivered, coalesce(pay.paid, 0) as paid,
    coalesce(od.opening, 0) + coalesce(so.delivered, 0) - coalesce(pay.paid, 0) as balance,
    coalesce(od.overdue, 0) + coalesce(so.overdue, 0) as overdue_raw,
    max(coalesce(od.max_overdue, 0), coalesce(so.max_overdue, 0)) as max_overdue_days,
    coalesce(so.open_orders, 0) as open_orders, coalesce(so.open_value, 0) as open_value,
    coalesce(so.total_bought, 0) as total_bought, so.last_order_date,
    -- Không còn dữ liệu sau khi ngắt dữ liệu: khách tạo trước lần ngắt gần nhất mà sổ không còn đơn, phiếu thu / chi, nợ đầu kỳ, báo giá nào.
    -- Ẩn ở trang Khách hàng / Nhóm khách, vẫn chọn được khi lập đơn, báo giá, phiếu thu…
    case when so.customer_id is null and pay.party_id is null and od.party_id is null
      and not exists (select 1 from quotes q where q.customer_id = c.id)
      and exists (select 1 from data_archives a where a.book_id = c.book_id and a.created_at >= c.created_at) then 1 else 0 end as dormant
  from customers c left join od on od.party_id = c.id left join so on so.customer_id = c.id left join pay on pay.party_id = c.id
)
select id, book_id, code, name, phone, address, contact, kind, price_tier, credit_days, credit_limit, note, active, created_at, extra, stage,
  opening, delivered, paid, balance, max(balance, 0) as receivable, max(-balance, 0) as prepaid,
  min(overdue_raw, max(balance, 0)) as overdue, max_overdue_days, open_orders, open_value, total_bought, last_order_date,
  owner_ids, supplier_id, coalesce((select sum(pm.points) from point_moves pm where pm.customer_id = t.id), 0) as points, dormant
from t;

create view v_expenses as
select e.id, e.book_id, e.code, e.exp_date, e.category, e.description, e.amount, e.supplier_id, s.name as supplier_name,
  e.settled_payment_id, sp.code as settled_payment_code, e.voided, e.void_reason, e.note, e.created_at, e.invoice_no,
  case when e.settled_payment_id is not null or e.split_of is not null then e.amount else coalesce(pd.paid_net, 0) end as paid,
  case when e.voided then 0 when e.settled_payment_id is not null or e.split_of is not null then 0 else e.amount - coalesce(pd.paid_net, 0) end as unpaid,
  e.expense_group, e.alloc_months,
  case when e.alloc_months > 1 then date(e.exp_date, 'start of month', '+' || (e.alloc_months - 1) || ' months') end as alloc_end,
  coalesce(e.pl_amount, e.amount) as pl_amount, e.split, e.split_of, po.code as split_of_code, pb.short_name as split_of_book, pb.name as split_of_book_name,
  e.recur_id, e.recur_month
from expenses e left join suppliers s on s.id = e.supplier_id left join payments sp on sp.id = e.settled_payment_id
left join v_doc_paid pd on pd.doc_id = e.id
left join expenses po on po.id = e.split_of left join books pb on pb.id = po.book_id;

-- Chi phí định kỳ: lần ghi gần nhất và ngày ghi kế tiếp (ngày hẹn quá số ngày của tháng → ngày cuối tháng)
create view v_expense_recurring as
with t as (
  select r.*, f.name as fund_name,
    (select max(e.recur_month) from expenses e where e.recur_id = r.id) as last_month,
    (select count(*) from expenses e where e.recur_id = r.id and e.voided = 0) as runs,
    (select coalesce(sum(e.amount), 0) from expenses e where e.recur_id = r.id and e.voided = 0) as total
  from expense_recurring r left join funds f on f.id = r.fund_id
), n as (
  select t.*, case when last_month is null or last_month < start_month then start_month
    else strftime('%Y-%m', date(last_month || '-01', '+1 month')) end as next_month from t
)
select n.*, case when n.end_month is not null and n.next_month > n.end_month then null
  else min(date(n.next_month || '-01', '+' || (n.day - 1) || ' days'), date(n.next_month || '-01', '+1 month', '-1 day')) end as next_date
from n;

-- Chi phí chia theo tháng: phần 1 tính vào ngày phát sinh, các phần sau vào ngày 1 của tháng kế tiếp; phần cuối nhận số lẻ
create view v_expense_alloc as
with recursive g(i) as (select 0 union all select i + 1 from g where i < 59)
select e.book_id, e.id as expense_id, e.code, e.category, coalesce(e.expense_group, 'Quản lý & khác') as expense_group, e.description,
  s.name as supplier_name, e.alloc_months, g.i + 1 as part_no,
  case when g.i = 0 then e.exp_date else date(e.exp_date, 'start of month', '+' || g.i || ' months') end as alloc_date,
  case when g.i < e.alloc_months - 1 then round(coalesce(e.pl_amount, e.amount) / e.alloc_months)
       else coalesce(e.pl_amount, e.amount) - round(coalesce(e.pl_amount, e.amount) / e.alloc_months) * (e.alloc_months - 1) end as amount
from expenses e
join g on g.i < e.alloc_months
left join suppliers s on s.id = e.supplier_id
where e.voided = 0 and coalesce(e.pl_amount, e.amount) > 0;

create view v_suppliers as
with od as (
  select party_id, sum(amount) as opening, sum(max(remaining, 0)) filter (where overdue_days > 0) as overdue,
    max(overdue_days) as max_overdue
  from v_opening_debts where party_type = 'ncc' group by party_id
), po as (
  select supplier_id, sum(received_value) as received, sum(payable) filter (where overdue_days > 0) as overdue,
    max(overdue_days) as max_overdue, count(*) filter (where status = 'xac_nhan' and remaining_qty > 0) as open_pos,
    max(order_date) as last_order_date
  from v_purchase_orders group by supplier_id
), ex as (
  select supplier_id, sum(amount) as amount from expenses where supplier_id is not null and voided = 0 group by supplier_id
), rs as (
  select r.supplier_id, sum(l.value) as amount from supplier_return_lines l join supplier_returns r on r.id = l.return_id
  where r.po_id is null and r.cancelled_at is null group by r.supplier_id
), pay as (
  select party_id, sum(debt_amount) as paid from v_pay_signed where party_type = 'ncc' group by party_id
), t as (
  select s.*, coalesce(od.opening, 0) as opening, coalesce(po.received, 0) + coalesce(ex.amount, 0) - coalesce(rs.amount, 0) as received, coalesce(pay.paid, 0) as paid,
    coalesce(od.opening, 0) + coalesce(po.received, 0) + coalesce(ex.amount, 0) - coalesce(rs.amount, 0) - coalesce(pay.paid, 0) as balance,
    coalesce(od.overdue, 0) + coalesce(po.overdue, 0) as overdue_raw,
    max(coalesce(od.max_overdue, 0), coalesce(po.max_overdue, 0)) as max_overdue_days,
    coalesce(po.open_pos, 0) as open_pos, po.last_order_date
  from suppliers s left join od on od.party_id = s.id left join po on po.supplier_id = s.id
  left join ex on ex.supplier_id = s.id left join rs on rs.supplier_id = s.id left join pay on pay.party_id = s.id
)
select id, book_id, code, name, phone, address, contact, credit_days, note, active, created_at,
  opening, received, paid, balance, max(balance, 0) as payable, max(-balance, 0) as prepaid,
  min(overdue_raw, max(balance, 0)) as overdue, max_overdue_days, open_pos, last_order_date
from t;

-- ---------- QUỸ TIỀN ----------
create view v_fund_moves as
select p.book_id, p.fund_id, p.pay_date, case when p.direction = 'thu' then p.amount - p.fee else -p.amount end as amount, p.id as payment_id
from payments p where p.voided = 0
union all
select p.book_id, p.to_fund_id, p.pay_date, p.amount, p.id from payments p where p.voided = 0 and p.direction = 'chuyen';

create view v_funds as
select f.id, f.book_id, f.name, f.opening_balance, f.sort, f.active, f.account_owner,
  f.opening_balance + coalesce((select sum(amount) from v_fund_moves m where m.fund_id = f.id), 0) as balance
from funds f;

create view v_payments as
select p.id, p.book_id, p.code, p.pay_date, p.kind,
  case p.kind when 'thu_khach' then 'Thu tiền khách hàng' when 'hoan_khach' then 'Hoàn tiền cho khách'
    when 'tra_ncc' then 'Trả tiền nhà cung cấp' when 'ncc_hoan' then 'Nhà cung cấp hoàn tiền' when 'chi_phi' then 'Chi phí'
    when 'thu_khac' then 'Thu khác' when 'chi_khac' then 'Chi khác' when 'gop_von' then 'Chủ góp vốn'
    when 'rut_von' then 'Chủ rút vốn' when 'chuyen_quy' then 'Chuyển quỹ' end as kind_label,
  p.direction, p.fund_id, f.name as fund_name, p.to_fund_id, tf.name as to_fund_name, p.party_type, p.party_id,
  coalesce(c.name, s.name) as party_name, coalesce(c.code, s.code) as party_code,
  p.amount, p.fee, case when p.direction = 'thu' then p.amount - p.fee else p.amount end as cash_amount,
  p.method, p.note, p.voided, p.void_reason, p.voided_at, p.created_at, p.ref_no, p.created_by, p.edit_log,
  (select coalesce(m.display_name, u.name, u.email) from users u left join book_members m on m.user_id = u.id and m.book_id = p.book_id where u.id = p.created_by) as created_by_name,
  coalesce(x.allocated, 0) as allocated, p.amount - coalesce(x.allocated, 0) as unallocated, x.allocations
from payments p join funds f on f.id = p.fund_id left join funds tf on tf.id = p.to_fund_id
left join customers c on p.party_type = 'kh' and c.id = p.party_id
left join suppliers s on p.party_type = 'ncc' and s.id = p.party_id
left join (select a.payment_id, sum(a.amount) as allocated, json_group_array(json_object('doc_type', a.doc_type, 'doc_id', a.doc_id, 'amount', a.amount,
     'delivery_id', a.delivery_id, 'doc_code', coalesce(dl.code, so.code, po.code, e.code, od.code))) as allocations
   from payment_allocations a
   left join sales_orders so on a.doc_type = 'don_ban' and so.id = a.doc_id
   left join deliveries dl on dl.id = a.delivery_id
   left join purchase_orders po on a.doc_type = 'don_mua' and po.id = a.doc_id
   left join expenses e on a.doc_type = 'chi_phi' and e.id = a.doc_id
   left join opening_debts od on a.doc_type = 'no_dau_ky' and od.id = a.doc_id
   group by a.payment_id) x on x.payment_id = p.id;

-- Các khoản thanh toán gắn với 1 chứng từ (để xem trong chi tiết đơn)
-- purpose: tiền của đơn là đặt cọc ('coc') hay khách chuyển thêm ('thanh_toan'). Khoản ghi trước khi có phân loại:
-- gắn hóa đơn HD hoặc thu từ ngày giao đầu tiên trở đi là thanh toán, thu trước đó là đặt cọc.
create view v_doc_payments as
select a.book_id, a.doc_id, a.doc_type, a.payment_id, p.code, p.pay_date, p.kind, a.amount, a.signed_amount, f.name as fund_name, p.method, p.note, p.ref_no,
  a.delivery_id, (select d.code from deliveries d where d.id = a.delivery_id) as invoice_code,
  coalesce(a.purpose, case when a.delivery_id is not null or a.doc_type <> 'don_ban' then 'thanh_toan'
    when p.pay_date < coalesce((select min(d.delivery_date) from deliveries d where d.order_id = a.doc_id), '9999-12-31') then 'coc'
    else 'thanh_toan' end) as purpose
from v_alloc_signed a join payments p on p.id = a.payment_id join funds f on f.id = p.fund_id;

-- Cấn trừ tiền cọc / quyết toán của đơn thanh toán theo tiến độ giao hàng
create view v_order_adjustments as
select x.*, case x.kind when 'can_tru_coc' then 'Cấn trừ tiền cọc' else 'Quyết toán' end as kind_label, u.name as created_by_name
from order_adjustments x left join users u on u.id = x.created_by;

-- Chứng từ còn mở của 1 đối tượng (gợi ý phân bổ khi thu/chi)
create view v_open_docs as
select book_id, 'don_ban' as doc_type, id as doc_id, code, order_date as doc_date, customer_id as party_id, 'kh' as party_type,
  net_total as total, delivered_value as due_now, paid_net, net_total - paid_net as remaining_total,
  case when kind = 'dat_hang' then 0 else delivered_value - paid_net end as remaining_due, pay_due_date as due_date, status,
  coalesce(first_delivery_date, order_date) as debt_date
from v_sales_orders where status <> 'nhap' or paid_net <> 0
union all
-- Đơn đặt hàng: phần nợ nằm ở từng hóa đơn HD lập khi giao (như KiotViet), đơn đặt chỉ còn nhận tiền cọc
select book_id, 'hoa_don', id, code, delivery_date, customer_id, 'kh', total, total, paid, debt, debt, due_date, order_status, delivery_date
from v_order_invoices
union all
select book_id, 'don_mua', id, code, order_date, supplier_id, 'ncc', net_total, received_value, paid_net, net_total - paid_net,
  received_value - paid_net, pay_due_date, status, order_date
from v_purchase_orders
union all
select book_id, 'no_dau_ky', id, code, debt_date, party_id, party_type, amount, amount, paid_net, remaining, remaining, due_date, 'xac_nhan', debt_date
from v_opening_debts
union all
select book_id, 'chi_phi', id, code, exp_date, supplier_id, case when supplier_id is null then null else 'ncc' end,
  amount, amount, paid, unpaid, unpaid, null, case when voided then 'huy' else 'xac_nhan' end, exp_date
from v_expenses where settled_payment_id is null and split_of is null;

-- Công nợ khách theo từng chứng từ, tính cả tiền khách đã trả mà chưa gắn vào chứng từ cụ thể (báo cáo công nợ / tuổi nợ,
-- danh sách hóa đơn của khách, hóa đơn của đơn). Số đã gắn thật ở v_open_docs giữ nguyên (dùng khi lập phiếu thu, phân bổ).
-- 1) Tiền của chính đơn đặt hàng chưa gắn hóa đơn HD nào (tiền cọc, các đợt khách trả cho đơn) trừ vào hóa đơn của đơn đó, cũ nhất trước.
-- 2) Tiền còn dư của khách (phiếu thu không gắn đơn, cọc dư, điều chỉnh giảm nợ…) trừ tiếp vào mọi chứng từ còn nợ, cũ nhất trước,
--    để tổng còn nợ theo chứng từ đúng bằng nợ hiện tại của khách.
create view v_kh_debts as
with docs as (
  select o.*, case when o.doc_type = 'hoa_don' then (select d.order_id from deliveries d where d.id = o.doc_id) end as order_id,
    case when o.doc_type = 'hoa_don' then (select d.created_at from deliveries d where d.id = o.doc_id) end as created_at
  from v_open_docs o where o.party_type = 'kh' and o.status <> 'huy' and o.doc_type in ('don_ban', 'hoa_don', 'no_dau_ky')
), inv as (
  select d.doc_id, d.order_id, max(d.remaining_due, 0) as owe, sum(d.paid_net) over (partition by d.order_id) as inv_paid,
    sum(max(d.remaining_due, 0)) over (partition by d.order_id order by d.doc_date, d.created_at, d.doc_id rows unbounded preceding) as cum
  from docs d where d.doc_type = 'hoa_don'
), l1 as (
  select i.doc_id, min(i.owe, max(max(so.paid_net - i.inv_paid, 0) - (i.cum - i.owe), 0)) as c1
  from inv i join v_sales_orders so on so.id = i.order_id
), d1 as (
  select d.*, coalesce(l1.c1, 0) as c1, max(d.remaining_due, 0) - coalesce(l1.c1, 0) as left1
  from docs d left join l1 on l1.doc_id = d.doc_id
), d2 as (
  select d1.*, sum(d1.left1) over (partition by d1.party_id) as owe_all,
    sum(d1.left1) over (partition by d1.party_id order by d1.debt_date, d1.doc_date, d1.code, d1.doc_id rows unbounded preceding) as cum
  from d1
), d3 as (
  select d2.*, min(d2.left1, max(max(d2.owe_all - coalesce(c.receivable, 0), 0) - (d2.cum - d2.left1), 0)) as c2
  from d2 left join v_customers c on c.id = d2.party_id
)
select book_id, doc_type, doc_id, code, doc_date, debt_date, party_id, party_type, order_id, total, due_now, paid_net, remaining_due, remaining_total,
  due_date, status, c1 + c2 as credited, paid_net + c1 + c2 as paid_all, left1 - c2 as debt_left
from d3;

create view v_members as
select m.book_id, m.user_id, u.email, m.role, m.perms, m.display_name, m.created_at
from book_members m join users u on u.id = m.user_id;

create view v_audit as
select a.id, a.book_id, a.user_id, coalesce(m.display_name, u.email) as user_name, a.at, a.table_name, a.op, a.row_id,
  coalesce(json_extract(a.new_data, '$.code'), json_extract(a.old_data, '$.code'),
           json_extract(a.new_data, '$.sku'), json_extract(a.old_data, '$.sku')) as doc_code,
  a.old_data, a.new_data
from audit_log a left join users u on u.id = a.user_id
left join book_members m on m.user_id = a.user_id and m.book_id = a.book_id;

create view v_order_events as
select e.id, e.book_id, e.order_id, e.at, e.user_id, coalesce(m.display_name, u.name, u.email) as user_name, e.action, e.summary, e.detail
from order_events e left join users u on u.id = e.user_id
left join book_members m on m.user_id = e.user_id and m.book_id = e.book_id;

-- ---------- VẬN ĐƠN & TIỀN VỀ ----------
create view v_shipments as
select s.id, s.book_id, s.code, s.order_id, o.code as order_code, o.customer_id, c.name as customer_name, c.phone as customer_phone,
  o.channel, s.delivery_id, d.code as delivery_code, s.carrier, carrier_name(s.carrier) as carrier_name, s.tracking_no, s.status,
  s.driver_id, dr.code as driver_code, dr.name as driver_name, dr.phone as driver_phone, dr.plate as driver_plate,
  ship_status_label(s.status) as status_label,
  s.status_at, s.status_detail, s.cod_amount, s.ship_fee, s.cod_status, cod_status_label(s.cod_status) as cod_status_label,
  s.cod_settled_at, s.receiver_name, s.receiver_phone, s.receiver_address, s.note, s.tracking_registered_at, s.last_sync_at,
  s.created_at, s.updated_at,
  s.status in ('giao_thanh_cong','da_hoan','da_huy') as is_final,
  s.status in ('giao_that_bai','dang_hoan','da_hoan','su_co') as has_problem,
  days(today(), vn_date(s.status_at)) as days_in_status,
  (select count(*) from shipment_events e where e.shipment_id = s.id) as event_count,
  (select coalesce(json_group_array(json_object('at', e.ev_at, 'status', e.status, 'label', ship_status_label(e.status),
     'detail', e.detail, 'location', e.location, 'source', e.source) order by e.ev_at desc, e.id desc), '[]')
     from shipment_events e where e.shipment_id = s.id) as events,
  (select coalesce(json_group_array(p.code), '[]') from payments p where p.id in (select value from json_each(s.cod_payment_ids))) as cod_payment_codes,
  o.status = 'huy' as order_cancelled
from shipments s join sales_orders o on o.id = s.order_id
left join customers c on c.id = o.customer_id left join deliveries d on d.id = s.delivery_id left join drivers dr on dr.id = s.driver_id;

create view v_bank_txns as
select b.id as book_id, t.id, t.provider, t.ext_id, t.account_no, t.amount, t.direction, t.content, t.txn_at, t.ref, t.counter_name,
  t.book_id is not null as assigned, t.status, t.match_note, t.order_id, o.code as order_code, c.name as customer_name,
  t.payment_ids, (select coalesce(json_group_array(p.code), '[]') from payments p where p.id in (select value from json_each(t.payment_ids))) as payment_codes,
  t.handled_at, t.received_at, coalesce(m.display_name, u.email) as handled_by_name
from bank_txns t
join books b on b.id = t.book_id or (t.book_id is null and b.id in (select value from json_each(t.candidate_books)))
left join sales_orders o on o.id = t.order_id left join customers c on c.id = o.customer_id
left join users u on u.id = t.handled_by left join book_members m on m.user_id = t.handled_by and m.book_id = b.id;

-- ---------- LÁI XE ----------
create view v_driver_trips as
select t.id, t.book_id, t.code, t.order_id, o.code as order_code, c.name as customer_name, t.delivery_id, d.code as delivery_code, t.shipment_id, sh.code as shipment_code,
  t.driver_id, r.name as driver_name, r.phone as driver_phone, r.plate, t.trip_date, t.amount, t.payer, t.collect, t.note, t.expense_id, t.created_at,
  coalesce(e.amount, 0) as payable_total, coalesce(e.paid, 0) as paid, coalesce(e.unpaid, 0) as unpaid
from driver_trips t join drivers r on r.id = t.driver_id
left join sales_orders o on o.id = t.order_id left join customers c on c.id = o.customer_id
left join deliveries d on d.id = t.delivery_id left join shipments sh on sh.id = t.shipment_id left join v_expenses e on e.id = t.expense_id;

create view v_drivers as
select r.id, r.book_id, r.code, r.name, r.phone, r.plate, r.id_no, r.note, r.active, r.created_at,
  coalesce(x.trips, 0) as trips, coalesce(x.total, 0) as total, coalesce(x.paid, 0) as paid, coalesce(x.unpaid, 0) as unpaid
from drivers r left join (select driver_id, count(*) as trips, sum(payable_total) as total, sum(paid) as paid, sum(unpaid) as unpaid
  from v_driver_trips group by driver_id) x on x.driver_id = r.id;

-- ---------- BÁO GIÁ · HỢP ĐỒNG · TỆP ĐÍNH KÈM · HÓA ĐƠN THUẾ ----------
create view v_quotes as
select q.id, q.book_id, q.code, q.quote_date, q.status, q.template, q.customer_id, q.customer_name, q.address, q.site, q.profile_id, q.body, q.total,
  q.order_id, o.code as order_code, q.created_at, q.updated_at, days(today(), q.quote_date) as age_days
from quotes q left join sales_orders o on o.id = q.order_id;

create view v_contracts as
select k.id, k.book_id, k.code, k.order_id, k.sign_date, k.profile_id, k.rep_name, k.rep_title, k.tax_code, k.transport_included,
  k.ship_unit, k.ship_fee_note, k.ship_payer, k.ship_plan, k.advance_amount, k.advance_note, k.advance_date, k.reconciled_at, k.terms, k.note, k.created_at,
  k.kind, k.fields, k.body_html is not null as has_body, k.gdoc_url,
  o.code as order_code, o.status as order_status, o.customer_id, o.customer_name, o.customer_phone, o.customer_address, o.order_total, o.net_total, o.vat_rate, o.vat_total,
  o.goods_total, o.delivered_value, o.paid_net, o.remaining_to_pay, o.eff_qty, o.delivered_qty, o.remaining_qty, o.delivery_count, o.progress, o.delivery_status, o.payment_status,
  case when o.status = 'huy' then 'huy'
       when o.remaining_qty = 0 and o.paid_net >= o.net_total then 'hoan_tat'
       when k.reconciled_at is not null then 'cho_thanh_toan'
       when o.delivered_qty > 0 then 'dang_giao'
       else 'moi_ky' end as contract_status,
  max(k.advance_amount - o.paid_net, 0) as advance_short,
  (select count(*) from attachments a where a.ref_type = 'contract' and a.ref_id = k.id) as file_count
from contracts k join v_sales_orders o on o.id = k.order_id;

create view v_attachments as
select id, book_id, ref_type, ref_id, name, mime, size, created_at from attachments;

create view v_tax_invoices as
select t.id, t.book_id, t.direction, t.inv_no, t.inv_date, t.party_name, t.party_tax, t.profile_id, t.amount, t.vat_rate, t.vat_amount,
  t.amount + t.vat_amount as total, t.supplier_id, t.order_id, o.code as order_code, t.category, t.note, t.voided, t.created_at
from tax_invoices t left join sales_orders o on o.id = t.order_id;

-- ---------- NHÂN VIÊN ----------
-- Cách tính lương chỉ chủ cửa hàng xem được
create view v_employees as
select e.id, e.book_id, e.code, e.name, e.phone, e.id_no, e.title, e.dept, e.address, e.start_date, e.user_id, u.email as user_email, u.status as user_status,
  e.active, e.note, e.created_at, case when can_payroll(e.book_id) then e.pay end as pay,
  case when m.role = 'owner' then 1 else coalesce(json_extract(m.perms, '$.quan_ly_luong') in (1, 'true'), 0) end as payroll_admin
from employees e left join users u on u.id = e.user_id left join book_members m on m.book_id = e.book_id and m.user_id = e.user_id;

create view v_shifts as select * from shifts;

create view v_work_schedules as
select w.book_id, w.employee_id, w.shift_id, w.weekday, s.name as shift_name, s.start_time, s.end_time
from work_schedules w join shifts s on s.id = w.shift_id;

create view v_timesheets as
select t.*, e.code as employee_code, e.name as employee_name, s.name as shift_name, s.start_time, s.end_time,
  case t.status when 'di_lam' then 'Đủ công' when 'nua_ngay' then 'Nửa ngày' when 'nghi_phep' then 'Nghỉ có phép, có lương' else 'Nghỉ có phép, không lương' end as status_label
from timesheets t join employees e on e.id = t.employee_id left join shifts s on s.id = t.shift_id;

create view v_commission_tables as
select c.*, (select count(*) from employees e where e.book_id = c.book_id and json_extract(e.pay, '$.commission_id') = c.id) as employees
from commission_tables c;

create view v_paysheet_lines as
select l.id, l.paysheet_id, l.book_id, l.employee_id, e.code as employee_code, e.name as employee_name, e.title,
  l.base, l.ot, l.bonus, l.commission, l.allowance, l.deduction, l.adjust, l.total, l.breakdown, l.expense_id,
  coalesce(x.paid, 0) as paid, case when l.expense_id is null then l.total else coalesce(x.unpaid, 0) end as unpaid
from paysheet_lines l join employees e on e.id = l.employee_id left join v_expenses x on x.id = l.expense_id;

create view v_paysheets as
select s.*, count(l.id) as employees, coalesce(sum(l.total), 0) as total, coalesce(sum(l.paid), 0) as paid,
  case when s.status = 'huy' then 0 else coalesce(sum(l.unpaid), 0) end as unpaid,
  case s.status when 'tam' then 'Tạm tính' when 'chot' then 'Đã chốt' else 'Đã hủy' end as status_label
from paysheets s left join v_paysheet_lines l on l.paysheet_id = s.id group by s.id;

-- ---------- BẢNG GIÁ CÓ TÊN ----------
create view v_price_books as
select b.id, b.book_id, b.name, b.valid_from, b.valid_to, b.active, b.formula, b.allow_others, b.warn_others, b.cust_groups, b.user_ids,
  b.created_at, b.updated_at, (select count(*) from price_book_items i where i.price_book_id = b.id) as item_count,
  (b.active and (b.valid_from is null or b.valid_from <= today()) and (b.valid_to is null or b.valid_to >= today())) as in_effect
from price_books b;

create view v_price_book_items as
select i.price_book_id, b.book_id, i.product_id, i.price, p.sku, p.name as product_name, p.unit
from price_book_items i join price_books b on b.id = i.price_book_id join products p on p.id = i.product_id;
