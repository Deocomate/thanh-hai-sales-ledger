import { OrderShipments } from './Shipping.jsx';
import { QrBox } from './SettingsExtra.jsx';
import { orderTransferContent } from '../lib/vietqr.js';
import { CARRIERS, carrier as carrierInfo, lastCarrier, rememberCarrier } from '../lib/carriers.js';
import { DriverSelect } from '../components/DriverSelect.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import { useApp, useQ, useAction } from '../lib/store.jsx';
import { money, moneyD, qty as fq, dmy, dayTime, todayVN, match, pct } from '../lib/format.js';
import { useProducts, useCustomers, useFunds, tierPrice, productLabel, productSub, KIND_LABEL, usePriceBooks } from '../lib/lookups.js';
import { exportXlsx } from '../lib/excel.js';
import { useKhCredits, withCredit } from '../lib/kh-debts.js';
import { packing, packSpec, weightOf, fmtKg } from '../lib/docs/model.js';
import { packView } from '../lib/book-profile.js';
import { useTimeFilter, TimeFilter, useStatusFilter, StatusFilter } from '../components/DocFilters.jsx';
import { HoverCard } from '../components/HoverCard.jsx';
import { QuickSource } from './OrderSource.jsx';
import { ChannelSelect, channelOptions } from '../components/ChannelSelect.jsx';
import { reserveTab } from './Documents.jsx';
import {
  Btn, Icon, Pill, StatusPill, DELIVERY, PAYMENT, Field, Input, TextArea, Select, DateInput, NumInput, Check, Tabs, Search, Loading,
  ErrorBox, Note, Table, Modal, ConfirmBtn, Picker, KV, Section, Empty, ListPage, FilterBox, RadioList, InlineDetail,
} from '../components/ui.jsx';
import { VatReminder } from '../components/VatReminder.jsx';
import { OrderDocsPanel } from './OrderDocs.jsx';
import { OrderDocMenu, OrderDocLauncher } from '../components/DocMenu.jsx';
import { SaleDetail, PurchaseFromInvoice } from './OrderInvoice.jsx';
import { PAY_TERMS, payTermLabel } from '../lib/pay-term.js';
import { OrderLedger } from './OrderLedger.jsx';
import { SupplierReturnPlan } from '../components/SupplierReturnPlan.jsx';
import { groupTaken, allocReturn } from '../lib/return-alloc.js';

// ===================== DANH SÁCH ĐƠN BÁN =====================
// Như KiotViet: Hóa đơn gồm hóa đơn bán ngay và các hóa đơn lập khi xử lý đơn đặt hàng (mỗi đợt giao một hóa đơn HD…);
// bản thân đơn đặt hàng xem riêng ở trang Đặt hàng.
// Lọc theo thời gian (mặc định Tháng này) và trạng thái (mặc định bỏ Đã hủy).
const INVOICE_STATUS = [
  { value: 'nhap', label: 'Phiếu tạm', test: (o) => o.status === 'nhap' },
  { value: 'cho_giao', label: 'Chờ giao', test: (o) => o.status === 'xac_nhan' && o.remaining_qty > 0 },
  { value: 'xong', label: 'Hoàn thành', test: (o) => o.status === 'xac_nhan' && !(o.remaining_qty > 0) },
  { value: 'huy', label: 'Đã hủy', test: (o) => o.status === 'huy' },
];
const PAY_FILTER = {
  debt: (o) => o.receivable > 0,
  paid: (o) => o.status !== 'huy' && !(o.receivable > 0) && o.payment_status !== 'thua_tien',
  refund: (o) => o.payment_status === 'thua_tien' && (o.status === 'huy' || o.remaining_qty === 0),
};
const invoiceDate = (o) => o.order_date;
// Hóa đơn HD lập từ đơn đặt hàng (phiếu giao) đưa về cùng dạng dòng với hóa đơn bán ngay; mỗi hóa đơn có số đã thu / còn nợ riêng như KiotViet
export const orderInvoiceRow = (x) => ({ ...x, row_id: 'dl-' + x.id, from_order: true, doc_type: 'hoa_don', doc_id: x.id, order_date: x.delivery_date,
  status: x.order_status === 'huy' ? 'huy' : 'xac_nhan', remaining_qty: 0, discount: 0, order_total: x.total, delivered_value: x.total, paid_net: x.paid,
  receivable: x.debt, remaining_to_pay: x.debt, prepaid: 0,
  payment_status: x.debt <= 0 ? 'da_thanh_toan_du' : x.paid > 0 ? 'thanh_toan_mot_phan' : 'chua_thanh_toan' });
export function SalesPage() {
  const { open, can, settings } = useApp();
  const time = useTimeFilter('month');
  const status = useStatusFilter(INVOICE_STATUS);
  const [pay, setPay] = useState('');
  const [search, setSearch] = useState('');
  const [channel, setChannel] = useState('');
  const [openId, setOpenId] = useState(null); // hóa đơn đang xổ chi tiết ngay trong bảng (như KiotViet)
  const { data, error } = useQ('sales_orders', [['kind', 'neq', 'dat_hang']], 'created_at desc', 5000);
  const fromOrders = useQ('order_invoices', [], 'created_at desc', 5000);
  // Tiền khách đã trả chưa gắn hóa đơn (tiền cọc / trả theo đơn, phiếu thu chung) trừ vào hóa đơn cũ nhất trước
  const cr = useKhCredits();
  const invoices = useMemo(() => [...(data || []).filter((o) => o.kind !== 'dat_hang').map((o) => withCredit({ ...o, row_id: o.id }, cr.map.get(o.id))),
    ...(fromOrders.data || []).map((x) => withCredit(orderInvoiceRow(x), cr.map.get(x.id)))], [data, fromOrders.data, cr.map]);
  // Lọc được cả kênh đã bỏ khỏi Cài đặt nhưng còn gắn trên hóa đơn cũ
  const channelList = useMemo(() => channelOptions(settings, invoices.map((o) => o.channel)), [settings.channels, invoices]);
  const inTime = useMemo(() => invoices.filter((o) => time.inRange(invoiceDate(o))
    && (!channel || o.channel === channel) && match(`${o.code} ${o.customer_name} ${o.customer_code || ''} ${o.customer_phone || ''} ${o.note || ''}`, search)), [invoices, time.time, channel, search]);
  // Xếp theo ngày bán (mới nhất trước), cùng ngày thì theo giờ lập
  const rows = useMemo(() => inTime.filter((o) => status.pass(o) && (!pay || PAY_FILTER[pay](o)))
    .sort((a, b) => invoiceDate(b).localeCompare(invoiceDate(a)) || String(b.created_at).localeCompare(String(a.created_at))), [inTime, status.sel, pay]);
  const count = (f) => inTime.filter((o) => status.pass(o) && f(o)).length;
  const cols = [
    { key: 'code', label: 'Mã hóa đơn', render: (o) => <><span className="strong">{o.code}</span>{o.from_order && <div className="cell-sub">từ {o.order_code}</div>}</> },
    { key: 'time', label: 'Thời gian', className: 'nowrap', render: (o) => dayTime(o.order_date, o.created_at) },
    { key: 'kh', label: 'Mã KH', render: (o) => o.customer_code || '' },
    { key: 'customer', label: 'Khách hàng', className: 'col-clip', render: (o) => <span title={o.customer_name}>{o.customer_name}</span> },
    { key: 'disc', label: 'Giảm giá', align: 'right', render: (o) => money(o.discount || 0) },
    { key: 'total', label: 'Khách cần trả', align: 'right', render: (o) => money(o.order_total) },
    { key: 'paid', label: 'Khách đã trả', align: 'right', render: (o) => <>{money(o.paid_net)}{o.from_order && o.deposit_used > 0 && <div className="cell-sub">trừ cọc {money(o.deposit_used)}</div>}</> },
    { key: 'due', label: 'Còn nợ', align: 'right', render: (o) => (o.receivable > 0 ? <span className={o.overdue_days > 0 ? 'bad strong' : 'strong'}>{money(o.receivable)}</span> : o.prepaid > 0 ? <span className="muted small">cọc {money(o.prepaid)}</span> : '') },
    { key: 'ps', label: 'Thanh toán', render: (o) => {
      const pill = <StatusPill map={PAYMENT} value={o.payment_status} />;
      const editable = can('thu_tien') && o.status !== 'nhap' && (o.status !== 'huy' || o.payment_status === 'thua_tien');
      return editable ? <HoverCard label={`Thanh toán đơn ${o.code}`} trigger={pill}>{({ close }) => <QuickPayment order={o} close={close} />}</HoverCard> : pill;
    } },
  ];
  const sum = (k) => rows.reduce((s, o) => s + (o[k] || 0), 0);
  return (
    <ListPage title="Hóa đơn"
      filters={<>
        <TimeFilter filter={time} />
        <StatusFilter filter={status} rows={inTime} />
        <FilterBox title="Thanh toán">
          <RadioList value={pay} onChange={setPay} options={[
            { value: '', label: 'Tất cả' },
            { value: 'debt', label: 'Khách còn nợ', count: count(PAY_FILTER.debt) },
            { value: 'paid', label: 'Đã thanh toán đủ' },
            { value: 'refund', label: 'Cần hoàn tiền', count: count(PAY_FILTER.refund) },
          ]} />
        </FilterBox>
        {channelList.length > 0 && <FilterBox title="Kênh bán"><Select value={channel} onChange={setChannel} options={channelList} placeholder="Mọi kênh bán" aria-label="Kênh bán" /></FilterBox>}
      </>}
      search={<Search value={search} onChange={setSearch} placeholder="Tìm mã đơn, khách, SĐT…" />}
      actions={<>
        <Btn icon="dl" onClick={() => exportXlsx('don-ban.xlsx', [{ name: 'Đơn bán', rows, columns: [
          { key: 'code', label: 'Mã đơn' }, { key: 'order_date', label: 'Ngày', type: 'date' }, { key: 'customer_name', label: 'Khách hàng' }, { key: 'channel', label: 'Kênh' },
          { key: 'order_total', label: 'Tổng đơn' }, { key: 'delivered_value', label: 'Đã giao (doanh thu)' }, { key: 'paid_net', label: 'Đã thu' }, { key: 'receivable', label: 'Còn nợ' },
          { key: 'prepaid', label: 'Trả trước' }, { key: 'delivery_status', label: 'Giao hàng', get: (o) => DELIVERY[o.delivery_status]?.[0] }, { key: 'payment_status', label: 'Thanh toán', get: (o) => PAYMENT[o.payment_status]?.[0] }] }])}>Xuất Excel</Btn>
        {can('ban_hang') && <Btn kind="primary" icon="plus" onClick={() => open('order-form', {})}>Tạo hóa đơn</Btn>}
      </>}>
      <ErrorBox error={error || fromOrders.error} />
      <Table columns={cols} rows={data && fromOrders.data ? rows : null} rowKey="row_id" onRow={(o) => setOpenId((x) => (x === o.row_id ? null : o.row_id))} rowClass={(o) => (o.is_late || o.overdue_days > 0 ? 'row-late' : '')}
        expandKey={openId} expand={(o) => <InlineDetail><SaleDetail orderId={o.id} deliveryId={o.from_order ? o.id : null} onClose={() => setOpenId(null)} /></InlineDetail>}
        foot={rows.length ? { code: `${rows.length} đơn`, disc: money(sum('discount')), total: money(sum('order_total')), paid: money(sum('paid_net')), due: money(sum('receivable')) } : null}
        empty={time.from ? 'Không có hóa đơn nào trong khoảng thời gian này. Chọn "Toàn thời gian" ở bộ lọc Thời gian để xem các tháng khác.' : 'Không có hóa đơn phù hợp'} />
    </ListPage>
  );
}

// ---------- Sửa nhanh ngay trên danh sách hóa đơn ----------
// Thu tiền / hoàn tiền: chọn thu đủ hoặc gõ số thu một phần, chọn quỹ (nhớ quỹ dùng lần trước) rồi lưu một phiếu gắn vào đơn.
export const QUICK_FUND_KEY = 'gomsu.quick_fund';
export const readFund = () => { try { return localStorage.getItem(QUICK_FUND_KEY) || ''; } catch (e) { return ''; } };
function QuickPayment({ order: o, close }) {
  const { open, bookId } = useApp();
  const funds = useFunds();
  const { run, busy } = useAction();
  const refund = o.payment_status === 'thua_tien';
  const full = refund ? Math.max(o.paid_net - o.delivered_value, 0) : Math.max(o.remaining_to_pay, 0);
  // Đơn giao dở: số nợ của phần hàng đã giao nhỏ hơn số còn phải trả cả đơn → gợi ý thu đúng phần này
  const owedNow = !refund && o.receivable > 0 && o.receivable < full ? o.receivable : 0;
  const chips = [...(owedNow ? [['Phần đã giao', owedNow]] : []),
    ...[0.3, 0.5, 0.7].map((f) => [`${f * 100}%`, Math.round((full * f) / 1000) * 1000])].filter(([, v]) => v > 0);
  const [mode, setMode] = useState('full');
  const [amount, setAmount] = useState(null);
  const [fund, setFund] = useState(readFund);
  useEffect(() => {
    if (funds.data?.length && !funds.data.some((f) => f.id === fund)) setFund(funds.data[0].id);
  }, [funds.data]);
  const amt = mode === 'full' ? full : Number(amount) || 0;
  const tooMuch = amt > full;
  const kind = refund ? 'hoan_khach' : 'thu_khach';
  const submit = async () => {
    if (!(amt > 0) || tooMuch || !fund) return;
    try { localStorage.setItem(QUICK_FUND_KEY, fund); } catch (e) { /* bỏ qua */ }
    const tab = reserveTab();
    const r = await run('create_payment', { kind, date: todayVN(), fund_id: fund, party_id: o.customer_id, amount: amt,
      allocations: [{ doc_type: o.doc_type || 'don_ban', doc_id: o.doc_id || o.id, amount: amt }] }, (x) => `${refund ? 'Đã hoàn' : 'Đã thu'} ${money(amt)} đ – phiếu ${x.code}`);
    if (!r) { tab.cancel(); return; }
    close();
    // Phiếu thu / chi theo mẫu mở ở tab mới để sửa thông tin và tải PDF
    const doc = { kind: 'payment', id: r.id, type: 'phieu_thu' };
    if (!tab.go({ book: bookId, ...doc })) open('doc', doc);
  };
  const openFull = () => { close(); open('payment', { kind, party_id: o.customer_id, alloc: { doc_type: o.doc_type || 'don_ban', doc_id: o.doc_id || o.id, code: o.code, amount: full } }); };
  return (
    <div className="qe">
      <div className="qe-head"><b>{refund ? 'Hoàn tiền cho khách' : 'Thu tiền'}</b><span className="muted small">{o.code} · {o.customer_name}</span></div>
      <div className="qe-sum">
        <span>Tổng đơn</span><b>{money(o.order_total)}</b>
        <span>Đã thu</span><b>{money(o.paid_net)}</b>
        {owedNow > 0 && <><span>Nợ phần hàng đã giao</span><b>{money(owedNow)}</b></>}
        <span>{refund ? 'Thu dư cần hoàn' : owedNow > 0 ? 'Còn phải thu cả đơn' : 'Còn phải thu'}</span><b className={refund ? 'bad' : 'warn'}>{money(full)}</b>
      </div>
      {full > 0 ? (
        <>
          <div className="seg" role="radiogroup">
            <button type="button" role="radio" aria-checked={mode === 'full'} className={mode === 'full' ? 'on' : ''} onClick={() => setMode('full')}>{refund ? 'Hoàn đủ' : 'Thu đủ'}</button>
            <button type="button" role="radio" aria-checked={mode === 'part'} className={mode === 'part' ? 'on' : ''} onClick={() => setMode('part')}>{refund ? 'Hoàn một phần' : 'Thu một phần'}</button>
          </div>
          {mode === 'part' && (
            <div className="qe-anim" onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}>
              <NumInput value={amount} onChange={setAmount} min={0} max={full} placeholder={`Tối đa ${money(full)}`} autoFocus aria-label="Số tiền" />
              <div className="qe-chips">{chips.map(([l, v]) => <button type="button" key={l} className={Number(amount) === v ? 'on' : ''} title={`${money(v)} đ`} onClick={() => setAmount(v)}>{l}</button>)}</div>
              {tooMuch && <div className="field-err">Vượt quá {money(full)} đ</div>}
            </div>
          )}
          <Select value={fund} onChange={setFund} options={(funds.data || []).map((f) => ({ value: f.id, label: f.name }))} aria-label={refund ? 'Chi từ quỹ' : 'Thu vào quỹ'} />
          <Btn kind="primary" icon={refund ? 'out' : 'in'} busy={busy} disabled={!(amt > 0) || tooMuch || !fund} onClick={submit}>
            {refund ? 'Hoàn' : 'Thu'} {amt > 0 ? money(amt) + ' đ' : ''}</Btn>
        </>
      ) : <div className="good small strong">Đơn đã thu đủ.</div>}
      <button type="button" className="link-btn small" onClick={openFull}>Mở phiếu đầy đủ (ngày, ghi chú, phí…)</button>
    </div>
  );
}

// Thu luôn số khách còn nợ ngay sau một đợt giao: đọc lại đơn để lấy số nợ mới rồi lập phiếu thu gắn vào đơn.
// Trả về phiếu thu vừa lập ({ id, code, amount }) hoặc null khi khách không còn nợ.
async function collectAfterDelivery(rpc, order, { date, fund, code }) {
  const [o2] = await rpc('q', { view: 'sales_orders', filters: [['id', 'eq', order.id]] });
  const due = o2?.receivable || 0;
  if (!(due > 0)) return null;
  const p = await rpc('create_payment', { request_id: crypto.randomUUID?.() || String(Date.now()), kind: 'thu_khach', date, fund_id: fund, party_id: order.customer_id, amount: due,
    allocations: [{ doc_type: 'don_ban', doc_id: order.id, amount: due }], note: 'Thu khi giao ' + code });
  return { ...p, amount: due };
}

// Giao hàng: xác nhận phiếu tạm; giao đủ phần còn lại một lần bấm, hoặc giao một phần bằng cách sửa số lượng từng dòng ngay trong khung.
// Ngày giao, phí vận chuyển, vận đơn… thì mở hộp thoại giao hàng đầy đủ.
function QuickDelivery({ order: o, close }) {
  const { open, can, rpc, toast, refresh, bookId } = useApp();
  const { run, busy } = useAction();
  const canCollect = can('thu_tien');
  const funds = useFunds(canCollect);
  const [collect, setCollect] = useState(false);
  const [fund, setFund] = useState(readFund);
  const [collecting, setCollecting] = useState(false);
  useEffect(() => {
    if (funds.data?.length && !funds.data.some((f) => f.id === fund)) setFund(funds.data[0].id);
  }, [funds.data]);
  const lines = useQ('sales_order_lines', [['order_id', 'eq', o.id]], 'line_no', 200, o.status === 'xac_nhan' && o.remaining_qty > 0);
  const open0 = useMemo(() => (lines.data || []).filter((l) => l.remaining_qty > 0), [lines.data]);
  const [mode, setMode] = useState('full');
  const [qtys, setQtys] = useState({});
  useEffect(() => { setQtys(Object.fromEntries(open0.map((l) => [l.id, l.remaining_qty]))); }, [open0]);
  const todo = mode === 'full' ? open0.map((l) => ({ order_line_id: l.id, qty: l.remaining_qty }))
    : open0.map((l) => ({ order_line_id: l.id, qty: Math.min(Number(qtys[l.id]) || 0, l.remaining_qty) })).filter((x) => x.qty > 0);
  const total = todo.reduce((s, x) => s + x.qty, 0);
  const deliver = async () => {
    if (!total || collecting) return;
    // Mở sẵn tab mới ngay lúc bấm; giao xong chuyển tab đó tới phiếu giao (và phiếu thu nếu thu luôn)
    const tab = reserveTab();
    const date = todayVN();
    const r = await run('deliver', { order_id: o.id, date, shipping_fee: Math.max(0, o.shipping_fee - o.ship_billed), note: null, deposit_used: 0, lines: todo },
      (x) => `${total >= o.remaining_qty ? 'Đã giao đủ' : 'Đã giao một phần'} đơn ${o.code} – phiếu ${x.code}${x.receipts?.length ? ' · tự lập phiếu nhập ' + x.receipts.join(', ') + ' (NCC giao thẳng)' : ''}`);
    if (!r) { tab.cancel(); return; }
    let pay = null;
    if (collect && fund) {
      setCollecting(true);
      try {
        try { localStorage.setItem(QUICK_FUND_KEY, fund); } catch (e) { /* bỏ qua */ }
        pay = await collectAfterDelivery(rpc, o, { date, fund, code: r.code });
        if (pay) toast(`Đã thu ${money(pay.amount)} đ – phiếu ${pay.code}`);
        refresh();
      } catch (e) { toast('Đã giao nhưng chưa thu được tiền: ' + e.message, 'err'); } finally { setCollecting(false); }
    }
    close();
    const doc = { kind: 'delivery', id: r.id, type: pay ? 'phieu_thu' : 'bien_ban', pay: pay?.id };
    if (!tab.go({ book: bookId, ...doc })) open('doc', doc);
  };
  const pct0 = o.eff_qty > 0 ? Math.min(100, (o.delivered_qty / o.eff_qty) * 100) : 0;
  return (
    <div className="qe">
      <div className="qe-head"><b>Giao hàng</b><span className="muted small">{o.code} · {o.customer_name}</span></div>
      {o.status === 'nhap' ? (
        <>
          <div className="small muted">Phiếu tạm chưa trừ kho. Xác nhận đơn để giữ hàng và giao.</div>
          <Btn kind="primary" busy={busy} onClick={async () => { if (await run('confirm_sales_order', { id: o.id }, (r) => (r.warnings?.length ? 'Đã xác nhận. Lưu ý: ' + r.warnings.join('; ') : 'Đã xác nhận đơn'))) close(); }}>Xác nhận đơn</Btn>
        </>
      ) : (
        <>
          {o.eff_qty > 0 && <div className="qe-prog"><div className="prog grow"><i style={{ width: `${pct0}%` }} /></div><span className="small">Đã giao <b>{fq(o.delivered_qty)}</b> / {fq(o.eff_qty)}</span></div>}
          {o.remaining_qty > 0 ? (
            <>
              <div className="seg" role="radiogroup">
                <button type="button" role="radio" aria-checked={mode === 'full'} className={mode === 'full' ? 'on' : ''} onClick={() => setMode('full')}>Giao đủ</button>
                <button type="button" role="radio" aria-checked={mode === 'part'} className={mode === 'part' ? 'on' : ''} onClick={() => setMode('part')}>Giao một phần</button>
              </div>
              {mode === 'part' && (
                <div className="qe-anim qe-lines" onKeyDown={(e) => { if (e.key === 'Enter') deliver(); }}>
                  {!lines.data ? <Loading /> : open0.map((l, i) => (
                    <div className="qe-line" key={l.id}>
                      <div className="qe-line-name"><div className="ellipsis" title={`${l.sku} · ${l.product_name}`}>{l.product_name}</div><div className="cell-sub">còn {fq(l.remaining_qty)} {l.unit}</div></div>
                      <NumInput money={false} stepper min={0} max={l.remaining_qty} value={qtys[l.id]} onChange={(v) => setQtys((s) => ({ ...s, [l.id]: v }))}
                        autoFocus={i === 0} aria-label={`Giao lần này: ${l.product_name}`} />
                    </div>
                  ))}
                </div>
              )}
              {canCollect && (
                <div className="qe-collect">
                  <Check checked={collect} onChange={setCollect}>Thu luôn tiền khách còn nợ sau lần giao này</Check>
                  {collect && <Select value={fund} onChange={setFund} options={(funds.data || []).map((f) => ({ value: f.id, label: f.name }))} aria-label="Thu vào quỹ" />}
                </div>
              )}
              <Btn kind="primary" icon="truck" busy={busy || collecting || (!lines.data && !lines.error)} disabled={!total || (collect && !fund)} onClick={deliver}>
                {mode === 'full' ? `Giao đủ phần còn lại (${fq(o.remaining_qty)})` : `Giao ${fq(total)}${total ? '' : ' – nhập số lượng'}`}{collect ? ' & thu tiền' : ''}</Btn>
              <button type="button" className="link-btn small" onClick={() => { close(); open('deliver', { order: o }); }}>Mở phiếu giao đầy đủ (ngày, phí ship, vận đơn…)</button>
            </>
          ) : <>
            <div className="good small strong">Đã giao đủ{o.delivery_count > 1 ? ` trong ${o.delivery_count} đợt` : ''}.</div>
            <button type="button" className="link-btn small" onClick={() => { close(); open('order', { id: o.id }); }}>Giao nhầm? Mở đơn để sửa hoặc hủy đợt giao…</button>
          </>}
          {o.delivered_value > 0 && <button type="button" className="link-btn small" onClick={() => { close(); open('return', { order: o }); }}>Khách trả hàng…</button>}
        </>
      )}
    </div>
  );
}

// ===================== ĐƠN ĐẶT RIÊNG (bảng tiến độ) =====================
// Như KiotViet: mặc định là danh sách lọc theo thời gian (Tháng này) và trạng thái (bỏ Hoàn thành, Đã hủy); bảng tiến độ là kiểu xem phụ.
const ORDER_STATUS = [
  { value: 'nhap', label: 'Phiếu tạm', test: (o) => o.status === 'nhap' },
  { value: 'xac_nhan', label: 'Đã xác nhận', test: (o) => o.status === 'xac_nhan' && !(o.delivered_qty > 0) && o.remaining_qty > 0 },
  { value: 'dang_giao', label: 'Đang giao hàng', test: (o) => o.status === 'xac_nhan' && o.delivered_qty > 0 && o.remaining_qty > 0 },
  { value: 'xong', label: 'Hoàn thành', test: (o) => o.status === 'xac_nhan' && !(o.remaining_qty > 0) },
  { value: 'huy', label: 'Đã hủy', test: (o) => o.status === 'huy' },
];
export function SpecialPage() {
  const { open, can } = useApp();
  const { data, error } = useQ('sales_orders', [['kind', 'eq', 'dat_hang']], 'created_at desc', 3000);
  const [view, setView] = useState('list');
  const [showDone, setShowDone] = useState(false);
  const time = useTimeFilter('month');
  // Đơn đã giao hết (đã chuyển hết thành hóa đơn bán hàng) không còn hiện trong danh sách; tích "Hoàn thành" ở bộ lọc để xem lại
  const status = useStatusFilter(ORDER_STATUS, ['huy', 'xong']);
  const [search, setSearch] = useState('');
  const inTime = useMemo(() => (data || []).filter((o) => time.inRange(o.order_date)
    && match(`${o.code} ${o.customer_name} ${o.customer_code || ''} ${o.customer_phone || ''} ${o.note || ''}`, search)), [data, time.time, search]);
  const rows = useMemo(() => inTime.filter(status.pass).sort((a, b) => b.order_date.localeCompare(a.order_date) || String(b.created_at).localeCompare(String(a.created_at))), [inTime, status.sel]);
  const sum = (k) => rows.reduce((t, o) => t + (o[k] || 0), 0);
  const viewSwitch = <Tabs value={view} onChange={setView} tabs={[{ value: 'list', label: 'Danh sách' }, { value: 'board', label: 'Bảng tiến độ' }]} />;
  // Báo giá là bước đầu tiên trước khi khách chốt; khách đã chốt thì tạo đơn thẳng
  const createBtn = can('ban_hang') && <>
    <Btn icon="quote" onClick={() => open('quote-form', {})} title="Lập báo giá gửi khách trước, khách chốt thì bấm Chuyển sang đơn">Tạo báo giá</Btn>
    <Btn icon="invoice" onClick={() => open('invoice-to-order', {})} title="Gộp các hóa đơn cũ của khách thành một đơn đặt hàng, không phải xóa làm lại">Tạo từ hóa đơn</Btn>
    <Btn kind="primary" icon="plus" onClick={() => open('order-form', { kind: 'dat_hang' })}>Tạo đơn đặt hàng</Btn>
  </>;
  if (view === 'list') {
    const cols = [
      { key: 'code', label: 'Mã đặt hàng', render: (o) => <span className="strong">{o.code}</span> },
      { key: 'time', label: 'Thời gian', className: 'nowrap', render: (o) => dayTime(o.order_date, o.created_at) },
      { key: 'kh', label: 'Mã KH', render: (o) => o.customer_code || '' },
      { key: 'customer', label: 'Khách hàng', className: 'col-clip', render: (o) => <span title={o.customer_name}>{o.customer_name}</span> },
      { key: 'due', label: 'Hẹn giao', className: 'nowrap', render: (o) => (o.due_date ? <span className={o.is_late ? 'bad strong' : ''}>{dmy(o.due_date)}</span> : '') },
      { key: 'total', label: 'Khách cần trả', align: 'right', render: (o) => money(o.order_total) },
      { key: 'paid', label: 'Khách đã trả', align: 'right', render: (o) => money(o.paid_net) },
      { key: 'ds', label: 'Giao hàng', render: (o) => {
        const pill = <div className="row gap-s"><StatusPill map={DELIVERY} value={o.delivery_status} />{o.is_late && <Pill tone="bad">trễ hẹn</Pill>}</div>;
        return o.kind !== 'dat_hang' && can('ban_hang') && o.status !== 'huy' ? <HoverCard label={`Giao hàng đơn ${o.code}`} trigger={pill} width={340}>{({ close }) => <QuickDelivery order={o} close={close} />}</HoverCard> : pill;
      } },
    ];
    return (
      <ListPage title="Đặt hàng"
        filters={<><TimeFilter filter={time} /><StatusFilter filter={status} rows={inTime} /></>}
        search={<Search value={search} onChange={setSearch} placeholder="Tìm mã đặt hàng, khách, SĐT…" />}
        actions={<>{viewSwitch}{createBtn}</>}>
        <ErrorBox error={error} />
        <Table columns={cols} rows={data ? rows : null} expand={(o, close) => <OrderDetail id={o.id} onClose={close} />} rowClass={(o) => (o.is_late ? 'row-late' : '')}
          foot={rows.length ? { code: `${rows.length} đơn`, total: money(sum('order_total')), paid: money(sum('paid_net')) } : null}
          empty={time.from ? 'Không có đơn đặt hàng nào trong khoảng thời gian này. Chọn "Toàn thời gian" ở bộ lọc Thời gian để xem các tháng khác.' : 'Không có đơn đặt hàng phù hợp'} />
      </ListPage>
    );
  }
  const cols = [
    { id: 'Mới nhận', title: 'Mới nhận (nháp)' },
    { id: 'Đã xác nhận', title: 'Đã xác nhận – chưa đặt xưởng' },
    { id: 'Đang sản xuất / chờ hàng về', title: 'Đang sản xuất / chờ hàng về' },
    { id: 'Hàng về – chờ giao', title: 'Hàng về – chờ giao' },
    { id: 'Giao một phần', title: 'Giao một phần' },
    { id: 'Đã giao đủ – chờ thu tiền', title: 'Đã giao – chờ thu tiền' },
    ...(showDone ? [{ id: 'Hoàn tất', title: 'Hoàn tất' }, { id: 'Đã hủy', title: 'Đã hủy' }] : []),
  ];
  return (
    <>
      <div className="page-head">
        <div className="grow"><h1 className="page-title">Đặt hàng</h1></div>
        <Check checked={showDone} onChange={setShowDone}>Hiện đơn đã xong / đã hủy</Check>
        {viewSwitch}{createBtn}
      </div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : (
        <div className="board">
          {cols.map((c) => {
            const items = data.filter((o) => o.progress === c.id);
            return (
              <div className="board-col" key={c.id}>
                <h4><span>{c.title}</span><span className="muted">{items.length}</span></h4>
                {items.length === 0 && <div className="muted small">—</div>}
                {items.map((o) => (
                  <button key={o.id} className={`ticket${o.is_late ? ' late' : ''}`} onClick={() => open('order', { id: o.id })}>
                    <div className="row gap-s"><b>{o.code}</b><span className="grow" />{o.is_late ? <Pill tone="bad">trễ {-o.days_to_due} ngày</Pill> : o.days_to_due !== null && o.days_to_due <= 3 && o.remaining_qty > 0 ? <Pill tone="warn">còn {o.days_to_due} ngày</Pill> : null}</div>
                    <div>{o.customer_name}</div>
                    <div className="small muted">Hẹn giao {o.due_date ? dmy(o.due_date) : 'chưa hẹn'} · {money(o.order_total)} đ</div>
                    {o.po_summary && <div className="small"><Icon name="kiln" size={13} /> {o.po_summary}</div>}
                    <div className="row gap-s small"><span>Cọc/đã thu {money(o.paid_net)}</span>{o.eff_qty > 0 && <span className="grow"><div className="prog"><i style={{ width: `${Math.min(100, (o.delivered_qty / o.eff_qty) * 100)}%` }} /></div></span>}</div>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

// ===================== FORM TẠO / SỬA ĐƠN BÁN =====================
// Tổng số thùng / trọng lượng của các dòng hàng (theo quy cách khai trong sản phẩm)
function OrderWeight({ lines }) {
  const products = useProducts();
  const { settings } = useApp();
  if (!lines?.length || !products.data) return null;
  const pm = Object.fromEntries(products.data.map((p) => [p.id, packView(p, settings)]));
  let kg = 0; let miss = 0; let boxes = 0; const units = new Set();
  for (const l of lines) {
    const p = pm[l.product_id]; const q = Number(l.eff_qty) || 0; if (!q) continue;
    const w = weightOf(q, p); if (w === null) miss++; else kg += w;
    const ps = packSpec(p); if (ps.per) { boxes += packing(q, ps.per, ps.unit, p.unit).boxes; units.add(ps.unit || 'hộp'); }
  }
  if (!kg && !boxes) return null;
  return <div className="small" style={{ marginTop: 6 }}>{boxes > 0 && <><b>{fq(boxes)} {units.size === 1 ? [...units][0] : 'kiện'}</b> · </>}{kg > 0 && <>Tổng trọng lượng <b>{fmtKg(kg)}</b></>}{miss > 0 && <span className="muted"> (chưa gồm {miss} mặt hàng chưa khai trọng lượng)</span>}</div>;
}

// ===================== CHI TIẾT ĐƠN BÁN =====================
// Mỗi phiếu thu / hoàn tiền một dòng đủ số tiền trả cho đơn, theo ngày (phiếu trả cho nhiều hóa đơn của đơn không bị tách thành nhiều dòng)
const byReceipt = (rows) => rows && [...rows.reduce((m, r) => { const x = m.get(r.payment_id); if (x) x.signed_amount += r.signed_amount; else m.set(r.payment_id, { ...r }); return m; }, new Map()).values()];
export function OrderDetail({ id, onClose }) {
  const { open, can, settings, book } = useApp();
  const o = useQ('sales_orders', [['id', 'eq', id]]);
  const lines = useQ('sales_order_lines', [['order_id', 'eq', id]], 'line_no');
  const dels = useQ('deliveries', [['order_id', 'eq', id]], 'created_at');
  const rets = useQ('sales_returns', [['order_id', 'eq', id]], 'created_at');
  const pays = useQ('doc_payments', [['doc_id', 'eq', id]], 'pay_date');
  const pos = useQ('purchase_orders', [['sales_order_id', 'eq', id]], 'created_at', 50, can('xem_nhap_hang'));
  const history = useQ('order_events', [['order_id', 'eq', id]], 'id desc', 300);
  const contract = useQ('contracts', [['order_id', 'eq', id]]);
  const { run, busy } = useAction();
  const [cancelMode, setCancelMode] = useState(null);
  const [undo, setUndo] = useState(null); // đợt giao đang chờ xác nhận hủy
  const [askCancel, setAskCancel] = useState(false);
  const [info, setInfo] = useState(null); // ghi chú / người bán / kênh bán đang sửa ngay trong chi tiết (nút Lưu)
  const employees = useQ('employees', [['active', 'eq', 'true']], 'name', 500, can('ban_hang'));
  const priceBooks = usePriceBooks();
  const [tab, setTab] = useState('info'); // như KiotViet: Thông tin trước, các phần còn lại để ở thẻ riêng
  const d = o.data?.[0];
  if (!d) return <Modal title="Đơn hàng" onClose={onClose} size="lg">{o.error ? <ErrorBox error={o.error} /> : <Loading />}</Modal>;
  const canSell = can('ban_hang');
  const payRows = byReceipt(pays.data);
  const unlinked = (lines.data || []).filter((l) => !l.po_line_id && l.remaining_qty > 0 && !l.is_kit);
  // Đơn đặt hàng: tạo hóa đơn ở màn hình bán hàng riêng của đơn (như KiotViet), không giao ngay trong chi tiết
  const isDat = d.kind === 'dat_hang';
  const canProcess = canSell && isDat && (d.status === 'nhap' || d.status === 'xac_nhan') && d.remaining_qty > 0;
  const processOrder = () => { onClose(); open('order-process', { id }); };
  const payKind = d.payment_status === 'thua_tien' ? 'hoan_khach' : 'thu_khach';
  // Các nút: Hủy · Sao chép · Hợp đồng · Giấy tờ (mọi chứng từ in / xuất của đơn) … Chỉnh sửa · Lưu · Trả hàng
  const editable = canSell && d.status !== 'huy';
  const cur = info || { note: d.note || '', staff: d.staff || '', channel: d.channel || '', order_date: d.order_date, pay_term: d.pay_term || 'mac_dinh', pay_ratio: d.pay_ratio || 70 };
  const dirty = !!info && (cur.note !== (d.note || '') || cur.staff !== (d.staff || '') || cur.channel !== (d.channel || '') || cur.order_date !== d.order_date
    || cur.pay_term !== (d.pay_term || 'mac_dinh') || Number(cur.pay_ratio) !== Number(d.pay_ratio || 70));
  const setCur = (k, v) => setInfo({ ...cur, [k]: v });
  const saveInfo = async () => { if (await run('update_order_info', { id, ...cur }, 'Đã lưu thông tin hóa đơn')) setInfo(null); };
  const doCancel = async () => {
    const r = await run('cancel_sales_order', { id }, (x) => `Đã hủy hóa đơn ${d.code}`
      + (x.deliveries?.length ? ` · tự hủy phiếu giao ${x.deliveries.join(', ')}, hàng đã nhập lại kho` : '') + (x.paid > 0 ? ` · cần hoàn khách ${money(x.paid)} đ` : ''));
    if (r) setAskCancel(false);
  };
  return (
    <Modal title={d.customer_name} onClose={onClose} size="xl"
      subtitle={<span className="row gap-s">{d.code} · {KIND_LABEL[d.kind]} · <StatusPill map={DELIVERY} value={d.delivery_status} /> <StatusPill map={PAYMENT} value={d.payment_status} /> {d.kind === 'dat_hang' && <Pill tone="accent">{d.progress}</Pill>} {d.is_late && <Pill tone="bad">trễ hẹn giao</Pill>}</span>}
      footer={<>
        {editable && <Btn icon="trash" onClick={() => setAskCancel(true)}>Hủy</Btn>}
        {canSell && <Btn icon="copy" onClick={() => { onClose(); open('order-form', { copy_id: id }); }}>Sao chép</Btn>}
        {contract.data?.[0] ? <Btn icon="receipt" onClick={() => open('contract', { id: contract.data[0].id })}>Hợp đồng {contract.data[0].code}</Btn>
          : canSell && d.status !== 'huy' && d.status !== 'nhap' && <Btn icon="receipt" onClick={() => open('contract-writer', { order_id: id })}>Soạn hợp đồng</Btn>}
        <OrderDocMenu order={d} onTrack={d.status !== 'huy' && d.status !== 'nhap' ? () => setTab('docs') : null} />
        <span className="grow" />
        {canSell && d.status === 'nhap' && <Btn kind="soft" busy={busy} onClick={() => run('confirm_sales_order', { id }, (r) => (r.warnings?.length ? 'Đã xác nhận. Lưu ý: ' + r.warnings.join('; ') : 'Đã xác nhận đơn – hàng đã được giữ'))}>Xác nhận đơn</Btn>}
        {can('thu_tien') && d.status !== 'nhap' && (d.remaining_to_pay > 0 || d.payment_status === 'thua_tien') && (
          <Btn kind="soft" icon={payKind === 'thu_khach' ? 'in' : 'out'} onClick={() => open('payment', { kind: payKind, party_id: d.customer_id,
            alloc: { doc_type: 'don_ban', doc_id: d.id, code: d.code, amount: payKind === 'thu_khach' ? d.remaining_to_pay : d.paid_net - d.delivered_value } })}>
            {payKind === 'thu_khach' ? (d.delivered_value === 0 ? 'Nhận cọc / thu tiền' : 'Thu tiền') : 'Hoàn tiền cho khách'}</Btn>
        )}
        {canSell && d.status === 'xac_nhan' && d.remaining_qty > 0 && !isDat && <Btn kind="soft" icon="truck" onClick={() => open('deliver', { order: d })}>Giao hàng</Btn>}
        {canProcess && <Btn kind="primary" icon="bag" onClick={processOrder}>Xử lý đơn hàng</Btn>}
        {editable && <Btn kind={canProcess ? 'soft' : 'primary'} icon="edit" onClick={() => { onClose(); open('order-form', { id }); }}>Chỉnh sửa</Btn>}
        {editable && <Btn icon="check" busy={busy} disabled={!dirty} onClick={saveInfo} title="Lưu ghi chú, người bán, kênh bán vừa sửa">Lưu</Btn>}
        {canSell && d.status !== 'huy' && <Btn icon="order" onClick={() => { onClose(); open('invoice-to-order', isDat ? { order_id: id } : { invoice_id: id }); }}
          title={isDat ? 'Gắn các hóa đơn đã lập trước của khách vào đơn này: hàng đã giao trừ vào phần còn phải giao'
            : 'Hóa đơn chưa có đơn đặt hàng: gắn vào đơn đặt hàng có sẵn của khách, hoặc gộp với các hóa đơn liên quan thành đơn mới'}>{isDat ? 'Gắn hóa đơn' : 'Liên kết đơn đặt hàng'}</Btn>}
        {!isDat && d.delivery_count > 0 && <PurchaseFromInvoice orderId={id} code={d.code} date={invoiceDate(d)} live={d.status !== 'huy'} />}
        {canSell && d.delivered_value > 0 && <Btn icon="return" onClick={() => open('return', { order: d })}>Trả hàng</Btn>}
      </>}>
      {askCancel && (
        <Modal title="Hủy hóa đơn" size="sm" onClose={() => setAskCancel(false)}
          footer={<><Btn onClick={() => setAskCancel(false)}>Bỏ qua</Btn><Btn kind="danger" busy={busy} disabled={d.returned_value > 0} onClick={doCancel}>Đồng ý</Btn></>}>
          <div className="stack-s">
            {d.returned_value > 0 ? <Note tone="warn">Đơn {d.code} đã có phiếu trả hàng nên không hủy được. Phần khách còn giữ: dùng "Trả hàng".</Note> : <>
              <div>Khi hủy hóa đơn <b>{d.code}</b>, hệ thống sẽ tự động:</div>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {d.delivery_count > 0 && <li>Hủy {d.delivery_count} phiếu giao của đơn: hàng nhập lại kho, bỏ doanh thu và điểm tích lũy của đơn</li>}
                {d.remaining_qty > 0 && <li>Nhả hàng đang giữ cho đơn</li>}
                {d.paid_net > 0 && <li>Số tiền đã thu {money(d.paid_net)} đ chuyển thành tiền cần hoàn cho khách (bấm "Hoàn tiền cho khách" khi trả lại)</li>}
              </ul>
            </>}
          </div>
        </Modal>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'info', label: 'Thông tin' },
        { value: 'pay', label: `Sổ công nợ${payRows?.length ? ` (${payRows.length})` : ''}` },
        { value: 'ship', label: `Lịch sử bán / trả hàng${(dels.data?.length || 0) + (rets.data?.length || 0) ? ` (${(dels.data?.length || 0) + (rets.data?.length || 0)})` : ''}` },
        ...(d.kind === 'dat_hang' && can('nhap_hang') && d.status !== 'huy' ? [{ value: 'prod', label: 'Sản xuất' }] : []),
        ...(d.status !== 'huy' ? [{ value: 'docs', label: 'Giấy tờ' }] : []),
      ]} />
      {tab === 'info' && <>
        <div className="od-info">
          <label><span>Người tạo</span><b>{(history.data || []).find((e) => e.action === 'tao')?.user_name || '—'}</b></label>
          <label><span>Người bán</span>{editable ? <><Input value={cur.staff} onChange={(v) => setCur('staff', v)} placeholder="Người bán" list="od-staff-list" aria-label="Người bán" />
            <datalist id="od-staff-list">{[...new Set([...(employees.data || []).map((e) => e.name), ...(settings.staff_names || [])].filter(Boolean))].map((x) => <option key={x} value={x} />)}</datalist></> : <b>{d.staff || '—'}</b>}</label>
          <label><span>{isDat ? 'Ngày đặt' : 'Ngày bán'}</span>{editable ? <DateInput value={cur.order_date} onChange={(v) => v && setCur('order_date', v)} max={todayVN()} aria-label={isDat ? 'Ngày đặt' : 'Ngày bán'} /> : <b>{dmy(invoiceDate(d))}</b>}</label>
          {isDat && <label><span>Thanh toán</span>{editable
            ? <span className="row gap-s"><Select value={cur.pay_term} onChange={(v) => setCur('pay_term', v || 'mac_dinh')} options={PAY_TERMS} aria-label="Phương thức thanh toán" />
              {cur.pay_term === 'don_lon' && <NumInput money={false} suffix="%" min={1} max={100} value={cur.pay_ratio} onChange={(v) => setCur('pay_ratio', v)} style={{ width: 84 }} aria-label="Tỷ lệ đến hạn mỗi chuyến" />}</span>
            : <b>{payTermLabel(d)}</b>}</label>}
          <label><span>Kênh bán</span>{editable ? <ChannelSelect value={cur.channel} onChange={(v) => setCur('channel', v || '')} extra={[d.channel]} placeholder="Chọn kênh bán" aria-label="Kênh bán" /> : <b>{d.channel || '—'}</b>}</label>
          <label><span>Bảng giá</span><b>{(priceBooks.data || []).find((b) => b.id === d.price_book_id)?.name || (d.price_level === 'cost' ? 'Giá vốn' : (settings.price_names || [])[(Number(d.price_level) || d.price_tier || 1) - 1] || 'Bảng giá chung')}</b></label>
          <label><span>Khách hàng</span><a href="#" onClick={(e) => { e.preventDefault(); open('party-detail', { type: 'kh', id: d.customer_id }); }}>{d.customer_name}{d.customer_code ? ` (${d.customer_code})` : ''}</a></label>
          {d.customer_phone && <label><span>Điện thoại</span><b>{d.customer_phone}</b></label>}
          {d.due_date && <label><span>Hẹn giao</span><b className={d.is_late ? 'bad' : ''}>{dmy(d.due_date)}{d.is_late ? ` (trễ ${-d.days_to_due} ngày)` : ''}</b></label>}
          {d.cancel_reason && <label><span>Lý do hủy</span><b className="bad">{d.cancel_reason}</b></label>}
        </div>
        <Table dense rows={lines.data} columns={[
          { key: 'sku', label: 'Mã hàng', render: (l) => <a href="#" onClick={(e) => { e.preventDefault(); open('product-detail', { id: l.product_id }); }}>{l.sku}</a> },
          { key: 'n', label: 'Tên hàng', render: (l) => <div><div>{l.product_name}{l.unit ? ` (${l.unit_name || l.unit})` : ''}{l.is_kit ? ' · bộ' : ''}</div>{l.note && <div className="cell-sub"><i>{l.note}</i></div>}{l.po_code && <div className="cell-sub"><Icon name="kiln" size={12} /> {l.po_code}: {l.po_step || 'đã đặt'} · đã về {fq(l.po_received)}</div>}</div> },
          { key: 'q', label: 'Số lượng', align: 'right', render: (l) => <>{fq(l.unit_conv && l.unit_conv !== 1 ? l.eff_qty / l.unit_conv : l.eff_qty)}{l.cancelled_qty > 0 && <div className="cell-sub">hủy {fq(l.cancelled_qty)}</div>}</> },
          { key: 'pr', label: 'Đơn giá', align: 'right', render: (l) => money(l.unit_price * (l.unit_conv || 1)) },
          { key: 'ck', label: 'Giảm giá', align: 'right', render: (l) => (l.discount_pct > 0 ? <>{money(l.unit_price * (l.unit_conv || 1) * l.discount_pct / 100)}<div className="cell-sub">{fq(l.discount_pct)}%</div></> : '') },
          { key: 'gb', label: 'Giá bán', align: 'right', render: (l) => money(l.unit_price * (l.unit_conv || 1) * (1 - (l.discount_pct || 0) / 100)) },
          { key: 't', label: 'Thành tiền', align: 'right', render: (l) => <b>{money(l.line_total)}</b> },
          ...(d.kind === 'dat_hang' || d.remaining_qty > 0 ? [
            { key: 'dq', label: 'Đã giao', align: 'right', render: (l) => <>{fq(l.delivered_qty)}{l.returned_qty > 0 && <div className="cell-sub">trả {fq(l.returned_qty)}</div>}</> },
            { key: 'rq', label: 'Còn phải giao', align: 'right', render: (l) => (l.remaining_qty > 0 ? <b>{fq(l.remaining_qty)}</b> : '—') },
          ] : []),
        ]} />
        <div className="od-foot">
          <div className="od-note">
            {editable ? <TextArea rows={4} value={cur.note} onChange={(v) => setCur('note', v)} placeholder="Ghi chú…" aria-label="Ghi chú" />
              : <div className="od-note-text">{d.note || <span className="muted">Không có ghi chú</span>}</div>}
            <OrderWeight lines={lines.data} />
          </div>
          <div className="totals od-totals">
            <span>Tổng tiền hàng ({(lines.data || []).length})</span><span className="r">{money((lines.data || []).reduce((t, l) => t + (l.line_total || 0), 0))}</span>
            <span>Giảm giá hóa đơn</span><span className="r">{money(d.discount || 0)}</span>
            {d.shipping_fee > 0 && <><span>Phí vận chuyển</span><span className="r">{money(d.shipping_fee)}</span></>}
            {d.vat_rate > 0 && <><span>VAT {fq(d.vat_rate)}%</span><span className="r">{money(d.vat_total)}</span></>}
            <span>Khách cần trả</span><span className="r strong">{money(d.order_total)}</span>
            <span>Khách đã trả</span><span className="r strong">{money(d.paid_net)}</span>
            {d.returned_value > 0 && <><span>Khách trả lại hàng</span><span className="r">{money(d.returned_value)}</span></>}
            {d.receivable > 0 && <><span className="strong bad">Khách còn nợ</span><span className="r strong bad">{money(d.receivable)}</span></>}
            {d.payment_status === 'thua_tien' && <><span className="strong bad">Cần trả lại khách</span><span className="r strong bad">{money(d.paid_net - d.delivered_value)}</span></>}
            {d.prepaid > 0 && d.payment_status !== 'thua_tien' && <><span>Khách trả trước / cọc</span><span className="r good">{money(d.prepaid)}</span></>}
            {d.overdue_days > 0 && <><span className="bad">Quá hạn thanh toán</span><span className="r bad">{d.overdue_days} ngày</span></>}
            {d.cogs !== null && d.cogs !== undefined && <><span className="muted small">Giá vốn / lãi gộp</span><span className="r muted small">{money(d.cogs)} / {money(d.gross_profit)}</span></>}
          </div>
        </div>
        {d.status === 'xac_nhan' && d.eff_qty > 0 && d.remaining_qty > 0 && <div className="deliv-bar"><span>Đã giao <b>{fq(d.delivered_qty)}</b> / {fq(d.eff_qty)}</span><div className="prog grow"><i style={{ width: `${Math.min(100, (d.delivered_qty / d.eff_qty) * 100)}%` }} /></div><b>{fq((d.delivered_qty / d.eff_qty) * 100)}%</b><span>Còn phải giao <b className="warn">{fq(d.remaining_qty)}</b></span></div>}
        <VatReminder orderId={d.delivery_count > 0 ? id : null} onShowRequest={() => open('doc', { kind: 'order', id, type: 'yeu_cau_vat' })} />
      </>}
      {tab === 'pay' && <>
        <OrderLedger order={d} pays={pays.data} />
      {settings.bank && d.status !== 'huy' && d.remaining_to_pay > 0 && (
        <Section title="Chuyển khoản cho đơn này">
          <div className="row gap" style={{ alignItems: 'flex-start' }}>
            <QrBox amount={d.remaining_to_pay} content={orderTransferContent(book, d.code)} size={150} />
            <div className="small" style={{ maxWidth: 380 }}>Gửi mã này cho khách (chụp màn hình hoặc in phiếu). Khách quét bằng app ngân hàng là đủ số tiền <b>{money(d.remaining_to_pay)} đ</b> và nội dung <b>{orderTransferContent(book, d.code)}</b>. Khi tiền về, phần mềm tự ghi phiếu thu cho đơn này và báo lên điện thoại.</div>
          </div>
        </Section>
      )}
      </>}
      {tab === 'ship' && <>
        <Section title="Các đợt giao hàng" actions={<div className="row gap-s">
          {(dels.data || []).length > 0 && <Btn small icon="dl" onClick={() => open('doc', contract.data?.[0] ? { kind: 'contract', id: contract.data[0].id, type: 'doi_chieu_tt' } : { kind: 'order', id, type: 'doi_chieu_tt' })}>Hồ sơ đối chiếu</Btn>}
          {canSell && d.status === 'xac_nhan' && d.remaining_qty > 0 && (isDat ? <Btn small icon="plus" onClick={processOrder}>Xử lý đơn hàng</Btn> : <Btn small icon="plus" onClick={() => open('deliver', { order: d })}>Tạo đợt giao tiếp theo</Btn>)}</div>}>
          <Table dense rows={dels.data} empty="Chưa giao" columns={[
            { key: 'c', label: 'Đợt', render: (r) => <><b>Đợt {dels.data.indexOf(r) + 1}</b><div className="cell-sub">{r.code} · {dmy(r.delivery_date)}</div></> },
            ...(editable ? [{ key: 'dt', label: 'Ngày hóa đơn', render: (r) => <DateInput value={r.delivery_date} max={todayVN()} aria-label={`Ngày hóa đơn ${r.code}`}
              onChange={(v) => v && v !== r.delivery_date && run('set_delivery_date', { id: r.id, date: v }, `Đã đổi ngày hóa đơn ${r.code} sang ${dmy(v)}`)} /> }] : []),
            { key: 'v', label: 'Tiền đợt này', align: 'right', render: (r) => money(r.total) },
            { key: 'g', label: 'Giá vốn', align: 'right', render: (r) => (r.cogs === null || r.cogs === undefined ? '—' : money(r.cogs)) },
            { key: 'p', label: 'Chứng từ', render: (r) => <div className="row gap-s">{[['hoa_don', 'Hóa đơn'], ['bien_ban', 'Biên bản'], ['hd_van_chuyen', 'HĐVC']].map(([t, l]) => <Btn small key={t} onClick={() => open('doc', { kind: 'delivery', id: r.id, type: t })}>{l}</Btn>)}{canSell && <Btn small onClick={() => open('trip', { order_id: id, delivery_id: r.id })}>Lái xe</Btn>}
              {canSell && <Btn small kind="ghost" onClick={() => setUndo(r)}>Hủy đợt giao</Btn>}</div> },
          ]} />
          {undo && (
            <div className="card stack-s">
              <b>Hủy phiếu giao {undo.code} ({dmy(undo.delivery_date)})?</b>
              <div className="small muted">Hàng của đợt này nhập lại kho, doanh thu đợt này bỏ đi, đơn quay lại chờ giao. Tiền đã thu vẫn giữ (thành tiền khách trả trước).</div>
              <div className="row gap">
                <ConfirmBtn kind="danger" busy={busy} onConfirm={async () => {
                  if (await run('cancel_delivery', { id: undo.id }, `Đã hủy phiếu giao ${undo.code}`)) setUndo(null);
                }}>Xác nhận hủy đợt giao</ConfirmBtn>
                <Btn onClick={() => setUndo(null)}>Thôi</Btn>
              </div>
            </div>
          )}
          {(rets.data || []).length > 0 && <Table dense rows={rets.data} onRow={(r) => open('sale-return', { id: r.id })} columns={[
            { key: 'c', label: 'Phiếu trả', render: (r) => <><b>{r.code}</b><div className="cell-sub">{dmy(r.return_date)} · {r.reason}</div></> },
            { key: 'l', label: 'Hàng', render: (r) => (r.lines || []).map((x) => `${x.sku} × ${fq(x.qty)}${x.restock ? '' : ' (lỗi, không nhập kho)'}`).join('; ') },
            { key: 'v', label: 'Giảm doanh thu', align: 'right', render: (r) => money(r.revenue) },
          ]} />}
        </Section>
      {canSell && d.status === 'xac_nhan' && d.delivery_count > 0 && d.remaining_qty > 0 && (
        <Section title="Hủy phần chưa giao">
          {!cancelMode ? (
            <div className="row gap">
              <Btn onClick={() => setCancelMode('rest')}>Hủy phần chưa giao</Btn>
              <span className="muted small">Giữ phần đã giao, bỏ phần khách không lấy nữa. Muốn hủy cả hóa đơn thì bấm "Hủy" ở cuối.</span>
            </div>
          ) : (
            <div className="row gap">
              <ConfirmBtn kind="danger" busy={busy} onConfirm={async () => {
                if (await run('cancel_remaining', { id }, 'Đã hủy phần chưa giao')) setCancelMode(null);
              }}>Xác nhận hủy phần chưa giao</ConfirmBtn>
              <Btn onClick={() => setCancelMode(null)}>Thôi</Btn>
            </div>
          )}
        </Section>
      )}
      <OrderShipments order={d} />
      </>}
      {tab === 'prod' && <>
      {d.kind === 'dat_hang' && can('nhap_hang') && d.status !== 'huy' && (
        <Section title="Cần sản xuất">
          <ProductionNeed lines={lines.data} pos={pos.data} />
        </Section>
      )}
      {d.kind === 'dat_hang' && can('nhap_hang') && d.status !== 'huy' && (
        <Section title="Sản xuất / đặt nhà cung cấp">
          {d.status === 'nhap' && <Note>Xác nhận đơn trước khi đặt xưởng.</Note>}
          {d.status === 'xac_nhan' && unlinked.length > 0 && <QuickSource order={d} lines={unlinked} />}
          {(pos.data?.length > 0 || !(d.status === 'xac_nhan' && unlinked.length > 0)) && <Table dense rows={pos.data} empty="Chưa đặt xưởng / nhà cung cấp cho đơn này" onRow={(r) => open('po', { id: r.id })} columns={[
            { key: 'code', label: 'Đơn nhập', render: (r) => <b>{r.code}</b> }, { key: 's', label: 'Xưởng / NCC', render: (r) => r.supplier_name },
            { key: 'st', label: 'Tiến độ', render: (r) => <Pill tone={r.receive_status === 'da_nhan_du' ? 'good' : r.is_late ? 'bad' : 'info'}>{r.progress}</Pill> },
            { key: 'e', label: 'Hẹn nhận', render: (r) => dmy(r.expected_date) },
          ]} />}
        </Section>
      )}
      </>}
      {tab === 'docs' && <>
      <Section title="Xuất giấy tờ"><OrderDocLauncher order={d} /></Section>
      {d.status !== 'huy' && d.status !== 'nhap' && <Section title="Theo dõi giấy tờ đã ký"><OrderDocsPanel orderId={id} order={d} /></Section>}
      </>}
    </Modal>
  );
}

// Số còn phải sản xuất của đơn đặt hàng theo từng mặt hàng: đặt − đã giao (− đã hủy) = còn phải giao; trừ tiếp phần đã đặt xưởng / nhà cung cấp
// cho đơn này mà chưa về (đơn nhập chưa hủy) thì ra số còn cần sản xuất thêm.
function ProductionNeed({ lines, pos }) {
  const poIds = (pos || []).filter((p) => p.status !== 'huy').map((p) => p.id);
  const pl = useQ('purchase_order_lines', [['po_id', 'in', poIds]], 'line_no', 2000, poIds.length > 0);
  if (!lines || (poIds.length && !pl.data)) return <Loading />;
  const rows = [];
  for (const l of lines.filter((x) => !x.is_kit && x.product_type !== 'dich_vu')) {
    let r = rows.find((x) => x.product_id === l.product_id);
    if (!r) rows.push(r = { product_id: l.product_id, sku: l.sku, name: l.product_name, unit: l.unit, ordered: 0, delivered: 0, remaining: 0, pending: 0 });
    r.ordered += l.eff_qty; r.delivered += l.delivered_qty; r.remaining += l.remaining_qty;
  }
  for (const x of pl.data || []) { const r = rows.find((y) => y.product_id === x.product_id); if (r) r.pending += x.remaining_qty; }
  for (const r of rows) r.need = Math.max(r.remaining - r.pending, 0);
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  return (
    <Table dense rows={rows} rowKey="product_id" empty="Đơn chưa có hàng" columns={[
      { key: 'sku', label: 'Mã hàng', render: (r) => r.sku },
      { key: 'n', label: 'Tên hàng', render: (r) => <>{r.name}{r.unit ? ` (${r.unit})` : ''}</> },
      { key: 'o', label: 'Đặt', align: 'right', render: (r) => fq(r.ordered) },
      { key: 'd', label: 'Đã giao', align: 'right', render: (r) => fq(r.delivered) },
      { key: 'r', label: 'Còn phải giao', align: 'right', render: (r) => (r.remaining > 0 ? fq(r.remaining) : '—') },
      { key: 'p', label: 'Đã đặt xưởng, chờ về', align: 'right', render: (r) => (r.pending > 0 ? fq(r.pending) : '—') },
      { key: 'x', label: 'Còn cần sản xuất', align: 'right', render: (r) => (r.need > 0 ? <b className="warn">{fq(r.need)}</b> : <span className="good">Đủ</span>) },
    ]} foot={rows.length ? { sku: `${rows.length} mặt hàng`, o: fq(sum('ordered')), d: fq(sum('delivered')), r: fq(sum('remaining')), p: fq(sum('pending')), x: <b>{fq(sum('need'))}</b> } : null} />
  );
}

// ===================== GIAO HÀNG =====================
export function DeliverDialog({ order, onClose }) {
  const { can, settings, book, open, rpc, toast, refresh } = useApp();
  const lines = useQ('sales_order_lines', [['order_id', 'eq', order.id]], 'line_no');
  const products = useProducts();
  const funds = useFunds(can('thu_tien'));
  const { run, busy } = useAction();
  const [qtys, setQtys] = useState({});
  const [date, setDate] = useState(todayVN());
  const [ship, setShip] = useState(Math.max(0, order.shipping_fee - order.ship_billed));
  const [note, setNote] = useState('');
  const [collect, setCollect] = useState(false);
  const [fund, setFund] = useState('');
  const [viaSpx, setViaSpx] = useState(false); const [tracking, setTracking] = useState(''); const [cod, setCod] = useState(null); const [cr, setCr] = useState(lastCarrier()); const [driverId, setDriverId] = useState('');
  const ownCr = carrierInfo(cr).own;
  const pmap = useMemo(() => Object.fromEntries((products.data || []).map((p) => [p.id, p])), [products.data]);
  useEffect(() => { if (lines.data) setQtys(Object.fromEntries(lines.data.filter((l) => l.remaining_qty > 0).map((l) => [l.id, l.remaining_qty]))); }, [lines.data]);
  useEffect(() => { if (!fund && funds.data?.length) setFund(funds.data[0].id); }, [funds.data]);
  const submit = async () => {
    const r = await run('deliver', { order_id: order.id, date, shipping_fee: ship, note, lines: Object.entries(qtys).map(([k, v]) => ({ order_line_id: k, qty: Number(v) || 0 })) },
      (x) => `Đã giao – phiếu ${x.code}${x.receipts?.length ? ' · tự lập phiếu nhập ' + x.receipts.join(', ') + ' (NCC giao thẳng)' : ''}`);
    if (!r) return;
    let pay = null;
    if (collect) {
      try {
        pay = await collectAfterDelivery(rpc, order, { date, fund, code: r.code });
        if (pay) toast(`Đã thu ${money(pay.amount)} đ – phiếu ${pay.code}`);
        refresh();
      } catch (e) { toast('Đã giao nhưng chưa thu được tiền: ' + e.message, 'err'); }
    }
    if (viaSpx && (ownCr ? driverId : tracking.trim())) {
      try {
        let codAmt = cod;
        if (codAmt === null || codAmt === undefined || codAmt === '') { const [o3] = await rpc('q', { view: 'sales_orders', filters: [['id', 'eq', order.id]] }); codAmt = Math.max(0, o3?.receivable || 0); }
        const sh = await rpc('create_shipment', { request_id: crypto.randomUUID?.() || String(Date.now()), order_id: order.id, delivery_id: r.id, carrier: cr, tracking_no: ownCr ? null : tracking, driver_id: ownCr ? driverId : null, cod_amount: codAmt });
        rememberCarrier(cr);
        toast(`Đã gắn vận đơn ${ownCr ? sh.code + ' · lái xe ' + sh.driver_name : carrierInfo(cr).short + ' ' + sh.tracking_no}${codAmt > 0 ? ' · COD ' + money(codAmt) + ' đ' : ''}`); refresh();
      } catch (e) { toast('Đã giao nhưng chưa tạo được vận đơn: ' + e.message, 'err'); }
    }
    // Có thu tiền thì mở luôn phiếu thu theo mẫu (cùng hộp thoại với biên bản, hóa đơn của đợt giao) để sửa và xuất PDF
    onClose(); open('doc', { kind: 'delivery', id: r.id, type: pay ? 'phieu_thu' : 'bien_ban', pay: pay?.id });
  };
  return (
    <Modal title={`Giao hàng – đơn ${order.code}`} subtitle={order.customer_name} onClose={onClose} size="lg"
      footer={<><Btn onClick={onClose}>Thôi</Btn><Btn kind="primary" icon="truck" busy={busy} onClick={submit}>Ghi nhận đã giao</Btn></>}>
      <Note>Khi lưu: trừ tồn kho, ghi doanh thu và giá vốn của phần hàng giao. Có thể giao nhiều đợt.</Note>
      {!lines.data ? <Loading /> : (
        <Table dense rows={lines.data.filter((l) => l.remaining_qty > 0)} columns={[
          { key: 'p', label: 'Sản phẩm', render: (l) => <><div className="cell-main">{l.sku} · {l.product_name}</div><div className="cell-sub">Tồn {fq(pmap[l.product_id]?.on_hand)} · còn bán {fq(pmap[l.product_id]?.available)} (đã tính hàng giữ cho đơn này)</div></> },
          { key: 'r', label: 'Còn phải giao', align: 'right', render: (l) => fq(l.remaining_qty) },
          { key: 'q', label: 'Giao lần này', align: 'right', render: (l) => <NumInput money={false} stepper min={0} value={qtys[l.id]} onChange={(v) => setQtys((s) => ({ ...s, [l.id]: v }))} style={{ maxWidth: 150, marginLeft: 'auto' }} aria-label="Giao lần này" /> },
        ]} />
      )}
      <div className="grid">
        <Field label="Ngày giao"><DateInput value={date} onChange={setDate} max={todayVN()} /></Field>
        <Field label="Phí vận chuyển tính khách" hint={`Đã tính ${money(order.ship_billed)} / ${money(order.shipping_fee)} theo đơn`}><NumInput value={ship} onChange={setShip} /></Field>
        <Field label="Ghi chú"><Input value={note} onChange={setNote} placeholder="vd. Giao đợt 1, xe anh Đức" /></Field>
      </div>
      <div className="row gap"><Check checked={viaSpx} onChange={(v) => { setViaSpx(v); if (v) setCollect(false); }}>Gửi qua đơn vị vận chuyển</Check>
        {viaSpx && <Select value={cr} onChange={setCr} options={CARRIERS.map((c) => ({ value: c.code, label: c.name }))} style={{ maxWidth: 170 }} aria-label="Đơn vị vận chuyển" />}
        {viaSpx && <>{ownCr ? <DriverSelect value={driverId} onChange={setDriverId} style={{ minWidth: 240 }} />
          : <Input value={tracking} onChange={(v) => setTracking(v.toUpperCase())} placeholder={`Mã vận đơn ${carrierInfo(cr).short}…`} style={{ maxWidth: 220 }} />}
          <NumInput value={cod} onChange={setCod} placeholder="COD: tự tính = khách còn nợ" style={{ maxWidth: 230 }} aria-label="Tiền thu hộ COD" /></>}</div>
      {viaSpx && <div className="muted small">{ownCr ? 'Đơn vị khác không có mã vận đơn: chọn lái xe chở hàng, chưa có thì bấm + để thêm nhanh. ' : ''}COD để trống = số khách còn nợ sau lần giao này; nhập 0 nếu khách đã chuyển khoản. Tiền COD được theo dõi ở mục Vận chuyển cho tới khi hãng chuyển về tài khoản.</div>}
      {can('thu_tien') && !viaSpx && <div className="row gap"><Check checked={collect} onChange={setCollect}>Thu luôn số khách còn nợ sau lần giao này</Check>
        {collect && <Select value={fund} onChange={setFund} options={(funds.data || []).map((x) => ({ value: x.id, label: x.name }))} style={{ maxWidth: 220 }} />}</div>}
      {settings.allow_oversell && <div className="muted small">Sổ đang cho bán khi tồn không đủ: giao vượt thì tồn kho thành số âm.</div>}
    </Modal>
  );
}

// ===================== TRẢ HÀNG =====================
// Hai cách trả: "Theo hóa đơn này" (deliveryId: mở từ một hóa đơn HD thì chỉ hiện hàng của hóa đơn đó), hoặc "Theo tổng số khách đã lấy":
// gộp mọi đợt khách đã lấy, nhập một số trả, phần mềm chia về từng hóa đơn. Mở từ hồ sơ khách (customer) thì chỉ có cách thứ hai.
export function ReturnDialog({ order, deliveryId, invoiceCode, customer, onClose }) {
  const { can, settings } = useApp();
  const cid = customer?.id || order?.customer_id; const cname = customer?.name || order?.customer_name;
  const [mode, setMode] = useState(order ? 'don' : 'tong');
  const total = mode === 'tong';
  const cq = useQ('customers', [['id', 'eq', cid]], undefined, undefined, !!cid);
  const allowTotal = !!cid && !!cq.data?.[0] && cq.data[0].code !== 'KL';   // khách lẻ dùng chung một mã: không gộp được
  const one = useQ('delivery_lines', deliveryId ? [['delivery_id', 'eq', deliveryId]] : [['order_id', 'eq', order?.id]], 'delivery_date', undefined, !!order);
  const every = useQ('delivery_lines', [['customer_id', 'eq', cid]], 'delivery_date desc', 10000, total);
  const oq = useQ('sales_orders', [['customer_id', 'eq', cid]], 'created_at desc', 10000, total);
  const dl = total ? every : one;
  const funds = useFunds(can('thu_chi'));
  const { run, busy } = useAction();
  const [q, setQ] = useState({}); const [rs, setRs] = useState({}); const [search, setSearch] = useState('');
  const [date, setDate] = useState(todayVN()); const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(null); const [fund, setFund] = useState(''); const [fee, setFee] = useState(null);
  useEffect(() => { if (!fund && funds.data?.length) setFund(funds.data[0].id); }, [funds.data]);
  const [toSup, setToSup] = useState(true);   // tự lập phiếu trả nhà cung cấp theo giá nhập
  const switchMode = (m) => { setMode(m); setQ({}); setRs({}); };
  const groups = useMemo(() => (total ? groupTaken(every.data, { date, limitDays: settings.return_limit ? Number(settings.return_limit_days) || 0 : 0,
    firstDelivery: deliveryId, firstOrder: order?.id }).map((g) => ({ ...g, ...allocReturn(g.lots, q[g.id]) })) : []), [total, every.data, date, q, settings.return_limit, settings.return_limit_days]);
  const over = groups.filter((g) => g.left > 0);
  // Các dòng giao sẽ ghi trả
  const picked = total ? groups.flatMap((g) => g.parts.map((x) => ({ ...x, restock: rs[g.id] !== false })))
    : (dl.data || []).filter((l) => Number(q[l.id]) > 0).map((l) => ({ line: l, qty: Number(q[l.id]), restock: rs[l.id] !== false }));
  // Tiền hàng trả theo đơn giá trên hóa đơn bán; phí trả hàng nhập theo % trên tổng tiền hàng trả (mỗi đơn một phiếu, làm tròn theo từng phiếu)
  const byOrder = {};
  for (const x of picked) byOrder[x.line.order_id] = (byOrder[x.line.order_id] || 0) + Math.round(x.qty * x.line.invoice_price);
  const feeOf = (g) => Math.round(g * (Number(fee) || 0) / 100);
  const goods = Object.values(byOrder).reduce((s, g) => s + g, 0);
  const feeAmt = Object.values(byOrder).reduce((s, g) => s + feeOf(g), 0);
  const value = Math.max(goods - feeAmt, 0);
  // Phần khách đã trả thừa của các đơn có hàng trả; trả theo tổng thì bớt phần khách còn nợ ở các đơn khác
  const spare = (total ? oq.data || [] : [order]).reduce((s, o) => {
    const v = byOrder[o.id] ? byOrder[o.id] - feeOf(byOrder[o.id]) : 0;
    const left = Math.round(o.paid_net - (o.delivered_value - v));
    return s + (v > 0 ? Math.min(v, left) : total ? Math.min(0, left) : 0);
  }, 0);
  const canRefund = Math.max(0, spare);
  useEffect(() => { setRefund(canRefund || null); }, [canRefund]);
  const slips = Object.keys(byOrder).length;
  const save = async () => {
    const body = { to_supplier: toSup, date, reason, fee_pct: Number(fee) || 0, lines: picked.map((x) => ({ delivery_line_id: x.line.id, qty: x.qty, restock: x.restock })), refund: refund > 0 ? { amount: refund, fund_id: fund } : null };
    const r = await run(total ? 'sales_return_total' : 'sales_return', { ...body, ...(total ? { customer_id: cid } : { order_id: order.id }) },
      (x) => `Đã lập phiếu trả ${x.code}${x.refund_code ? ' · hoàn tiền ' + x.refund_code : ''}${x.supplier_codes?.length ? ' · trả nhà cung cấp ' + x.supplier_codes.join(', ') : ''}`);
    if (r) onClose();
  };
  const restockCol = { key: 's', label: 'Nhập lại kho?', render: (l) => <Check checked={rs[l.id] !== false} onChange={(v) => setRs((s) => ({ ...s, [l.id]: v }))}>{rs[l.id] === false ? 'Hàng lỗi – ghi hao hụt' : 'Nhập lại để bán'}</Check> };
  const qtyInput = (l, max) => <NumInput money={false} stepper min={0} max={max} value={q[l.id]} onChange={(v) => setQ((s) => ({ ...s, [l.id]: v }))} style={{ maxWidth: 150, marginLeft: 'auto' }} aria-label={`Số trả ${l.sku}`} />;
  const shown = groups.filter((g) => (g.can > 0 || g.left > 0) && match(`${g.sku} ${g.product_name}`, search));
  return (
    <Modal title={total ? `Trả hàng – ${cname}` : invoiceCode ? `Trả hàng – hóa đơn ${invoiceCode}` : `Trả hàng – đơn ${order.code}`}
      subtitle={total ? 'Theo tổng số khách đã lấy' : invoiceCode ? `${cname} · đơn ${order.code}` : cname} onClose={onClose} size="lg"
      footer={<><Btn onClick={onClose}>Thôi</Btn><Btn kind="primary" busy={busy} disabled={over.length > 0 || (total && !oq.data)} onClick={save}>Ghi nhận trả hàng</Btn></>}>
      {order && allowTotal && <div className="seg" role="group" aria-label="Cách trả hàng" style={{ alignSelf: 'flex-start' }}>
        <button type="button" className={total ? '' : 'on'} onClick={() => total && switchMode('don')}>Theo hóa đơn này</button>
        <button type="button" className={total ? 'on' : ''} onClick={() => !total && switchMode('tong')}>Theo tổng số khách đã lấy</button>
      </div>}
      <Note>{total ? `Gộp mọi đợt khách đã lấy: chỉ cần nhập tổng số trả của từng mặt hàng. Phần mềm tự trừ vào từng hóa đơn (${order ? 'hóa đơn đang mở trước, rồi đến đợt lấy gần nhất' : 'đợt lấy gần nhất trước'}), theo đúng đơn giá của hóa đơn đó.`
        : 'Một phiếu trả xử lý cùng lúc: nhận hàng về kho (theo đúng giá vốn lúc giao), giảm doanh thu và giá vốn, giảm công nợ của khách, và hoàn tiền nếu khách đã trả.'}</Note>
      <ErrorBox error={dl.error || (total && oq.error)} />
      {!dl.data ? !dl.error && <Loading /> : total ? <>
        {groups.filter((g) => g.can > 0).length > 6 && <div className="row gap"><Search value={search} onChange={setSearch} placeholder="Tìm mã hàng, tên hàng…" /></div>}
        <Table dense rows={shown} empty="Không còn hàng nào có thể trả" columns={[
          { key: 'p', label: 'Hàng khách đã lấy', render: (g) => <><div className="cell-main">{g.sku} · {g.product_name}</div>
            {g.left > 0 ? <div className="cell-sub bad">Vượt {fq(g.left)} so với số còn trả được</div>
              : g.parts.length ? <div className="cell-sub">Trừ vào: {g.parts.map((x) => `${x.line.invoice_code} (${fq(x.qty)} × ${money(x.line.invoice_price)})`).join(' · ')}</div> : null}</> },
          { key: 't', label: 'Tổng đã lấy', align: 'right', render: (g) => <>{fq(g.taken)} {g.unit}<div className="cell-sub">{g.times} đợt</div></> },
          { key: 'd', label: 'Đã trả', align: 'right', render: (g) => (g.returned > 0 ? fq(g.returned) : '') },
          { key: 'r', label: 'Có thể trả', align: 'right', render: (g) => <b>{fq(g.can)}</b> },
          { key: 'q', label: 'Số trả', align: 'right', render: (g) => qtyInput(g, g.can) },
          restockCol,
        ]} />
        {slips > 1 && <div className="muted small">Hàng trả thuộc {slips} đơn nên sổ ghi {slips} phiếu trả để công nợ từng đơn đúng; khi in vẫn ra một tờ hóa đơn trả hàng chung.</div>}
      </> : (
        <Table dense rows={dl.data.filter((l) => l.returnable_qty > 0)} empty="Không còn hàng nào có thể trả" columns={[
          { key: 'p', label: 'Hàng đã giao', render: (l) => <><div className="cell-main">{l.sku} · {l.product_name}</div><div className="cell-sub">{l.delivery_code} · {dmy(l.delivery_date)} · giá {money(l.invoice_price)}</div></> },
          { key: 'r', label: 'Có thể trả', align: 'right', render: (l) => fq(l.returnable_qty) },
          { key: 'q', label: 'Số trả', align: 'right', render: (l) => qtyInput(l, l.returnable_qty) },
          restockCol,
        ]} />
      )}
      <Check checked={toSup} onChange={setToSup}>Tự lập phiếu trả hàng cho nhà cung cấp đã nhập, đúng giá nhập (không trừ phí trả hàng)</Check>
      {toSup && picked.length > 0 && !over.length && <SupplierReturnPlan params={{ date, lines: picked.map((x) => ({ delivery_line_id: x.line.id, qty: x.qty })) }} />}
      <div className="grid">
        <Field label="Ngày trả"><DateInput value={date} onChange={setDate} max={todayVN()} /></Field>
        <Field label="Lý do"><Input value={reason} onChange={setReason} placeholder="vd. Vỡ khi vận chuyển" /></Field>
        <Field label="Khấu trừ phí trả hàng (%)" hint={`Trên tổng tiền hàng trả ${money(goods)}${feeAmt > 0 ? ` = ${money(feeAmt)}` : ''}`}><NumInput money={false} min={0} max={100} suffix="%" value={fee} onChange={setFee} /></Field>
        <Field label="Số tiền còn hoàn trả" hint={feeAmt > 0 ? `Tiền hàng ${money(goods)} − phí ${money(feeAmt)}` : 'Giảm công nợ / hoàn khách'}><Input value={money(value)} readOnly /></Field>
      </div>
      {can('thu_chi') && <div className="grid">
        <Field label="Hoàn tiền cho khách" hint={`Tối đa ${money(canRefund)} (phần khách đã trả vượt giá trị hàng còn giữ). Để 0 nếu trừ vào công nợ.`}><NumInput value={refund} onChange={setRefund} /></Field>
        <Field label="Chi từ quỹ"><Select value={fund} onChange={setFund} options={(funds.data || []).map((x) => ({ value: x.id, label: `${x.name} (${money(x.balance)})` }))} /></Field>
      </div>}
    </Modal>
  );
}
