// Tệp PDF trang "Thanh Hải Xưởng" (công nợ NCC theo tháng): đúng tháng / cả năm đang xem —
// ô tóm tắt công nợ, bảng nhập hàng (hoặc bảng công nợ 12 tháng), trả hàng, chi phí khác và bảng thanh toán. Giấy A4 ngang.
import { money, qty, dmy } from '../format.js';
import { pdfFromDef } from './pdf.js';

const TEAL = '#115462';
const ORANGE = '#e08a3c';
const LINE = '#9aa5a8';
const sum = (list, k = 'amount') => list.reduce((t, x) => t + (x[k] || 0), 0);
const pad = (m) => String(m).padStart(2, '0');

const th = (text, align = 'left') => ({ text, bold: true, color: '#ffffff', fillColor: TEAL, alignment: align });
const num = (v, extra = {}) => ({ text: v, alignment: 'right', ...extra });
const tableLayout = {
  hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => LINE, vLineColor: () => LINE,
  paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 3, paddingBottom: () => 3,
};
const blankLayout = { ...tableLayout, paddingTop: () => 4, paddingBottom: () => 4 };
// Thanh tiêu đề mỗi phần như trên trang (chữ trái, tổng phải)
const bar = (title, value, color = ORANGE, newPage = false) => ({
  ...(newPage ? { pageBreak: 'before' } : {}),
  table: { widths: ['*', 'auto'], body: [[{ text: title, bold: true, color: '#ffffff' }, { text: value, bold: true, color: '#ffffff', alignment: 'right' }]] },
  layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => color, paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 4, paddingBottom: () => 4 },
  margin: [0, 12, 0, 0],
});
const grid = (widths, head, body, foot) => ({
  table: { headerRows: 1, widths, body: [head, ...body, ...(foot ? [foot.map((c) => (c && typeof c === 'object' ? { text: '', ...c, bold: true, fillColor: '#f1ece4' } : { text: c, bold: true, fillColor: '#f1ece4' }))] : [])], dontBreakRows: true },
  layout: tableLayout,
});
const kpi = (label, value, sub, hero) => ({
  stack: [{ text: label, fontSize: 9, color: hero ? '#ffffff' : '#555555' }, { text: money(value), fontSize: 14, bold: true, color: hero ? '#ffffff' : '#111111', margin: [0, 2, 0, 0] },
    sub ? { text: sub, fontSize: 8, color: hero ? '#e6eef0' : '#666666', margin: [0, 2, 0, 0] } : ''],
  fillColor: hero ? TEAL : '#f6f3ee',
});
const chargeNote = (r) => [`Hàng nhập ${money(r.buy)}`, r.ret ? `trả hàng −${money(r.ret)}` : null, r.cost ? `chi phí khác +${money(r.cost)}` : null].filter(Boolean).join(' · ');

// Cuối bảng cả năm: ô chi phí khác (điện, nước) và tổng nợ, để trống cho cửa hàng tự điền; chỉ "Tổng nợ 12 tháng" có sẵn số
const yearBlanks = (yearEnd) => ({
  unbreakable: true,
  stack: [
    bar('CHI PHÍ KHÁC', ''),
    { table: { widths: [120, '*', 80, 20, '*'], body: ['1. Điện', '2. Nước'].map((t) => [{ text: t, bold: true }, '', { text: 'x 12 tháng', alignment: 'center' }, { text: '=', alignment: 'center' }, '']) }, layout: blankLayout },
    { table: { widths: [240, '*'], body: [['1. Tổng nợ 12 tháng', num(money(yearEnd))], ['2. Chi phí khác', ''], [{ text: '3. Tổng nợ', bold: true, fontSize: 11, fillColor: '#f6d7b8' }, { text: '', fillColor: '#f6d7b8' }]] }, layout: blankLayout, margin: [0, 8, 0, 0] },
  ],
});

// hideStatus: bỏ cột Tình trạng TT, Tiền về đâu ở bảng nhập hàng (chỉ để người dùng sổ theo dõi).
// month = 0: cả năm. rows: dòng nhập hàng tháng đang xem (đã có first).
function buildContent({ supName, year, month, today, debt, rows, grpTotal, stText, fundsText, payRows, returns, costs, hideStatus = false }) {
  const content = [];
  const tag = month ? `tháng ${month}/${year}` : `năm ${year}`;
  content.push({ text: `${supName.toUpperCase()} — CÔNG NỢ ${tag.toUpperCase()}`, fontSize: 15, bold: true, color: TEAL });
  content.push({ text: `Xuất ngày ${dmy(today)}`, fontSize: 9, color: '#777777', margin: [0, 2, 0, 8] });

  // Ô tóm tắt công nợ
  const { rows: dr, openLeft, total } = debt;
  const y = dr.reduce((t, r) => ({ buy: t.buy + r.buy, ret: t.ret + r.ret, cost: t.cost + r.cost, charge: t.charge + r.charge, paid: t.paid + r.paid }), { buy: 0, ret: 0, cost: 0, charge: 0, paid: 0 });
  const r = month ? dr[month - 1] : y;
  const t = month ? `T${month}` : `năm ${year}`;
  const kpis = [[
    kpi(`Phát sinh ${t}`, r.charge, chargeNote(r)),
    kpi(`Đã trả ${t}`, r.paid, month ? 'Gồm cả tiền trả cho hàng tháng trước' : 'Theo bảng Thanh toán'),
    month ? kpi(`Còn nợ hàng ${t}`, r.left, r.charge > 0 ? `Đã cấn ${money(r.charge - r.left)} (tính đến nay)` : null)
      : kpi(`Nợ từ trước năm ${year}`, dr[0].opening, dr[0].opening > 0 ? (openLeft ? `Còn ${money(openLeft)} chưa trả` : 'Đã trả hết') : null),
    kpi('Tổng còn nợ', total, 'Đến hết ngày xuất, cả các tháng trước', true),
  ]];
  // Xuất theo tháng: bỏ hàng ô Phát sinh / Đã trả / Còn nợ hàng / Tổng còn nợ (chỉ để người dùng sổ xem trên trang) cho người đọc khỏi nhầm,
  // chỉ giữ hàng đối chiếu nợ của riêng tháng đó
  if (month) {
    const m = dr[month - 1];
    kpis.length = 0;
    kpis.push([kpi('Hàng nhập', m.buy), kpi('− Trả hàng', m.ret), kpi('+ Chi phí khác', m.cost), kpi('− Đã trả', m.paid), { ...kpi('= Nợ cuối tháng', m.end), fillColor: '#f6d7b8' }]);
  }
  content.push({ table: { widths: kpis[0].map(() => '*'), body: kpis }, layout: { hLineWidth: () => 3, vLineWidth: () => 3, hLineColor: () => '#ffffff', vLineColor: () => '#ffffff', paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 6, paddingBottom: () => 6 } });

  if (month) {
    // Bảng nhập hàng trong tháng: ngày, khách chỉ ghi ở dòng đầu mỗi lần nhập (như bảng tính)
    const lineTotal = sum(rows);
    content.push(bar(`NHẬP HÀNG T${pad(month)}.${year}`, money(lineTotal)));
    const cut = (cells) => (hideStatus ? cells.slice(0, -2) : cells);   // 2 cột cuối: Tình trạng TT, Tiền về đâu
    const body = rows.map((l, i) => {
      const prev = rows[i - 1];
      const showCust = l.first || (prev && prev.customer_name !== l.customer_name);
      return cut([l.first ? dmy(l.day) : '', showCust ? { text: l.customer_name || '—', bold: !!l.customer_name } : '', l.product_name, l.unit || '',
        num(qty(l.qty)), num(money(l.price)), num(money(l.amount)),
        l.first ? num(money(grpTotal[l.receipt_id]), { bold: true }) : '', l.first ? stText(l) : '', l.first ? fundsText(l) : '']);
    });
    content.push(body.length
      ? grid(cut([50, 95, '*', 34, 48, 52, 64, 66, 60, 90]),
        cut([th('Ngày'), th('Khách hàng'), th('Tên hàng'), th('ĐVT'), th('Số lượng', 'right'), th('Đơn giá', 'right'), th('Thành tiền', 'right'), th('Tổng tiền', 'right'), th('Tình trạng TT'), th('Tiền về đâu')]),
        body, cut([{ text: `Tổng tháng ${month}`, colSpan: 6 }, '', '', '', '', '', num(money(lineTotal)), num(money(lineTotal)), '', '']))
      : { text: `Không nhập hàng trong tháng ${month}/${year}`, italics: true, color: '#777777', margin: [0, 6, 0, 0] });
  } else {
    // Bảng công nợ 12 tháng: cùng các cột với hàng ô đối chiếu của từng tháng, dòng cuối cộng cả năm
    const yearEnd = sum(dr, 'end');
    content.push(bar(`CÔNG NỢ 12 THÁNG NĂM ${year}`, money(yearEnd), TEAL));
    const cols = [['Hàng nhập', 'buy'], ['− Trả hàng', 'ret'], ['+ Chi phí khác', 'cost'], ['− Đã trả', 'paid'], ['= Nợ cuối tháng', 'end']];
    content.push(grid([90, '*', '*', '*', '*', '*'], [th('Tháng'), ...cols.map(([h]) => th(h, 'right'))],
      dr.map((x) => [{ text: `Tháng ${x.month}`, bold: true }, ...cols.map(([, k]) => num(k === 'end' || x[k] ? money(x[k]) : '—', { bold: k === 'end' }))]),
      [`Cả năm ${year}`, ...cols.map(([, k]) => num(money(sum(dr, k))))]));
    content.push(yearBlanks(yearEnd));
  }

  // Trả hàng và chi phí khác trong kỳ (chỉ in khi có), thanh màu cam; xuất cả năm thì mỗi mục (cả thanh toán) sang trang mới cho dễ nhìn
  const newPage = !month;
  if (returns.length) {
    content.push(bar(`TRẢ HÀNG ${tag.toUpperCase()}`, `−${money(sum(returns))}`, ORANGE, newPage));
    content.push(grid([55, 80, '*', 40, 60, 70, 80],
      [th('Ngày'), th('Phiếu trả'), th('Tên hàng'), th('ĐVT'), th('Số lượng', 'right'), th('Đơn giá', 'right'), th('Thành tiền', 'right')],
      returns.map((x) => [x.first === false ? '' : dmy(x.day), x.first === false ? '' : x.code || '', x.product_name || '', x.unit || '', num(x.qty ? qty(x.qty) : ''), num(x.price ? money(x.price) : ''), num(money(x.amount))]),
      ['Tổng', '', '', '', '', '', num(money(sum(returns)))]));
  }
  if (costs.length) {
    content.push(bar(`CHI PHÍ KHÁC ${tag.toUpperCase()}`, money(sum(costs)), ORANGE, newPage));
    content.push(grid([55, '*', 90, 90],
      [th('Ngày'), th('Nội dung'), th('Mã phiếu'), th('Số tiền', 'right')],
      costs.map((x) => [dmy(x.day), x.description || x.category || '', x.code || '', num(money(x.amount), { bold: true })]),
      ['Tổng', '', '', num(money(sum(costs)))]));
  }

  // Thanh toán trong kỳ
  const paid = sum(payRows, 'paid');
  content.push(bar(month ? `THANH TOÁN T${pad(month)}.${year}` : `THANH TOÁN NĂM ${year}`, money(paid), ORANGE, newPage));
  content.push(payRows.length
    ? grid([55, 110, 85, 85, '*'],
      [th('Ngày'), th('Tài khoản'), th('Số tiền', 'right'), th('Thực trả', 'right'), th('Ghi chú')],
      payRows.map((p) => [dmy(p.day), p.fund || '', num(money(p.amount)), num(money(p.paid), { bold: true }), p.auto ? { text: [p.note || '', { text: `${p.note ? ' · ' : ''}Tự tính theo nơi nhận tiền của khách`, italics: true, color: '#777777' }] } : (p.note || '')]),
      ['Tổng', '', num(money(sum(payRows))), num(money(paid)), ''])
    : { text: 'Chưa có khoản trả tiền xưởng', italics: true, color: '#777777', margin: [0, 6, 0, 0] });
  content.push({ text: 'Tiền vào TK Công ty tính thực trả sau trừ 8%; tiền vào TK Công ty và tiền mặt Mẹ mặc định là đã trả xưởng.', fontSize: 8, color: '#777777', margin: [0, 4, 0, 0] });

  return content;
}

const makePdf = (content, supName, tag) => pdfFromDef({
  pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [28, 28, 28, 36], content,
  info: { title: `${supName} – công nợ ${tag}`, creator: 'Sổ bán hàng gốm sứ' },
  defaultStyle: { font: 'Arimo', fontSize: 9, lineHeight: 1.1 },
  footer: (page, n) => ({ columns: [{ text: `${supName} · công nợ ${tag}`, fontSize: 8, color: '#777777' }, { text: `Trang ${page}/${n}`, alignment: 'right', fontSize: 8, color: '#777777' }], margin: [28, 10, 28, 0] }),
});

// Một tháng (hoặc cả năm khi month = 0). Trả về Blob PDF.
export const supplierBuysPdf = (o) => makePdf(buildContent(o), o.supName, o.month ? `tháng ${o.month}/${o.year}` : `năm ${o.year}`);

// Nhiều tháng trong một tệp: list là tham số từng tháng như supplierBuysPdf, mỗi tháng bắt đầu ở trang mới.
export function supplierBuysAllPdf(list) {
  const content = list.flatMap((o, i) => {
    const [title, ...rest] = buildContent(o);
    return [i ? { ...title, pageBreak: 'before' } : title, ...rest];
  });
  return makePdf(content, list[0].supName, `các tháng năm ${list[0].year}`);
}
