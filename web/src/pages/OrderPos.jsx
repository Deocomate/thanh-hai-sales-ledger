// Màn hình tạo / sửa đơn bán kiểu quầy (toàn màn hình):
// gõ tên hoặc mã vào ô tìm kiếm → chọn là có ngay một dòng hàng, không cần bấm "Thêm dòng".
// Mỗi dòng có ô ghi chú riêng (đặc điểm hàng, men, yêu cầu đóng gói…) và được in lên hóa đơn.
import { PAY_TERMS } from '../lib/pay-term.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useAction, useQ } from '../lib/store.jsx';
import { money, qty as fq, todayVN, match, searchRank, dmy } from '../lib/format.js';
import { useProducts, useCustomers, useFunds, productSub, priceOf, unitsOf, findUnit, usePriceBooks, booksFor, autoBookFor, groupNames, priceSourceOptions, parsePriceSource, priceSourceValue, levelTier, priceChoices } from '../lib/lookups.js';
import { DealPriceButton } from '../components/DealPrice.jsx';
import { packing, packSpec, weightOf, fmtKg, groupLabel, isCompany } from '../lib/docs/model.js';
import { Btn, Icon, Input, Select, DateInput, NumInput, Loading, Picker, Modal } from '../components/ui.jsx';
import { ChargesDialog } from './Charges.jsx';
import { ChannelSelect } from '../components/ChannelSelect.jsx';
import { packView } from '../lib/book-profile.js';
import { SourceFields, sourcePoPayload, sourceReady, kindLabel } from './OrderSource.jsx';
import { PromoDialog, usePromoQuote, loyaltyOn } from './PosPromos.jsx';
import { PosMenu } from '../components/PosMenu.jsx';
import { useLineFile } from './PurchasePos.jsx';

// Người bán là chủ cửa hàng (không tính hoa hồng nhân viên)
const OWNER_SELLER = 'Chủ shop';

let seq = 0;
const METHODS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ / POS', 'TikTok Shop', 'COD'];
const lsGet = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* bỏ qua */ } };
const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) { /* bỏ qua */ } };
// Đơn mới đang làm dở (chưa lưu) giữ trên máy này theo từng sổ: đóng màn hình / chuyển trang / tải lại rồi mở Bán hàng vẫn còn nguyên.
// Chỉ xóa khi đã lưu đơn hoặc bấm "Bỏ đơn".
const draftKey = (book) => `gomsu.pos_draft.${book?.id || ''}`;
// Sửa đơn đã có: thay đổi chưa lưu giữ theo từng đơn, chỉ khôi phục khi đơn trên máy chủ chưa đổi từ lúc mở (stamp)
const editKey = (id) => `gomsu.pos_edit.${id}`;
// Màn hình Bán hàng đang mở trong tab này: tải lại trang (F5) thì tự mở lại đúng đơn đang làm
const POS_OPEN_KEY = 'gomsu.pos_open';
let posRestored = false;
export function reopenPos(book, open) {
  if (posRestored || !book) return;
  posRestored = true;
  try {
    const m = JSON.parse(sessionStorage.getItem(POS_OPEN_KEY) || 'null');
    if (m?.book === book.id) open('order-form', m.props || {});
  } catch (e) { /* bỏ qua */ }
}
function readDraft(book, kind0, cust0) {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(book)) || 'null');
    if (!d?.f?.lines?.length || (cust0 && d.f.customer_id && d.f.customer_id !== cust0)) return null;
    seq = Math.max(seq, ...d.f.lines.map((l) => Number(l.key) || 0));
    return { ...d, f: { ...d.f, ...(cust0 ? { customer_id: cust0 } : {}), ...(kind0 ? { kind: kind0 } : {}) } };
  } catch (e) { return null; }
}

// Ô tìm hàng hóa: chọn là thêm dòng; máy quét mã vạch (gõ mã + Enter) thêm ngay nếu trùng SKU
export function ProductSearch({ products, tier, book, onPick, inputRef }) {
  const [q, setQ] = useState(''); const [open, setOpen] = useState(false); const [hi, setHi] = useState(0);
  const boxRef = useRef(null); const listRef = useRef(null);
  const list = useMemo(() => {
    if (!q.trim()) return products.slice(0, 40);
    return searchRank(products, q, (p) => ({ codes: [p.sku, p.barcode], name: p.name, text: `${p.size || ''} ${p.color || ''} ${p.pattern || ''} ${p.category || ''}` }), 60);
  }, [products, q]);
  useEffect(() => {
    const h = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);
  useEffect(() => { listRef.current?.querySelector('.hi')?.scrollIntoView({ block: 'nearest' }); }, [hi]);
  const pick = (p) => { onPick(p); setQ(''); setHi(0); setOpen(false); inputRef.current?.focus(); };
  return (
    <div className="pos-search" ref={boxRef}>
      <Icon name="search" size={20} />
      <input ref={inputRef} value={q} placeholder="Tìm hàng hóa theo tên hoặc mã (F3)" autoComplete="off"
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, list.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === 'Enter') {
            e.preventDefault();
            const k = q.trim().toLowerCase();
            const exact = products.find((p) => p.sku.toLowerCase() === k || (p.barcode && p.barcode.toLowerCase() === k));
            if (exact) pick(exact); else if (open && list[hi]) pick(list[hi]);
          } else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); }
        }} />
      {q && <button className="pos-search-x" onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label="Xóa"><Icon name="x" size={16} /></button>}
      {open && (
        <div className="pos-results" ref={listRef}>
          {list.length === 0 && <div className="picker-empty">Không tìm thấy “{q}”</div>}
          {list.map((p, i) => (
            <button type="button" key={p.id} className={`pos-result${i === hi ? ' hi' : ''}`} onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
              {p.image_url ? <img src={p.image_url} alt="" /> : <span className="pos-thumb"><Icon name="box" size={18} /></span>}
              <span className="pos-result-main">
                <b>{p.name}{p.is_kit ? ' (bộ)' : p.is_service ? ' (dịch vụ)' : ''}</b>
                <span className="muted small">{p.sku}{productSub(p) ? ' · ' + productSub(p) : ''}</span>
              </span>
              <span className="pos-result-side">
                <b>{money(priceOf(p, { tier, book }))}</b>
                {p.is_service ? <span className="small muted">Dịch vụ</span> : <span className={`small ${p.available <= 0 ? 'bad' : 'muted'}`}>Có thể bán: {fq(p.available)} {p.unit}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function OrderPos({ id, copy_id, copy_delivery_id, kind: kind0, customer_id: cust0, quote_id, then_contract, onClose }) {
  const { settings, open, can, rpc, toast, book, session } = useApp();
  const products = useProducts();
  const priceBooks = usePriceBooks();
  const customers = useCustomers();
  const employees = useQ('employees', [['active', 'eq', 'true']], 'name', 500);
  // Nhân viên đang đăng nhập (tài khoản gắn hồ sơ nhân viên, không phải chủ sổ): đơn mới tự ghi người bán là chính mình
  const myEmp = book?.role !== 'owner' && book?.employee_id ? (employees.data || []).find((e) => e.id === book.employee_id) : null;
  const selfSeller = !!myEmp;
  // Tài khoản toàn quyền (tổng quản trị / quản lý sổ): đơn mới luôn mặc định người bán là "Chủ shop", không nhớ người bán của đơn trước
  const fullAdmin = !!session?.user?.is_admin || book?.role === 'owner';
  const funds = useFunds(can('thu_tien'));
  const { run, busy } = useAction();
  const searchRef = useRef(null); const rootRef = useRef(null); const lastAdded = useRef(null);
  const fresh = !id && !quote_id && !copy_id;
  const [draft] = useState(() => (fresh ? readDraft(book, kind0, cust0) : null));
  const [loaded, setLoaded] = useState(fresh);
  const [upd, setUpd] = useState(null); // hộp "Cập nhật hóa đơn": báo trước những gì phần mềm sẽ tự làm khi lưu
  const [armClose, setArmClose] = useState(false);
  const editBase = useRef(null); // {stamp, f}: bản đơn vừa tải từ máy chủ (sửa đơn)
  const [showCharges, setShowCharges] = useState(false);
  // Sửa đơn đã giao: các đợt giao (hóa đơn HD) để nhập phí vận chuyển riêng từng chuyến
  const [rounds, setRounds] = useState([]);
  const [promos, setPromos] = useState([]); const [showPromo, setShowPromo] = useState(false); const [ask, setAsk] = useState(null);
  // Đơn đặt: chọn luôn nơi sản xuất / mua, tạo đơn nhập ngay khi xác nhận đơn
  const [source, setSource] = useState(draft?.source || { kind: '', supplier_id: '', expected_date: '' });
  const [f, setF] = useState({
    kind: kind0 || 'ban_san', customer_id: cust0 || '', channel: (settings.channels || [])[0] || '', order_date: todayVN(), due_date: '',
    staff: (fullAdmin ? '' : lsGet('gomsu.staff')) || OWNER_SELLER, note: '', discount: 0, shipping_fee: 0, vat_rate: 0, transport: null, lines: [], price_book_id: '', price_level: '', pay_term: 'mac_dinh', pay_ratio: 70,
    pay: { amount: null, fund_id: '', method: 'Tiền mặt', fee: null },
    ...(draft?.f || {}),
  });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setPay = (k, v) => setF((s) => ({ ...s, pay: { ...s.pay, [k]: v } }));

  // Sao chép hóa đơn: lấy khách, hàng, giá, ghi chú của đơn cũ thành một đơn mới ngày hôm nay.
  // Sao chép hóa đơn HD lập từ đơn đặt hàng (copy_delivery_id): hóa đơn bán mới với đúng hàng, số lượng, giá của hóa đơn đó
  useEffect(() => {
    if (!copy_id) return;
    (async () => {
      const [o] = await rpc('q', { view: 'sales_orders', filters: [['id', 'eq', copy_id]] });
      if (copy_delivery_id) {
        const [inv] = await rpc('q', { view: 'order_invoices', filters: [['id', 'eq', copy_delivery_id]] });
        const dl = await rpc('q', { view: 'delivery_lines', filters: [['delivery_id', 'eq', copy_delivery_id]], order: 'id', limit: 500 });
        setF((s) => ({ ...s, kind: 'ban_san', customer_id: o.customer_id, channel: o.channel || '', staff: o.staff || s.staff, note: inv?.note || '',
          shipping_fee: inv?.shipping_fee || 0, vat_rate: o.vat_rate || 0, price_book_id: o.price_book_id || '', price_level: o.price_level || '', level_cust: o.customer_id,
          lines: dl.map((l) => { const c = l.unit_conv || 1; return { key: ++seq, product_id: l.product_id, qty: l.qty / c, unit_price: l.unit_price * c, unit: l.unit_name || l.unit,
            conv: c, discount_pct: l.discount_pct, note: l.line_note || '', pack_note: l.pack_note || '', manual: true, deal: false }; }) }));
        setLoaded(true);
        toast(`Đã sao chép từ hóa đơn ${inv?.code || ''} — kiểm tra lại rồi lưu thành hóa đơn mới`);
        return;
      }
      const ls = await rpc('q', { view: 'sales_order_lines', filters: [['order_id', 'eq', copy_id]], order: 'line_no' });
      setF((s) => ({ ...s, kind: o.kind, customer_id: o.customer_id, channel: o.channel || '', staff: o.staff || s.staff, note: o.note || '',
        shipping_fee: o.shipping_fee, vat_rate: o.vat_rate || 0, price_book_id: o.price_book_id || '', price_level: o.price_level || '', level_cust: o.customer_id,
        lines: ls.filter((l) => l.qty - (l.cancelled_qty || 0) > 0).map((l) => { const c = l.unit_conv || 1; return { key: ++seq, product_id: l.product_id,
          qty: (l.qty - (l.cancelled_qty || 0)) / c, unit_price: l.unit_price * c, unit: l.unit_name || l.unit, conv: c, discount_pct: l.discount_pct, note: l.note || '', pack_note: l.pack_note || '', manual: true, deal: !!l.custom_price }; }) }));
      setLoaded(true);
      toast(`Đã sao chép từ đơn ${o.code} — kiểm tra lại rồi lưu thành đơn mới`);
    })().catch((e) => toast(e.message, 'err'));
  }, [copy_id]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const [o] = await rpc('q', { view: 'sales_orders', filters: [['id', 'eq', id]] });
      const ls = await rpc('q', { view: 'sales_order_lines', filters: [['order_id', 'eq', id]], order: 'line_no' });
      const trip = (await rpc('q', { view: 'driver_trips', filters: [['order_id', 'eq', id]] })).find((t) => !t.delivery_id && !t.shipment_id);
      const op = await rpc('order_promos', { order_id: id });
      const dls = await rpc('q', { view: 'deliveries', filters: [['order_id', 'eq', id]], order: 'created_at', limit: 500 });
      setRounds(dls.map((x) => ({ id: x.id, code: x.code, date: x.delivery_date, fee: Number(x.shipping_fee) || 0 })));
      setPromos(op.map((x) => (x.kind === 'promo' ? { kind: 'promo', id: x.ref_id } : x.kind === 'points' ? { kind: 'points', points: x.points } : { kind: x.kind, code: x.code })));
      const promoSum = op.reduce((t, x) => t + x.amount, 0);
      const stamp = JSON.stringify([o.status, o.order_total, o.delivery_count, ls.map((l) => [l.id, l.qty, l.cancelled_qty, l.unit_price, l.discount_pct, l.delivered_qty, l.note || '', l.pack_note || ''])]);
      let saved = null; try { saved = JSON.parse(localStorage.getItem(editKey(id)) || 'null'); } catch (e) { /* bỏ qua */ }
      if (saved && saved.stamp !== stamp) { lsDel(editKey(id)); saved = null; }
      if (saved?.f?.lines) seq = Math.max(seq, ...saved.f.lines.map((l) => Number(l.key) || 0));
      setF((s) => { const server = { ...s, kind: o.kind, customer_id: o.customer_id, channel: o.channel || '', order_date: o.order_date, due_date: o.due_date || '', staff: o.staff || '',
        note: o.note || '', discount: Math.max(0, (o.discount || 0) - promoSum), shipping_fee: o.shipping_fee, vat_rate: o.vat_rate || 0, price_book_id: o.price_book_id || '', price_level: o.price_level || '', pay_term: o.pay_term || 'mac_dinh', pay_ratio: o.pay_ratio || 70, transport: trip ? { driver_id: trip.driver_id, amount: trip.amount, payer: trip.payer, collect: trip.collect, note: trip.note || '' } : null, status0: o.status, code: o.code, delivery_count: o.delivery_count || 0, paid_net: o.paid_net || 0, customer0: o.customer_id,
        // Sửa đơn: ô tiền khách trả là tổng đã trả cho đơn (sửa lên = thu thêm, sửa xuống = bớt phiếu thu của đơn)
        pay: { ...s.pay, amount: o.paid_net > 0 ? o.paid_net : null },
        delivered0: ls.filter((l) => l.delivered_qty > 0).map((l) => ({ id: l.id, sku: l.sku, product_id: l.product_id, delivered: l.delivered_qty })),
        lines: ls.filter((l) => l.qty - (l.cancelled_qty || 0) > 0 || l.delivered_qty > 0).map((l) => { const c = l.unit_conv || 1; return { key: ++seq, id: l.id, product_id: l.product_id,
          qty: (l.qty - (l.cancelled_qty || 0)) / c, unit_price: l.unit_price * c, unit: l.unit_name || l.unit, conv: c, delivered: l.delivered_qty || 0,
          discount_pct: l.discount_pct, po_line_id: l.po_line_id, note: l.note || '', pack_note: l.pack_note || '', manual: true, deal: !!l.custom_price }; }) };
        editBase.current = { stamp, f: JSON.stringify(server) };
        return saved?.f ? { ...server, ...saved.f } : server; });
      if (saved?.f) toast(`Đã khôi phục các thay đổi chưa lưu của đơn ${o.code}`);
      setLoaded(true);
    })().catch((e) => toast(e.message, 'err'));
  }, [id]);

  // Chuyển từ báo giá: sao chép khách và các dòng có gắn hàng hóa
  useEffect(() => {
    if (!quote_id) return;
    rpc('q', { view: 'quotes', filters: [['id', 'eq', quote_id]] }).then(([q]) => {
      const b = q.body; const ls = b.groups.flatMap((g) => g.lines).filter((l) => l.product_id);
      setF((s) => ({ ...s, customer_id: q.customer_id || s.customer_id, note: `Theo báo giá ${q.code}${q.site ? ' · ' + q.site : ''}`, vat_rate: b.vat_mode === 'them' ? b.vat_rate : 0, shipping_fee: b.ship?.amount || 0, price_book_id: b.price_book_id || '', price_level: b.price_level || '',
        lines: ls.map((l) => ({ key: ++seq, product_id: l.product_id, qty: l.qty, unit_price: l.price, conv: 1, discount_pct: 0, note: l.note || '', manual: true, deal: !!l.deal })) }));
      setLoaded(true);
    }).catch((e) => toast(e.message, 'err'));
  }, [quote_id]);

  useEffect(() => {
    if (!f.customer_id && customers.data) { const kl = customers.data.find((c) => c.code === 'KL'); if (kl) set('customer_id', kl.id); }
    if (!f.pay.fund_id && funds.data?.length) setPay('fund_id', funds.data[0].id);
  }, [customers.data, funds.data]);

  const cust = customers.data?.find((c) => c.id === f.customer_id);
  const custTier = cust?.price_tier || 1;
  // Mức giá đang áp dụng: người bán chọn trong ô bảng giá, mặc định theo mức giá của khách
  const tier = levelTier(f.price_level, custTier);
  // Giảm giá theo nhóm khách (Khách hàng → Nhóm khách hàng): % vào chiết khấu từng dòng mới, VND vào giảm giá cả đơn
  const grpInfo = cust?.kind ? settings.customer_group_info?.[cust.kind] : null;
  const grpPct = grpInfo?.discount_type === 'pct' ? Number(grpInfo.discount) || 0 : 0;
  useEffect(() => {
    if (id || quote_id || !cust) return;
    setF((s) => ({ ...s, discount: grpInfo?.discount_type === 'vnd' ? Number(grpInfo.discount) || 0 : 0,
      lines: s.lines.map((l) => (l.manual ? l : { ...l, discount_pct: grpPct })) }));
  }, [cust?.id, cust?.kind]);
  const pmap = useMemo(() => Object.fromEntries((products.data || []).map((p) => [p.id, packView(p, settings)])), [products.data, settings]);
  // Bảng giá có tên: chỉ hiện bảng đang hiệu lực, đúng nhóm khách và người tạo
  const myBooks = booksFor(priceBooks.data, cust, session?.user?.id);
  const pbook = (priceBooks.data || []).find((b) => b.id === f.price_book_id) || null;
  // Đổi khách: tự chọn bảng giá của nhóm khách đó; bảng đang chọn không còn áp dụng thì về bảng giá chung
  useEffect(() => {
    if (id || quote_id || !priceBooks.data || !cust) return;
    const own = autoBookFor(myBooks, cust);
    setF((s) => ({ ...s, price_level: s.customer_id === s.level_cust ? s.price_level : '', level_cust: s.customer_id,
      price_book_id: own ? own.id : myBooks.some((b) => b.id === s.price_book_id) ? s.price_book_id : '' }));
  }, [cust?.id, cust?.kind, priceBooks.data]);
  const linePrice = (p, l) => priceOf(p, { tier, book: pbook, unit: findUnit(p, l.unit) });
  // Khách quen: giá lần gần nhất đã bán cho khách này theo từng mặt hàng (khách lẻ không có).
  // Thêm hàng khách đã từng lấy → tự lấy lại đúng giá và chiết khấu lần trước (ghi là giá riêng, đổi bảng giá không ghi đè).
  const [lastP, setLastP] = useState({});
  useEffect(() => {
    if (!cust?.id || cust.code === 'KL') { setLastP({}); return undefined; }
    let alive = true;
    rpc('last_prices', { customer_id: cust.id, except_order_id: id || null })
      .then((rows) => { if (alive) setLastP(Object.fromEntries(rows.map((r) => [r.product_id, r]))); })
      .catch(() => { if (alive) setLastP({}); });
    return () => { alive = false; };
  }, [cust?.id, id]);
  const lastFor = (p, unit) => {
    const r = lastP[p.id];
    if (!r) return null;
    const conv = findUnit(p, unit)?.conv || 1;
    return { unit_price: Math.round(r.unit_price * conv * 100) / 100, discount_pct: Number(r.discount_pct) || 0, manual: true, deal: true, last: { date: r.order_date, code: r.order_code } };
  };
  // Chọn khách sau khi đã gõ hàng / đổi sang khách khác: dòng chưa sửa giá tay lấy giá lần trước của khách mới;
  // dòng đang mang giá lần trước của khách cũ mà khách mới chưa từng lấy thì về lại bảng giá
  useEffect(() => {
    setF((s) => ({ ...s, lines: s.lines.map((l) => {
      const p = pmap[l.product_id];
      if (!p || (l.manual && !l.last) || l.po_line_id) return l;
      const lp = lastFor(p, l.unit);
      if (lp) return { ...l, ...lp };
      return l.last ? { ...l, unit_price: linePrice(p, l), discount_pct: grpPct, manual: false, deal: false, last: null } : l;
    }) }));
  }, [lastP]);
  // Đổi khách / bảng giá → giá các dòng chưa sửa tay theo mức giá của khách hoặc bảng giá
  useEffect(() => {
    setF((s) => ({ ...s, lines: s.lines.map((l) => (!l.manual && pmap[l.product_id] ? { ...l, unit_price: linePrice(pmap[l.product_id], l) } : l)) }));
  }, [tier, pmap, pbook]);
  // Người bán đổi bảng giá / mức giá: tính lại giá mọi dòng theo lựa chọn mới, kể cả dòng mở từ đơn cũ; dòng đặt giá riêng (khách deal) giữ nguyên
  const pickPriceSource = (v) => {
    const next = parsePriceSource(v, custTier);
    const nb = (priceBooks.data || []).find((b) => b.id === next.price_book_id) || null;
    const nt = levelTier(next.price_level, custTier);
    setF((s) => ({ ...s, ...next, lines: s.lines.map((l) => { const p = pmap[l.product_id];
      return p && !l.deal ? { ...l, unit_price: priceOf(p, { tier: nt, book: nb, unit: findUnit(p, l.unit) }), manual: false } : l; }) }));
  };
  const sellable = useMemo(() => (products.data || []).filter((p) => p.sell_direct), [products.data]);

  const addProduct = (p) => {
    if (pbook && pbook.items[p.id] == null) {
      if (!pbook.allow_others) { toast(`“${p.name}” không có trong bảng giá ${pbook.name}`, 'err'); return; }
      if (pbook.warn_others) toast(`“${p.name}” không có trong bảng giá ${pbook.name} — lấy giá chung`, 'err');
    }
    setF((s) => {
      const ex = s.lines.find((l) => l.product_id === p.id && !l.po_line_id && (l.conv || 1) === 1);
      if (ex) { lastAdded.current = ex.key; return { ...s, lines: s.lines.map((l) => (l === ex ? { ...l, qty: (Number(l.qty) || 0) + 1 } : l)) }; }
      const key = ++seq; lastAdded.current = key;
      const l = { key, product_id: p.id, qty: 1, unit: p.unit, conv: 1, discount_pct: grpPct, note: p.order_note || '', manual: false };
      return { ...s, lines: [...s.lines, { ...l, unit_price: linePrice(p, l), ...lastFor(p, p.unit) }] };
    });
  };
  // Import file (menu ☰): thêm nhiều dòng từ Excel có cột Mã hàng, Số lượng, Đơn giá, Giảm giá (số tiền trên mỗi đơn vị)
  const fileLine = (p, x) => {
    const l = { key: ++seq, product_id: p.id, qty: x.qty ?? 1, unit: p.unit, conv: 1, note: p.order_note || '', manual: x.price != null, deal: x.price != null };
    const price = x.price ?? linePrice(p, l);
    return { ...l, unit_price: price, discount_pct: x.discount > 0 && price > 0 ? Math.min(100, Math.round((x.discount / price) * 10000) / 100) : grpPct };
  };
  const file = useLineFile(sellable, toast, fileLine, (add) => setF((s) => ({ ...s, lines: [...s.lines, ...add] })), (p) => linePrice(p, { unit: p.unit }));
  const setUnit = (l, name) => {
    const p = pmap[l.product_id]; const u = findUnit(p, name);
    setLine(l.key, { unit: u.name, conv: u.conv, unit_price: l.manual ? (Number(l.unit_price) || 0) / (l.conv || 1) * u.conv : linePrice(p, { unit: u.name }) });
  };
  // Giá riêng: khách deal lại giá một mặt hàng → khóa đơn giá dòng đó (lấy giá ở bảng giá khác hoặc tự nhập), đổi bảng giá của đơn không ghi đè
  const setPrice = (l, v) => { if (Number(v) !== Number(l.unit_price)) setLine(l.key, { unit_price: v, manual: true, deal: true, last: null }); };
  const resetDeal = (l) => { const p = pmap[l.product_id]; setLine(l.key, { deal: false, manual: false, last: null, ...(p ? { unit_price: linePrice(p, l) } : {}) }); };
  const customDeal = (l) => {
    setLine(l.key, { deal: true, manual: true });
    const inp = rootRef.current?.querySelector(`[data-line="${l.key}"] .pos-price input`); inp?.focus(); inp?.select();
  };
  useEffect(() => {
    if (!lastAdded.current) return;
    const el = rootRef.current?.querySelector(`[data-line="${lastAdded.current}"]`);
    if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    lastAdded.current = null;
  }, [f.lines]);
  const setLine = (key, patch) => setF((s) => ({ ...s, lines: s.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const delLine = (key) => setF((s) => ({ ...s, lines: s.lines.filter((l) => l.key !== key) }));

  const lineTotal = (l) => Math.round((Number(l.qty) || 0) * (Number(l.unit_price) || 0) * (1 - (Number(l.discount_pct) || 0) / 100));
  const gross = f.lines.reduce((s, l) => s + lineTotal(l), 0);
  const baseQty = (l) => (Number(l.qty) || 0) * (l.conv || 1);
  const qtySum = f.lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const wLines = f.lines.map((l) => weightOf(baseQty(l), pmap[l.product_id]));
  const sellerOpts = [...new Set([OWNER_SELLER, ...(employees.data || []).map((e) => e.name), ...(settings.staff_names || []), f.staff].filter(Boolean))];
  // Đơn mới: nhân viên lên đơn → người bán là chính mình; chủ shop chưa chọn → "Chủ shop"
  useEffect(() => { if (id) return; if (myEmp ? f.staff !== myEmp.name : !f.staff) set('staff', myEmp ? myEmp.name : OWNER_SELLER); }, [myEmp?.name, id, f.staff]);
  const weightSum = wLines.reduce((s, w) => s + (w || 0), 0);
  const noWeight = f.lines.filter((l, i) => wLines[i] === null && Number(l.qty) > 0).length;
  const promoLines = f.lines.filter((l) => l.product_id && Number(l.qty) > 0).map((l) => ({ product_id: l.product_id, qty: baseQty(l), unit_price: (Number(l.unit_price) || 0) / (l.conv || 1), discount_pct: Number(l.discount_pct) || 0 }));
  const promoOn = loyaltyOn(settings) || promos.length > 0;
  const quote = usePromoQuote({ promos: promoOn ? promos : [], lines: promoLines, customerId: f.customer_id, date: f.order_date, orderId: id });
  const promoAmt = promos.length ? quote.total : 0;
  const goods = Math.max(0, Math.round(gross - (Number(f.discount) || 0) - promoAmt));
  const vatAmt = Math.round(goods * (Number(f.vat_rate) || 0) / 100);
  const total = goods + vatAmt + (Number(f.shipping_fee) || 0);
  const payAmt = Number(f.pay.amount) || 0;
  const editing = !!id;
  const isDat = f.kind === 'dat_hang';
  const isOnline = /tiktok|shopee|lazada|facebook/i.test(f.channel || '');
  const priceNames = settings.price_names || ['Giá 1', 'Giá 2', 'Giá 3'];

  // Phím tắt: F3 tìm hàng, F4 tìm khách
  useEffect(() => {
    const h = (e) => {
      const all = document.querySelectorAll('.overlay, .pos-overlay'); if (all[all.length - 1] !== rootRef.current) return;
      if (e.key === 'F3') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'F4') { e.preventDefault(); rootRef.current?.querySelector('.pos-cust .picker-box')?.click(); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, []);
  const ready = loaded && !!products.data && !!customers.data;
  useEffect(() => { if (ready) setTimeout(() => searchRef.current?.focus(), 50); }, [ready]);
  useEffect(() => { if (!armClose) return undefined; const t = setTimeout(() => setArmClose(false), 4000); return () => clearTimeout(t); }, [armClose]);
  // Đơn mới: đóng là giữ lại đơn đang làm; bỏ đơn bằng nút "Bỏ đơn". Sửa đơn đã có: đóng là bỏ các thay đổi (bấm hai lần)
  const tryClose = () => {
    if (fresh) { if (f.lines.length) toast('Đã giữ lại đơn đang làm — bấm Bán hàng để làm tiếp'); onClose(); return; }
    if (f.lines.length && !armClose) { setArmClose(true); return; } if (id) lsDel(editKey(id)); onClose();
  };
  const discard = () => { if (!armClose) { setArmClose(true); return; } lsDel(draftKey(book)); onClose(); };
  const firstSave = useRef(true);
  useEffect(() => {
    if (id || !loaded) return;
    if (firstSave.current) { firstSave.current = false; if (!f.lines.length) return; }
    if (f.lines.length) lsSet(draftKey(book), JSON.stringify({ f, source })); else lsDel(draftKey(book));
  }, [f, source, loaded]);
  // Sửa đơn: giữ thay đổi chưa lưu (khác bản trên máy chủ) để F5 / mất mạng không mất
  useEffect(() => {
    if (!id || !loaded || !editBase.current) return;
    const cur = JSON.stringify(f);
    if (cur === editBase.current.f) lsDel(editKey(id)); else lsSet(editKey(id), JSON.stringify({ stamp: editBase.current.stamp, f }));
  }, [f, loaded]);
  // Đánh dấu màn hình đang mở (theo tab): F5 mở lại đúng đơn; đóng màn hình thì bỏ dấu
  useEffect(() => {
    const props = id ? { id, then_contract } : loaded ? { then_contract } : { copy_id, copy_delivery_id, kind: kind0, customer_id: cust0, quote_id, then_contract };
    try { sessionStorage.setItem(POS_OPEN_KEY, JSON.stringify({ book: book?.id, props: JSON.parse(JSON.stringify(props)) })); } catch (e) { /* bỏ qua */ }
  }, [id, loaded]);
  useEffect(() => () => { try { sessionStorage.removeItem(POS_OPEN_KEY); } catch (e) { /* bỏ qua */ } }, []);

  const submit = async (mode, print, confirmed, agreed) => {
    const lines = f.lines.filter((l) => l.product_id && Number(l.qty) > 0);
    if (!lines.length) { toast('Đơn hàng chưa có sản phẩm — gõ tên hàng vào ô tìm kiếm', 'err'); searchRef.current?.focus(); return; }
    if (promos.length && quote.error) { toast(quote.error, 'err'); return; }
    // Như KiotViet "Cập nhật hóa đơn": sửa đơn đã giao / đã thu mà phải đổi chứng từ cũ thì báo trước, người dùng chỉ cần bấm Đồng ý
    if (editing && !agreed) {
      const items = [];
      if (f.customer0 && f.customer_id !== f.customer0 && f.paid_net > 0) items.push(`Các phiếu thu của đơn (${money(f.paid_net)} đ) tự chuyển sang khách mới; phiếu thu chung với đơn khác sẽ được tách riêng phần của đơn này`);
      const changed = (f.delivered0 || []).filter((x) => { const l = lines.find((y) => y.id === x.id); return !l || l.product_id !== x.product_id || baseQty(l) < x.delivered - 1e-9; });
      if (changed.length) items.push(`Hàng đã giao bị bỏ / đổi / giảm (${changed.map((x) => x.sku).join(', ')}): tự hủy ${f.delivery_count} phiếu giao cũ, hàng nhập lại kho, rồi giao lại theo đơn mới`);
      if (items.length) { setUpd({ mode, print, confirmed, items }); return; }
    }
    // Thiết lập "Hiển thị xác nhận trước khi hoàn thành đơn hàng": thu ngân xem lại tiền trước khi hoàn thành
    if (settings.confirm_complete && mode === 'deliver' && !confirmed) { setAsk({ print }); return; }
    const placeSource = isDat && can('nhap_hang') && mode !== 'draft' && !!source.kind;
    if (placeSource && !sourceReady(source)) { toast(source.kind === 'dat_sx' ? 'Chưa chọn xưởng sản xuất' : 'Chưa chọn nhà cung cấp', 'err'); return; }
    lsSet('gomsu.staff', f.staff || '');
    const p = {
      id: id || null, kind: f.kind, customer_id: f.customer_id, channel: f.channel, order_date: f.order_date, due_date: f.due_date || null, staff: f.staff,
      note: f.note, discount: Number(f.discount) || 0, ...(promoOn ? { promos } : {}), shipping_fee: Number(f.shipping_fee) || 0, vat_rate: Number(f.vat_rate) || 0, transport: f.transport, quote_id: quote_id || null,
      ...(f.ship_split ? { delivery_ships: Object.entries(f.ship_split).map(([k, v]) => ({ id: k, shipping_fee: Number(v) || 0 })) } : {}),
      price_book_id: f.price_book_id || null, price_level: f.price_level || null,
      ...(f.kind === 'dat_hang' ? { pay_term: f.pay_term, pay_ratio: Number(f.pay_ratio) || 70 } : {}),
      status: mode === 'draft' ? 'nhap' : 'xac_nhan', deliver_now: mode === 'deliver',
      lines: lines.map((l) => ({ id: l.id || null, product_id: l.product_id, qty: baseQty(l), unit_price: (Number(l.unit_price) || 0) / (l.conv || 1),
        unit_name: (l.conv || 1) !== 1 ? l.unit : null, discount_pct: Number(l.discount_pct) || 0,
        po_line_id: l.po_line_id || null, note: (l.note || '').trim() || null, pack_note: (l.pack_note || '').trim() || null, custom_price: !!l.deal })),
      deposit: mode === 'draft' ? null
        : editing ? (payAmt !== (f.paid_net || 0) ? { total: Math.min(payAmt, mode === 'deliver' ? total : payAmt), fund_id: f.pay.fund_id, method: f.pay.method, fee: f.pay.fee || 0 } : null)
        : payAmt > 0 ? { amount: Math.min(payAmt, mode === 'deliver' ? total : payAmt), fund_id: f.pay.fund_id, method: f.pay.method, fee: f.pay.fee || 0 } : null,
    };
    const r = await run('save_sales_order', p, (r2) => `Đã lưu đơn ${r2.code}${r2.delivery_code ? ' · đã giao (' + r2.delivery_code + ')' : ''}${r2.payment_code ? ' · phiếu thu ' + r2.payment_code : ''}`);
    if (r && placeSource) {
      try {
        const ls = await rpc('q', { view: 'sales_order_lines', filters: [['order_id', 'eq', r.id]] });
        const todo = ls.filter((l) => !l.po_line_id && l.remaining_qty > 0 && !l.is_kit);
        if (todo.length) {
          const po = await rpc('save_purchase_order', { request_id: crypto.randomUUID?.() || String(Date.now()), ...sourcePoPayload({ order_id: r.id, source, lines: todo, products: products.data }) });
          toast(`Đã tạo ${kindLabel(source.kind)} ${po.code}`);
        }
      } catch (e) { toast('Đã lưu đơn nhưng chưa đặt được xưởng / nhà cung cấp: ' + e.message, 'err'); }
    }
    if (r) {
      if (id) lsDel(editKey(id)); else lsDel(draftKey(book));
      onClose();
      if (r.notices?.length) toast(`Đã tự động xử lý đơn ${r.code}: ${r.notices.join('; ')}`);
      if (r.checks?.length) toast(`Giấy tờ liên quan cần kiểm tra (đã ghi vào lịch sử đơn ${r.code}): ${r.checks.join('; ')}`, 'err');
      if (r.warnings?.length) toast('Lưu ý tồn kho: ' + r.warnings.join('; '), 'err');
      if (then_contract) open('contract-form', { order_id: r.id });
      else if (print) open('doc', { kind: 'order', id: r.id, type: isDat ? (isCompany(cust, settings) ? 'don_dat_hang' : 'don_dat_hang_cn') : 'hoa_don' });
      else if (!editing) open('order', { id: r.id });
    }
  };
  const savingConfirmed = editing && f.status0 === 'xac_nhan';
  const mainMode = isDat || savingConfirmed ? 'confirm' : 'deliver';

  if (!loaded || !products.data || !customers.data) return <div className="pos-overlay" ref={rootRef}><div className="pos-top"><span className="grow" /><button className="pos-close" onClick={onClose}><Icon name="x" /></button></div><Loading /></div>;
  return (
    <div className="pos-overlay" ref={rootRef} role="dialog" aria-modal="true" aria-label="Tạo đơn bán">
      <div className="pos-top">
        <ProductSearch products={sellable} tier={tier} book={pbook} onPick={addProduct} inputRef={searchRef} />
        <div className="pos-tab">
          <Icon name="cart" size={17} />
          <b>{editing ? `Sửa đơn ${f.code}` : isDat ? 'Đơn đặt riêng' : 'Đơn bán mới'}</b>
        </div>
        <span className="grow" />
        <div className="seg pos-kind">
          <button className={!isDat ? 'on' : ''} onClick={() => set('kind', 'ban_san')}>Bán có sẵn</button>
          <button className={isDat ? 'on' : ''} onClick={() => set('kind', 'dat_hang')}>Đặt riêng</button>
        </div>
        <PosMenu screen="sale" dirty={f.lines.length > 0} onClose={onClose} onImport={file.pick} keys={[['F3', 'Tìm hàng hóa'], ['F4', 'Tìm khách hàng']]} />
        <button className={`pos-close${armClose && !fresh ? ' armed' : ''}`} onClick={tryClose} title="Đóng">{armClose && !fresh ? <span className="small">Bỏ đơn đang làm? Bấm lần nữa</span> : <Icon name="x" />}</button>
      </div>

      {showCharges && <ChargesDialog goods={goods} vatRate={f.vat_rate} shippingFee={f.shipping_fee} transport={f.transport} onClose={() => setShowCharges(false)}
        rounds={rounds.map((x) => ({ ...x, fee: f.ship_split?.[x.id] ?? x.fee }))} allDelivered={f.lines.every((l) => baseQty(l) <= (l.delivered || 0) + 1e-9)}
        onApply={(r) => setF((s) => ({ ...s, vat_rate: r.vat_rate, shipping_fee: r.shipping_fee, transport: r.transport, ship_split: r.ship_split || undefined }))} />}
      {showPromo && <PromoDialog promos={promos} setPromos={setPromos} quote={quote} date={f.order_date} customer={cust} onClose={() => setShowPromo(false)} />}
      {upd && <Modal title="Cập nhật hóa đơn" size="sm" onClose={() => setUpd(null)}
        footer={<><Btn onClick={() => setUpd(null)}>Bỏ qua</Btn><Btn kind="primary" busy={busy} onClick={() => { const u = upd; setUpd(null); submit(u.mode, u.print, u.confirmed, true); }}>Đồng ý</Btn></>}>
        <div className="stack-s">
          <div>Khi lưu thay đổi trên hóa đơn <b>{f.code}</b>, phần mềm sẽ tự động:</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{upd.items.map((x) => <li key={x}>{x}</li>)}</ul>
          <div>Bạn có muốn tiếp tục?</div>
        </div>
      </Modal>}
      {ask && <Modal title="Xác nhận hoàn thành đơn" size="sm" onClose={() => setAsk(null)}
        footer={<><Btn onClick={() => setAsk(null)}>Quay lại</Btn><Btn kind="primary" busy={busy} onClick={() => { const a = ask; setAsk(null); submit('deliver', a.print, true, true); }}>Hoàn thành</Btn></>}>
        <div className="pos-sum">
          <span>Khách hàng</span><b className="r">{cust?.name}</b>
          <span>Khách cần trả</span><b className="r">{money(total)}</b>
          <span>Khách thanh toán</span><b className="r">{money(payAmt)}</b>
          <span>{payAmt >= total ? 'Tiền thừa trả khách' : 'Ghi nợ khách'}</span><b className={`r${payAmt < total ? ' bad' : ''}`}>{money(Math.abs(total - payAmt))}</b>
        </div>
      </Modal>}
      <div className="pos-body">
        <div className="pos-left">
          <div className="pos-lines">
            {editing && (f.delivery_count > 0 || f.paid_net > 0) && (
              <div className="pos-edit-note">
                <Icon name="alert" size={16} />
                <span>{f.delivery_count > 0 ? `Đơn đã giao ${f.delivery_count} đợt. ` : ''}{f.paid_net > 0 ? `Đã thu ${money(f.paid_net)} đ. ` : ''}
                  Sửa thoải mái như đơn mới: đổi khách, sửa giá, thêm / bỏ hàng, giảm số lượng. Phần mềm tự chuyển phiếu thu sang khách mới,
                  tự hủy phiếu giao cũ và giao lại khi cần, rồi báo lại cho bạn.</span>
              </div>
            )}
            {f.lines.length === 0 && (
              <div className="pos-empty">
                <Icon name="search" size={34} />
                <div><b>Gõ tên hoặc mã sản phẩm vào ô tìm kiếm phía trên</b></div>
                <div className="muted">Chọn là thêm vào đơn ngay. Chọn lại cùng sản phẩm sẽ cộng thêm số lượng. Có thể dùng máy quét mã vạch.</div>
              </div>
            )}
            {f.lines.map((l, i) => {
              const p = pmap[l.product_id] || {};
              const ps = packSpec(p); const pk = packing(baseQty(l), ps.per, ps.unit, p.unit);
              const us = unitsOf(p).filter((u) => u.conv === 1 || u.sell_direct || u.name === l.unit);
              const kg = wLines[i];
              return (
                <div className="pos-line" key={l.key} data-line={l.key}>
                  <div className="pos-line-no">{i + 1}</div>
                  <button className="pos-line-del" onClick={() => delLine(l.key)} aria-label="Xóa dòng"
                    title={l.delivered > 0 ? 'Dòng đã giao — khi lưu, phiếu giao cũ tự hủy và giao lại theo đơn mới' : 'Xóa dòng'}><Icon name="x" size={16} /></button>
                  <div className="pos-line-info">
                    <div className="pos-line-name"><span className="muted">{p.sku}</span> <b>{p.name || '…'}</b>{p.is_kit ? ' (bộ)' : p.is_service ? ' (dịch vụ)' : ''}</div>
                    {l.delivered > 0 && <div className="small warn">Đã giao {fq(l.delivered)} {p.unit}{baseQty(l) < l.delivered ? ' — khi lưu sẽ tự hủy phiếu giao cũ và giao lại' : ''}</div>}
                    {(productSub(p) || (l.conv || 1) !== 1) && <div className="small muted">
                      {productSub(p)}{(l.conv || 1) !== 1 ? `${productSub(p) ? ' · ' : ''}= ${fq(baseQty(l))} ${p.unit}` : ''}
                    </div>}
                    <div className="pos-split">
                      {pk.text || l.pack_note ? <PackChip auto={pk.text} value={l.pack_note || ''} onChange={(v) => setLine(l.key, { pack_note: v })} />
                        : settings.packaging !== false && p.id && !p.is_kit && !p.is_service && !p.units?.length ? <button className="link-btn small" onClick={() => open('product', { id: p.id })}>+ Khai số {String(p.unit || 'cái').toLowerCase()}/thùng để tự chia thùng</button> : null}
                      {!pk.text && !l.pack_note && p.id && !p.is_service && <PackChip auto="" value="" onChange={(v) => setLine(l.key, { pack_note: v })} />}
                      {kg !== null && <span className="pos-kg">{fmtKg(kg)}</span>}
                    </div>
                    <input className="pos-note" value={l.note || ''} maxLength={300} onChange={(e) => setLine(l.key, { note: e.target.value })}
                      placeholder="Ghi chú cho hàng này (đặc điểm, men, kích thước, yêu cầu đóng gói…)" />
                  </div>
                  <div className="pos-qty">
                    <button onClick={() => setLine(l.key, { qty: Math.max(0, (Number(l.qty) || 0) - 1) })} aria-label="Bớt 1">−</button>
                    <NumInput money={false} min={0} value={l.qty} onChange={(v) => setLine(l.key, { qty: v })} aria-label="Số lượng" />
                    <button onClick={() => setLine(l.key, { qty: (Number(l.qty) || 0) + 1 })} aria-label="Thêm 1">+</button>
                    {us.length > 1 ? <select className="pos-unit pos-unit-sel" value={l.unit || p.unit} onChange={(e) => setUnit(l, e.target.value)} aria-label="Đơn vị tính">
                      {us.map((u) => <option key={u.name} value={u.name}>{u.name}</option>)}</select> : <span className="pos-unit">{l.unit || p.unit}</span>}
                  </div>
                  <div className={`pos-price${l.deal ? ' deal' : ''}`}>
                    <span className="pos-price-head"><span className="muted small">{l.last ? 'Giá lần trước' : l.deal ? 'Giá riêng' : 'Đơn giá'}</span>
                      {p.id && <DealPriceButton deal={l.deal} price={l.unit_price} onCustom={() => customDeal(l)} onReset={() => resetDeal(l)}
                        onPick={(v) => setLine(l.key, { unit_price: v, manual: true, deal: true, last: null })}
                        choices={priceChoices(p, { priceNames, books: myBooks, canCost: can('xem_gia_von'), custTier: cust ? custTier : null, unit: findUnit(p, l.unit) })} />}</span>
                    <NumInput suffix={false} value={l.unit_price} onChange={(v) => setPrice(l, v)} aria-label={l.deal ? 'Giá riêng' : 'Đơn giá'} />
                    {l.last && <span className="pos-deal-list small muted" title="Giá và chiết khấu tự lấy theo lần gần nhất bán mặt hàng này cho khách">Bán ngày {dmy(l.last.date)}{l.last.code ? ` · ${l.last.code}` : ''}</span>}
                    {l.deal && p.id && linePrice(p, l) !== Number(l.unit_price) && <span className="pos-deal-list small muted">Bảng giá {money(linePrice(p, l))}</span>}
                  </div>
                  <label className="pos-ck"><span className="muted small">CK %</span><NumInput money={false} min={0} max={100} value={l.discount_pct} onChange={(v) => setLine(l.key, { discount_pct: v })} aria-label="Chiết khấu %" /></label>
                  <div className="pos-line-total">{money(lineTotal(l))}</div>
                </div>
              );
            })}
          </div>
          <div className="pos-ordernote">
            <Icon name="edit" size={17} />
            <input value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="Ghi chú đơn hàng" maxLength={1000} />
          </div>
        </div>

        <div className="pos-right">
          <div className="pos-meta">
            {/* Người bán: chủ shop hoặc nhân viên — doanh số đơn tính cho người này để tính hoa hồng. Nhân viên (có hồ sơ) tự lên đơn thì cố định là chính mình */}
            <select className="pos-staff" value={f.staff || ''} onChange={(e) => set('staff', e.target.value)} disabled={selfSeller && !id} aria-label="Người bán" title="Người bán (doanh số tính hoa hồng cho người này)">
              <option value="">Người bán…</option>
              {sellerOpts.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <DateInput value={f.order_date} onChange={(v) => set('order_date', v)} max={todayVN()} />
          </div>
          <div className="pos-cust">
            <Picker items={customers.data} value={f.customer_id} onChange={(v) => set('customer_id', v)} placeholder="Tìm khách hàng (F4)"
              getLabel={(c) => c.name} getSub={(c) => `${c.code}${c.phone ? ' · ' + c.phone : ''}`}
              filterKeys={(c) => `${c.name} ${c.code} ${c.phone || ''} ${String(c.phone || '').replace(/\D/g, '')}`}
              onCreate={(name) => open('party', { type: 'kh', name, onSaved: (r) => set('customer_id', r.id) })} createLabel="Thêm khách mới"
              onEdit={(can('danh_muc') || can('ban_hang')) && cust && cust.code !== 'KL' ? (c) => open('party', { type: 'kh', id: c.id }) : undefined} editLabel="Sửa thông tin khách hàng" />
            <button className="pos-cust-add" title="Thêm khách mới" onClick={() => open('party', { type: 'kh', onSaved: (r) => set('customer_id', r.id) })}><Icon name="plus" size={18} /></button>
          </div>
          <Select value={priceSourceValue(f, custTier)} onChange={pickPriceSource} aria-label="Bảng giá"
            options={priceSourceOptions(priceNames, myBooks, can('xem_gia_von'), cust ? custTier : null)} />
          {cust && cust.code !== 'KL' && <div className="small muted pos-cust-info">{cust.phone || 'Chưa có SĐT'} · {priceNames[custTier - 1]}{cust.receivable > 0 ? <> · <span className="bad">đang nợ {money(cust.receivable)}</span></> : ''}{cust.prepaid > 0 ? ` · trả trước ${money(cust.prepaid)}` : ''}
            {(can('danh_muc') || can('ban_hang')) && <> · <button className="link-btn small" onClick={() => open('party', { type: 'kh', id: cust.id })}>Sửa thông tin khách</button></>}</div>}
          {cust && cust.code !== 'KL' && <label className="pos-cust-group"><span className="muted small">Nhóm khách</span>
            <Select value={cust.kind || ''} disabled={!(can('danh_muc') || can('ban_hang')) || busy} aria-label="Nhóm khách"
              onChange={(v) => run('set_customer_group', { customer_ids: [cust.id], name: v || null }, v ? `Đã chuyển ${cust.name} vào nhóm ${v}` : `Đã bỏ nhóm của ${cust.name}`)}
              options={[{ value: '', label: 'Chưa có nhóm' }, ...groupNames(settings, [cust]).map((g) => ({ value: g, label: groupLabel(settings, g) }))]} /></label>}
          <div className="pos-grid2">
            <ChannelSelect value={f.channel} onChange={(v) => set('channel', v)} aria-label="Kênh bán" />
            <label className="pos-due"><span className="muted small">Hẹn giao</span><DateInput value={f.due_date} onChange={(v) => set('due_date', v)} /></label>
          </div>
          {isDat && (
            <div className="pos-payterm">
              <span className="muted small">Phương thức thanh toán</span>
              <div className="row gap-s">
                <Select value={f.pay_term} onChange={(v) => set('pay_term', v || 'mac_dinh')} options={PAY_TERMS} aria-label="Phương thức thanh toán" />
                {f.pay_term === 'don_lon' && <label className="row gap-s nowrap"><span className="small">Mỗi chuyến đến hạn</span>
                  <NumInput money={false} suffix="%" min={1} max={100} value={f.pay_ratio} onChange={(v) => set('pay_ratio', v)} style={{ width: 84 }} aria-label="Tỷ lệ đến hạn mỗi chuyến" /></label>}
              </div>
              <span className="muted small">{f.pay_term === 'don_lon'
                ? `Đơn giá trị cao giao nhiều chuyến: mỗi chuyến đến hạn ${Number(f.pay_ratio) || 70}% giá trị thực giao; tiền cọc chỉ trừ khi bạn cấn trừ trong sổ công nợ của đơn.`
                : 'Đơn giao một lần: hóa đơn bán hàng trừ thẳng tiền cọc và các đợt khách đã thanh toán.'}</span>
            </div>
          )}
          {isDat && can('nhap_hang') && (
            <div className="pos-source src-pick">
              <span className="muted small">Sản xuất / đặt nhà cung cấp{editing ? ' (cho hàng chưa đặt)' : ''}</span>
              <SourceFields value={source} onChange={(v) => setSource({ ...v, expected_date: v.expected_date || (v.kind && !source.kind ? f.due_date : v.expected_date) || '' })} allowNone />
              {source.kind && <span className="muted small">Tạo {kindLabel(source.kind)} ngay khi bấm {savingConfirmed ? 'Lưu đơn' : 'Xác nhận đơn'}; lưu nháp thì chưa đặt.</span>}
            </div>
          )}

          <div className="pos-sum">
            {/* Không tự cộng tổng số hộp: thực tế đóng hộp hay khác quy cách, số hộp điền tay khi in chứng từ */}
            {weightSum > 0 && <><span>Tổng trọng lượng</span>
              <b className="r">{fmtKg(weightSum)}{noWeight > 0 && <div className="small muted" style={{ fontWeight: 400 }}>thiếu {noWeight} mặt hàng chưa khai</div>}</b></>}
            <span>Tổng tiền hàng <span className="pos-count">{fq(qtySum)}</span></span><b className="r">{money(gross)}</b>
            <span>Giảm giá</span><NumInput suffix={false} min={0} value={f.discount} onChange={(v) => set('discount', v)} className="pos-uline" aria-label="Giảm giá" />
            {promoOn && <><button className="link-btn pos-charge" onClick={() => setShowPromo(true)}>Khuyến mại, mã giảm giá{promos.length ? ` (${promos.length})` : ''} ›</button>
              <b className={`r${quote.error && promos.length ? ' bad' : ''}`}>{quote.error && promos.length ? 'lỗi' : promoAmt ? '−' + money(promoAmt) : '0'}</b></>}
            <button className="link-btn pos-charge" onClick={() => setShowCharges(true)}>Thu khác ›</button><b className="r">{money(vatAmt + (Number(f.shipping_fee) || 0))}</b>
            {f.vat_rate > 0 && <><span className="muted small">VAT {fq(f.vat_rate)}%</span><span className="r muted small">{money(vatAmt)}</span></>}
            {Number(f.shipping_fee) > 0 && <><span className="muted small">Tiền vận chuyển</span><span className="r muted small">{money(f.shipping_fee)}</span>
              {rounds.length > 1 && rounds.map((x) => <React.Fragment key={x.id}><span className="muted small">&nbsp;&nbsp;· {x.code}</span><span className="r muted small">{money(f.ship_split?.[x.id] ?? x.fee)}</span></React.Fragment>)}</>}
            <b>Khách cần trả</b><b className="r pos-due-amt">{money(total)}</b>
          </div>

          {can('thu_tien') && (
            <div className="pos-pay">
              <div className="pos-sum">
                <span>{isDat ? 'Khách đặt cọc' : 'Khách thanh toán'}</span>
                <div className="pos-payin">
                  <NumInput suffix={false} min={0} value={f.pay.amount} onChange={(v) => setPay('amount', v)} placeholder="0" className="pos-uline" aria-label="Khách thanh toán" />
                  <button className="pos-chip" onClick={() => setPay('amount', total)}>Đủ</button>
                </div>
                {payAmt > total && !isDat ? <><span>Tiền thừa trả khách</span><b className="r">{money(payAmt - total)}</b></>
                  : <><span>{isDat ? 'Còn lại khi giao' : 'Ghi nợ khách'}</span><b className={`r ${total - payAmt > 0 && !isDat ? 'bad' : ''}`}>{money(Math.max(0, total - payAmt))}</b></>}
              </div>
              {editing && f.paid_net > 0 && <div className="muted small">Đã thu {money(f.paid_net)} đ. Sửa số trên là tổng khách đã trả: tăng thì thu thêm phần chênh (vào quỹ chọn dưới), giảm thì phần mềm tự bớt phiếu thu của đơn.</div>}
              {payAmt > 0 && <>
                <div className="pos-methods">{METHODS.map((m) => <button key={m} className={`pos-chip${f.pay.method === m ? ' on' : ''}`} onClick={() => setPay('method', m)}>{m}</button>)}</div>
                <div className="pos-grid2">
                  <Select value={f.pay.fund_id} onChange={(v) => setPay('fund_id', v)} options={(funds.data || []).map((x) => ({ value: x.id, label: 'Vào quỹ: ' + x.name }))} aria-label="Vào quỹ" />
                  {isOnline && <label className="pos-due"><span className="muted small">Phí sàn bị trừ</span><NumInput suffix={false} min={0} value={f.pay.fee} onChange={(v) => setPay('fee', v)} placeholder="0" /></label>}
                </div>
              </>}
            </div>
          )}

          <span className="grow" />
          <div className="pos-links">
            <button className="link-btn small" disabled={busy} onClick={() => submit('draft')}>Lưu nháp</button>
            {fresh && f.lines.length > 0 && <button className="link-btn small" disabled={busy} onClick={discard}>{armClose ? 'Bấm lần nữa để bỏ đơn' : 'Bỏ đơn'}</button>}
            {!isDat && !savingConfirmed && <button className="link-btn small" disabled={busy} onClick={() => submit('confirm')}>Chỉ xác nhận, giao sau</button>}
            {!isDat && savingConfirmed && <button className="link-btn small" disabled={busy} onClick={() => submit('deliver')}>Lưu & giao ngay</button>}
          </div>
          <div className="pos-actions">
            <button className="pos-btn pos-btn-print" disabled={busy} onClick={() => submit(mainMode, true)} title={isDat ? 'Lưu và xuất đơn đặt hàng PDF' : 'Thanh toán và xuất hóa đơn PDF'}>IN</button>
            <button className="pos-btn pos-btn-main" disabled={busy} onClick={() => submit(mainMode)}>
              {busy ? <span className="spin" /> : savingConfirmed ? 'LƯU ĐƠN' : isDat ? 'XÁC NHẬN ĐƠN' : 'THANH TOÁN'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Quy cách đóng gói của dòng hàng: bấm để sửa tay khi thực tế đóng hộp khác quy cách sản phẩm (in ra hóa đơn, biên bản…); xóa trắng = quay về tự tính
function PackChip({ auto, value, onChange }) {
  const [edit, setEdit] = useState(null);
  const done = () => { const v = String(edit ?? '').trim(); onChange(v && v !== auto ? v : ''); setEdit(null); };
  if (edit !== null) return <input className="pos-pack-input" autoFocus value={edit} maxLength={200} placeholder={auto || 'VD: 6 hộp x 56 viên + 24 viên'} onChange={(e) => setEdit(e.target.value)}
    onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEdit(null); }} aria-label="Quy cách đóng gói" />;
  if (!value && !auto) return <button className="link-btn small" onClick={() => setEdit('')}>+ Ghi quy cách đóng gói</button>;
  return (
    <span className="pos-pack" role="button" tabIndex={0} title={value ? `Đã sửa tay · tự tính: ${auto || '—'} · bấm để sửa` : 'Bấm để sửa quy cách đóng gói'}
      onClick={() => setEdit(value || auto)} onKeyDown={(e) => { if (e.key === 'Enter') setEdit(value || auto); }} style={{ cursor: 'pointer' }}>
      <Icon name="box" size={14} /> {value || auto}{value ? <i className="small"> (sửa tay)</i> : null} <Icon name="edit" size={12} />
    </span>
  );
}
