// Chi tiết một phiếu trả hàng của khách (bấm dòng ở trang Trả hàng, lịch sử bán / trả hàng của khách và của đơn) và bản in
// "Hóa đơn trả hàng". Giá trị trả của từng dòng theo đơn giá trên hóa đơn bán (= số giảm doanh thu cộng phí trả hàng
// cửa hàng giữ lại của dòng đó); phí trả hàng hiện theo % trên tổng tiền hàng trả.
import React, { useState } from 'react';
import { useApp, useQ, useAction } from '../lib/store.jsx';
import { money, qty as fq, dmy, dmyhm } from '../lib/format.js';
import { moneyWords } from '../lib/docs/model.js';
import { saveFile } from '../lib/excel.js';
import { SupplierReturnPlan } from '../components/SupplierReturnPlan.jsx';
import { Btn, ConfirmBtn, ErrorBox, Loading, Modal, Note, Table, useInline } from '../components/ui.jsx';

const linesOf = (r) => (typeof r.lines === 'string' ? JSON.parse(r.lines || '[]') : r.lines || []).filter(Boolean)
  .map((l, i) => { const value = (Number(l.revenue) || 0) + (Number(l.fee) || 0); return { ...l, key: i, value, price: l.qty ? value / l.qty : 0 }; });
const A5_MAX_LINES = 5;
const feeLabel = (t) => `Khấu trừ phí trả hàng (${fq(t.pct)}%)`;
const totals = (r, ls) => { const value = ls.reduce((s, l) => s + l.value, 0); const fee = Number(r.fee) || ls.reduce((s, l) => s + (Number(l.fee) || 0), 0); return { value, fee, pct: value ? Math.round(fee / value * 10000) / 100 : 0, net: value - fee }; };

function useReturn(id) {
  const q = useQ('sales_returns', [['id', 'eq', id]]);
  const r0 = q.data?.[0];
  // Trả theo tổng số khách đã lấy: các phiếu của cùng một lần trả (mỗi đơn một phiếu) xem và in chung như một phiếu
  const g = useQ('sales_returns', [['group_id', 'eq', r0?.group_id]], 'code', undefined, !!r0?.group_id);
  const r = !r0 ? undefined : r0.group_id ? (g.data ? merge(r0, g.data) : undefined) : { ...r0, src: r0.invoice_codes || r0.order_code, slips: 1 };
  return { r, error: q.error || g.error, loading: !r };
}
function merge(r0, list) {
  const by = new Map();
  for (const l of list.flatMap(linesOf)) {
    const k = [l.sku, Math.round(l.price * 100), l.restock].join('|'); const x = by.get(k);
    if (x) { x.qty += l.qty; x.revenue += l.revenue; x.fee += Number(l.fee) || 0; } else by.set(k, { ...l, fee: Number(l.fee) || 0 });
  }
  return { ...r0, slips: list.length, code: list.map((x) => x.code).join(', '), src: list.map((x) => x.invoice_codes || x.order_code).join(', '),
    fee: list.reduce((s, x) => s + (Number(x.fee) || 0), 0), lines: [...by.values()].sort((a, b) => String(a.sku).localeCompare(String(b.sku))) };
}

export function SalesReturnDetail({ id, onClose }) {
  const { open, can } = useApp();
  const { run, busy } = useAction();
  const { r, error } = useReturn(id);
  const inline = useInline();
  if (!r) return <Modal title="Phiếu trả hàng" onClose={onClose} size="lg">{error ? <ErrorBox error={error} /> : <Loading />}</Modal>;
  const ls = linesOf(r); const t = totals(r, ls);
  const sups = (typeof r.supplier_returns === 'string' ? JSON.parse(r.supplier_returns || '[]') : r.supplier_returns) || [];
  const canSup = !sups.length && can('nhap_hang') && ls.some((l) => l.restock);
  const src = r.src; const many = r.slips > 1;
  const openSrc = () => { onClose(); open('sale-invoice', { orderId: r.order_id, deliveryId: r.invoice_id || null }); };
  return (
    <Modal title={r.customer_name || 'Phiếu trả hàng'} onClose={onClose} size="xl" subtitle={`${r.code} · Trả hàng từ hóa đơn ${src}`}
      footer={<>
        {inline && <Btn icon="return" onClick={() => open('sale-return', { id })}>Xem chi tiết phiếu trả</Btn>}
        {!many && <Btn icon="order" onClick={openSrc}>Mở hóa đơn {r.invoice_code || r.order_code}</Btn>}
        {can('ban_hang') && <ConfirmBtn icon="trash" busy={busy} onConfirm={async () => {
          if (await run('delete_sales_return', { id }, `Đã xóa phiếu trả hàng ${r.code} — hàng trả đã bỏ khỏi kho, hóa đơn ${src} trở lại như trước khi trả${sups.length ? `, đã hủy phiếu trả nhà cung cấp ${sups.map((s) => s.code).join(', ')}` : ''}`)) onClose();
        }}>{many ? `Xóa cả lần trả (${r.slips} phiếu)` : 'Xóa phiếu trả hàng'}</ConfirmBtn>}
        <span className="grow" />
        <Btn kind="primary" icon="print" onClick={() => open('sale-return-print', { id })}>In hóa đơn trả hàng</Btn>
      </>}>
      {many && <Note>Khách trả theo tổng số đã lấy nên lần trả này gồm {r.slips} phiếu ({r.code}), mỗi đơn một phiếu. Bên dưới là tổng cả lần trả.</Note>}
      <div className="od-info">
        <label><span>Ngày trả</span><b>{dmy(r.return_date)}</b></label>
        <label><span>Hóa đơn gốc</span><b>{src}</b></label>
        <label><span>Khách hàng</span><a href="#" onClick={(e) => { e.preventDefault(); open('party-detail', { type: 'kh', id: r.customer_id }); }}>{r.customer_name}{r.customer_code ? ` (${r.customer_code})` : ''}</a></label>
        {r.reason && <label><span>Lý do</span><b>{r.reason}</b></label>}
        {r.note && <label><span>Ghi chú</span><b>{r.note}</b></label>}
        {sups.length > 0 && <label><span>Trả nhà cung cấp</span><span>{sups.map((s) => <div key={s.id}><a href="#" onClick={(e) => { e.preventDefault(); open('sret', { id: s.id }); }}>{s.code}</a> · {s.supplier_name}{s.value != null ? ` · ${money(s.value)}` : ''}</div>)}</span></label>}
      </div>
      <Table dense rows={ls} rowKey="key" empty="Phiếu không có dòng hàng" columns={[
        { key: 'sku', label: 'Mã hàng', render: (l) => l.sku },
        { key: 'n', label: 'Tên hàng', render: (l) => <>{l.name}{l.unit ? ` (${l.unit})` : ''}{!l.restock && <div className="cell-sub">hàng lỗi, không nhập lại kho</div>}</> },
        { key: 'q', label: 'Số lượng', align: 'right', render: (l) => fq(l.qty) },
        { key: 'p', label: 'Giá trả', align: 'right', render: (l) => money(l.price) },
        { key: 't', label: 'Thành tiền', align: 'right', render: (l) => <b>{money(l.value)}</b> },
      ]} />
      <div className="od-foot">
        <div />
        <div className="totals od-totals">
          <span>Tổng tiền hàng trả</span><span className="r">{money(t.value)}</span>
          <span>{feeLabel(t)}</span><span className="r">{t.fee > 0 ? '−' : ''}{money(t.fee)}</span>
          <span className="strong">Số tiền còn hoàn trả</span><span className="r strong">{money(t.net)}</span>
        </div>
      </div>
      {canSup && <details className="stack">
        <summary>Chưa trả nhà cung cấp — xem và lập phiếu trả theo giá nhập</summary>
        <SupplierReturnPlan params={{ sales_return_id: id }} />
        <div className="row gap"><ConfirmBtn icon="return" busy={busy} onConfirm={() => run('sales_return_to_supplier', { id }, (x) => `Đã lập phiếu trả nhà cung cấp ${x.codes.join(', ')}`)}>Lập phiếu trả nhà cung cấp</ConfirmBtn></div>
      </details>}
    </Modal>
  );
}

// Hóa đơn trả hàng dạng mẫu HTML của chứng từ (bảng có viền, khối chữ ký) để dựng PDF một trang dài rồi chuyển thành ảnh PNG —
// cùng nội dung với bản in bên dưới. Không ghi tên / địa chỉ cửa hàng ở đầu phiếu.
function slipHtml(r, ls, t, esc) {
  const td = (v, a = 'left', b = false) => `<td style="text-align:${a}">${b ? `<strong>${v}</strong>` : v}</td>`;
  const rows = ls.map((l, i) => `<tr>${td(i + 1, 'center')}${td(esc(l.sku))}${td(esc(l.name))}${td(esc(l.unit), 'center')}${td(fq(l.qty), 'right')}${td(money(l.price), 'right')}${td(money(l.value), 'right')}</tr>`).join('');
  return `<table><colgroup><col><col style="width:180px"></colgroup><tbody><tr><td></td><td style="text-align:right">Số: <strong>${esc(r.code)}</strong><br>Ngày: ${dmy(r.return_date)}</td></tr></tbody></table>
<p style="text-align:center; font-size:18pt; margin-top:8pt; margin-bottom:8pt"><strong>HÓA ĐƠN TRẢ HÀNG</strong></p>
<p>Khách hàng: <strong>${esc(r.customer_name)}</strong>${r.customer_phone ? ` · ĐT: ${esc(r.customer_phone)}` : ''}</p>
${r.customer_address ? `<p>Địa chỉ: ${esc(r.customer_address)}</p>` : ''}
<p>Trả hàng từ hóa đơn: <strong>${esc(r.src)}</strong></p>
${r.reason ? `<p>Lý do trả: ${esc(r.reason)}</p>` : ''}
<table data-border="1" style="margin-top:6pt"><colgroup><col style="width:52px"><col style="width:150px"><col><col style="width:56px"><col style="width:56px"><col style="width:90px"><col style="width:110px"></colgroup><tbody>
<tr>${['STT', 'Mã hàng', 'Tên hàng', 'ĐVT', 'SL', 'Đơn giá', 'Thành tiền'].map((h) => `<th style="text-align:center">${h}</th>`).join('')}</tr>${rows}</tbody></table>
<table data-border="1" style="margin-top:6pt"><colgroup><col><col style="width:180px"></colgroup><tbody>
<tr>${td('Tổng tiền hàng trả')}${td(money(t.value), 'right')}</tr><tr>${td(feeLabel(t))}${td(`${t.fee > 0 ? '−' : ''}${money(t.fee)}`, 'right')}</tr>
<tr>${td('Số tiền còn hoàn trả', 'left', true)}${td(`${money(t.net)} đ`, 'right', true)}</tr></tbody></table>
<p style="margin-top:6pt"><em>Bằng chữ: ${esc(moneyWords(t.net))}</em></p>
${r.note ? `<p>Ghi chú: ${esc(r.note)}</p>` : ''}
<table style="margin-top:16pt"><tbody><tr><td style="text-align:center"><strong>Khách hàng</strong><br><span style="font-size:9pt">(ký, ghi rõ họ tên)</span><p> </p><p> </p><p> </p></td>
<td style="text-align:center"><strong>Người lập phiếu</strong><br><span style="font-size:9pt">(ký, ghi rõ họ tên)</span><p> </p><p> </p><p> </p></td></tr></tbody></table>`;
}

export function SalesReturnSlip({ id, onClose }) {
  const { can, toast } = useApp();
  const { r, error } = useReturn(id);
  const [busy, setBusy] = useState(false);
  const R = { textAlign: 'right' };
  const ls = r ? linesOf(r) : []; const t = r ? totals(r, ls) : null;
  // Ít dòng hàng thì in khổ A5 ngang (nửa tờ A4), nhiều dòng thì A4 dọc
  const small = ls.length <= A5_MAX_LINES;
  // Tải ảnh PNG để gửi khách (chỉ chủ sổ, như Tải ảnh ở các chứng từ khác)
  const downloadImage = async () => {
    setBusy(true);
    try {
      const [{ pdfBlob }, { imagesFile }, { esc }] = await Promise.all([import('../lib/docs/pdf.js'), import('../lib/docs/image.js'), import('../lib/docs/tokens.js')]);
      const doc = { html: slipHtml(r, ls, t, esc), font: 'Tinos', base: 11, ...(small ? { paper: 'A5', orient: 'landscape' } : { paper: 'A4' }), title: 'Hóa đơn trả hàng', code: r.code };
      const base = `hoa-don-tra-hang_${r.code.replace(/, /g, '_')}`;
      const f = await imagesFile([{ name: base, pdf: await pdfBlob(doc) }], base);
      if (await saveFile(f.name, f.blob)) toast(`Đã tạo ${f.name}${f.count > 1 ? ` (${f.count} ảnh)` : ''}`);
    } catch (e) { toast('Không tạo được ảnh: ' + e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="In hóa đơn trả hàng" onClose={onClose} size="lg"
      footer={<><span className="grow" /><Btn onClick={onClose}>Đóng</Btn>
        {can('owner') && <Btn icon="dl" busy={busy} disabled={!r} onClick={downloadImage}>Tải ảnh</Btn>}
        <Btn kind="primary" icon="print" disabled={!r} onClick={() => { try { window.print(); } catch (e) { /* bỏ qua */ } }}>In</Btn></>}>
      <ErrorBox error={error} />
      {!r ? !error && <Loading /> : (
        <div className={`slip${small ? ' slip-a5' : ''}`}>
          <style>{small ? '@page { size: A5 landscape; margin: 8mm 10mm; }' : '@page { size: A4 portrait; margin: 10mm 14mm; }'}</style>
          <div style={R}>Số: <b>{r.code}</b><div>Ngày: {dmy(r.return_date)}</div></div>
          <h2>HÓA ĐƠN TRẢ HÀNG</h2>
          <div>Khách hàng: <b>{r.customer_name}</b>{r.customer_phone ? ` · ĐT: ${r.customer_phone}` : ''}</div>
          {r.customer_address && <div>Địa chỉ: {r.customer_address}</div>}
          <div>Trả hàng từ hóa đơn: <b>{r.src}</b></div>
          {r.reason && <div>Lý do trả: {r.reason}</div>}
          <table>
            <thead><tr><th>STT</th><th>Mã hàng</th><th>Tên hàng</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead>
            <tbody>{ls.map((l, i) => <tr key={l.key}><td style={{ textAlign: 'center' }}>{i + 1}</td><td>{l.sku}</td><td>{l.name}</td><td>{l.unit}</td><td style={R}>{fq(l.qty)}</td><td style={R}>{money(l.price)}</td><td style={R}>{money(l.value)}</td></tr>)}</tbody>
          </table>
          <table style={{ marginTop: 6 }}><tbody>
            <tr><td>Tổng tiền hàng trả</td><td style={R}>{money(t.value)}</td></tr>
            <tr><td>{feeLabel(t)}</td><td style={R}>{t.fee > 0 ? '−' : ''}{money(t.fee)}</td></tr>
            <tr><td><b>Số tiền còn hoàn trả</b></td><td style={R}><b>{money(t.net)} đ</b></td></tr>
          </tbody></table>
          <div style={{ marginTop: 6 }}><i>Bằng chữ: {moneyWords(t.net)}</i></div>
          {r.note && <div>Ghi chú: {r.note}</div>}
          <div className="sign" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div><b>Khách hàng</b><div className="small">(ký, ghi rõ họ tên)</div></div>
            <div><b>Người lập phiếu</b><div className="small">(ký, ghi rõ họ tên)</div></div>
          </div>
          <div className="small" style={{ marginTop: 16, color: '#666' }}>In lúc {dmyhm(new Date().toISOString())}</div>
        </div>
      )}
    </Modal>
  );
}
