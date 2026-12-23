// Mẫu in dạng HTML có biến {Ten_Bien} (giống cách KiotViet lưu mẫu in).
// - Mẫu mặc định của từng loại chứng từ dựng lại đúng bố cục bản cũ, kèm nội dung ghi chú đã tùy chỉnh trong cài đặt.
// - Mẫu riêng lưu ở settings.docs.templates[loại] = [{ id, name, html, paper, orient, margin, sep, is_default }].
// - renderTemplate(): lặp dòng hàng hóa, ẩn dòng có biến trống, thay biến bằng dữ liệu.
import { DOC_TYPES, DEFAULT_TEXTS, quoteForPrint } from './model.js';
import { ALL_TOKENS, ITEM_TOKENS, PAY_TOKENS, NOTE_ST, esc, richText, tokenValues } from './tokens.js';
import { fitColumns, colKey } from './col-fit.js';

// ---------- Khổ giấy ----------
// Kích thước mm (rộng × cao khổ dọc); khổ cuộn K80/K58 cao tự do
export const PAPERS = {
  A4: { label: 'Khổ A4', w: 210, h: 297 },
  A5: { label: 'Khổ A5', w: 148, h: 210 },
  K80: { label: 'Khổ K80 (giấy cuộn 80mm)', w: 80, h: null, roll: true },
  K58: { label: 'Khổ K58 (giấy cuộn 58mm)', w: 58, h: null, roll: true },
};
export const DEFAULT_MARGIN = { top: 10, right: 14, bottom: 10, left: 14 };
const ROLL_MARGIN = { top: 3, right: 3, bottom: 3, left: 3 };
// Kích thước trang (mm) theo khổ + hướng giấy
export function pageSize(tpl) {
  const p = PAPERS[tpl.paper] || PAPERS.A4;
  if (p.roll) return { w: p.w, h: null };
  return tpl.orient === 'landscape' ? { w: p.h, h: p.w } : { w: p.w, h: p.h };
}
export const marginOf = (tpl) => ({ ...(PAPERS[tpl.paper]?.roll ? ROLL_MARGIN : DEFAULT_MARGIN), ...(tpl.margin || {}) });

// CSS chung cho nội dung mẫu: dùng ở bản xem trước, trình soạn và khi in — nên ba nơi giống nhau
// Times New Roman của máy (Windows) dùng trước khi xem / in; Tinos cùng số đo chữ nên xuống dòng giống hệt bản PDF
export const FONT_CSS = { Arimo: 'Arimo, Arial, "Helvetica Neue", sans-serif', Tinos: '"Times New Roman", Tinos, Times, serif' };
export const TPL_CSS = `
.tpl { color: #000; line-height: 1.2; font-size: var(--tpl-base, 10pt); overflow-wrap: anywhere; }
.tpl p { margin: 0; min-height: 1.2em; }
.tpl table { width: 100% !important; border-collapse: collapse; table-layout: fixed; margin: 0; }
.tpl td, .tpl th { vertical-align: top; padding: 1pt 2pt; position: relative; }
.tpl table[data-border="1"] > tbody > tr > td, .tpl table[data-border="1"] > tbody > tr > th { border: 0.6pt solid #000; padding: 3pt 4pt; }
.tpl img { max-width: 100%; height: auto; }
.tpl hr { border: 0; border-top: 1pt solid #000; margin: 4pt 0; }
.tpl hr[data-kind="rule"] { border-top: 3pt solid #1f3864; box-shadow: 0 2pt 0 -1.4pt #8ea2c6; margin: 0 0 8pt; height: 3pt; }
.tpl ul, .tpl ol { margin: 0; padding-left: 18pt; }
.tpl div[data-page-break] { break-after: page; page-break-after: always; height: 0; }
`;

// Cỡ chữ cơ bản: chữ trong mẫu nhỏ hơn `base` (pt) được nâng lên bằng `base`; tiêu đề lớn hơn giữ nguyên. base = 0: giữ nguyên mẫu.
// Đoạn ghi chú (style có --tpl-note) và phần đầu trang cỡ cố định (style có --tpl-fix) giữ cỡ nhỏ của nó.
export function withBaseSize(html, base) {
  if (!base) return String(html || '');
  const raise = (s) => s.replace(/font-size:\s*([\d.]+)\s*(pt|px)/gi, (m, n, u) => ((u.toLowerCase() === 'px' ? Number(n) * 0.75 : Number(n)) < base ? `font-size:${base}pt` : m));
  return String(html || '').replace(/style="[^"]*"/gi, (st) => (st.includes('--tpl-note') || st.includes('--tpl-fix') ? st : raise(st)));
}
// Cỡ chữ chứng từ bán hàng cố định (khổ A4/A5): đầu trang 10, tiêu đề 15, ghi chú 9, còn lại 12.
// Chữ chính 12 là cỡ cơ bản của chứng từ (không theo "Cỡ chữ cơ bản" trong cài đặt, chỉ dùng cho hợp đồng / văn bản công ty);
// giấy cuộn (K80/K58) giữ cỡ nhỏ của mẫu.
export const FIX_SIZES = { head: 10, title: 15, note: 9, body: 12 };
export const baseFor = (ds, tpl) => (PAPERS[tpl?.paper]?.roll ? 0 : FIX_SIZES.body);

// ---------- Tùy chọn lúc xuất (không đổi mẫu) ----------
// orient: '' = theo mẫu | 'portrait' | 'landscape' (giấy cuộn bỏ qua); scale: hệ số phóng to / thu nhỏ toàn bộ chữ (1 = giữ nguyên)
// cols: độ rộng cột người dùng kéo trên bản xem trước, theo colKey() (loại chứng từ + mẫu + hướng giấy)
export const EXPORT_SCALES = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5];
export function applyExportOpts(doc, opts) {
  if (!doc || doc.error) return doc;
  let out = doc;
  const orient = opts?.orient && !PAPERS[doc.paper]?.roll ? opts.orient : '';
  if (orient && orient !== (doc.orient || 'portrait')) out = { ...out, orient };
  const k = Number(opts?.scale) || 1;
  // Bảng không viền (đầu trang, ký tên): cột cố định giãn theo cỡ chữ, vượt chỗ trống thì co lại
  if (out !== doc || k !== 1) out = { ...out, html: fitTables(out.html, contentWidthPx(out), k) };
  if (k !== 1) {
    // Nâng cỡ chữ cơ bản vào nội dung trước, rồi nhân mọi cỡ chữ với hệ số; chữ không ghi cỡ theo khối bọc ngoài
    const r = (n) => Math.round(n * k * 10) / 10;
    const html = withBaseSize(out.html, out.base).replace(/font-size:\s*([\d.]+)\s*(pt|px)/gi, (m, n, u) => `font-size:${r(u.toLowerCase() === 'px' ? Number(n) * 0.75 : Number(n))}pt`);
    out = { ...out, base: 0, html: `<div style="font-size:${r(out.base || 10)}pt">${html}</div>` };
  }
  // Bảng có viền: độ rộng cột theo nội dung (hoặc theo độ rộng người dùng đã kéo)
  const html = fitColumns(out.html, { shown: withBaseSize(out.html, out.base), widthPx: contentWidthPx(out), fontCss: FONT_CSS[out.font] || FONT_CSS.Tinos, basePt: out.base, saved: opts?.cols?.[colKey(out)] });
  return html === out.html ? out : { ...out, html };
}

// ---------- Mẫu mặc định ----------
const P = (inner, st = '') => `<p${st ? ` style="${st}"` : ''}>${inner}</p>`;
const B = (s) => `<strong>${s}</strong>`;
const I = (s) => `<em>${s}</em>`;
const center = 'text-align:center';
// Cỡ chữ cố định của mẫu mặc định: HD đầu trang, TT tiêu đề, ND chữ chính (ghi chú: NOTE_ST)
const HD = `font-size:${FIX_SIZES.head}pt; --tpl-fix:1`;
const ND = `font-size:${FIX_SIZES.body}pt`;
const TT = (title) => P(`<span style="font-size:${FIX_SIZES.title}pt">${B(title)}</span>`, center);
const TTs = (title, st) => P(`<span style="font-size:${FIX_SIZES.title}pt">${B(title)}</span>`, `${center}; ${st}`);
const right = 'text-align:right';
// Bảng: widths (pt, '*' = cột co giãn), rows = [[cell…]…]; cell = chuỗi HTML hoặc { h, span, st }
function table(widths, rows, { border = true, size, mt } = {}) {
  const col = widths.map((w) => (w === '*' ? '<col>' : `<col style="width:${Math.round(w * 4 / 3)}px">`)).join('');
  // Bảng đầu trang (size = HD): ghi cỡ chữ vào từng đoạn, để trình sửa mẫu (chỉ giữ style của đoạn) không làm mất cỡ cố định
  const fix = (h) => (size === HD ? h.replace(/<p(?: style="([^"]*)")?>/g, (m, st) => (st && /font-size/.test(st) ? m : `<p style="${HD}${st ? '; ' + st : ''}">`)) : h);
  const td = (c) => { const x = typeof c === 'string' ? { h: c } : c; return `<td${x.span ? ` colspan="${x.span}"` : ''}${x.st ? ` style="${x.st}"` : ''}>${fix(x.h.startsWith('<p') ? x.h : P(x.h, x.pst || ''))}</td>`; };
  const st = [size && (typeof size === 'string' ? size : `font-size:${size}pt`), mt && `margin-top:${mt}pt`].filter(Boolean).join('; ');
  return `<table data-border="${border ? 1 : 0}"${st ? ` style="${st}"` : ''}><colgroup>${col}</colgroup><tbody>${rows.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('')}</tbody></table>`;
}
const head = (labels) => labels.map((l) => ({ h: B(l), pst: center, st: 'vertical-align:middle' }));
const C = (h, st = '') => ({ h, pst: center, st: `vertical-align:middle${st ? ';' + st : ''}` });
const R = (h) => ({ h, pst: right, st: 'vertical-align:middle' });
const L = (h) => ({ h, st: 'vertical-align:middle' });
// Khối ký tên: cột tiêu đề, ghi chú (Ký, họ tên), khoảng trống, tên người ký
function sign(cols, { size, space = 3, mt = 0 }) {
  const blank = P('', '').repeat(space);
  const cell = (c) => ({ h: `${P(B(c.title), center)}${c.note ? P(I(c.note), center) : ''}${blank}${P(B(c.name || ''), center)}` });
  return table(cols.map(() => '*'), [cols.map(cell)], { border: false, size, mt });
}
// Đầu trang: logo + tên, địa chỉ, liên hệ của đơn vị
function letterhead({ compact = false, bank = true, gap = 2 } = {}) {
  const ln = (h) => P(h, `margin-bottom:${gap}pt`);
  const lines = [ln(B('{Ten_Don_Vi}')), ln('Địa chỉ: {Dia_Chi_Don_Vi}')];
  if (compact) lines.push(ln('{Lien_He_Don_Vi}'), ln('Website: {Website_Don_Vi}'));
  else lines.push(ln('Điện thoại: {Dien_Thoai_Don_Vi}'), ln('Email: {Email_Don_Vi}'), ln('Website: {Website_Don_Vi}'));
  if (bank) lines.push(ln('STK: {So_Tai_Khoan_Don_Vi}'));
  return table([110, '*'], [[{ h: P('{Logo_Don_Vi}') }, { h: lines.join('') }]], { border: false, size: HD });
}
const NATION = 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM'; const MOTTO = 'Độc lập – Tự do – Hạnh phúc';
const lines = (txt, st) => String(txt || '').split('\n').map((t) => P(esc(t) || '&nbsp;', st)).join('');

function textOf(ds, type, k) { const t = ds?.types?.[type]?.text; return t && t[k] !== undefined && t[k] !== null ? t[k] : DEFAULT_TEXTS[k]; }

const BUILDERS = {
  // Giấy chứng nhận xuất xưởng (theo mẫu Excel của xưởng): đầu trang như biên bản bàn giao, danh mục sản phẩm, kết luận, ký QC và giám đốc
  cn_xuat_xuong() {
    const s = ND;
    const ln = (label, tok) => P(`${B(label)} ${tok}`, `${s}; margin-bottom:3pt`);
    // Đầu trang giống biên bản bàn giao: vạch kẻ, logo, tên và liên hệ đơn vị
    return '<hr data-kind="rule">' + letterhead({ compact: true, bank: false, gap: 4 })
      + P(I('Hà Nội, {Ngay_Thang_Nam_Thuong}'), `text-align:right; ${s}; margin-top:6pt`)
      + TTs('GIẤY CHỨNG NHẬN XUẤT XƯỞNG', 'margin-top:10pt; margin-bottom:12pt')
      + ln('Đơn vị sản xuất:', B('{Ten_Phap_Ly_In_Hoa}')) + ln('Địa chỉ:', '{Dia_Chi_Don_Vi}')
      + ln('Đơn vị mua hàng:', B('{Don_Vi_Mua_Hang}')) + ln('Địa chỉ:', '{Dia_Chi_Don_Vi_Mua}')
      + ln('DỰ ÁN:', '{Du_An}') + ln('ĐỊA ĐIỂM:', '{Dia_Diem_Du_An}')
      + P(B('I. Danh mục sản phẩm xuất xưởng:'), `${s}; margin-top:8pt; margin-bottom:4pt`)
      + table([36, '*', 56, 80, 110], [
        head(['STT', 'TÊN SẢN PHẨM', 'ĐVT', 'SỐ LƯỢNG', 'GHI CHÚ']),
        [C('{STT}'), L('{Ten_Hang}'), C('{Don_Vi_Tinh}'), C('{So_Luong}'), L('{Ghi_Chu_Hang}')],
      ], { size: ND })
      + P(B('II. Kết luận:'), `${s}; margin-top:10pt`) + P('{Ket_Luan_Xuat_Xuong}', `${s}; margin-left:14pt`)
      + P(`${B('Ghi chú:')} {Ghi_Chu}`, `${s}; margin-top:6pt`)
      + sign([{ title: 'Bộ phận quản lý chất lượng' }, { title: 'Giám đốc', name: '{Nguoi_Dai_Dien}' }], { size: ND, space: 4, mt: 14 });
  },
  hoa_don(ds) {
    const s = ND;
    const sumRow = (label, tok, bold) => ['', { h: bold ? B(label) : label, span: 4, pst: right }, { h: bold ? B(tok) : tok, pst: right }];
    const notes = textOf(ds, 'hoa_don', 'invoice_notes');
    const noteHtml = notes && notes.trim() ? P(B('GHI CHÚ:'), `${NOTE_ST}; margin-top:14pt; margin-bottom:2pt`) + notes.split('\n').map((ln) => {
      const lead = ln.match(/^\s*/)[0].length;
      return P(richText(ln.trim()) || '&nbsp;', `${NOTE_ST}; line-height:1.15${lead >= 4 ? '; margin-left:10pt' : lead >= 2 ? '; margin-left:4pt' : ''}`);
    }).join('') : '';
    return letterhead({ gap: 2.5 })
      + TTs('HÓA ĐƠN BÁN HÀNG', 'margin-top:8pt; margin-bottom:2pt')
      + P('{Ngay_Thang_Nam}', `${center}; ${s}; margin-bottom:10pt`)
      + P(B('Khách hàng: {Khach_Hang_Kem_SDT}'), s) + P('Địa chỉ: {Dia_Chi_Nhan_Hang}', s) + P('SĐT: {SDT_Nhan_Hang}', `${s}; margin-bottom:10pt`)
      + table([36, '*', 70, 52, 72, 80], [
        head(['STT', 'Tên hàng', 'Số lượng', 'ĐVT', 'Đơn giá', 'Thành tiền']),
        [C('{STT}'), L(`{Ten_Hang}<br>${I('{Quy_Cach_Ghi_Chu}')}`), C('{So_Luong}'), C('{Don_Vi_Tinh}'), R('{Don_Gia}'), R('{Thanh_Tien}')],
        [{ h: B('Tổng cộng: {Tong_So_Hop} {Don_Vi_Dong_Goi}'), span: 6 }],
        sumRow('Tổng tiền hàng:', '{Tong_Tien_Hang}', true), sumRow('Chiết khấu:', '{Chiet_Khau}'), sumRow('Nợ cũ:', '{No_Cu}'), sumRow('{Ten_VAT}', '{Tien_VAT}'),
        sumRow('Tiền vận chuyển', '{Phi_Van_Chuyen}'), sumRow('Hàng trả lại', '{Hang_Tra_Lai}'), sumRow('Tổng giá trị hóa đơn', '{Tong_Thanh_Toan}'),
        sumRow('Tiền cọc đã nhận', '{Tien_Coc_Da_Nhan}'), sumRow('{Nhan_Dot_Thanh_Toan}', '{Tien_Dot_Thanh_Toan}'), sumRow('Còn phải thanh toán', '{Con_Thanh_Toan}', true),
        [{ h: `${B(I('Bằng chữ:'))}&nbsp; ${I('{Con_Thanh_Toan_Bang_Chu}')}`, span: 6 }],
        [{ h: B(I('Ghi chú: {Ghi_Chu}')), span: 6 }],
      ], { size: ND })
      + noteHtml + sign([{ title: 'Người mua hàng' }, { title: 'Người bán hàng' }], { size: ND, space: 2, mt: 10 });
  },
  // Đơn đặt hàng cá nhân: mẫu gọn (bên A tên, địa chỉ, SĐT; bên B; bảng hàng đến Đặt cọc / Còn thanh toán; ghi chú đơn giá cuối trang)
  don_dat_hang_cn(ds) {
    const s = ND;
    const sumRow = (label, tok) => ['', { h: B(label), span: 4, pst: right }, { h: B(tok), pst: right }];
    const t = ds?.types?.don_dat_hang_cn?.text?.order_footer;
    const ft = t !== undefined && t !== null ? t : DEFAULT_TEXTS.order_footer_cn;
    return letterhead({ gap: 2 })
      + TTs('ĐƠN ĐẶT HÀNG', 'margin-top:8pt; margin-bottom:2pt')
      + P('{Ngay_Thang_Nam}', `${center}; ${s}; margin-bottom:10pt`)
      + P(B('Bên đặt hàng (Bên A): {Khach_Hang}'), s) + P('Địa chỉ: {Dia_Chi_Khach_Hang}', s) + P('SĐT: {SDT_Nhan_Hang}', s)
      + P(B('Bên nhận đặt hàng (Bên B): {Ten_Phap_Ly}'), s) + P('Địa chỉ: {Dia_Chi_Don_Vi}', s) + P('Người đại diện: {Nguoi_Dai_Dien}', s) + P('SĐT: {Dien_Thoai_Don_Vi}', s)
      + P(B('I. TÊN HÀNG, SỐ LƯỢNG VÀ ĐƠN GIÁ'), `${s}; margin-top:6pt; margin-bottom:4pt`)
      + table([36, '*', 44, 44, 72, 82], [
        head(['STT', 'Tên hàng', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền']),
        [C('{STT}'), L(`{Ten_Hang}<br>${I('{Quy_Cach_Ghi_Chu}')}`), C('{Don_Vi_Tinh}'), C('{So_Luong}'), R('{Don_Gia}'), R('{Thanh_Tien}')],
        sumRow('Tổng tiền hàng:', '{Tong_Tien_Hang}'), sumRow('Chiết khấu:', '{Chiet_Khau}'), sumRow('{Ten_VAT}', '{Tien_VAT}'), sumRow('Tiền vận chuyển:', '{Phi_Van_Chuyen}'),
        sumRow('Hàng trả lại:', '{Hang_Tra_Lai}'), sumRow('Đặt cọc:', '{Da_Thanh_Toan}'), sumRow('Còn thanh toán:', '{Con_Thanh_Toan}'),
        [{ h: B(I('Bằng chữ: {Con_Thanh_Toan_Bang_Chu}.')), span: 6 }],
        [{ h: B(I('Ghi chú: {Ghi_Chu}')), span: 6 }],
      ], { size: ND })
      + (ft ? P(B(I(esc(ft))), `${center}; ${s}; margin-top:14pt`) : '')
      + P(B('II. ĐIỀU KHOẢN ĐẶT HÀNG'), `${s}; margin-top:12pt`)
      + P(B('1. Giao nhận hàng:'), s) + P('{Dieu_Khoan_Giao_Nhan}')
      + P(B('2. Thanh toán:'), s) + P('{Dieu_Khoan_Thanh_Toan}')
      + table(['*', '*'], [
        ['', { h: P(B(I('Hà Nội, {Ngay_Thang_Nam_Thuong}')), `${center}; ${s}`) }],
        [{ h: P(B('Đại diện bên A'), `${center}; ${s}`) + P('', s).repeat(5) }, { h: P(B('Đại diện bên B'), `${center}; ${s}`) + P('', s).repeat(5) }],
      ], { border: false, mt: 12, size: ND });
  },
  // Đơn đặt hàng theo mẫu Word "Đơn đặt hàng" của công ty: logo + tên, địa chỉ, điện thoại, email; số đơn; thông tin bên A / bên B;
  // bảng hàng có Tổng tiền hàng → VAT → Tổng thanh toán → Đặt cọc → Còn thanh toán, dòng bằng chữ; ghi chú đơn giá; điều khoản giao nhận, thanh toán; ngày và chữ ký hai bên
  don_dat_hang() {
    const LH = 'line-height:1.5'; const s = `${ND}; ${LH}`;
    const ln = (h, st = '') => P(h, `${s}${st ? '; ' + st : ''}`);
    const two = (l, r) => table(['*', '*'], [[{ h: ln(l), st: 'padding:0' }, { h: ln(r), st: 'padding:0' }]], { border: false });
    const hl = (h) => P(h, 'line-height:1.5');
    const sumRow = (label, tok) => ['', { h: B(label), span: 4, pst: right, st: 'vertical-align:middle' }, R(B(tok))];
    return table([110, '*'], [[{ h: P('{Logo_Don_Vi}') }, { h: hl(B('{Ten_Phap_Ly_In_Hoa}')) + hl('Địa chỉ: {Dia_Chi_Don_Vi}') + hl('Điện thoại: {Dien_Thoai_Don_Vi}') + hl('Email: {Email_Don_Vi}') }]], { border: false, size: HD })
      + TTs('ĐƠN ĐẶT HÀNG', 'margin-top:12pt; line-height:1.3')
      + ln('Số: {So_Don_Dat_Hang}', `${center}; margin-bottom:6pt`)
      + ln(B('Bên đặt hàng (Bên A): {Ben_A_Ten}'))
      + two('Đại diện: {Ben_A_Dai_Dien}', 'Chức vụ: {Ben_A_Chuc_Vu}')
      + ln('Địa chỉ: {Ben_A_Dia_Chi}') + ln('Mã số thuế: {Ben_A_MST}') + ln('Điện thoại: {Ben_A_Dien_Thoai}') + ln('Tài khoản: {Ben_A_Tai_Khoan}')
      + ln(B('Bên nhận đặt hàng (Bên B): {Ten_Phap_Ly_In_Hoa}'))
      + two('Đại diện: {Ben_B_Dai_Dien}', 'Chức vụ: {Chuc_Danh_Dai_Dien}')
      + ln('Địa chỉ: {Dia_Chi_Don_Vi}') + ln('Mã số thuế: {Ma_So_Thue_Don_Vi}') + ln('Điện thoại: {Dien_Thoai_Don_Vi}') + ln('Tài khoản: {So_TK_Don_Vi}')
      + ln('Chủ tài khoản: {Ten_Phap_Ly}') + ln('Ngân hàng: {Ngan_Hang_Don_Vi}', 'margin-bottom:6pt')
      + table([40, '*', 62, 74, 70, 92], [
        head(['STT', 'Tên hàng', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền']),
        [C('{STT}'), L(`{Ten_Hang}<br>${I('{Quy_Cach_Ghi_Chu}')}`), C('{Don_Vi_Tinh}'), R('{So_Luong}'), R('{Don_Gia}'), R('{Thanh_Tien}')],
        sumRow('Tổng tiền hàng', '{Tong_Tien_Hang}'), sumRow('Chiết khấu', '{Chiet_Khau}'), sumRow('Tiền vận chuyển', '{Phi_Van_Chuyen}'),
        sumRow('{Ten_VAT}', '{Tien_VAT}'), sumRow('Tổng thanh toán', '{Tong_Thanh_Toan_DDH}'),
        sumRow('Đặt cọc', '{Dat_Coc_DDH}'), sumRow('Còn thanh toán', '{Con_Thanh_Toan_DDH}'),
        [{ h: B(I('Bằng chữ: {Bang_Chu_DDH}.')), span: 6 }],
      ], { size: ND })
      + ln(B('{Ghi_Chu_Don_Gia}'), 'margin-top:4pt') + ln(`${B('Ghi chú:')} {Ghi_Chu}`)
      + ln(B('II. ĐIỀU KHOẢN GIAO NHẬN')) + P('{Dieu_Khoan_Giao_Nhan}')
      + ln(B('III. ĐIỀU KHOẢN THANH TOÁN')) + P('{Dieu_Khoan_Thanh_Toan}')
      + table(['*', '*'], [
        ['', { h: ln(B(I('Hà Nội, {Ngay_Thang_Nam_Thuong}')), center) }],
        [{ h: ln(B('Đại diện bên A'), center) + P('', s).repeat(4) + ln(B('{Ben_A_Ky_Ten}'), center) },
          { h: ln(B('Đại diện bên B'), center) + P('', s).repeat(4) + ln(B('{Ben_B_Ky_Ten}'), center) }],
      ], { border: false });
  },
  bien_ban(ds) {
    const s = `${ND}; margin-top:3pt`;
    return '<hr data-kind="rule">' + letterhead({ compact: true, bank: false, gap: 4 })
      + TTs('BIÊN BẢN BÀN GIAO HÀNG HÓA', 'margin-top:20pt; margin-bottom:12pt')
      + P(`${I('Hôm nay, {Ngay_Thang_Nam_Thuong}')}, tại {Noi_Lap}, chúng tôi gồm có:`, `${ND}; line-height:1.35; margin-bottom:3pt`)
      + P(B('A. BÊN GIAO HÀNG: {Ten_Phap_Ly_In_Hoa}'), s) + P('Địa chỉ: {Dia_Chi_Don_Vi}', s) + P('Đại diện giao hàng: {Dai_Dien_Ben_Giao}', s)
      + P(B('B. BÊN VẬN CHUYỂN: {Ben_Van_Chuyen}'), s)
      + P(B('C. BÊN NHẬN HÀNG: {Ben_Nhan_Hang_In_Hoa}'), s) + P('Địa chỉ: {Dia_Chi_Khach_Hang}', s)
      + P('Bên giao bàn giao cho bên nhận lô hàng chi tiết như sau:', `${s}; margin-bottom:6pt`)
      + table([36, '*', 58, 50, 150], [
        head(['STT', 'Tên hàng hoá', 'Số lượng', 'ĐVT', 'Quy cách đóng gói']),
        [C('{STT}'), L(`{Ten_Hang}<br>${I('{Ghi_Chu_Hang}')}`), C('{So_Luong}'), C('{Don_Vi_Tinh_Thuong}'), C('{Quy_Cach}')],
        ['', { h: '', span: 3 }, C(B('Tổng cộng: {Tong_So_Hop} {Don_Vi_Dong_Goi}'))],
      ], { size: ND })
      + P(B('Địa chỉ giao hàng: {Dia_Chi_Nhan_Hang}'), `${ND}; margin-top:6pt`)
      + P(B('SĐT nhận hàng: {SDT_Kem_Nguoi_Nhan}'), `${ND}; margin-top:4pt`)
      + P('Tình trạng hàng hóa: {Tinh_Trang_Hang}', `${ND}; margin-top:4pt`)
      + P(`${B('Ghi chú:')} {Ghi_Chu}`, `${ND}; margin-top:4pt`)
      + lines(String(textOf(ds, 'bien_ban', 'handover_closing') || '').split('\n').filter(Boolean).join('\n'), `${ND}; margin-top:4pt; line-height:1.35`)
      + sign([{ title: 'ĐẠI DIỆN BÊN GIAO', name: '{Dai_Dien_Ben_Giao}' }, { title: 'LÁI XE', name: '{Lai_Xe}' }, { title: 'ĐẠI DIỆN BÊN NHẬN' }], { size: ND, space: 4, mt: 24 });
  },
  // Phiếu đóng hàng (cho kho): tiêu đề, khách hàng, ngày đóng hàng và bảng hàng kèm quy cách đóng gói, tổng số hộp
  phieu_dong_hang() {
    const s = `${ND}; margin-top:3pt`;
    return TTs('PHIẾU ĐÓNG HÀNG', 'margin-bottom:12pt')
      + P(`Khách hàng: ${B('{Ben_Nhan_Hang}')}`, s) + P(`Ngày đóng hàng: ${B('{Ngay_Chung_Tu}')}`, `${s}; margin-bottom:10pt`)
      + table([36, '*', 70, 46, 150], [
        head(['STT', 'Tên hàng hoá', 'Số lượng', 'ĐVT', 'Quy cách đóng gói']),
        // Quy cách đã có cột riêng: dưới tên hàng chỉ ghi chú của dòng hàng (không lặp quy cách)
        [C('{STT}'), L(`{Ten_Hang}<br>${I('{Ghi_Chu_Hang}')}`), C('{So_Luong}'), C('{Don_Vi_Tinh_Thuong}'), C('{Quy_Cach}')],
        ['', { h: '', span: 3 }, C(B('Tổng cộng: {Tong_So_Hop} {Don_Vi_Dong_Goi}'))],
      ], { size: ND });
  },
  // Phiếu yêu cầu xuất hóa đơn GTGT: đủ các mục như trên hóa đơn VAT để kế toán gõ lại vào phần mềm hóa đơn điện tử
  yeu_cau_vat() {
    const s = `${ND}; margin-top:3pt`;
    const sumRow = (label, tok, bold) => [{ h: bold ? B(label) : label, span: 5, pst: right }, { h: bold ? B(tok) : tok, pst: right }];
    return P(B('{Ten_Phap_Ly_In_Hoa}'), `${HD}; margin-bottom:2pt`)
      + P('Mã số thuế: {Ma_So_Thue_Don_Vi}', HD) + P('Địa chỉ: {Dia_Chi_Don_Vi}', HD) + P('Điện thoại: {Dien_Thoai_Don_Vi}', HD)
      + P('Số tài khoản: {So_Tai_Khoan_Don_Vi}', HD) + '<hr>'
      + TTs('PHIẾU YÊU CẦU XUẤT HÓA ĐƠN GIÁ TRỊ GIA TĂNG', 'margin-top:10pt')
      + P(I('{Ngay_Thang_Nam}'), `${center}; ${ND}`) + P('Số: {So_Chung_Tu} · Căn cứ: {Can_Cu_Xuat_HD}', `${center}; ${ND}; margin-bottom:8pt`)
      + P(`${B('Kính gửi:')} Bộ phận kế toán — đề nghị xuất hóa đơn GTGT cho khách hàng theo nội dung dưới đây.`, s)
      + P(B('THÔNG TIN NGƯỜI MUA HÀNG'), `${ND}; margin-top:8pt`)
      + P('Họ tên người mua hàng: {Nguoi_Mua_Hang}', s) + P(`Tên đơn vị: ${B('{Ten_Don_Vi_Mua}')}`, s) + P(`Mã số thuế: ${B('{MST_Mua}')}`, s)
      + P('Địa chỉ: {Dia_Chi_Mua}', s) + P('Email nhận hóa đơn: {Email_Nhan_HD}', s)
      + P('Hình thức thanh toán: {Hinh_Thuc_TT}', s) + P('Số tài khoản: {STK_Mua}', s) + P('Đồng tiền thanh toán: VND', `${s}; margin-bottom:6pt`)
      + table([36, '*', 52, 62, 66, 84], [
        head(['STT', 'Tên hàng hóa, dịch vụ', 'Đơn vị tính', 'Số lượng', 'Đơn giá', 'Thành tiền']),
        [C('{STT}'), L('{Ten_Hang}'), C('{Don_Vi_Tinh_Thuong}'), R('{So_Luong}'), R('{Don_Gia}'), R('{Thanh_Tien}')],
        sumRow('Cộng tiền hàng:', '{Cong_Tien_Hang}', true),
        [{ h: `Thuế suất GTGT: ${B('{Thue_Suat_GTGT} %')}`, span: 2 }, { h: 'Tiền thuế GTGT:', span: 3, pst: right }, { h: B('{Tien_Thue_GTGT}'), pst: right }],
        sumRow('Tổng tiền thanh toán:', '{Tong_Tien_Thanh_Toan_VAT}', true),
        [{ h: `Số tiền viết bằng chữ: ${B(I('{Tong_Tien_VAT_Bang_Chu}'))}`, span: 6 }],
      ], { size: ND })
      + P(`${B('Ghi chú đơn hàng:')} {Ghi_Chu}`, `${ND}; margin-top:6pt`)
      + P(`${B('Ghi chú:')} {Ghi_Chu_Xuat_HD}`, `${ND}; margin-top:6pt`)
      + sign([{ title: 'NGƯỜI ĐỀ NGHỊ', note: '(Ký, ghi rõ họ tên)' }, { title: 'KẾ TOÁN', note: '(Ký, ghi rõ họ tên)' }], { size: ND, space: 4, mt: 14 })
      + P(I('Phần kế toán ghi sau khi xuất: Hóa đơn số .................... Ký hiệu .................... Ngày ...../...../.........'), `${ND}; margin-top:14pt`);
  },
  phieu_xuat_kho(ds) {
    const cfg = ds?.types?.phieu_xuat_kho || {}; const showPrice = cfg.show_price !== false; const showForm = cfg.show_form !== false;
    const s = `${ND}; margin-top:2pt`;
    const form = String(textOf(ds, 'phieu_xuat_kho', 'form_xuat') || '').split('\n').map((t, i) => P(i ? I(esc(t)) : B(esc(t)), center)).join('');
    const unit = P(B('Đơn vị: {Ten_Phap_Ly}')) + P('Địa chỉ: {Dia_Chi_Don_Vi}');
    const top = showForm ? table(['*', 220], [[{ h: unit }, { h: form }]], { border: false, size: HD }) : P(B('Đơn vị: {Ten_Phap_Ly}'), HD) + P('Địa chỉ: {Dia_Chi_Don_Vi}', HD);
    const headCols = ['STT', 'Tên, nhãn hiệu, quy cách hàng hóa', 'Mã số', 'ĐVT', 'Số lượng', ...(showPrice ? ['Đơn giá', 'Thành tiền'] : [])];
    const widths = showPrice ? [36, '*', 52, 36, 56, 62, 76] : [36, '*', 70, 50, 70];
    return top
      + TTs('PHIẾU XUẤT KHO', 'margin-top:16pt')
      + P(I('{Ngay_Thang_Nam}'), `${center}; ${ND}`) + P('Số: {So_Chung_Tu}', `${center}; ${ND}; margin-bottom:10pt`)
      + P('- Họ và tên người nhận hàng: {Nguoi_Nhan_Hang}', s) + P('- Địa chỉ (bộ phận): {Dia_Chi_Nhan_Hang}', s) + P('- Lý do xuất kho: {Ly_Do_Xuat}', s)
      + P('- Xuất tại kho (ngăn lô): {Noi_Lap}', `${s}; margin-bottom:8pt`)
      + table(widths, [
        head(headCols),
        [C('{STT}'), L(`{Ten_Hang}<br>${I('{Quy_Cach_Ghi_Chu}')}`), C('{Ma_Hang}'), C('{Don_Vi_Tinh}'), R('{So_Luong}'), ...(showPrice ? [R('{Don_Gia}'), R('{Thanh_Tien}')] : [])],
        ['', C(B('Cộng')), '', '', R(B('{Tong_So_Luong}')), ...(showPrice ? ['', R(B('{Tong_Tien_Hang}'))] : [])],
      ], { size: ND })
      + (showPrice ? P('- Tổng số tiền (viết bằng chữ): {Tong_Tien_Hang_Bang_Chu}', `${ND}; margin-top:8pt`) : '')
      + P('- Tổng trọng lượng: {Tong_Trong_Luong}{Ghi_Chu_Trong_Luong}', `${ND}; margin-top:${showPrice ? 3 : 8}pt`)
      + P('- Số chứng từ gốc kèm theo: {Chung_Tu_Kem_Theo}', `${ND}; margin-top:3pt`)
      + P('- Ghi chú: {Ghi_Chu}', `${ND}; margin-top:3pt`)
      + P(I('{Ngay_Thang_Nam}'), `${right}; ${ND}; margin-top:10pt`)
      + sign([{ title: 'NGƯỜI LẬP BIỂU', note: '(Ký, họ tên)' }, { title: 'NGƯỜI NHẬN HÀNG', note: '(Ký, họ tên)' }, { title: 'THỦ KHO', note: '(Ký, họ tên)' },
        { title: '{Chuc_Danh_Dai_Dien_In_Hoa}', note: '(Ký, họ tên, đóng dấu)', name: '{Nguoi_Dai_Dien}' }], { size: ND, space: 4, mt: 6 });
  },
  phieu_thu(ds) {
    const showForm = ds?.types?.phieu_thu?.show_form !== false;
    const s = `${ND}; margin-top:4pt`;
    const unit = P(B('Đơn vị: {Ten_Phap_Ly}')) + P('Địa chỉ: {Dia_Chi_Don_Vi}');
    return (showForm ? table(['*', 220], [[{ h: unit }, { h: P('{Mau_So_Phieu}', center) }]], { border: false, size: HD }) : P(B('Đơn vị: {Ten_Phap_Ly}'), HD) + P('Địa chỉ: {Dia_Chi_Don_Vi}', HD))
      + TTs('{Tieu_De_Phieu}', 'margin-top:16pt')
      + P(I('{Ngay_Thang_Nam}'), `${center}; ${ND}`) + P('Số: {So_Chung_Tu}', `${center}; ${ND}; margin-bottom:12pt`)
      + P('Họ và tên {Nhan_Nguoi_Nop}: {Nguoi_Nop_Tien}', s) + P('Địa chỉ: {Dia_Chi_Nguoi_Nop}', s) + P('{Nhan_Ly_Do}: {Ly_Do}', s)
      + P(`Số tiền: ${B('{So_Tien}')}&nbsp; (Viết bằng chữ): {So_Tien_Bang_Chu}`, s) + P('Kèm theo: {Kem_Theo} chứng từ gốc.', s)
      + P('{Trang_Thai_Phieu}', `${ND}; margin-top:6pt`)
      + P(I('{Ngay_Thang_Nam}'), `${right}; ${ND}; margin-top:10pt`)
      + sign([{ title: '{Chuc_Danh_Dai_Dien_In_Hoa}', note: '(Ký, họ tên, đóng dấu)', name: '{Nguoi_Dai_Dien}' }, { title: 'NGƯỜI LẬP BIỂU', note: '(Ký, họ tên)' },
        { title: '{Nhan_Nguoi_Nop_In_Hoa}', note: '(Ký, họ tên)', name: '{Nguoi_Nop_Tien}' }, { title: 'THỦ QUỸ', note: '(Ký, họ tên)' }], { size: ND, space: 4, mt: 6 })
      + P('Đã nhận đủ số tiền (viết bằng chữ): {So_Tien_Bang_Chu}', `${ND}; margin-top:10pt`);
  },
  // Hợp đồng vận chuyển theo mẫu HĐVC của xưởng: tên đơn vị nhỏ bên trái, quốc hiệu bên phải; ngày canh phải;
  // SĐT ghi cùng dòng bên phải; bảng hàng có dòng tổng hộp / tổng kg và dòng thu cước; thời gian vận chuyển; điều II–IV
  hd_van_chuyen() {
    const s = `${ND}; margin-top:3pt`;
    const two = (left, phone) => table(['*', 170], [[{ h: P(left, s) }, { h: P(`Điện thoại: ${phone}`, s) }]], { border: false });
    // Cột quốc hiệu rộng cố định để không xuống dòng
    return table(['*', 255], [[{ h: P(B('{Ten_Phap_Ly_In_Hoa}'), 'margin-top:3pt') },
      { h: P(B(NATION), center) + P(`<u>${MOTTO}</u>`, `${center}; margin-top:2pt`) }]], { border: false, size: HD })
      + TTs('HỢP ĐỒNG VẬN CHUYỂN', 'margin-top:16pt')
      + P(I('Hà Nội, {Ngay_Thang_Nam_Thuong}'), `${right}; ${ND}; margin-bottom:4pt`)
      + P('Căn cứ chức năng nhiệm vụ, khả năng hàng hóa và vận chuyển của hai bên', s)
      + P(B('BÊN A: {Ten_Viet_Tat}'), `${s}; margin-top:6pt`)
      + two('Đại diện bên giao: {Dai_Dien_Ben_Giao}', '{SDT_Dai_Dien_Ben_Giao}') + P('Địa chỉ: {Dia_Chi_Don_Vi}', s)
      + P(B('BÊN B: {Ben_B_Van_Chuyen}'), `${s}; margin-top:6pt`) + two('Địa chỉ: {Dia_Chi_Ben_B}', '{SDT_Ben_B}')
      + P(B('LÁI XE: {Lai_Xe_In_Hoa}'), `${s}; margin-top:6pt`)
      + table(['*', 150, 170], [[{ h: P('CMT số: {CCCD_Lai_Xe}', s) }, { h: P('Xe BKS: {Bien_So_Xe}', s) }, { h: P('Điện thoại: {SDT_Lai_Xe}', s) }]], { border: false })
      + P(`${B('<u>Điều I</u>')}: Nhận vận chuyển số lượng hàng sau đây:`, `${s}; margin-bottom:3pt`)
      + table([30, '*', 120, 56, 44, 50], [
        head(['STT', 'Tên hàng', 'Số hộp', 'Tổng viên', 'kg/hộp', 'Tổng kg']),
        [C('{STT}'), L('{Ten_Hang}'), C('{Quy_Cach}'), C('{So_Luong}'), C('{Kg_Moi_Hop}'), C('{Trong_Luong}')],
        ['', '', C(B('{Tong_So_Hop} {Don_Vi_Dong_Goi}')), { h: B('Tổng kg'), span: 2, pst: center }, C(B('{Tong_Trong_Luong_So}'))],
        [{ h: B('{Thu_Van_Chuyen}'), span: 6, pst: center }],
      ], { size: ND })
      + P(B('{Thoi_Gian_Van_Chuyen}'), `${ND}; margin-top:6pt`)
      + P('{Dieu_Khoan_Van_Chuyen}')
      + P('Cân nặng và giá cước: {Can_Nang_Gia_Cuoc}', `${ND}; margin-top:3pt; line-height:1.35`)
      + P('Thanh toán cước phí tại: {Thanh_Toan_Cuoc_Tai}', `${ND}; margin-top:3pt; line-height:1.35`)
      + P(`${B('Ghi chú:')} {Ghi_Chu}`, `${ND}; margin-top:3pt; line-height:1.35`)
      + P('{Dieu_Khoan_Cuoi_Van_Chuyen}')
      + sign([{ title: 'ĐẠI DIỆN BÊN A', name: '{Dai_Dien_Ben_Giao}' }, { title: 'LÁI XE', name: '{Lai_Xe}' }, { title: 'ĐẠI DIỆN BÊN B' }], { size: ND, space: 4, mt: 6 });
  },
  de_nghi_tam_ung() { return requestTpl(true); },
  de_nghi_tt() { return requestTpl(false); },
  doi_chieu_sl() { return reconcileTpl('BẢNG ĐỐI CHIẾU SỐ LƯỢNG GIAO HÀNG', '{Bang_Doi_Chieu_So_Luong}', '', { underline: true }); },
  doi_chieu_tt() { return reconcileTpl('BẢNG ĐỐI CHIẾU CÔNG NỢ', '{Bang_Doi_Chieu_Cong_No}', P(B(I('Tôi xin chân thành cảm ơn!')), `${center}; ${ND}; margin-top:8pt`), { basis: false }); },
  bao_gia() {
    const s = ND;
    return letterhead({ bank: false, gap: 2 }).replace(P('Website: {Website_Don_Vi}', 'margin-bottom:2pt'), '')
      + TTs('BÁO GIÁ', 'margin-top:8pt; margin-bottom:6pt')
      + P(B('Kính gửi: {Kinh_Gui}'), s) + P('Địa chỉ: {Dia_Chi_Bao_Gia}', s) + P('Địa điểm công trình: {Dia_Diem_Cong_Trinh}', `${s}; margin-bottom:4pt`)
      + P('Trước tiên, công ty gửi lời cảm ơn đến Quý khách hàng đã quan tâm đến sản phẩm của công ty chúng tôi.', ND)
      + P('Chúng tôi xin gửi Quý khách hàng báo giá dưới đây:', `${ND}; margin-bottom:5pt`)
      + P('{Bang_Bao_Gia}') + P('{Luu_Y_Bao_Gia}')
      + P(I('Hà Nội, {Ngay_Thang_Nam_Thuong}'), `${right}; ${s}; margin-top:8pt`);
  },
};
// Giấy đề nghị tạm ứng / thanh toán theo mẫu giấy đề nghị của công ty (Word): chữ 12 (quốc hiệu đầu trang 10, tiêu đề 15), giãn dòng như Word 1,5 dòng, thụt đầu dòng 2 chữ;
// các khoản tiền thụt vào cùng đầu dòng, số tiền canh phải kèm chữ "đồng"; ngày và người đề nghị canh giữa ở nửa phải trang.
// Khoảng cách tính theo cỡ chữ (em) để in "chữ 80%" vẫn đúng tỷ lệ của mẫu.
function requestTpl(isAdv) {
  const LH = 'line-height:1.85'; const s = `${ND}; ${LH}`;
  const para = (h, st = '') => P(h, `${s}${st ? '; ' + st : ''}`);
  const ind = (h, st = '') => para(h, `text-indent:2em${st ? '; ' + st : ''}`);
  const rows = isAdv ? [['{Nhan_Gia_Tri_De_Nghi}', '{Tong_Gia_Tri_Hop_Dong}'], ['{Nhan_Tam_Ung}', '{So_Tien_Tam_Ung}']]
    : [['{Nhan_Gia_Tri_De_Nghi}', '{Gia_Tri_Da_Giao}'], ['Số tiền đã tạm ứng / thanh toán', '{Da_Tam_Ung}'], ['Số tiền còn lại cần thanh toán', '{Con_Lai_Can_TT}']];
  const cell = (h, st = '') => ({ h: P(h, `${ND}; line-height:1.7${st ? '; ' + st : ''}`) });
  const bank = `${ND}; line-height:2.05`;
  return P(B(NATION), `${center}; ${HD}; line-height:1.65`) + P(B(MOTTO), `${center}; ${HD}; line-height:1.65`) + P('-----------', `${center}; ${HD}; line-height:1.65`)
    + P(`<span style="font-size:${FIX_SIZES.title}pt">${B(isAdv ? 'GIẤY ĐỀ NGHỊ TẠM ỨNG' : 'GIẤY ĐỀ NGHỊ THANH TOÁN')}</span>`, `${center}; font-size:${FIX_SIZES.title}pt; line-height:1.2; margin-top:0.55em; margin-bottom:1em`)
    + para(`<u>${B('Kính gửi:')}</u> ${B('{Khach_Hang_In_Hoa}')}`, center) + para('Địa chỉ: {Dia_Chi_Khach_Hang}', `${center}; margin-bottom:1.35em`)
    + ind('Lời đầu tiên, {Ten_Phap_Ly} xin trân trọng cảm ơn sự hợp tác và tin cậy của Quý khách hàng trong thời gian vừa qua.')
    // Căn cứ: tạm ứng theo hợp đồng hoặc đơn đặt hàng; thanh toán theo hợp đồng (nếu có) và bảng đối chiếu công nợ (số tiền lấy đúng theo bảng đối chiếu)
    + ind('{Can_Cu_De_Nghi}')
    + ind(`Chúng tôi kính đề nghị Quý khách hàng ${isAdv ? 'tạm ứng' : 'thanh toán'} số tiền theo {Theo_De_Nghi} là:`)
    + table([24, '*', 122, 140], rows.map(([l, tk]) => [cell(''), cell(`- ${l}:`), cell(`${tk}&nbsp;đồng`, right), cell('')]), { border: false, size: ND })
    + ind(I('(Bằng chữ: {So_Tien_De_Nghi_Bang_Chu})'))
    + para('Quý khách hàng thanh toán cho chúng tôi bằng chuyển khoản theo thông tin sau:')
    + P(B('Thông tin chuyển khoản:'), bank) + P('Chủ tài khoản: {Ten_Phap_Ly}', bank) + P('Số tài khoản: {So_TK_Don_Vi}', bank) + P('{Ngan_Hang_Don_Vi}', bank)
    + P(I('Rất mong sự hợp tác của Quý khách hàng!'), `${center}; ${s}`)
    + table(['*', 292], [[cell(''), { h: P(B(I('Hà Nội, {Ngay_Thang_Nam_Thuong}')), `${center}; ${s}`) + P(B(isAdv ? 'Người đề nghị tạm ứng' : 'Người đề nghị thanh toán'), `${center}; ${s}`) }]], { border: false, size: ND });
}
// Bảng đối chiếu: tên viết tắt + số bên trái, quốc hiệu bên phải; khách hàng canh trái; ngày và chữ ký canh giữa
function reconcileTpl(title, tableTok, after, { underline = false, basis = true } = {}) {
  const motto = underline ? `<u>${MOTTO}</u>` : MOTTO;
  const s = `${ND}; margin-top:5pt`;
  return table(['*', '*'], [[{ h: P('{Ten_Viet_Tat}', 'margin-top:3pt') + P('Số:......./ĐCCN/{Ma_Don_Vi_Ngan}', 'margin-top:6pt') },
    { h: P(B(NATION), center) + P(motto, `${center}; margin-top:4pt`) }]], { border: false, size: HD })
    + TTs(title, 'margin-top:16pt')
    + (basis ? P(B('{Can_Cu_Doi_Chieu}'), `${center}; ${ND}; margin-top:2pt; margin-bottom:10pt`) : '')
    + P(B('KHÁCH HÀNG: {Khach_Hang_In_Hoa}'), s) + P('Địa chỉ: {Dia_Chi_Khach_Hang}', s) + P('Số điện thoại: {So_Dien_Thoai}', `${s}; margin-bottom:10pt`)
    + P(tableTok) + P(`${B('Ghi chú:')} {Ghi_Chu}`, `${ND}; margin-top:6pt`) + after
    + P(B('Hà Nội, {Ngay_Thang_Nam_Thuong}'), `${center}; ${ND}; margin-top:8pt`)
    + sign([{ title: 'Đại diện bên mua' }, { title: 'Đại diện bên bán' }], { size: ND, space: 5, mt: 4 });
}

// Mẫu gợi ý thêm (chọn ở "Chọn mẫu gợi ý" trong trình sửa): hóa đơn / phiếu thu khổ giấy cuộn K80
const ROLL = { top: 3, right: 3, bottom: 3, left: 3 };
export const SUGGESTED = {
  hoa_don: [{ id: 'k80', name: 'Hóa đơn giấy cuộn K80', paper: 'K80', orient: 'portrait', margin: ROLL, html: () => {
    const s = 'font-size:8.5pt';
    const sum = (l, t, b) => [{ h: b ? B(l) : l }, { h: b ? B(t) : t, pst: right }];
    return P(B('{Ten_Don_Vi}'), `${center}; font-size:10pt`) + P('{Dia_Chi_Don_Vi}', `${center}; ${s}`) + P('ĐT: {Dien_Thoai_Don_Vi}', `${center}; ${s}`)
      + P(`<span style="font-size:13pt">${B('HÓA ĐƠN BÁN HÀNG')}</span>`, `${center}; margin-top:6pt`) + P('Số: {So_Chung_Tu} · {Ngay_Chung_Tu}', `${center}; ${s}; margin-bottom:4pt`)
      + P('KH: {Khach_Hang_Kem_SDT}', s) + P('Đ/c: {Dia_Chi_Nhan_Hang}', `${s}; margin-bottom:4pt`)
      + '<hr>'
      + table(['*', 60], [[{ h: B('Mặt hàng') }, { h: B('T.Tiền'), pst: right }], [{ h: `{Ten_Hang}<br>{So_Luong} {Don_Vi_Tinh} x {Don_Gia}` }, { h: '{Thanh_Tien}', pst: right }]], { border: false, size: 8.5 })
      + '<hr>'
      + table(['*', 70], [sum('Tổng tiền hàng', '{Tong_Tien_Hang}', true), sum('Chiết khấu', '{Chiet_Khau}'), sum('{Ten_VAT}', '{Tien_VAT}'), sum('Phí vận chuyển', '{Phi_Van_Chuyen}'),
        sum('Hàng trả lại', '{Hang_Tra_Lai}'), sum('Nợ cũ', '{No_Cu}'), sum('Tổng giá trị hóa đơn', '{Tong_Thanh_Toan}', true), sum('Tiền cọc đã nhận', '{Tien_Coc_Da_Nhan}'), sum('{Nhan_Dot_Thanh_Toan}', '{Tien_Dot_Thanh_Toan}'), sum('Còn phải thanh toán', '{Con_Thanh_Toan}', true)], { border: false, size: 8.5 })
      + P(I('({Con_Thanh_Toan_Bang_Chu})'), `${s}; margin-top:2pt`) + P('Ghi chú: {Ghi_Chu}', `${s}; margin-top:2pt`) + P('STK: {So_Tai_Khoan_Don_Vi}', `${s}; margin-top:4pt`) + P(I('Cảm ơn quý khách!'), `${center}; ${s}; margin-top:6pt`);
  } }],
  phieu_thu: [{ id: 'k80', name: 'Phiếu thu giấy cuộn K80', paper: 'K80', orient: 'portrait', margin: ROLL, html: () => {
    const s = 'font-size:8.5pt';
    return P(B('{Ten_Don_Vi}'), `${center}; font-size:10pt`) + P('{Dia_Chi_Don_Vi}', `${center}; ${s}`)
      + P(`<span style="font-size:13pt">${B('{Tieu_De_Phieu}')}</span>`, `${center}; margin-top:6pt`) + P('Số: {So_Chung_Tu} · {Ngay_Chung_Tu}', `${center}; ${s}; margin-bottom:6pt`)
      + P('Họ tên: {Nguoi_Nop_Tien}', s) + P('Địa chỉ: {Dia_Chi_Nguoi_Nop}', s) + P('{Nhan_Ly_Do}: {Ly_Do}', s)
      + P(B('Số tiền: {So_Tien}'), `${s}; margin-top:4pt`) + P(I('({So_Tien_Bang_Chu})'), s) + P('{Trang_Thai_Phieu}', s)
      + sign([{ title: 'Người nộp tiền', name: '{Nguoi_Nop_Tien}' }, { title: 'Người lập phiếu' }], { size: 8.5, space: 3, mt: 8 });
  } }],
};
export function suggestedTemplates(type) { return (SUGGESTED[type] || []).map((t) => ({ ...t, html: t.html(), sep: DOC_TYPES[type].sep })); }

// Mẫu mặc định (id 'default') của một loại chứng từ
// Biên bản, hợp đồng, giấy chứng nhận, đối chiếu số lượng: lề văn bản hành chính (Nghị định 30/2020: trái 30–35, phải 15–20, trên / dưới 20–25 mm)
// Đối chiếu công nợ: bảng 8 cột nên dùng lề chung 14 mm hai bên (DEFAULT_MARGIN), tên sản phẩm nằm gọn một dòng
// Giấy đề nghị: lề như mẫu Word của công ty (khoảng 2 cm)
const OFFICIAL_MARGIN = { top: 20, right: 20, bottom: 20, left: 30 };
// Bảng nhiều cột: lề phải 15 để hợp đồng 6 mặt hàng vẫn gọn một trang
const OFFICIAL_WIDE = { ...OFFICIAL_MARGIN, right: 15 };
const TYPE_MARGIN = { bien_ban: OFFICIAL_MARGIN, phieu_xuat_kho: OFFICIAL_WIDE, hd_van_chuyen: OFFICIAL_WIDE, cn_xuat_xuong: OFFICIAL_MARGIN, doi_chieu_sl: OFFICIAL_MARGIN,
  // Đơn đặt hàng (công ty, cá nhân): lề trên rộng 25 mm ở mọi trang, bằng chân trang của chứng từ nhiều trang
  don_dat_hang: { top: 25, right: 18, bottom: 15, left: 20 }, don_dat_hang_cn: { ...DEFAULT_MARGIN, top: 25 }, de_nghi_tam_ung: { top: 20, right: 20, bottom: 15, left: 19 }, de_nghi_tt: { top: 20, right: 20, bottom: 15, left: 19 } };
export const defaultMargin = (type) => ({ ...(TYPE_MARGIN[type] || DEFAULT_MARGIN) });
export function defaultTemplate(type, ds) {
  const cfg = ds?.types?.[type] || {};
  return { id: 'default', name: `Mẫu ${DOC_TYPES[type].label.toLowerCase()}`, html: withBaseSize(BUILDERS[type](ds), FIX_SIZES.body), paper: 'A4', orient: 'portrait', margin: defaultMargin(type), sep: cfg.sep || DOC_TYPES[type].sep, builtin: true };
}
// Danh sách mẫu của một loại: mẫu riêng đã lưu, chưa có thì mẫu mặc định
export function templatesFor(ds, type) {
  const list = (ds?.templates?.[type] || []).filter((t) => t && typeof t.html === 'string');
  return list.length ? list : [defaultTemplate(type, ds)];
}
export function pickTemplate(ds, type, id) {
  const list = templatesFor(ds, type);
  return list.find((t) => t.id === id) || list.find((t) => t.is_default) || list[0];
}

// ---------- Co bảng theo khổ giấy ----------
// Độ rộng nội dung trang (px, 96 dpi)
export function contentWidthPx(tpl) { const m = marginOf(tpl); return (pageSize(tpl).w - m.left - m.right) * 96 / 25.4; }
// Bảng có tổng độ rộng cột cố định lớn hơn chỗ trống (mẫu A4 in trên giấy K80…): thu nhỏ các cột theo tỷ lệ
// grow: nhân độ rộng cột cố định trước khi co (tùy chọn xuất: khổ ngang / chữ to)
export function fitTables(html, widthPx, grow = 1) {
  const d = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  let changed = false;
  const setW = (c, w) => c.setAttribute('style', String(c.getAttribute('style') || '').replace(/width:\s*[\d.]+px/, `width: ${w}px`));
  for (const tbl of d.body.querySelectorAll('table')) {
    const cols = [...tbl.querySelectorAll(':scope > colgroup > col')];
    const ws = cols.map((c) => { const m = String(c.getAttribute('style') || '').match(/(?:^|;)\s*width:\s*([\d.]+)px/); return m ? Number(m[1]) * grow : 0; });
    if (grow !== 1 && ws.some(Boolean)) { cols.forEach((c, i) => { if (ws[i]) setW(c, Math.floor(ws[i])); }); changed = true; }
    const flex = ws.filter((w) => !w).length; const fixed = ws.reduce((a, b) => a + b, 0);
    // Bảng lồng trong ô: chỗ trống là ô chứa nó, ước lượng theo bảng ngoài đã co
    const room = tbl.parentElement?.closest('td,th') ? widthPx / 2 : widthPx;
    // Khi giãn cột: cột co giãn (tên hàng…) giữ ít nhất 70% chỗ nó có trước khi giãn
    const reserve = Math.max(flex * 24, flex && grow !== 1 ? 0.7 * (room - fixed / grow) : 0);
    if (!fixed || fixed + reserve <= room) continue;
    const k = (room - reserve) / fixed;
    cols.forEach((c, i) => { if (ws[i]) setW(c, Math.max(14, Math.floor(ws[i] * k))); });
    changed = true;
  }
  return changed ? d.body.innerHTML : html;
}

// ---------- Dựng mẫu thành HTML in ----------
const TOKEN_RE = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;
const BLOCKS = 'p,h1,h2,h3,h4,li';
const isEmptyVal = (x) => x === undefined || x === null || x === '' || (typeof x === 'object' && !x.h);
function tokensIn(el) { return [...String(el.textContent || '').matchAll(TOKEN_RE)].map((m) => m[1]).filter((k) => ALL_TOKENS[k]); }
// Ẩn phần tử có chứa biến mà mọi biến đều trống (dòng chiết khấu = 0, email trống…)
function hideEmpty(root, get) {
  for (const el of [...root.querySelectorAll('tr'), ...root.querySelectorAll(BLOCKS)]) {
    if (!el.isConnected) continue;
    const ks = tokensIn(el);
    if (ks.length && ks.every((k) => isEmptyVal(get(k)))) {
      // Ô chứa logo trống trong bảng không viền một dòng: bỏ cả cột để chữ không bị đẩy sang phải
      const td = el.tagName !== 'TR' && el.closest('td,th'); const tbl = td && td.closest('table');
      if (td && tbl && tbl.getAttribute('data-border') !== '1' && tbl.rows.length === 1 && !String(td.textContent).replace(TOKEN_RE, '').trim()) {
        const idx = [...td.parentNode.children].indexOf(td); tbl.querySelectorAll('col')[idx]?.remove(); td.remove();
      } else el.remove();
    }
  }
}
// Thay biến trong các nút chữ
function fill(root, get, doc) {
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const texts = []; while (walker.nextNode()) texts.push(walker.currentNode);
  for (const t of texts) {
    const s = t.nodeValue; if (!s.includes('{')) continue;
    TOKEN_RE.lastIndex = 0; if (!TOKEN_RE.test(s)) continue;
    const frag = doc.createDocumentFragment(); let i = 0; TOKEN_RE.lastIndex = 0; let m;
    while ((m = TOKEN_RE.exec(s))) {
      if (!ALL_TOKENS[m[1]]) continue;
      if (m.index > i) frag.appendChild(doc.createTextNode(s.slice(i, m.index)));
      const val = get(m[1]);
      if (val && typeof val === 'object' && val.h) {
        const box = doc.createElement('template'); box.innerHTML = val.h;
        // Khối lớn (bảng) đứng một mình trong đoạn: thay luôn đoạn đó
        const block = t.parentNode.closest?.(BLOCKS);
        if (val.block && block && block.textContent.trim() === m[0]) { block.replaceWith(box.content); frag.textContent = ''; i = s.length; break; }
        frag.appendChild(box.content);
      } else if (!isEmptyVal(val)) {
        String(val).split('\n').forEach((part, j) => { if (j) frag.appendChild(doc.createElement('br')); frag.appendChild(doc.createTextNode(part)); });
      }
      i = m.index + m[0].length;
    }
    if (i < s.length) frag.appendChild(doc.createTextNode(s.slice(i)));
    if (t.isConnected) t.replaceWith(frag);
  }
}
// Dọn: thẻ định dạng rỗng và <br> thừa ở cuối đoạn (do biến trống để lại)
function tidy(root) {
  for (const el of [...root.querySelectorAll('strong,em,u,s,span,sub,sup,mark')].reverse()) if (!el.textContent && !el.querySelector('img,br')) el.remove();
  for (const el of root.querySelectorAll(BLOCKS)) {
    let last = el.lastChild;
    while (last && ((last.nodeType === 3 && !last.nodeValue.trim()) || last.nodeName === 'BR') && el.childNodes.length > 1) { const prev = last.previousSibling; last.remove(); last = prev; }
  }
}

// Lọc HTML của mẫu: chỉ giữ thẻ trình bày, bỏ script, sự kiện on…, đường dẫn javascript: (mẫu do chủ sổ soạn nhưng nhân viên cũng mở)
const ALLOWED = new Set('P,BR,STRONG,B,EM,I,U,S,STRIKE,SUB,SUP,SPAN,MARK,A,TABLE,COLGROUP,COL,TBODY,THEAD,TFOOT,TR,TD,TH,IMG,HR,UL,OL,LI,H1,H2,H3,H4,DIV,FONT,BLOCKQUOTE'.split(','));
export function sanitizeInto(root) {
  for (const el of [...root.querySelectorAll('*')]) {
    if (!el.isConnected) continue;
    if (!ALLOWED.has(el.tagName)) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META|TEMPLATE|NOSCRIPT|SVG|MATH|FORM|INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) el.remove(); else el.replaceWith(...el.childNodes); continue; }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase(); const v = String(a.value || '').trim();
      if (n.startsWith('on') || n === 'srcset' || n === 'formaction') el.removeAttribute(a.name);
      else if ((n === 'src' || n === 'href') && !(n === 'src' ? /^(data:image\/(png|jpe?g|gif|webp);|https?:)/i : /^(https?:|mailto:|tel:|#)/i).test(v)) el.removeAttribute(a.name);
      else if (n === 'style' && /expression\(|url\(\s*['"]?\s*javascript:/i.test(v)) el.removeAttribute(a.name);
    }
  }
  return root;
}
export function sanitizeHtml(html) {
  const d = new DOMParser().parseFromString(`<body>${String(html || '')}</body>`, 'text/html');
  return sanitizeInto(d.body).innerHTML;
}

// html: mẫu; vals: { v, items } từ tokenValues(). Dựng trong tài liệu tách rời (DOMParser) nên không chạy mã nào trong mẫu.
export function renderTemplate(html, vals) {
  const doc = new DOMParser().parseFromString(`<body>${String(html || '')}</body>`, 'text/html');
  const box = sanitizeInto(doc.body);
  const docGet = (k) => vals.v[k];
  // Dòng bảng chứa biến hàng hóa: nhân bản theo từng mặt hàng
  for (const tr of [...box.querySelectorAll('tr')]) {
    const ks = tokensIn(tr);
    if (!ks.some((k) => ITEM_TOKENS.has(k))) continue;
    for (const it of vals.items) {
      const row = tr.cloneNode(true); tr.parentNode.insertBefore(row, tr);
      const get = (k) => (ITEM_TOKENS.has(k) ? it[k] : vals.v[k]);
      hideEmptyIn(row, get); fill(row, get, doc);
    }
    tr.remove();
  }
  // Dòng bảng chứa biến đợt thanh toán: nhân bản theo từng đợt (không có đợt nào thì bỏ dòng)
  for (const tr of [...box.querySelectorAll('tr')]) {
    if (!tokensIn(tr).some((k) => PAY_TOKENS.has(k))) continue;
    for (const it of vals.pays || []) {
      const row = tr.cloneNode(true); tr.parentNode.insertBefore(row, tr);
      const get = (k) => (PAY_TOKENS.has(k) ? it[k] : vals.v[k]);
      hideEmptyIn(row, get); fill(row, get, doc);
    }
    tr.remove();
  }
  // Biến hàng hóa đặt ngoài bảng: lấy dòng đầu tiên
  const get = (k) => (ITEM_TOKENS.has(k) ? vals.items[0]?.[k] ?? '' : PAY_TOKENS.has(k) ? vals.pays?.[0]?.[k] ?? '' : docGet(k));
  hideEmpty(box, get); fill(box, get, doc); tidy(box); sanitizeInto(box);
  return box.innerHTML;
}
// Trong một dòng hàng: chỉ ẩn các đoạn (ghi chú dòng trống), không ẩn cả dòng
function hideEmptyIn(row, get) {
  for (const el of row.querySelectorAll(BLOCKS)) { const ks = tokensIn(el); if (ks.length && ks.every((k) => isEmptyVal(get(k)))) el.innerHTML = ''; }
}

// Kiểm tra tên biến lạ trong mẫu (gõ sai tên) — trả về danh sách tên không có trong danh mục
export function unknownTokens(html) {
  const txt = String(html || '').replace(/<[^>]+>/g, ' ');
  return [...new Set([...txt.matchAll(TOKEN_RE)].map((m) => m[1]).filter((k) => !ALL_TOKENS[k]))];
}

// ---------- Chứng từ in hoàn chỉnh ----------
const FILE_PREFIX = { hoa_don: 'hoa-don', don_dat_hang: 'don-dat-hang', don_dat_hang_cn: 'don-dat-hang', bien_ban: 'bien-ban-ban-giao', phieu_xuat_kho: 'phieu-xuat-kho', hd_van_chuyen: 'hop-dong-van-chuyen',
  de_nghi_tam_ung: 'de-nghi-tam-ung', de_nghi_tt: 'de-nghi-thanh-toan', doi_chieu_sl: 'doi-chieu-so-luong', doi_chieu_tt: 'doi-chieu-cong-no', bao_gia: 'bao-gia',
  yeu_cau_vat: 'yeu-cau-xuat-hoa-don', cn_xuat_xuong: 'chung-nhan-xuat-xuong', phieu_dong_hang: 'phieu-dong-hang' };
// Dựng chứng từ theo mẫu: { html, font, paper, orient, margin, filename, title, code, tplId }
// Mẫu có in số tài khoản / chủ tài khoản của đơn vị hay không (để hiện ô sửa ở hộp in)
export function bankInTemplate(ds, type, tplId) {
  const html = pickTemplate(ds, type, tplId).html;
  return { bank: type === 'don_dat_hang_cn' || /\{(So_TK|So_Tai_Khoan|Ngan_Hang)_Don_Vi\}/.test(html), owner: OWNER_RE.test(html) };
}
// Mẫu ghi "Chủ tài khoản: {Ten_Phap_Ly}": chứng từ sửa riêng chủ tài khoản thì chỉ thay ở dòng này, không đổi tên đơn vị ở chỗ khác
const OWNER_RE = /(Chủ tài khoản:(?:\s|&nbsp;|<[^>]*>)*)\{Ten_Phap_Ly(?:_In_Hoa)?\}/;
export function buildPrintDoc(type, data, ds, info, tplId) {
  data = quoteForPrint(data, info);
  const tpl = pickTemplate(ds, type, tplId);
  const sep = tpl.sep === '.' || tpl.sep === ',' ? tpl.sep : (ds.types[type]?.sep || DOC_TYPES[type].sep);
  const vals = tokenValues(type, data, ds, info, sep);
  const code = String(vals.v.So_Chung_Tu || '');
  const thu = data.kind === 'payment' && data.p.direction !== 'chi';
  const title = type === 'phieu_thu' ? (thu ? 'Phiếu thu' : 'Phiếu chi') : DOC_TYPES[type].label;
  const prefix = type === 'phieu_thu' ? (thu ? 'phieu-thu' : 'phieu-chi') : FILE_PREFIX[type];
  return { html: fitTables(renderTemplate(vals.v.Chu_Tai_Khoan === vals.v.Ten_Phap_Ly ? tpl.html : tpl.html.replace(OWNER_RE, '$1{Chu_Tai_Khoan}'), vals), contentWidthPx(tpl)), font: ds.font || 'Tinos', base: baseFor(ds, tpl), paper: tpl.paper || 'A4', orient: tpl.orient || 'portrait', margin: marginOf(tpl),
    filename: `${prefix}_${code.replace(/[\/:*?"<>|]+/g, '-')}.pdf`, title, code, tplId: tpl.id, type, due: vals.due };
}
