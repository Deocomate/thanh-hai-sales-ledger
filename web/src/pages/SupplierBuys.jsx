// Mua hàng → Thanh Hải Xưởng: hàng nhập từ xưởng theo từng tháng giống bảng tính "NHẬP HÀNG T03.2026" của cửa hàng
// (Ngày, Khách hàng, Tên hàng, ĐVT, Số lượng, Đơn giá, Thành tiền, tổng tiền ở đầu) và bảng tổng hợp cả năm.
// Mặc định xem nhà cung cấp có tên "Xưởng"; đổi được sang nhà cung cấp khác.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp, useRpcData, useAction } from '../lib/store.jsx';
import { money, short, qty as fq, dmy, todayVN, plainName } from '../lib/format.js';
import { exportXlsx, saveFile } from '../lib/excel.js';
import { Btn, Select, Loading, ErrorBox, Table, Section, Modal, Field, Input, Check, Icon } from '../components/ui.jsx';
import { SupplierExtras } from './SupplierExtras.jsx';
import { DebtSummary, debtByMonth } from './SupplierDebt.jsx';
import { StatusPill, PAY_ST } from '../components/StatusCells.jsx';
import './supplier-buys-charts.css';

const LS_KEY = 'gomsu.supplier_buys_supplier';
const lsGet = () => { try { return localStorage.getItem(LS_KEY) || ''; } catch (e) { return ''; } };
const lsSet = (v) => { try { localStorage.setItem(LS_KEY, v); } catch (e) { /* bỏ qua */ } };
// Ẩn cột Tình trạng TT, Tiền về đâu trong tệp xuất ra (mặc định ẩn, nhớ lựa chọn trên máy)
const HIDE_KEY = 'gomsu.supplier_buys_hide_status';
const hideGet = () => { try { return localStorage.getItem(HIDE_KEY) !== '0'; } catch (e) { return true; } };
const hideSet = (v) => { try { localStorage.setItem(HIDE_KEY, v ? '1' : '0'); } catch (e) { /* bỏ qua */ } };
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const monthOf = (l) => Number(l.day.slice(5, 7));
const sum = (list, k = 'amount') => list.reduce((t, x) => t + (x[k] || 0), 0);
const pad = (m) => String(m).padStart(2, '0');

// Cộng dồn theo khóa (mặt hàng + ĐVT, hoặc khách hàng)
function groupBy(lines, keyOf, init) {
  const m = new Map();
  for (const l of lines) {
    const k = keyOf(l);
    const g = m.get(k) || { key: k, ...init(l), qty: 0, amount: 0, receipts: new Set() };
    g.qty += l.qty; g.amount += l.amount; g.receipts.add(l.receipt_id);
    m.set(k, g);
  }
  return [...m.values()].map((g) => ({ ...g, receipts: g.receipts.size })).sort((a, b) => b.amount - a.amount);
}

// Ghi tay tên khách cho dòng hàng nhập (chỉ là ghi chú, không đổi số lượng, giá, kho, công nợ). Mặc định ghi cho cả lần nhập.
function CustomerEdit({ row, lines, onClose }) {
  const { run, busy } = useAction();
  const same = lines.filter((l) => l.receipt_id === row.receipt_id);
  const [name, setName] = useState(row.customer_name || '');
  const [all, setAll] = useState(same.length > 1);
  const save = async () => {
    const ids = (all ? same : [row]).flatMap((l) => l.po_line_ids);
    if (await run('set_buy_customer', { po_line_ids: ids, customer_name: name }, 'Đã ghi tên khách')) onClose();
  };
  return (
    <Modal title="Ghi tên khách" subtitle={`${row.receipt_code} · ${dmy(row.day)}`} onClose={onClose}
      footer={<><Btn onClick={onClose}>Hủy</Btn><Btn kind="primary" busy={busy} onClick={save}>Lưu</Btn></>}>
      <div className="stack">
        <Field label="Khách hàng" hint="Để trống: lấy theo đơn bán liên kết (nếu có)."><Input value={name} onChange={setName} autoFocus placeholder="Tên khách" /></Field>
        {same.length > 1 && <Check checked={all} onChange={setAll}>Ghi cho cả {same.length} dòng của lần nhập này</Check>}
        {!all && <div className="muted small">Chỉ dòng: {row.product_name}</div>}
      </div>
    </Modal>
  );
}

// Ô "Tiền về đâu": bấm vào xổ danh sách nơi nhận tiền (chọn được nhiều), có dấu + để thêm lựa chọn mới.
// Chưa chọn tay thì hiện mờ các quỹ tự lấy theo phiếu thu của đơn bán.
function FundCell({ g, options, canEdit }) {
  const { run, busy } = useAction();
  const btn = useRef(null);
  const menu = useRef(null);
  const [pos, setPos] = useState(null);
  const [adding, setAdding] = useState(false);
  const [txt, setTxt] = useState('');
  const [opts, setOpts] = useState(options);
  const [picked, setPicked] = useState(g.picked || []);
  useEffect(() => setOpts(options), [options]);
  useEffect(() => setPicked(g.picked || []), [g.picked]);
  const close = () => { setPos(null); setAdding(false); setTxt(''); };
  const place = () => {
    const r = btn.current.getBoundingClientRect(); const w = 230;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 4, bottom: window.innerHeight - r.top + 4, up: r.bottom + 330 > window.innerHeight && r.top > 330, w });
  };
  useLayoutEffect(() => {
    if (!pos) return undefined;
    const out = (e) => { if (!menu.current?.contains(e.target) && !btn.current?.contains(e.target)) close(); };
    const key = (e) => { if (e.key === 'Escape') close(); };
    const scr = (e) => { if (!menu.current?.contains(e.target)) close(); };
    document.addEventListener('mousedown', out); document.addEventListener('keydown', key); window.addEventListener('scroll', scr, true); window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', key); window.removeEventListener('scroll', scr, true); window.removeEventListener('resize', close); };
  }, [pos]);
  const save = async (next) => {
    const prev = picked; setPicked(next);
    if (!(await run('set_buy_funds', { receipt_ids: g.receipt_ids, funds: next }))) setPicked(prev);
  };
  const toggle = (o) => save(picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o]);
  const add = async () => {
    const v = txt.trim(); if (!v) return;
    const r = await run('set_buy_funds', { add_option: v });
    if (!r) return;
    setOpts(r.options); setTxt(''); setAdding(false);
    const name = r.options.find((o) => o.toLowerCase() === v.toLowerCase()) || v;
    if (!picked.includes(name)) save([...picked, name]);
  };
  const shown = picked.length ? picked.join(', ')
    : g.funds.length ? <span className="muted" title="Tự lấy theo phiếu thu tiền khách">{g.funds.join(', ')}</span> : <span className="muted">—</span>;
  if (!canEdit) return shown;
  return <>
    <button type="button" ref={btn} className={`sbuy-fund${pos ? ' on' : ''}`} aria-haspopup="listbox" aria-expanded={!!pos}
      onClick={(e) => { e.stopPropagation(); if (pos) close(); else place(); }}>
      <span>{shown}</span><Icon name="down" size={14} />
    </button>
    {pos && createPortal(
      <div ref={menu} className="sbuy-fund-menu" role="listbox" aria-multiselectable="true" onClick={(e) => e.stopPropagation()}
        style={{ left: pos.left, width: pos.w, ...(pos.up ? { bottom: pos.bottom } : { top: pos.top }) }}>
        {opts.map((o) => (
          <button type="button" key={o} role="option" aria-selected={picked.includes(o)} className={picked.includes(o) ? 'on' : ''} disabled={busy} onClick={() => toggle(o)}>
            <span className="sbuy-fund-box">{picked.includes(o) && <Icon name="check" size={13} stroke={2.5} />}</span>{o}
          </button>
        ))}
        {adding
          ? <div className="sbuy-fund-add">
              <input autoFocus value={txt} maxLength={60} placeholder="Tên nơi nhận tiền" onChange={(e) => setTxt(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
              <Btn small kind="primary" busy={busy} onClick={add}>Thêm</Btn>
            </div>
          : <button type="button" className="sbuy-fund-plus" onClick={() => setAdding(true)}><Icon name="plus" size={15} /> Thêm lựa chọn</button>}
        {picked.length > 0 && <button type="button" className="sbuy-fund-clear" disabled={busy} onClick={() => save([])}>Bỏ chọn{g.funds.length ? ' (lấy tự động)' : ''}</button>}
      </div>, document.body)}
  </>;
}

// Bảng THANH TOÁN (như sổ công nợ): mỗi tài khoản một màu; tiền vào tài khoản công ty tính thực trả sau trừ 8% (chia 1,08)
const VAT_DIV = 1.08;
const isCty = (n) => /công ty|cty/i.test(n || '');
const isMe = (n) => /mẹ/i.test(n || '');
const PAY_TONES = ['pay-c1', 'pay-c2', 'pay-c3', 'pay-c4', 'pay-c5'];
function payTone(n) {
  if (isCty(n)) return 'pay-cty';
  if (isMe(n)) return 'pay-me';
  if (/tiền mặt/i.test(n || '')) return 'pay-cash';
  if (/mai|mbv|hkd/i.test(n || '')) return 'pay-mai';
  let h = 0; for (const ch of String(n || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PAY_TONES[h % PAY_TONES.length];
}
const FundTag = ({ name }) => <span className={`pay-tag ${payTone(name)}`}>{name}</span>;

function PayTable({ title, rows, lastPay }) {
  const { open } = useApp();
  const paid = sum(rows, 'paid');
  return (
    <section className="dbb-panel sbuy-pay">
      <div className="dbb-bar"><span>{title}</span><b>{money(paid)}</b></div>
      <Table dense rowKey="key" rows={rows} onRow={(r) => r.id && open('pay-detail', { id: r.id })} empty="Chưa có khoản trả tiền xưởng"
        rowClass={(r) => (r.auto ? 'pay-auto' : '')}
        columns={[
          { key: 'd', label: 'Ngày', className: 'nowrap', render: (r) => dmy(r.day) },
          { key: 'f', label: 'Tài khoản', render: (r) => <FundTag name={r.fund} /> },
          { key: 'a', label: 'Số tiền', align: 'right', render: (r) => money(r.amount) },
          { key: 'p', label: 'Thực trả', align: 'right', render: (r) => <b>{money(r.paid)}</b> },
          { key: 'n', label: 'Ghi chú', render: (r) => <>{r.note || <span className="muted">—</span>}{r.auto && <span className="cell-sub">Tự tính theo nơi nhận tiền của khách</span>}</> },
        ]}
        foot={rows.length ? { d: <b>Tổng</b>, a: <b>{money(sum(rows, 'amount'))}</b>, p: <b>{money(paid)}</b> } : null} />
      <div className="muted small sbuy-pay-note">Tiền vào <b>TK Công ty</b> tính thực trả sau trừ 8%; tiền vào <b>TK Công ty</b> và <b>tiền mặt Mẹ</b> mặc định là đã trả xưởng.
        {lastPay ? <> Phiếu trả tiền ghi trên sổ đến {dmy(lastPay)}; các lần nhập sau ngày đó được tự tính theo ô “Tiền về đâu”.</> : null}</div>
    </section>
  );
}

// Ô "Tình trạng TT" của một lần nhập: chọn Đã TT / Chưa TT (lưu cố định). Chưa chọn thì hiện theo tự tính (tiền đã trả cấn vào lần nhập cũ trước).
function PayStatusCell({ g, auto, canEdit }) {
  const { run } = useAction();
  return <StatusPill value={g.pay_status} auto={auto} canEdit={canEdit} autoHint="Tự tính theo tiền đã trả (cấn vào lần nhập cũ trước)"
    save={(next) => run('set_buy_pay_status', { receipt_ids: g.receipt_ids, status: next })} />;
}

// Biểu đồ tròn: mặt hàng nào nhập (bán) nhiều nhất trong năm — 20 mặt hàng lớn nhất, còn lại gộp "Các mặt hàng khác"
const PIE = ['#115462', '#e08a3c', '#4f8f99', '#c0574a', '#8a6fbf', '#7a8a55', '#d4a72c', '#5b8fb9', '#b5651d', '#2e8b6e', '#a14d7a', '#6d7f99', '#e0a96d', '#3d6b2f', '#d06a8a', '#1f7a9c', '#8c6239', '#9aa83a', '#5c4d8f', '#c98b8b', '#b8c4c6'];
const TOP = 20;
function ProductPie({ rows, year }) {
  const total = sum(rows);
  if (!total) return <div className="muted small">Không nhập hàng trong năm {year}</div>;
  const parts = rows.slice(0, TOP).map((r) => ({ label: `${r.product_name}${r.unit ? ` (${r.unit})` : ''}`, qty: r.qty, amount: r.amount }));
  const rest = rows.slice(TOP);
  if (rest.length) parts.push({ label: `Các mặt hàng khác (${rest.length})`, amount: sum(rest), other: true });
  const R = 100; const r0 = 58; const C = 110;
  const pt = (a, rad) => `${C + rad * Math.sin(a)},${C - rad * Math.cos(a)}`;
  let acc = 0;
  const slices = parts.map((p, i) => {
    const a0 = (acc / total) * Math.PI * 2; acc += p.amount; const a1 = Math.min((acc / total) * Math.PI * 2, Math.PI * 2 - 1e-4);
    const big = a1 - a0 > Math.PI ? 1 : 0;
    const d = `M${pt(a0, R)} A${R},${R} 0 ${big} 1 ${pt(a1, R)} L${pt(a1, r0)} A${r0},${r0} 0 ${big} 0 ${pt(a0, r0)}Z`;
    return { ...p, d, color: PIE[p.other ? PIE.length - 1 : i % (PIE.length - 1)] };
  });
  const pc = (v) => `${Math.round((v / total) * 1000) / 10}%`;
  return (
    <div className="sbc-pie">
      <svg viewBox="0 0 220 220" role="img" aria-label="Tỷ trọng tiền nhập theo mặt hàng">
        {slices.map((s) => <path key={s.label} d={s.d} fill={s.color}><title>{`${s.label}: ${money(s.amount)} đ (${pc(s.amount)})`}</title></path>)}
        <text x={C} y={C - 6} textAnchor="middle" className="sbc-mid-l">Cả năm {year}</text>
        <text x={C} y={C + 14} textAnchor="middle" className="sbc-mid-v">{short(total)}</text>
      </svg>
      <div className="sbc-legend">{slices.map((s) => (
        <div key={s.label} title={`${s.label}${s.qty !== undefined ? ` — SL ${fq(s.qty)}` : ''}: ${money(s.amount)} đ`}>
          <i style={{ background: s.color }} /><span>{s.label}</span><b>{short(s.amount)}</b><em>{pc(s.amount)}</em>
        </div>))}
      </div>
    </div>
  );
}

// Biểu đồ cột: tiền nhập hàng từng tháng trong năm; bấm vào cột để xem chi tiết tháng đó
function MonthBars({ months, year, onPick }) {
  const max = Math.max(1, ...months.map((m) => m.amount));
  return (
    <div>
      <div className="sbc-bars" role="img" aria-label={`Tiền nhập hàng theo tháng năm ${year}`}>{months.map((m) => (
        <button type="button" key={m.month} className={m.amount ? '' : 'zero'} onClick={() => onPick(m.month)}
          title={`Tháng ${m.month}/${year}: ${money(m.amount)} đ — ${m.receipts} lần nhập. Bấm để xem chi tiết`}>
          {m.amount > 0 && <small>{short(m.amount)}</small>}
          <i style={{ height: `${(m.amount / max) * 85}%` }} />
        </button>))}
      </div>
      <div className="sbc-months">{months.map((m) => <span key={m.month}>T{m.month}</span>)}</div>
      <div className="muted small sbc-note">Bấm vào một cột để xem chi tiết nhập hàng tháng đó.</div>
    </div>
  );
}

export function SupplierBuysPage() {
  const { open, can, toast } = useApp();
  const [edit, setEdit] = useState(null);
  const canEdit = can('nhap_hang');
  const today = todayVN();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [month, setMonth] = useState(Number(today.slice(5, 7))); // 0 = tổng hợp cả năm
  const [sid, setSid] = useState(lsGet);
  const { data: d, error } = useRpcData('rpt_supplier_buys', { year, supplier_id: sid || null });
  const { data: pd } = useRpcData('rpt_supplier_pays', { year, supplier_id: d?.supplier_id }, !!d?.supplier_id);
  const xq0 = useRpcData('rpt_supplier_extras', { year, supplier_id: d?.supplier_id }, !!d?.supplier_id); // trả hàng, chi phí khác
  const { data: bd, loading: bdLoading } = useRpcData('supplier_debt_board', { year, supplier_id: d?.supplier_id }, !!d?.supplier_id && can('xem_thu_chi')); // nợ chuyển từ năm trước
  const xd = useMemo(() => xq0.data && { ...xq0.data, returns: (xq0.data.returns || []).map((r) => (r.qty ? { ...r, product_name: plainName(r.product_name) } : r)) }, [xq0.data]);
  const xq = { ...xq0, data: xd };
  const pick = (v) => { setSid(v); lsSet(v); };
  const sup = d?.suppliers.find((s) => s.id === d.supplier_id);
  const supName = sup?.name || 'Thanh Hải Xưởng';
  const years = useMemo(() => Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => ({ value: y, label: `Năm ${y}` })), [thisYear]);
  const supOpts = useMemo(() => (d?.suppliers || []).map((s) => ({ value: s.id, label: s.name + (s.receipts ? ` — ${s.receipts} lần nhập` : '') })), [d]);

  // Tên hàng trên trang và trong tệp xuất: bỏ thông số kích thước, cân nặng ghi sau tên (danh mục hàng giữ nguyên)
  const lines = useMemo(() => (d?.lines || []).map((l) => ({ ...l, product_name: plainName(l.product_name) })), [d]);
  const byMonth = useMemo(() => MONTHS.map((m) => {
    const ls = lines.filter((l) => monthOf(l) === m);
    return { key: m, month: m, lines: ls, receipts: new Set(ls.map((l) => l.receipt_id)).size, customers: new Set(ls.map((l) => l.customer_name).filter(Boolean)).size, amount: sum(ls) };
  }), [lines]);
  const shown = month ? byMonth[month - 1].lines : lines;
  const total = sum(shown);
  const products = useMemo(() => groupBy(lines, (l) => `${l.product_name}|${l.unit}`, (l) => ({ product_name: l.product_name, unit: l.unit })), [lines]);
  const customers = useMemo(() => groupBy(lines, (l) => l.customer_name || '', (l) => ({ customer_name: l.customer_name })), [lines]);

  // Như bảng tính: ngày và tên khách chỉ ghi ở dòng đầu của mỗi lần nhập
  let last = null;
  const rows = shown.map((l) => { const first = l.receipt_id !== last; last = l.receipt_id; return { ...l, first }; });
  // Cột của cả lần nhập (như bảng tính): tổng tiền, tình trạng TT, tiền về đâu — ghi ở dòng đầu
  const grpTotal = {};
  for (const l of shown) grpTotal[l.receipt_id] = (grpTotal[l.receipt_id] || 0) + l.amount;
  const grp = (r) => d?.groups?.[r.receipt_id] || { ship: 0, funds: [], receipt_ids: [] };
  const fundsOf = (g) => (g.picked?.length ? g.picked : g.funds);
  const exRow = (l, i, ls) => (i === 0 || ls[i - 1].receipt_id !== l.receipt_id
    ? { ...l, g_total: sum(ls.filter((x) => x.receipt_id === l.receipt_id)), g_funds: fundsOf(grp(l)).join(', '), g_st: PAY_ST[stOf(l)] }
    : l);
  const openPo = (r) => r.po_id && open('po', { id: r.po_id });

  // Thanh toán trong kỳ đang xem: phiếu trả tiền trên sổ + lần nhập sau ngày trả tiền gần nhất có tiền về TK Công ty / tiền mặt Mẹ (mặc định đã trả xưởng)
  const inPeriod = (day) => !month || Number(day.slice(5, 7)) === month;
  const lastPay = pd?.last_pay_date || null;
  const allPays = [...(pd?.pays || []).map((p) => ({ ...p, key: p.id })),
    ...lines.filter((l, i, ls) => i === 0 || ls[i - 1].receipt_id !== l.receipt_id).flatMap((l) => {
      if (lastPay && l.day <= lastPay) return [];
      const g = grp(l); const fund = fundsOf(g).find((n) => isCty(n) || isMe(n));
      if (!fund) return [];
      const amount = sum(lines.filter((x) => x.receipt_id === l.receipt_id)) + g.ship;
      return [{ key: 'auto:' + l.receipt_id, day: l.day, fund, amount, paid: isCty(fund) ? Math.round(amount / VAT_DIV) : amount, note: l.customer_name, auto: true }];
    })].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const payRows = allPays.filter((p) => inPeriod(p.day));
  // Công nợ từng tháng: phát sinh = hàng nhập (gồm vận chuyển) − trả hàng + chi phí khác; đã trả theo bảng Thanh toán
  const inM = (list, m) => list.filter((x) => Number(x.day.slice(5, 7)) === m);
  const debt = debtByMonth(bd?.opening || 0, byMonth.map((bm) => {
    const buy = bm.amount + bm.lines.filter((l, i, ls) => i === 0 || ls[i - 1].receipt_id !== l.receipt_id).reduce((t, l) => t + grp(l).ship, 0);
    const ret = sum(inM(xq.data?.returns || [], bm.month)); const cost = sum(inM(xq.data?.costs || [], bm.month));
    return { key: bm.month, month: bm.month, receipts: bm.receipts, empty: !bm.lines.length, buy, ret, cost, charge: buy - ret + cost, paid: sum(inM(allPays, bm.month), 'paid') };
  }));
  const hasRet = debt.rows.some((r) => r.ret); const hasCost = debt.rows.some((r) => r.cost);
  // Tình trạng TT tự tính: tiền đã trả + trả hàng cấn lần lượt vào nợ cũ, rồi các lần nhập / chi phí khác theo ngày (cũ trước)
  const autoSt = useMemo(() => {
    const items = [...lines.filter((l, i, ls) => i === 0 || ls[i - 1].receipt_id !== l.receipt_id)
      .map((l) => ({ id: l.receipt_id, day: l.day, amount: sum(lines.filter((x) => x.receipt_id === l.receipt_id)) + grp(l).ship })),
    ...(xq.data?.costs || []).map((c) => ({ day: c.day, amount: c.amount }))].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    const opening = bd?.opening || 0;
    let pool = sum(allPays, 'paid') + sum(xq.data?.returns || []) - opening;
    const out = {};
    for (const it of items) { pool -= it.amount; if (it.id) out[it.id] = pool >= -0.5 ? 'da' : 'chua'; }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, d, pd, xq.data, bd]);
  const stOf = (r) => grp(r).pay_status || autoSt[r.receipt_id] || 'chua';
  const payTitle = month ? `THANH TOÁN T${pad(month)}.${year}` : `THANH TOÁN NĂM ${year}`;

  const [hideStatus, setHideStatus] = useState(hideGet);
  const lineCols = [{ key: 'day', label: 'Ngày', type: 'date' }, { key: 'customer_name', label: 'Khách hàng' }, { key: 'product_name', label: 'Tên hàng', width: 50 },
    { key: 'unit', label: 'ĐVT' }, { key: 'qty', label: 'Số lượng' }, { key: 'price', label: 'Đơn giá' }, { key: 'amount', label: 'Thành tiền', width: 14 },
    { key: 'g_total', label: 'Tổng tiền', width: 14 }, { key: 'g_st', label: 'Tình trạng TT', width: 13 }, { key: 'g_funds', label: 'Tiền về đâu', width: 18 },
    { key: 'receipt_code', label: 'Phiếu nhập' }].filter((c) => !hideStatus || !['g_st', 'g_funds'].includes(c.key));
  const withTotal = (ls) => [...ls, { product_name: 'TỔNG CỘNG', amount: sum(ls) }];
  // Trang tính công nợ cả năm (giống PDF cả năm): 12 tháng, dòng cộng, rồi các ô điện, nước, tổng nợ để trống cho cửa hàng tự điền
  const debtSheet = () => {
    const keys = ['buy', 'ret', 'cost', 'paid', 'end'];
    return { name: `Công nợ ${year}`, rows: [...debt.rows.map((r) => ({ ...r, m: `Tháng ${r.month}` })),
      { m: `Cả năm ${year}`, ...Object.fromEntries(keys.map((k) => [k, sum(debt.rows, k)])) }, ...(debt.rows[0].opening ? [{ m: `Nợ từ trước năm ${year}`, end: debt.rows[0].opening }] : []),
      {}, { m: 'CHI PHÍ KHÁC' }, { m: '1. Điện', ret: 'x 12 tháng =' }, { m: '2. Nước', ret: 'x 12 tháng =' },
      {}, { m: '1. Tổng nợ 12 tháng', buy: sum(debt.rows, 'end') }, { m: '2. Chi phí khác' }, { m: '3. TỔNG NỢ' }],
    columns: [{ key: 'm', label: 'Tháng', width: 22 }, { key: 'buy', label: 'Hàng nhập', width: 16 }, { key: 'ret', label: '− Trả hàng', width: 16 }, { key: 'cost', label: '+ Chi phí khác', width: 16 },
      { key: 'paid', label: '− Đã trả', width: 16 }, { key: 'end', label: '= Nợ cuối tháng', width: 18 }] };
  };
  const doExport = () => exportXlsx(`nhap-hang-${supName}-${year}.xlsx`, [
    { name: `Tổng hợp ${year}`, rows: [...byMonth.map((m) => ({ m: `Tháng ${m.month}`, receipts: m.receipts, lines: m.lines.length, amount: m.amount })),
      { m: `Cả năm ${year}`, receipts: sum(byMonth, 'receipts'), lines: lines.length, amount: sum(lines) }],
    columns: [{ key: 'm', label: 'Tháng' }, { key: 'receipts', label: 'Số lần nhập' }, { key: 'lines', label: 'Số dòng hàng' }, { key: 'amount', label: 'Thành tiền', width: 16 }] },
    { name: 'Theo mặt hàng', rows: withTotal(products), columns: [{ key: 'product_name', label: 'Tên hàng', width: 50 }, { key: 'unit', label: 'ĐVT' }, { key: 'qty', label: 'Số lượng' }, { key: 'amount', label: 'Thành tiền', width: 16 }] },
    { name: 'Theo khách hàng', rows: withTotal(customers).map((c) => ({ ...c, customer_name: c.product_name === 'TỔNG CỘNG' ? 'TỔNG CỘNG' : c.customer_name || '(không theo đơn khách)' })),
      columns: [{ key: 'customer_name', label: 'Khách hàng', width: 30 }, { key: 'receipts', label: 'Số lần nhập' }, { key: 'amount', label: 'Thành tiền', width: 16 }] },
    debtSheet(),
    { name: 'Thanh toán', rows: pd?.pays || [], columns: [{ key: 'day', label: 'Ngày', type: 'date' }, { key: 'fund', label: 'Tài khoản', width: 18 }, { key: 'amount', label: 'Số tiền', width: 16 }, { key: 'paid', label: 'Thực trả', width: 16 }, { key: 'note', label: 'Ghi chú', width: 30 }] },
    ...byMonth.filter((m) => m.lines.length).map((m) => ({ name: `T${pad(m.month)}.${year}`, rows: [...m.lines.map(exRow), { product_name: 'TỔNG CỘNG', amount: sum(m.lines), g_total: sum(m.lines) }], columns: lineCols })),
  ]);
  // Xuất PDF đúng tháng / cả năm đang xem (giống trang: tóm tắt công nợ, bảng nhập hàng hoặc công nợ 12 tháng, trả hàng, chi phí khác, thanh toán)
  const [pdfBusy, setPdfBusy] = useState('');
  // Dữ liệu PDF của một tháng (0 = cả năm)
  const pdfArgs = (m) => {
    const inP = (x) => !m || Number(x.day.slice(5, 7)) === m;
    const firsts = (list, keyOf) => list.map((x, i) => ({ ...x, first: i === 0 || keyOf(list[i - 1]) !== keyOf(x) }));
    const ls = m ? byMonth[m - 1].lines : lines;
    const totals = {};
    for (const l of ls) totals[l.receipt_id] = (totals[l.receipt_id] || 0) + l.amount;
    return { supName, year, month: m, today, debt, hideStatus, rows: firsts(ls, (l) => l.receipt_id), grpTotal: totals, payRows: allPays.filter(inP),
      returns: firsts((xq.data?.returns || []).filter(inP), (x) => x.return_id || x.id), costs: (xq.data?.costs || []).filter(inP),
      stText: (r) => PAY_ST[stOf(r)], fundsText: (r) => fundsOf(grp(r)).join(', ') };
  };
  // all: một tệp gồm mọi tháng có phát sinh trong năm, mỗi tháng sang trang mới; không thì đúng tháng / cả năm đang xem
  const doPdf = async (all) => {
    const list = all ? MONTHS.map(pdfArgs).filter((o) => o.rows.length || o.returns.length || o.costs.length || o.payRows.length) : [];
    if (all && !list.length) { toast(`Năm ${year} chưa có phát sinh để xuất`, 'err'); return; }
    setPdfBusy(all ? 'all' : 'one');
    try {
      const { supplierBuysPdf, supplierBuysAllPdf } = await import('../lib/docs/supplier-buys-pdf.js');
      const blob = await (all ? supplierBuysAllPdf(list) : supplierBuysPdf(pdfArgs(month)));
      const name = `cong-no-${supName}-${all ? 'tat-ca-cac-thang-' : month ? `T${pad(month)}-` : ''}${year}.pdf`;
      if (await saveFile(name, blob)) toast(`Đã tải ${name}`);
    } catch (e) { toast('Không tạo được PDF: ' + e.message, 'err'); } finally { setPdfBusy(''); }
  };


  return (
    <div className="stack">
      <div className="page-head">
        <div className="grow"><h1 className="page-title">{supName}</h1>
          <div className="page-sub">Hàng nhập từ xưởng theo từng tháng (ngày, khách, tên hàng, số lượng, đơn giá, thành tiền) và tổng hợp cả năm.</div></div>
        <div className="row gap-s wrap">
          {supOpts.length > 1 && <Select value={d?.supplier_id || ''} onChange={pick} options={supOpts} style={{ minWidth: 240 }} />}
          <Select value={year} onChange={(v) => setYear(Number(v))} options={years} />
          {d && <Btn icon="dl" busy={pdfBusy === 'one'} disabled={!!pdfBusy || !pd || !xq.data || bdLoading} onClick={() => doPdf(false)}>Xuất PDF</Btn>}
          {d && <Btn icon="dl" busy={pdfBusy === 'all'} disabled={!!pdfBusy || !pd || !xq.data || bdLoading} onClick={() => doPdf(true)} title="Một tệp PDF gồm mọi tháng trong năm đang chọn, mỗi tháng sang trang mới">PDF tất cả các tháng</Btn>}
          {d && <Btn icon="dl" disabled={!!d.supplier_id && (!pd || !xq.data || bdLoading)} onClick={doExport}>Xuất Excel</Btn>}
          {d && <Check checked={hideStatus} onChange={(v) => { setHideStatus(v); hideSet(v); }}>Ẩn tình trạng TT, tiền về đâu khi xuất</Check>}
        </div>
      </div>
      <ErrorBox error={error} />
      {edit && <CustomerEdit row={edit} lines={lines} onClose={() => setEdit(null)} />}
      {!d && !error && <Loading />}
      {d && <>
        <div className="seg dbb-months" role="tablist">
          <button type="button" className={month === 0 ? 'on' : ''} onClick={() => setMonth(0)}>Cả năm</button>
          {MONTHS.map((m) => <button type="button" key={m} className={month === m ? 'on' : ''} onClick={() => setMonth(m)}>T{m}</button>)}
        </div>

        {d.supplier_id && pd && xq.data && !bdLoading && <DebtSummary debt={debt} month={month} year={year} />}

        {month > 0 && (
          <section className="dbb-panel sbuy-month">
            <div className="dbb-bar"><span>NHẬP HÀNG T{pad(month)}.{year}</span><b>{money(total)}</b></div>
            <Table dense rowKey="id" rows={rows} onRow={openPo} empty={`Không nhập hàng trong tháng ${month}/${year}`}
              rowClass={(r) => `${r.first ? 'sbuy-first ' : ''}sbuy-row-${stOf(r)}`}
              columns={[
                { key: 'd', label: 'Ngày', className: 'nowrap', render: (r) => (r.first ? dmy(r.day) : '') },
                { key: 'c', label: 'Khách hàng', render: (r) => {
                  const prev = rows[rows.indexOf(r) - 1];
                  const show = r.first || (prev && prev.customer_name !== r.customer_name);
                  const txt = show ? (r.customer_name ? <b>{r.customer_name}</b> : <span className="muted">—</span>) : '';
                  return canEdit ? <span className="sbuy-cust">{txt}<button type="button" className="sbuy-edit" title="Ghi tên khách" aria-label="Ghi tên khách"
                    onClick={(e) => { e.stopPropagation(); setEdit(r); }}><Icon name="edit" size={13} /></button></span> : txt;
                } },
                { key: 'p', label: 'Tên hàng', render: (r) => r.product_name },
                { key: 'u', label: 'ĐVT', render: (r) => r.unit },
                { key: 'q', label: 'Số lượng', align: 'right', render: (r) => fq(r.qty) },
                { key: 'pr', label: 'Đơn giá', align: 'right', render: (r) => money(r.price) },
                { key: 'a', label: 'Thành tiền', align: 'right', render: (r) => money(r.amount) },
                { key: 'gt', label: 'Tổng tiền', align: 'right', className: 'sbuy-g', render: (r) => (r.first ? <b>{money(grpTotal[r.receipt_id])}</b> : '') },
                { key: 'st', label: 'Tình trạng TT', className: 'sbuy-g sbuy-stcol nowrap', render: (r) => (r.first ? <PayStatusCell g={grp(r)} auto={autoSt[r.receipt_id] || 'chua'} canEdit={canEdit && grp(r).receipt_ids.length > 0} /> : '') },
                { key: 'gf', label: 'Tiền về đâu', className: 'sbuy-g', render: (r) => (r.first ? <FundCell g={grp(r)} options={d.fund_options || []} canEdit={canEdit && grp(r).receipt_ids.length > 0} /> : '') },
              ]}
              foot={rows.length ? { d: <b>Tổng tháng {month}</b>, a: <b>{money(total)}</b>, gt: <b>{money(total)}</b> } : null} />
          </section>
        )}
        {month > 0 && <SupplierExtras q={xq} sid={d.supplier_id} supName={supName} year={year} month={month} />}
        {month > 0 && <PayTable title={payTitle} rows={payRows} lastPay={lastPay} />}

        {month === 0 && <>
          <Section title={`Công nợ 12 tháng năm ${year}`} className="dbb-year">
            <div className="muted small">Bấm vào một tháng để xem chi tiết. Tiền trả cấn vào nợ cũ nhất trước{debt.rows[0].opening ? ' (nợ từ năm trước, rồi tháng 1, 2…)' : ' (tháng 1, 2…)'}.</div>
            <Table dense rowKey="key" rows={debt.rows} onRow={(r) => setMonth(r.month)} rowClass={(r) => (r.empty && !r.paid && !r.charge ? 'dbb-empty' : '')}
              columns={[
                { key: 'm', label: 'Tháng', render: (r) => <b>Tháng {r.month}</b> },
                { key: 'r', label: 'Lần nhập', align: 'right', render: (r) => (r.receipts ? fq(r.receipts) : '—') },
                { key: 'b', label: 'Hàng nhập (gồm VC)', align: 'right', render: (r) => (r.buy ? money(r.buy) : '—') },
                ...(hasRet ? [{ key: 'rt', label: 'Trả hàng', align: 'right', render: (r) => (r.ret ? `−${money(r.ret)}` : '—') }] : []),
                ...(hasCost ? [{ key: 'ct', label: 'Chi phí khác', align: 'right', render: (r) => (r.cost ? money(r.cost) : '—') }] : []),
                { key: 'p', label: 'Đã trả trong tháng', align: 'right', render: (r) => (r.paid ? <span className="good">{money(r.paid)}</span> : '—') },
                { key: 'l', label: 'Còn nợ hàng tháng này', align: 'right', render: (r) => (r.charge > 0 ? (r.left ? <b className="bad">{money(r.left)}</b> : <span className="good">Đã trả đủ</span>) : '—') },
                { key: 'e', label: 'Nợ cuối tháng', align: 'right', render: (r) => <b>{money(r.end)}</b> },
              ]}
              foot={{ m: <b>Cả năm {year}</b>, r: <b>{fq(sum(byMonth, 'receipts'))}</b>, b: <b>{money(sum(debt.rows, 'buy'))}</b>, rt: <b>−{money(sum(debt.rows, 'ret'))}</b>, ct: <b>{money(sum(debt.rows, 'cost'))}</b>,
                p: <b>{money(sum(debt.rows, 'paid'))}</b>, l: <b className="bad">{money(sum(debt.rows, 'left'))}</b>, e: <b>{money(sum(debt.rows, 'end'))}</b> }} />
          </Section>
          <div className="dbb-grid">
            <section className="dbb-panel">
              <div className="dbb-bar"><span>THEO MẶT HÀNG</span><b>{money(total)}</b></div>
              <div className="sbc-body"><ProductPie rows={products} year={year} /></div>
            </section>
            <section className="dbb-panel">
              <div className="dbb-bar"><span>NHẬP HÀNG THEO THÁNG</span><b>{money(total)}</b></div>
              <div className="sbc-body"><MonthBars months={byMonth} year={year} onPick={setMonth} /></div>
            </section>
          </div>
          <SupplierExtras q={xq} sid={d.supplier_id} supName={supName} year={year} month={0} />
          <PayTable title={payTitle} rows={payRows} lastPay={lastPay} />
        </>}
      </>}
    </div>
  );
}
