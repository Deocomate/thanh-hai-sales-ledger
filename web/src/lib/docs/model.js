import { buildExtraDoc } from './contract-docs.js';
import { invoiceMoney, progressStatement } from '../pay-term.js';
import { specText, qty as fq } from '../format.js';

// Chứng từ xuất cho khách: hóa đơn bán hàng, đơn đặt hàng, biên bản bàn giao, phiếu xuất kho, phiếu thu/chi.
// Mỗi chứng từ được dựng thành một danh sách "khối" (blocks) trung gian; cùng một danh sách đó
// được vẽ ra bản xem trước HTML (DocPreview) và tệp PDF (pdf.js), nên hai bản luôn khớp nhau.

export const DOC_TYPES = {
  hoa_don: { label: 'Hóa đơn bán hàng', from: ['order'], font: 'Arimo', sep: ',' },
  // Đơn đặt hàng công ty: theo mẫu Word của công ty (bên A / bên B, điều khoản). Đơn đặt hàng cá nhân: mẫu gọn như trước
  don_dat_hang: { label: 'Đơn đặt hàng công ty', from: ['order'], font: 'Tinos', sep: '.' },
  don_dat_hang_cn: { label: 'Đơn đặt hàng cá nhân', from: ['order'], font: 'Arimo', sep: ',' },
  bien_ban: { label: 'Biên bản bàn giao', from: ['order', 'delivery'], font: 'Tinos', sep: '.' },
  phieu_xuat_kho: { label: 'Phiếu xuất kho', from: ['order', 'delivery'], font: 'Tinos', sep: '.' },
  phieu_thu: { label: 'Phiếu thu / chi', from: ['payment'], font: 'Tinos', sep: '.' },
  hd_van_chuyen: { label: 'Hợp đồng vận chuyển', from: ['order', 'delivery'], font: 'Tinos', sep: '.' },
  de_nghi_tam_ung: { label: 'Đề nghị tạm ứng', from: ['contract', 'order'], font: 'Tinos', sep: '.' },
  doi_chieu_sl: { label: 'Đối chiếu số lượng', from: ['contract', 'order'], font: 'Tinos', sep: '.' },
  doi_chieu_tt: { label: 'Đối chiếu công nợ', from: ['contract', 'order'], font: 'Tinos', sep: '.' },
  de_nghi_tt: { label: 'Đề nghị thanh toán', from: ['contract', 'order'], font: 'Tinos', sep: '.' },
  bao_gia: { label: 'Báo giá', from: ['quote'], font: 'Arimo', sep: '.' },
  yeu_cau_vat: { label: 'Yêu cầu xuất hóa đơn VAT', from: ['order', 'delivery'], font: 'Tinos', sep: '.' },
  cn_xuat_xuong: { label: 'Giấy chứng nhận xuất xưởng', from: ['order', 'delivery'], font: 'Tinos', sep: '.' },
  phieu_dong_hang: { label: 'Phiếu đóng hàng', from: ['order', 'delivery'], font: 'Tinos', sep: '.' },
};

export const DEFAULT_TEXTS = {
  quote_ngoi: `- Giá bán đã bao gồm VAT, chi phí vận chuyển và bốc xếp hàng lên xe tại kho bên bán; chưa bao gồm chi phí bốc dỡ hàng tại địa điểm nhận của bên mua.\n- Đặc tính sản phẩm thủ công: Do được tạo hình và nung thủ công ở nhiệt độ cao, sản phẩm có thể có các đặc điểm sau:\n    + Kích thước chênh lệch khoảng 5–10%.\n    + Màu sắc khác nhau giữa các viên và các lô nung; có độ cong vênh nhất định do quá trình nung ở nhiệt độ trên 1.300°C.\n    + Bề mặt có thể xuất hiện các chấm hoặc lỗ nhỏ.\n- Định mức lợp: Định mức nêu trên áp dụng cho mái bê tông. Với các kết cấu mái khác, lượng ngói thực tế cần được xác định theo đặc điểm và điều kiện thi công cụ thể của từng công trình.\n- Thời gian sản xuất: _____ kể từ ngày bên bán nhận được tiền đặt cọc.\n- Điều khoản thanh toán:\n    + Bên mua đặt cọc 30% tổng giá trị đơn hàng ngay sau khi ký hợp đồng.\n    + Thanh toán toàn bộ số tiền còn lại ngay sau khi bên mua nhận đủ hàng tại công trình.\n- Hiệu lực giá: Giá áp dụng tại thời điểm báo giá và có thể thay đổi theo biến động giá nhiên liệu. Quý khách vui lòng xác nhận lại giá trước khi đặt hàng. Mọi điều chỉnh sẽ được thông báo và thống nhất trước khi xác nhận đơn hàng.\n- Điều chỉnh đơn hàng: Khi có thay đổi về sản phẩm hoặc khối lượng đặt hàng, hai bên sẽ xác nhận lại giá và tiến độ thực hiện.`,
  quote_mosaic: `- Giá đã bao gồm VAT, vận chuyển và lắp đặt tại địa chỉ công trình ghi trong báo giá.\n- Phí lắp đặt áp dụng cho bề mặt phẳng, liền mạch, không gấp khúc; điểm cao nhất không quá 2 m so với mặt sàn/đất tại vị trí thi công. Nếu cao hơn, khách hàng bố trí giàn giáo và phương tiện phụ trợ an toàn. Chi phí phát sinh, nếu có, phải được hai bên thống nhất trước khi thực hiện.\n- Khách hàng bàn giao bề mặt đã trát xi măng phẳng, chắc chắn, đủ khô và xử lý chống thấm. Giá không bao gồm xử lý mặt bằng, chống thấm; Công ty không chịu trách nhiệm về hư hỏng do nền hoặc chống thấm công trình.\n- Kích thước ghi trong báo giá là kích thước tạm tính và có thể được điều chỉnh theo kết quả đo đạc thực tế tại công trình.\n- Thời gian sản xuất: 35-40 ngày kể từ khi nhận đủ 50% thanh toán đợt 1 và chốt mẫu, kích thước, số lượng. Lịch lắp đặt được thống nhất riêng.\n- Thanh toán: 50% khi ký hợp đồng; 50% còn lại ngay sau khi giao đủ hàng tại công trình.\n- Hiệu lực giá: Giá áp dụng tại thời điểm báo giá và có thể thay đổi theo biến động giá nhiên liệu. Quý khách vui lòng xác nhận lại giá trước khi đặt hàng. Mọi điều chỉnh sẽ được thông báo và thống nhất trước khi xác nhận đơn hàng.\n- Điều chỉnh đơn hàng: Khi có thay đổi về sản phẩm hoặc khối lượng đặt hàng, hai bên sẽ xác nhận lại giá và tiến độ thực hiện.`,
  // Điều khoản hợp đồng vận chuyển (theo mẫu HĐVC của xưởng); {days}: số ngày vận chuyển tối đa
  transport_terms: `**Điều II:** Nhận hàng phải cân đo, đong đếm. Quá trình vận chuyển hư hỏng, mất mát, thiếu hụt phải đền bù theo giá bán tại cửa hàng. Nếu hàng dễ vỡ phải kiểm tra ngay khi giao hàng và có biên bản của hai bên để xử lý kịp thời. Nếu hàng có giá trị cao chủ hàng phải thông báo cho lái xe biết để tính cước phí và bảo quản hàng an toàn. Nếu không thông báo giá trị lô hàng, chủ xe không chịu trách nhiệm và chỉ đền bù theo giá bình thường.\nThời gian giao hàng không quá {days} ngày, nếu chậm lái xe bị phạt tùy theo giá trị lô hàng.\n**Điều III:** Hình thức thanh toán:`,
  transport_closing: `**Điều IV:** Hai bên thực hiện đúng những cam kết trên. Bên nào làm sai sẽ chịu trách nhiệm trước pháp luật Nhà nước\nHợp đồng được làm thành 02 bản, mỗi bên giữ 01 bản`,
  invoice_notes: [
    '**1. Quý khách hàng vui lòng kiểm tra kỹ số lượng, chất lượng hàng hóa khi được nhận bàn giao. Chúng tôi không chịu trách nhiệm với những lỗi phát sinh sau khi khách hàng đã nghiệm thu.**',
    '**2. Chi phí vận chuyển khi giao hàng (nếu có) không bao gồm chi phí bốc dỡ hàng hóa xuống xe.**',
    '**3. Chính sách đổi trả hàng hóa:**',
    '**  * 3.1. Yêu cầu đối với hàng hóa đổi trả:**',
    '    - Sản phẩm phải được giữ nguyên trạng ban đầu, không sứt mẻ, dính bẩn hoặc vỡ vữa. Cửa hàng không chấp nhận hàng đã qua sử dụng.',
    '**  * 3.2. Quy định về số lượng:**',
    '    - Số lượng hàng trả lại không được vượt quá 10% tổng số lượng đã mua.',
    '**  * 3.3. Thời hạn đổi trả:**',
    '    - Hàng hóa có thể được đổi hoặc trả **trong vòng 10 ngày** kể từ ngày mua hàng.',
    '    - **Sau 10 ngày, hàng trả lại sẽ bị trừ 10% giá trị đơn hàng.**',
    '    - **Từ 30 ngày trở lên, mức khấu trừ tăng lên 20% giá trị đơn hàng.**',
    '    - **Quá 40 ngày, chúng tôi không chấp nhận bất kỳ yêu cầu đổi trả nào.**',
    '**  * 3.4. Quy định đổi trả đối với thùng hàng:**',
    '    - Hàng đổi trả không còn nguyên thùng, hoặc nguyên thùng nhưng thùng bị hư hỏng, sẽ bị trừ 10% giá trị đơn hàng. Chính sách này áp dụng do quy trình đóng gói thủ công, có thể phát sinh chi phí về nhân công, bao bì.',
    '**  * 3.5. Đơn hàng trả lại toàn bộ:** Nếu khách hàng trả lại 100% đơn hàng, giá trị đơn hàng trả lại sẽ bị khấu trừ 10%.',
    '**  * 3.6. Chi phí vận chuyển đến kho và bốc dỡ hàng hóa xuống xe do khách hàng chịu.**',
    'Cửa hàng luôn nỗ lực mang đến dịch vụ tối ưu, mong Quý khách hàng thông cảm và hợp tác để đảm bảo quyền lợi chung!',
  ].join('\n'),
  order_footer: 'Đơn giá trên đã bao gồm thuế GTGT và phí vận chuyển.',
  order_footer_cn: 'Đơn giá trên chưa bao gồm thuế GTGT và chưa bao gồm vận chuyển.',
  handover_closing: 'Bên giao đã bàn giao cho bên nhận đầy đủ số lượng hàng chi tiết như trên, bên nhận đã nhận và đồng ý ký vào biên bản bàn giao này.\nBiên bản được lập thành 02 bản, mỗi bên giữ 01 bản và có giá trị pháp lý như nhau.',
  goods_condition: 'Hàng nguyên kiện, không sứt vỡ',
  form_thu: 'Mẫu số 01 - TT\n(Ban hành kèm theo Thông tư số 88/2021/TT-BTC\nngày 11 tháng 10 năm 2021 của Bộ trưởng Bộ Tài chính)',
  form_chi: 'Mẫu số 02 - TT\n(Ban hành kèm theo Thông tư số 88/2021/TT-BTC\nngày 11 tháng 10 năm 2021 của Bộ trưởng Bộ Tài chính)',
  form_xuat: 'Mẫu số 02 - VT\n(Ban hành kèm theo Thông tư số 88/2021/TT-BTC\nngày 11 tháng 10 năm 2021 của Bộ trưởng Bộ Tài chính)',
};

// Thời gian sản xuất trong lưu ý báo giá: dòng "- Thời gian sản xuất: <...> kể từ ...". Phần <...> sửa được ở form báo giá
// và ở hộp in (ô "Thời gian sản xuất"); để trống thì in chỗ trống "_____" để viết tay.
const PROD_TIME_RE = /^([ \t]*-?[ \t]*Thời gian sản xuất:[ \t]*)(.*?)((?: kể từ.*)?)\r?$/m;
const BLANK_RE = /^[_.\s…]*$/;
// null: lưu ý không có dòng thời gian sản xuất; '': dòng đang để trống. Giữ nguyên dấu cách cuối để gõ trong ô không mất cách.
export function prodTime(terms) {
  const m = PROD_TIME_RE.exec(String(terms || '')); if (!m) return null;
  return BLANK_RE.test(m[2]) ? '' : m[2];
}
export function withProdTime(terms, val) {
  const t = String(terms || ''); const v = String(val ?? '').replace(/[\r\n]+/g, ' ');
  return PROD_TIME_RE.test(t) ? t.replace(PROD_TIME_RE, (_, a, b, c) => `${a}${v.trim() ? v : '_____'}${c}`) : t;
}
// Báo giá đưa vào dựng chứng từ: thời gian sản xuất điền ở hộp in (prod_time) thay vào lưu ý; trống = giữ theo báo giá
export function quoteForPrint(data, info) {
  const v = String(info?.prod_time || '').trim();
  if (data?.kind !== 'quote' || !v || !data.q?.body) return data;
  return { ...data, q: { ...data.q, body: { ...data.q.body, terms: withProdTime(data.q.body.terms, v) } } };
}

// ---------- Cài đặt mẫu chứng từ (settings.docs) ----------
export function profileFromBook(book, settings) {
  const b = settings?.bank;
  return {
    id: 'main', name: String(book?.name || 'CỬA HÀNG').toUpperCase(), legal_name: book?.name || '', address: settings?.shop_address || '',
    phone: settings?.shop_phone || '', email: '', website: '', representative: '', rep_title: 'Người đại diện hộ kinh doanh',
    bank_line: b?.account_no ? `${b.account_no} - ${b.bank_name || 'Ngân hàng'}` : '', logo: '',
  };
}
export function docSettings(book, settings) {
  const d = settings?.docs || {};
  const profiles = Array.isArray(d.profiles) && d.profiles.length ? d.profiles : [profileFromBook(book, settings)];
  const types = {};
  for (const [k, t] of Object.entries(DOC_TYPES)) {
    const u = (d.types || {})[k] || {};
    types[k] = { profile: profiles.some((p) => p.id === u.profile) ? u.profile : profiles[0].id, sep: u.sep || t.sep, show_price: u.show_price !== false,
      show_form: u.show_form !== false, text: u.text ?? null };
  }
  // Một phông chữ cho mọi chứng từ: mặc định Times New Roman (Tinos). Arial chỉ khi đã chọn lại ở cài đặt mới (font_set).
  // base: cỡ chữ cơ bản (pt) — chữ nhỏ hơn trong mẫu được nâng lên bằng cỡ này; 0 = giữ đúng cỡ trong mẫu.
  // templates: mẫu in riêng theo loại chứng từ (xem templates.js)
  const templates = d.templates && typeof d.templates === 'object' ? d.templates : {};
  const base = d.base_size === 0 || d.base_size === '0' ? 0 : BASE_SIZES.includes(Number(d.base_size)) ? Number(d.base_size) : DEFAULT_BASE;
  return { profiles, types, font: d.font === 'Arimo' && d.font_set ? 'Arimo' : 'Tinos', base, templates };
}
export const DEFAULT_BASE = 13;
export const BASE_SIZES = [11, 12, 13, 14];

// Đầu trang (header) sửa riêng cho từng lần xuất: info[`hdr_<loại>_<trường>`] ghi đè thông tin đơn vị; "-" = bỏ dòng đó
export const HEADER_FIELDS = [['name', 'Tên in đầu trang'], ['legal_name', 'Tên pháp lý'], ['address', 'Địa chỉ'], ['phone', 'Điện thoại'], ['email', 'Email'],
  ['website', 'Website'], ['tax_code', 'Mã số thuế'], ['bank_line', 'Số tài khoản'], ['representative', 'Người đại diện']];
// Tài khoản nhận tiền in trên chứng từ (ô riêng ở "Thông tin trên chứng từ"): dòng "số - ngân hàng" và chủ tài khoản (trống = tên pháp lý của đơn vị)
export const BANK_KEYS = ['bank_line', 'bank_owner'];
export const splitBank = (line) => { const [no, ...bank] = String(line || '').split(' - '); return { no, bank: bank.join(' - ') }; };
export const joinBank = (no, bank) => (no.trim() || bank.trim() ? (bank.trim() ? `${no} - ${bank}` : no) : '-');
export const headerKey = (type, k) => `hdr_${type}_${k}`;
// Đơn vị đứng tên: chọn riêng trên chứng từ (info) nếu có, không thì theo cài đặt của loại chứng từ; kèm phần đầu trang đã sửa
// Phiếu yêu cầu xuất hóa đơn VAT: chỉ công ty mới xuất được hóa đơn, nên luôn do Công ty đứng tên (ưu tiên Công ty Thanh Hải)
export const COMPANY_ONLY = ['yeu_cau_vat'];
const isCompanyProfile = (p) => /^công ty/i.test(String(p.legal_name || p.name || '').trim());
export function companyProfile(ds) {
  const cos = ds.profiles.filter(isCompanyProfile);
  return cos.find((p) => /thanh hải/i.test(String(p.legal_name || p.name || ''))) || cos[0] || null;
}
export function profileFor(ds, type, info) {
  const co = COMPANY_ONLY.includes(type) ? companyProfile(ds) : null;
  const p = co || ds.profiles.find((x) => x.id === (info?.[`profile_${type}`] || ds.types[type].profile)) || ds.profiles[0];
  if (!info) return p;
  const o = {};
  for (const [k] of [...HEADER_FIELDS, ['bank_owner'], ['logo']]) { const v = info[headerKey(type, k)]; if (v) o[k] = String(v).trim() === '-' ? '' : v; }
  return Object.keys(o).length ? { ...p, ...o } : p;
}

// ---------- Định dạng ----------
export function fmtNum(v, sep = ',') {
  const n = Number(v) || 0; const neg = n < 0; const a = Math.abs(n);
  const int = Math.floor(a + 1e-9); let frac = Math.round((a - int) * 100);
  const s = String(int).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  const dec = sep === ',' ? '.' : ',';
  return (neg ? '-' : '') + s + (frac ? dec + String(frac).padStart(2, '0').replace(/0$/, '') : '');
}
export function phoneFmt(p) {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 4)}.${d.slice(4, 7)}.${d.slice(7)}` : String(p || '');
}
export function dateLine(iso, cap = true) {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-');
  if (!y) return `${cap ? 'Ngày' : 'ngày'} ..... tháng ..... năm .........`;
  return `${cap ? 'Ngày' : 'ngày'} ${d} tháng ${m} năm ${y}`;
}

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
function read3(n, full) {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10; const w = [];
  if (full || h) w.push(DIGITS[h], 'trăm');
  if (t > 1) { w.push(DIGITS[t], 'mươi'); if (u === 1) w.push('mốt'); else if (u === 5) w.push('lăm'); else if (u === 4) w.push('tư'); else if (u) w.push(DIGITS[u]); }
  else if (t === 1) { w.push('mười'); if (u === 5) w.push('lăm'); else if (u) w.push(DIGITS[u]); }
  else if (u) { if (full || h) w.push('linh'); w.push(DIGITS[u]); }
  return w.join(' ');
}
// "Mười ba triệu tám trăm nghìn đồng chẵn"
export function moneyWords(v, chan = true) {
  let n = Math.round(Math.abs(Number(v) || 0)); const neg = Number(v) < 0;
  if (!n) return 'Không đồng';
  const even = n % 1000 === 0;
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ']; const parts = [];
  const groups = []; while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  for (let i = groups.length - 1; i >= 0; i--) { const g = groups[i]; if (!g) continue; parts.push(read3(g, i < groups.length - 1) + (units[i] ? ' ' + units[i] : '')); }
  const s = (neg ? 'âm ' : '') + parts.join(' ').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng' + (chan && even ? ' chẵn' : '');
}

// Quy cách đóng gói: 600 viên, 140 viên/hộp → "4 hộp x 140 viên + 40 viên"; boxes = số hộp (hộp lẻ tính 1)
export function packing(qty, perPack, packUnit = 'hộp', unit = '') {
  const q = Number(qty) || 0; const per = Number(perPack) || 0; const u = String(unit || '').toLowerCase(); const pu = packUnit || 'hộp';
  if (!per || q <= 0) return { text: '', boxes: 0, full: 0, rest: 0 };
  const full = Math.floor(q / per + 1e-9); const rest = Math.round((q - full * per) * 100) / 100;
  let text = '';
  if (full > 0) text = `${full} ${pu} x ${fmtNum(per, '.')} ${u}`.trim();
  if (rest > 0) text += (text ? ' + ' : '') + `${fmtNum(rest, '.')} ${u}`.trim();
  return { text, boxes: full + (rest > 0 ? 1 : 0), full, rest };
}

// Quy cách đóng gói để chia thùng: của chính hàng, chưa khai thì lấy của mã gốc (hàng khoan lỗ / có lỗ, máy chủ tính sẵn)
export function packSpec(p) {
  const own = Number(p?.units_per_pack) || 0;
  return own ? { per: own, unit: p.pack_unit } : { per: Number(p?.pack_per_auto) || 0, unit: p?.pack_unit_auto || p?.pack_unit };
}
// Trọng lượng: ưu tiên kg / đơn vị (viên…); nếu chỉ có kg / thùng thì chia theo số viên mỗi thùng
export function weightPerUnit(p) {
  if (!p) return 0;
  const u = Number(p.unit_weight) || 0; if (u > 0) return u;
  const pw = Number(p.pack_weight) || 0; const per = Number(p.units_per_pack) || 0;
  if (pw > 0 && per > 0) return pw / per;
  return Number(p.weight_per_unit) || 0; // hàng khoan lỗ lấy cân mã gốc (máy chủ tính sẵn)
}
// Quy cách gộp từ danh mục: kích thước, cân nặng, chất liệu, màu sắc
export const productSpec = (p) => specText([p.size, p.weight_per_unit ? `${fq(p.weight_per_unit)} kg` : '', p.material, p.color].filter(Boolean).join(', '));
// Báo giá đã lập lấy tên, quy cách, ảnh theo hàng hóa hiện tại trong danh mục: sửa hàng hóa thì báo giá cũ xuất ra theo thông tin mới.
// Giữ nguyên dòng tự nhập, ô tên / quy cách đã gõ tay (name_manual / spec_manual) và tên chung của mẫu tranh mosaic.
export function liveQuoteBody(body, pmap, mosaic) {
  return { ...body, groups: (body?.groups || []).map((g) => ({ ...g, lines: g.lines.map((l) => {
    const p = l.product_id && pmap[l.product_id]; if (!p) return l;
    return { ...l, name: mosaic || l.name_manual ? l.name : p.name, spec: l.spec_manual ? l.spec : productSpec(p), image: p.image_url || '' };
  }) })) };
}
export function weightOf(qty, p) { const w = weightPerUnit(p); return w ? Math.round((Number(qty) || 0) * w * 100) / 100 : null; }
export const fmtKg = (v, sep = ',') => `${fmtNum(Math.round((Number(v) || 0) * 10) / 10, sep)} kg`;

// Đánh dấu **đậm** trong văn bản ghi chú → [{text, b}]
export function runsOf(line) {
  const out = []; const re = /\*\*(.+?)\*\*/g; let i = 0; let m;
  while ((m = re.exec(line))) { if (m.index > i) out.push({ text: line.slice(i, m.index) }); out.push({ text: m[1], b: true }); i = m.index + m[0].length; }
  if (i < line.length) out.push({ text: line.slice(i) });
  return out.length ? out : [{ text: ' ' }];
}

// ---------- Nạp dữ liệu ----------
// src: {kind:'order'|'delivery'|'payment', id}
export async function loadDocData(q, rpc, src) {
  if (src.kind === 'payment') {
    const [p] = await q('payments', [['id', 'eq', src.id]]);
    if (!p) throw new Error('Không tìm thấy phiếu');
    let party = null;
    if (p.party_type === 'kh' && p.party_id) [party] = await q('customers', [['id', 'eq', p.party_id]]);
    if (p.party_type === 'ncc' && p.party_id) [party] = await q('suppliers', [['id', 'eq', p.party_id]]);
    const info = await rpc('get_doc_info', { ref_type: 'payment', ref_id: src.id });
    return { kind: 'payment', p, party, info: info || {} };
  }
  if (src.kind === 'invoices') return loadInvoices(q, rpc, src);
  if (src.kind === 'quote') {
    const [qu] = await q('quotes', [['id', 'eq', src.id]]);
    if (!qu) throw new Error('Không tìm thấy báo giá');
    const ids = [...new Set((qu.body?.groups || []).flatMap((g) => g.lines.map((l) => l.product_id)).filter(Boolean))];
    const prods = ids.length ? await q('products', [['id', 'in', ids]]) : [];
    return { kind: 'quote', q: { ...qu, body: liveQuoteBody(qu.body, Object.fromEntries(prods.map((p) => [p.id, p])), qu.template === 'mosaic') }, info: (await rpc('get_doc_info', { ref_type: 'quote', ref_id: src.id })) || {} };
  }
  let d = null; let dlines = null; let orderId = src.id; let k = null; let allDl = null; let kInfo = null; let pays = null;
  if (src.kind === 'contract') {
    [k] = await q('contracts', [['id', 'eq', src.id]]);
    if (!k) throw new Error('Không tìm thấy hợp đồng');
    orderId = k.order_id;
    kInfo = await rpc('get_doc_info', { ref_type: 'contract', ref_id: src.id });
  }
  // Bảng đối chiếu (theo hợp đồng hoặc theo đơn): mọi dòng đã giao, các khoản đã thu và số hợp đồng của đơn nếu có
  if (src.kind === 'contract' || src.kind === 'order') {
    const [dl, ps, ks] = await Promise.all([q('delivery_lines', [['order_id', 'eq', orderId]], 'delivery_date', 5000), q('doc_payments', [['doc_id', 'eq', orderId]], 'pay_date'),
      k ? Promise.resolve([k]) : q('contracts', [['order_id', 'eq', orderId]])]);
    allDl = [...dl].sort((a, b) => String(a.delivery_date).localeCompare(String(b.delivery_date)) || String(a.delivery_code).localeCompare(String(b.delivery_code)));
    pays = ps; k = ks[0] || null;
  }
  if (src.kind === 'delivery') {
    [d] = await q('deliveries', [['id', 'eq', src.id]]);
    if (!d) throw new Error('Không tìm thấy phiếu giao');
    orderId = d.order_id;
    // Tiền của đơn: hóa đơn bán hàng ghi tiền cọc đã nhận và các đợt thanh toán. inv: số liệu hóa đơn trong sổ (giá trị, hàng trả lại)
    let inv;
    [dlines, pays, [inv]] = await Promise.all([q('delivery_lines', [['delivery_id', 'eq', src.id]]), q('doc_payments', [['doc_id', 'eq', orderId]], 'pay_date', 2000),
      q('order_invoices', [['id', 'eq', src.id]])]);
    if (inv) d = { ...d, inv };
  }
  const [o] = await q('sales_orders', [['id', 'eq', orderId]]);
  if (!o) throw new Error('Không tìm thấy đơn hàng');
  const [lines, dels, custs, trips] = await Promise.all([
    q('sales_order_lines', [['order_id', 'eq', orderId]], 'line_no'),
    q('deliveries', [['order_id', 'eq', orderId]], 'created_at'),
    o.customer_id ? q('customers', [['id', 'eq', o.customer_id]]) : Promise.resolve([]),
    q('driver_trips', [['order_id', 'eq', orderId]], 'created_at'),
  ]);
  // Lái xe của đợt giao này, không có thì lấy chuyến khai trên đơn
  const trip = (d && trips.find((t) => t.delivery_id === d.id)) || trips.find((t) => !t.delivery_id) || null;
  const [driver] = trip ? await q('drivers', [['id', 'eq', trip.driver_id]]) : [null];
  const ids = [...new Set([...(lines || []), ...(dlines || [])].map((l) => l.product_id))];
  const prods = ids.length ? await q('products', [['id', 'in', ids]]) : [];
  const orderInfo = (await rpc('get_doc_info', { ref_type: 'order', ref_id: orderId })) || {};
  const delInfo = d ? (await rpc('get_doc_info', { ref_type: 'delivery', ref_id: d.id })) || {} : null;
  const payBase = (src.kind === 'order' || src.kind === 'contract') && o.kind === 'dat_hang' ? await payBaseOf(q, [o], pays) : null;
  return { kind: src.kind, o, lines, dels, d, dlines, payBase, cust: custs[0] || null, prods: Object.fromEntries(prods.map((p) => [p.id, p])), orderInfo, delInfo, k, allDl, pays: pays || [], kInfo: kInfo || {}, driver: driver || null };
}

// Số liệu gốc của biên bản đối chiếu theo tiến độ giao hàng (chỉ lập cho đúng một đơn đặt hàng): các chuyến giao (hóa đơn HD),
// tiền của đơn (cọc / khách chuyển thêm), các khoản cấn trừ cọc và quyết toán. term / ratio: phương thức đã chọn ở đơn, dùng khi hộp in
// để "Theo đơn hàng". Gộp nhiều đơn thì không có (biên bản theo bảng tổng hợp).
// Đơn mà bảng đối chiếu công nợ đang tính, để tìm phiếu thu chưa phân bổ của khách và phân bổ vào đúng đơn.
// Gộp hóa đơn: đơn đặt hàng của các hóa đơn đó (payBase); hóa đơn thuộc nhiều đơn hoặc chỉ một phần đơn thì id trống (chỉ cảnh báo, không có nút phân bổ).
export function reconcileOrder(data) {
  if (data?.kind !== 'invoices') return data?.payBase && data.o ? data.o : null;
  return { id: data.payBase?.order_id || null, code: data.payBase?.order_code || '', customer_id: data.cust.id, customer_name: data.cust.name };
}
async function payBaseOf(q, orders, pays, only = null) {
  if (orders.length !== 1) return null;
  const o = orders[0];
  const [invs, adjs] = await Promise.all([q('order_invoices', [['order_id', 'eq', o.id]], 'delivery_date', 2000), q('order_adjustments', [['order_id', 'eq', o.id]], 'adj_date', 2000)]);
  return { term: o.pay_term || 'mac_dinh', ratio: Number(o.pay_ratio) || 70, total: Number(o.order_total) || 0, order_id: o.id, order_code: o.code,
    invoices: invs.filter((x) => !only || only.includes(x.id)), pays: (pays || []).filter((p) => p.doc_id === o.id), adjustments: adjs };
}

// ---------- Đối chiếu gộp nhiều hóa đơn của một khách ----------
// Khóa hóa đơn: "o:<id đơn>" = đơn bán ngay (chính đơn là hóa đơn); "d:<id phiếu giao>" = hóa đơn HD lập khi giao đơn đặt hàng.
const sumBy = (ls, f) => ls.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const payLabel = (signed, date, first) => (signed < 0 ? 'Hoàn tiền' : !first || date < first ? 'Đặt cọc' : 'Thanh toán');

// src: {kind:'invoices', id: khách, keys: [khóa hóa đơn]} → mỗi hóa đơn: dòng đã giao, tiền hàng, VAT, cước, hàng trả, đã thu (từng lần thu)
async function loadInvoices(q, rpc, src) {
  const keys = src.keys || [];
  if (!keys.length) throw new Error('Chưa chọn hóa đơn nào');
  const oIds = keys.filter((k) => k.startsWith('o:')).map((k) => k.slice(2));
  const dIds = keys.filter((k) => k.startsWith('d:')).map((k) => k.slice(2));
  const [custs, os, ivs] = await Promise.all([q('customers', [['id', 'eq', src.id]]),
    oIds.length ? q('sales_orders', [['id', 'in', oIds]]) : [], dIds.length ? q('order_invoices', [['id', 'in', dIds]]) : []]);
  const cust = custs[0];
  if (!cust) throw new Error('Không tìm thấy khách hàng');
  // Chỉ lấy hóa đơn còn hiệu lực của đúng khách này
  const directs = os.filter((o) => o.customer_id === cust.id && !['huy', 'nhap'].includes(o.status));
  const dinvs = ivs.filter((d) => d.customer_id === cust.id && d.order_status !== 'huy');
  if (!directs.length && !dinvs.length) throw new Error('Các hóa đơn đã chọn không còn hiệu lực');
  const orderIds = [...new Set([...directs.map((o) => o.id), ...dinvs.map((d) => d.order_id)])];
  const dOrders = [...new Set(dinvs.map((d) => d.order_id))];
  const [dlA, dlB, pays, info, olines, odels] = await Promise.all([
    directs.length ? q('delivery_lines', [['order_id', 'in', directs.map((o) => o.id)]], 'delivery_date', 5000) : [],
    dinvs.length ? q('delivery_lines', [['delivery_id', 'in', dinvs.map((d) => d.id)]], 'delivery_date', 5000) : [],
    q('doc_payments', [['doc_id', 'in', orderIds]], 'pay_date', 5000),
    rpc('get_doc_info', { ref_type: 'customer', ref_id: cust.id }),
    q('sales_order_lines', [['order_id', 'in', orderIds]], 'line_no', 5000),
    dOrders.length ? q('deliveries', [['order_id', 'in', dOrders]], 'created_at', 5000) : [],
  ]);
  // Mọi hóa đơn của các đơn liên quan đều có trong bảng: liệt kê tiền đã trả theo từng phiếu thu, đúng như khách trả
  const whole = odels.every((x) => dinvs.some((d) => d.id === x.id));
  const invs = [];
  for (const o of directs) {
    const lines = dlA.filter((l) => l.order_id === o.id);
    const first = lines.length ? lines.map((l) => l.delivery_date).sort()[0] : o.order_date;
    const goods = sumBy(lines, (l) => l.revenue); const ship = Number(o.ship_billed) || 0; const ret = Number(o.returned_value) || 0; const total = Number(o.delivered_value) || 0;
    const ps = pays.filter((p) => p.doc_id === o.id && Number(p.signed_amount)).map((p) => ({ date: p.pay_date, label: payLabel(Number(p.signed_amount), p.pay_date, first), amount: Number(p.signed_amount) }));
    invs.push({ key: `o:${o.id}`, code: o.code, date: o.order_date, order_code: o.code, vat_rate: Number(o.vat_rate) || 0, lines, goods, ship, ret, total, vat: total - goods - ship + ret,
      paid: Number(o.paid_net) || 0, pays: ps });
  }
  for (const d of dinvs) {
    const lines = dlB.filter((l) => l.delivery_id === d.id); const rate = Number(d.vat_rate) || 0;
    const goods = sumBy(lines, (l) => l.revenue); const ship = Number(d.shipping_fee) || 0; const total = Number(d.total) || 0;
    const back = sumBy(lines, (l) => (Number(l.qty) ? (Number(l.returned_qty) * Number(l.revenue)) / Number(l.qty) : 0));
    const ret = Math.round(back) + Math.round((back * rate) / 100);
    // Đã thu của hóa đơn = cọc trừ khi giao + phiếu thu gắn thẳng vào hóa đơn + phần thu theo đơn được chia cho hóa đơn (v_order_invoices)
    const ps = [];
    // Ngày cọc: chỉ ghi khi đơn có đúng một lần thu theo đơn trước ngày giao
    const dep = pays.filter((x) => x.doc_id === d.order_id && !x.delivery_id && x.kind === 'thu_khach' && x.pay_date <= d.delivery_date);
    if (Number(d.deposit_used)) ps.push({ date: dep.length === 1 ? dep[0].pay_date : '', label: 'Đặt cọc', amount: Number(d.deposit_used) });
    for (const p of pays.filter((x) => x.delivery_id === d.id && x.kind === 'thu_khach' && Number(x.signed_amount))) ps.push({ date: p.pay_date, label: 'Thanh toán', amount: Number(p.signed_amount) });
    const rest = (Number(d.paid) || 0) - sumBy(ps, (p) => p.amount);
    if (Math.abs(rest) >= 1) ps.push({ date: '', label: `Thanh toán theo đơn ${d.order_code}`, amount: rest });
    invs.push({ key: `d:${d.id}`, code: d.code, date: d.delivery_date, order_code: d.order_code, vat_rate: rate, lines, goods, ship, ret, total, vat: total - goods - ship + ret,
      paid: Number(d.paid) || 0, pays: ps });
  }
  invs.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.code).localeCompare(String(b.code)));
  // Dòng đã giao theo thứ tự hóa đơn, mã đợt giao = mã hóa đơn; các phiếu giao để in kèm biên bản bàn giao
  const allDl = invs.flatMap((iv) => iv.lines.map((l) => ({ ...l, delivery_code: iv.code })));
  const dels = [...new Map([...dlA, ...dlB].map((l) => [l.delivery_id, { id: l.delivery_id, code: l.delivery_code, delivery_date: l.delivery_date }])).values()];
  // Chỉ gồm đủ mọi hóa đơn của các đơn đặt hàng (không lẫn hóa đơn bán ngay): lập được bảng thanh toán theo đợt của đơn hàng lớn
  const payBase = !directs.length && dOrders.length && whole
    ? await payBaseOf(q, await q('sales_orders', [['id', 'in', dOrders]]), pays, dinvs.map((x) => x.id)) : null;
  // Dòng hàng của các đơn liên quan (đơn bán ngay và đơn đặt hàng của các hóa đơn): số đặt và còn phải giao trên bảng đối chiếu số lượng
  return { kind: 'invoices', payBase, cust, invs, allDl, dels, lines: olines, pays: whole ? pays : [], wholeOrders: whole, prods: {}, k: null, info: info || {},
    o: { id: null, code: cust.code, customer_name: cust.name, customer_phone: cust.phone, customer_address: cust.address } };
}

// Thông tin sửa được của chứng từ được lưu ở đâu (đơn / phiếu giao / phiếu thu)
export function infoRef(type, data) {
  if (data.kind === 'invoices') return { ref_type: 'customer', ref_id: data.cust.id };
  if (data.kind === 'payment') return { ref_type: 'payment', ref_id: data.p.id };
  if (data.kind === 'quote') return { ref_type: 'quote', ref_id: data.q.id };
  if (data.kind === 'contract') return { ref_type: 'contract', ref_id: data.k.id };
  if (PER_DELIVERY.includes(type) && data.d) return { ref_type: 'delivery', ref_id: data.d.id };
  return { ref_type: 'order', ref_id: data.o.id };
}
export function currentInfo(type, data) {
  if (data.kind === 'payment' || data.kind === 'quote' || data.kind === 'invoices') return data.info;
  if (data.kind === 'contract') return data.kInfo;
  if (PER_DELIVERY.includes(type) && data.d) return { ...pick(data.orderInfo, ['recv_phone', 'recv_address', 'recv_name', 'recv_party']), ...data.delInfo };
  // Đơn đặt hàng cá nhân lưu trước khi có ô "Số ngày cần sản xuất": tách dòng thời gian khỏi ô giao nhận
  if (type === 'don_dat_hang_cn' && data.orderInfo?.cn_giao_nhan !== undefined && data.orderInfo.cn_so_ngay === undefined) {
    const { rest, days } = cnTerms(data.orderInfo);
    return { ...data.orderInfo, cn_giao_nhan: rest, cn_so_ngay: days };
  }
  return data.orderInfo;
}
const pick = (o, ks) => Object.fromEntries(ks.filter((k) => o && o[k]).map((k) => [k, o[k]]));

// Chứng từ lập được theo từng đợt giao
export const PER_DELIVERY = ['hoa_don', 'bien_ban', 'phieu_xuat_kho', 'hd_van_chuyen', 'yeu_cau_vat', 'cn_xuat_xuong', 'phieu_dong_hang'];
// Bảng đối chiếu: lập sau khi giao một hoặc nhiều đợt, theo hợp đồng hoặc theo đơn
export const RECONCILE = ['doi_chieu_sl', 'doi_chieu_tt'];

// Số liệu bảng đối chiếu số lượng: cột theo mặt hàng (thứ tự dòng trong đơn, rồi hàng chỉ có trong hóa đơn), nhóm dòng theo ngày giao
// (gộp hóa đơn: theo hóa đơn), số đặt / đã giao / còn phải giao từng mặt hàng. Số đặt và còn phải giao lấy theo dòng hàng của các đơn liên quan.
export function qtyFigures(data) {
  const rows = data.allDl || []; const lines = data.lines || [];
  const names = new Map([...lines.map((l) => [l.product_id, l.product_name]), ...rows.map((r) => [r.product_id, r.product_name])]);
  const pids = [...new Set([...lines.map((l) => l.product_id), ...rows.map((r) => r.product_id)])];
  const sum = (ls, k) => ls.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const cols = pids.map((pid) => ({ pid, name: names.get(pid), ordered: sum(lines.filter((l) => l.product_id === pid), 'eff_qty'),
    delivered: sum(rows.filter((r) => r.product_id === pid), 'qty'), remaining: sum(lines.filter((l) => l.product_id === pid), 'remaining_qty') }));
  const at = (ls) => (pid) => sum(ls.filter((r) => r.product_id === pid), 'qty');
  const groups = data.invs
    ? data.invs.map((iv) => ({ date: iv.date, sub: iv.code, qty: at(iv.lines) }))
    : [...new Set(rows.map((r) => r.delivery_date))].sort().map((day) => ({ date: day, sub: '', qty: at(rows.filter((r) => r.delivery_date === day)) }));
  return { cols, groups, hasOrder: lines.length > 0 };
}

// Thông tin xuất hóa đơn khai ở hồ sơ khách (thẻ "Thông tin xuất hóa đơn")
export const custExtra = (c) => { const x = c?.extra; if (!x) return {}; if (typeof x === 'string') { try { return JSON.parse(x) || {}; } catch (e) { return {}; } } return x; };
// Nhóm khách cũng là loại khách: nhóm đánh dấu "Nhóm công ty" (Khách hàng → Nhóm khách hàng)
export const isCompanyGroup = (settings, name) => !!(name && settings?.customer_group_info?.[name]?.company);
// Tên nhóm kèm ghi chú "(công ty)" khi là nhóm công ty mà tên chưa nói rõ
export const groupLabel = (settings, name) => (isCompanyGroup(settings, name) && !/công ty|cty/i.test(name) ? `${name} (công ty)` : name);
// Khách là công ty: thuộc nhóm công ty hoặc đã khai mã số thuế — cần xuất hóa đơn VAT sau khi giao
export const isCompany = (c, settings) => isCompanyGroup(settings, c?.kind) || !!String(custExtra(c).tax_code || '').trim();

// Các ô sửa được cho từng loại chứng từ
// Ghi chú của đơn hàng: in trên mọi chứng từ của đơn, trừ phiếu đóng hàng (phiếu cho kho)
const NOTE = { key: 'note', label: 'Ghi chú', wide: true };
const vnd = (v) => `${fmtNum(v, '.')} đ`;
function depositHint(data, info) {
  const r = progressRound(data, info);
  return [`Tổng tiền cọc: ${vnd(r.st.deposit)}`, r.prev ? `Đã cấn trừ các đợt trước: ${vnd(r.prev)}` : '', `Cấn trừ đợt này: ${vnd(r.cur)}`,
    `Tiền cọc còn lại: ${vnd(r.left)}`].filter(Boolean).join(' · ');
}
// Tiền cọc cấn trừ nhập ở bảng đối chiếu công nợ (theo tiến độ): chỉ xem trước cho tới khi bấm "Lưu thông tin",
// (chỉ hiện khi chính đơn thanh toán theo tiến độ, vì chỉ đơn đó mới ghi được cấn trừ), lúc đó ghi thành một khoản cấn trừ cọc của đơn vào ngày chốt (ngày chốt ở tương lai thì lấy hôm nay) rồi ô trở về trống.
export const OFFSET_KEY = 'deposit_offset';
// Đề nghị tạm ứng theo đơn đặt hàng (chưa có hợp đồng): tỷ lệ % giá trị đơn (mặc định 30%), số tiền (trống = theo tỷ lệ) và diễn giải
export const advancePct = (info) => { const x = Number(String(info?.adv_pct ?? '').replace(',', '.')); return x > 0 && x <= 100 ? x : 30; };
export function orderAdvance(o, info) {
  const pct = advancePct(info); const typed = String(info?.adv_amount ?? '').trim();
  const amount = typed !== '' ? Math.max(Math.round(Number(typed) || 0), 0) : Math.round(Number(o.order_total || 0) * pct / 100);
  const note = String(info?.adv_note ?? '').trim() || (typed === '' ? `${fmtNum(pct)}% giá trị đơn hàng` : '');
  return { amount, note };
}
export const pendingOffset = (info) => Math.max(Math.round(Number(info?.[OFFSET_KEY]) || 0), 0);
export function offsetDate(info) {
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const d = String(info?.date_doi_chieu_tt || '').slice(0, 10);
  return d && d < today ? d : today;
}
// Bảng đối chiếu theo tiến độ đến hết ngày chốt, gồm cả tiền cọc cấn trừ đang nhập (chưa lưu). Cấn trừ "đợt này" là các khoản ghi từ
// ngày chốt trở đi (khoản nhập ở đây cũng ghi vào ngày đó); trước ngày chốt là các đợt trước.
export function progressRound(data, info = {}) {
  const base = data.payBase;
  const ratio = Number(info.pay_ratio) > 0 && Number(info.pay_ratio) <= 100 ? Number(info.pay_ratio) : base.ratio;
  const cutoff = String(info.date_doi_chieu_tt || '').slice(0, 10) || '9999-12-31';
  const pending = pendingOffset(info); const day = offsetDate(info);
  const adjustments = pending ? [...base.adjustments, { id: 'pending', kind: 'can_tru_coc', adj_date: day, amount: pending, note: 'đợt này' }] : base.adjustments;
  const st = progressStatement({ ratio, invoices: base.invoices, pays: base.pays, adjustments, cutoff });
  const cur = st.offsets.filter((x) => x.date >= day).reduce((t, x) => t + x.amount, 0);
  return { st, ratio, cutoff, cur, prev: st.offset - cur, left: st.deposit - st.offset };
}
// Ô sửa quy cách đóng gói từng dòng hàng (in dưới tên hàng / ở cột quy cách); trống = tự tính theo quy cách sản phẩm
const PACK_DOCS = ['hoa_don', 'don_dat_hang', 'don_dat_hang_cn', 'bien_ban', 'phieu_xuat_kho', 'phieu_dong_hang', 'hd_van_chuyen'];
// Chọn hiện hay không hiện quy cách dưới tên hàng (phiếu đóng hàng luôn có cột quy cách); không hiện thì ẩn luôn các ô sửa quy cách từng dòng
export const PACK_SHOW_KEY = 'pack_show';
const packHidden = (type, info) => type !== 'phieu_dong_hang' && info?.[PACK_SHOW_KEY] === 'an';
function packFields(type, data, info) {
  if (!PACK_DOCS.includes(type) || !data.o) return [];
  const pick = type === 'phieu_dong_hang' ? [] : [{ key: PACK_SHOW_KEY, label: 'Quy cách dưới tên hàng', kind: 'select', wide: true,
    options: [{ value: '', label: 'Hiện quy cách' }, { value: 'an', label: 'Không hiện quy cách' }] }];
  if (packHidden(type, info)) return pick;
  return [...pick, ...goodsLines(type, data).map((l) => ({ key: l.key, label: `Quy cách: ${l.name}`, wide: true, placeholder: l.autoPack || 'Trống = không ghi quy cách' }))];
}
// Phiếu yêu cầu xuất hóa đơn: 'khong' = không đưa dòng cước vận chuyển của đơn vào hóa đơn
export const VAT_SHIP_KEY = 'vat_ship';
export function editableFields(type, data, info) { return [...baseFields(type, data, info), ...packFields(type, data, info)]; }
function quoteFields(data) {
  const cur = prodTime(data.q?.body?.terms);
  return cur === null ? [] : [{ key: 'prod_time', label: 'Thời gian sản xuất', placeholder: cur || 'VD: 20 ngày', hint: 'Điền vào dòng "Thời gian sản xuất" ở phần Lưu ý; để trống thì giữ như báo giá.' }];
}
function baseFields(type, data, info) {
  const dateKey = type === 'phieu_thu' ? 'doc_date' : `date_${type}`;
  const D = { key: dateKey, label: 'Ngày trên chứng từ', kind: 'date' };
  if (type === 'hoa_don') return [D, { key: 'recv_phone', label: 'SĐT nhận hàng' }, { key: 'recv_address', label: 'Địa chỉ nhận hàng', wide: true },
    { key: 'box_total', label: 'Tổng số hộp', kind: 'num' }, { key: 'old_debt', label: 'Nợ cũ', kind: 'money' }, NOTE];
  if (type === 'hd_van_chuyen') return [D, { key: 'handover_rep', label: 'Đại diện bên giao' }, { key: 'handover_phone', label: 'SĐT đại diện bên giao' },
    { key: 'carrier_party', label: 'Bên B (đơn vị / chủ xe)' }, { key: 'carrier_address', label: 'Địa chỉ bên B', wide: true }, { key: 'carrier_phone', label: 'SĐT bên B' },
    { key: 'driver_name', label: 'Lái xe', kind: 'driver' }, { key: 'driver_phone', label: 'SĐT lái xe' }, { key: 'id_no', label: 'CMT / CCCD lái xe' }, { key: 'vehicle', label: 'Biển số xe' },
    { key: 'recv_address', label: 'Địa chỉ giao hàng', wide: true }, { key: 'recv_name', label: 'Người nhận' }, { key: 'recv_phone', label: 'SĐT nhận hàng' },
    { key: 'box_total', label: 'Tổng số hộp', kind: 'num' }, { key: 'freight_collect', label: 'Dòng ghi dưới bảng hàng (thu cước)', wide: true },
    { key: 'transit_from', label: 'Vận chuyển từ ngày', kind: 'date' }, { key: 'transit_to', label: 'Đến ngày (ngày giao hàng; trống = cộng số ngày tối đa)', kind: 'date' },
    { key: 'transit_days', label: 'Số ngày vận chuyển tối đa' }, { key: 'freight_note', label: 'Cân nặng và giá cước', wide: true }, { key: 'pay_at', label: 'Thanh toán cước phí tại' }, NOTE];
  // Bảng đối chiếu công nợ của đơn đặt hàng: chọn hình thức thanh toán ngay trên hộp in (trống = theo đơn hàng)
  if (type === 'doi_chieu_tt' && data.payBase) {
    const own = data.payBase.term === 'don_lon' ? `theo tiến độ ${data.payBase.ratio}%` : 'trên hóa đơn';
    return [{ ...D, label: 'Ngày chốt (lũy kế đến hết ngày này)' }, { key: 'pay_term', label: 'Phương thức thanh toán', kind: 'select', options: [{ value: '', label: `Theo đơn hàng (${own})` },
      { value: 'mac_dinh', label: 'Thanh toán trên hóa đơn – bảng tổng hợp' }, { value: 'don_lon', label: 'Thanh toán theo tiến độ giao hàng' }] },
      { key: 'pay_ratio', label: 'Theo tiến độ: mỗi chuyến đến hạn (%)', kind: 'num', placeholder: String(data.payBase.ratio) },
      ...(data.payBase.term === 'don_lon' && (info?.pay_term || 'don_lon') === 'don_lon' ? [{ key: OFFSET_KEY, label: 'Tiền cọc cấn trừ đợt này (đ)', kind: 'money', blank: true, hint: depositHint(data, info) }] : []), NOTE];
  }
  // Đề nghị tạm ứng theo đơn đặt hàng chưa có hợp đồng: số tiền theo tỷ lệ giá trị đơn hoặc nhập tay
  if (type === 'de_nghi_tam_ung' && data.kind === 'order' && !data.k) {
    const pct = advancePct(info);
    return [D, { key: 'adv_pct', label: 'Tỷ lệ tạm ứng (% giá trị đơn hàng)', kind: 'num', placeholder: '30' },
      { key: 'adv_amount', label: 'Số tiền đề nghị tạm ứng (đ)', kind: 'money', blank: true,
        hint: `Để trống thì lấy ${fmtNum(pct)}% tổng giá trị đơn hàng (${fmtNum(data.o.order_total)} đ) = ${fmtNum(Math.round(Number(data.o.order_total || 0) * pct / 100))} đ.` },
      { key: 'adv_note', label: 'Diễn giải tạm ứng', wide: true, placeholder: `${fmtNum(pct)}% giá trị đơn hàng` }];
  }
  // Đề nghị thanh toán lập từ bảng đối chiếu công nợ: chọn ngày chốt của bảng đối chiếu (số tiền đề nghị theo đúng bảng đó)
  if (type === 'de_nghi_tt') return [D, { key: 'date_doi_chieu_tt', label: 'Theo bảng đối chiếu công nợ chốt ngày', kind: 'date', hint: 'Số tiền đề nghị lấy đúng số "còn thanh toán" của bảng đối chiếu công nợ chốt đến hết ngày này.' }];
  if (data.kind === 'contract' || type === 'bao_gia' || RECONCILE.includes(type)) return type === 'bao_gia' ? quoteFields(data) : data.o ? [D, NOTE] : [D];
  // Đơn đặt hàng cá nhân: địa chỉ bên A theo địa chỉ khách; địa chỉ nhận hàng (mặc định = địa chỉ khách) in ở mục "1. Giao nhận hàng"
  if (type === 'don_dat_hang_cn') return [D, { key: 'recv_phone', label: 'SĐT bên A' },
    { key: 'recv_address', label: 'Địa chỉ nhận hàng', wide: true, hint: 'Mặc định lấy địa chỉ khách hàng; in ở dòng "- Địa chỉ nhận hàng" của mục 1. Giao nhận hàng.' }, NOTE,
    { key: 'cn_so_ngay', label: 'Số ngày cần sản xuất', kind: 'num', placeholder: 'VD: 20',
      hint: 'Chỉ ghi số ngày. In thành "- Thời gian nhận hàng: … ngày kể từ ngày nhận đặt cọc."; để trống thì in chỗ chấm để viết tay.' },
    { key: 'cn_giao_nhan', label: '1. Giao nhận hàng (các dòng sau dòng Địa chỉ nhận hàng)', kind: 'area', wide: true, hint: 'Mỗi ý một dòng, bắt đầu bằng "- "; ý con bắt đầu bằng "+ ".' },
    { key: 'cn_thanh_toan', label: '2. Thanh toán (dòng Số tài khoản tự thêm ở cuối)', kind: 'area', wide: true }];
  // Đơn đặt hàng theo mẫu Word của công ty: số đơn, thông tin bên A, thuế VAT, số tiền thanh toán trước và các điều khoản
  if (type === 'don_dat_hang') return [D, { key: 'ddh_so', label: 'Số đơn đặt hàng' }, { key: 'ddh_a_ten', label: 'Bên đặt hàng (bên A)', wide: true },
    { key: 'ddh_a_dai_dien', label: 'Đại diện bên A', hint: 'Ghi cả "Ông / Bà", ví dụ: Ông Đặng Trần Ngữ' }, { key: 'ddh_a_chuc_vu', label: 'Chức vụ bên A' },
    { key: 'ddh_a_dia_chi', label: 'Địa chỉ bên A', wide: true }, { key: 'ddh_a_mst', label: 'Mã số thuế bên A' }, { key: 'ddh_a_dien_thoai', label: 'Điện thoại bên A' },
    { key: 'ddh_a_tai_khoan', label: 'Tài khoản bên A', wide: true, placeholder: 'VD: 9368299999 – Ngân hàng MB – Chi nhánh Tây Hà Nội' },
    { key: 'ddh_b_dai_dien', label: 'Đại diện bên B', hint: 'Ghi cả "Ông / Bà"' },
    { key: 'ddh_vat', label: 'Thuế VAT (%)', kind: 'num', placeholder: '0', hint: 'Ghi 0 hoặc để trống thì không có dòng VAT.' },
    { key: 'ddh_ghi_chu_gia', label: 'Ghi chú đơn giá (dòng đậm dưới bảng hàng)', wide: true, hint: 'Để trống thì không in dòng này.' },
    { key: 'ddh_tra_truoc', label: 'Tiền đặt cọc ngay sau khi chấp thuận đơn (đ)', kind: 'money', blank: true, hint: 'Để trống thì in chỗ chấm để ghi tay.' },
    { key: 'ddh_giao_nhan', label: 'II. Điều khoản giao nhận', kind: 'area', wide: true, hint: 'Mỗi ý một dòng, bắt đầu bằng "- "; ý con bắt đầu bằng "+ ".' },
    { key: 'ddh_tt_dau', label: 'III. Dòng đầu điều khoản thanh toán', wide: true, placeholder: 'Để trống thì tự ghi theo số tiền ở ô trên',
      hint: 'Để trống thì tự ghi "- Đặt cọc: … đồng (Bằng chữ: …) ngay sau khi chấp thuận đơn đặt hàng." theo số tiền đặt cọc ở ô trên; ghi nội dung khác thì in đúng nội dung đó.' },
    { key: 'ddh_thanh_toan', label: 'III. Điều khoản thanh toán (các dòng tiếp theo)', kind: 'area', wide: true }, NOTE];
  if (type === 'bien_ban') return [D, { key: 'place', label: 'Nơi lập biên bản', wide: true }, { key: 'handover_rep', label: 'Đại diện bên giao' },
    { key: 'driver_name', label: 'Bên vận chuyển / lái xe', kind: 'driver' }, { key: 'driver_phone', label: 'SĐT lái xe' }, { key: 'recv_party', label: 'Bên nhận hàng', wide: true },
    { key: 'recv_address', label: 'Địa chỉ giao hàng', wide: true }, { key: 'recv_phone', label: 'SĐT nhận hàng' }, { key: 'recv_name', label: 'Người nhận hàng' },
    { key: 'goods_condition', label: 'Tình trạng hàng hóa', wide: true }, { key: 'box_total', label: 'Tổng số hộp', kind: 'num' }, NOTE];
  if (type === 'yeu_cau_vat') return [D, { key: 'vat_unit', label: 'Tên đơn vị mua hàng', wide: true }, { key: 'vat_tax_code', label: 'Mã số thuế' },
    { key: 'vat_buyer', label: 'Họ tên người mua hàng' }, { key: 'vat_address', label: 'Địa chỉ xuất hóa đơn', wide: true }, { key: 'vat_email', label: 'Email nhận hóa đơn' },
    { key: 'vat_pay_method', label: 'Hình thức thanh toán' }, { key: 'vat_bank', label: 'Số tài khoản bên mua' }, { key: 'vat_rate', label: 'Thuế suất GTGT (%)', kind: 'num' },
    { key: VAT_SHIP_KEY, label: 'Cước vận chuyển trên hóa đơn', kind: 'select', wide: true,
      options: [{ value: '', label: 'Xuất cả cước vận chuyển' }, { value: 'khong', label: 'Không xuất cước vận chuyển' }] },
    { ...NOTE, label: 'Ghi chú đơn hàng' }, { key: 'vat_note', label: 'Ghi chú cho kế toán', wide: true }];
  if (type === 'cn_xuat_xuong') return [D, { key: 'cert_buyer', label: 'Đơn vị mua hàng', wide: true }, { key: 'cert_address', label: 'Địa chỉ đơn vị mua', wide: true },
    { key: 'cert_project', label: 'Dự án', wide: true }, { key: 'cert_site', label: 'Địa điểm', wide: true }, { key: 'cert_result', label: 'Kết luận', wide: true }, NOTE];
  // Phiếu đóng hàng: cho kho soạn và đóng hàng trước khi giao
  if (type === 'phieu_dong_hang') return [{ ...D, label: 'Ngày đóng hàng' }, { key: 'recv_party', label: 'Khách hàng', wide: true }, { key: 'box_total', label: 'Tổng số hộp', kind: 'num' }];
  if (type === 'phieu_xuat_kho') return [D, { key: 'recv_name', label: 'Người nhận hàng' }, { key: 'recv_address', label: 'Địa chỉ (bộ phận)', wide: true },
    { key: 'place', label: 'Xuất tại kho (ngăn lô)' }, { key: 'attach', label: 'Số chứng từ gốc kèm theo' }, NOTE];
  return [D, { key: 'payer_name', label: data.p?.direction === 'chi' ? 'Người nhận tiền' : 'Người nộp tiền' }, { key: 'payer_address', label: 'Địa chỉ', wide: true },
    { key: 'reason', label: data.p?.direction === 'chi' ? 'Lý do chi' : 'Lý do nộp', wide: true }, { key: 'attach', label: 'Kèm theo (chứng từ gốc)' }];
}

// Giá trị mặc định khi chưa sửa
export function defaults(type, data, ds) {
  const prof = profileFor(ds, type);
  if (data.kind === 'quote') return { profile_bao_gia: data.q.profile_id || undefined };
  if (data.kind === 'contract' || RECONCILE.includes(type) || type === 'de_nghi_tt' || type === 'de_nghi_tam_ung') {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    // Đề nghị thanh toán: đơn vị đứng tên mặc định theo đơn vị đã chọn trên bảng đối chiếu công nợ
    // Đề nghị tạm ứng theo đơn đặt hàng (khách công ty, chưa có hợp đồng): mặc định Công ty đứng tên
    const recProf = type === 'de_nghi_tt' ? currentInfo('doi_chieu_tt', data)?.profile_doi_chieu_tt
      : type === 'de_nghi_tam_ung' && data.kind === 'order' && !data.k ? ds.profiles.find((p) => /^công ty/i.test(String(p.legal_name || p.name || '').trim()))?.id : null;
    return { [`date_${type}`]: today, [`profile_${type}`]: recProf || data.k?.profile_id || undefined, ...(type === 'de_nghi_tt' ? { date_doi_chieu_tt: today } : {}),
      ...(data.o ? { note: data.o.note || '' } : {}) };
  }
  if (data.kind === 'payment') {
    const p = data.p; const pa = data.party || {};
    const allocs = (p.allocations || []).map((a) => a.doc_code).filter(Boolean);
    return { doc_date: p.pay_date, payer_name: p.party_name || '', payer_address: pa.address || '',
      reason: [p.kind_label, allocs.length ? `cho ${allocs.join(', ')}` : '', p.note || ''].filter(Boolean).join(' – '), attach: '' };
  }
  const o = data.o; const c = data.cust || {};
  const useDel = PER_DELIVERY.includes(type) && data.d;
  const g = goodsLines(type, data);
  // Nợ cũ = công nợ hiện tại của khách trừ phần nợ của chính chứng từ này. Hóa đơn một chuyến chỉ trừ chuyến đó (giá trị − tiền tính trên
  // hóa đơn), không trừ cả đơn: trừ cả đơn thì các chuyến khác và tiền cọc của đơn bị bỏ ra, nợ cũ ra số âm sai.
  const whole = !useDel || (o.pay_term !== 'don_lon' && Number(o.delivery_count) === 1);
  const own = useDel ? invoiceTotal(data) - invoiceMoney(data.pays, { whole, deliveryId: data.d.id }).total
    : Number(o.delivered_value || 0) - Number(o.paid_net || 0);
  const oldDebt = c.balance !== undefined && c.balance !== null ? Number(c.balance) - own : 0;
  // Phiếu đóng hàng của cả đơn: đóng hàng hôm nay (trước khi giao); theo đợt giao thì là ngày giao
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const docDate = type === 'don_dat_hang' || type === 'don_dat_hang_cn' ? o.order_date : useDel ? data.d.delivery_date : type === 'phieu_dong_hang' ? today : (o.last_delivery_date || o.order_date);
  const x = custExtra(c);
  // Phiếu yêu cầu xuất hóa đơn: lấy thông tin xuất hóa đơn của khách; thuế suất theo đơn, đơn chưa khai VAT thì mặc định 8%
  const vat = type === 'yeu_cau_vat' ? { vat_unit: x.tax_name || o.customer_name || '', vat_tax_code: x.tax_code || '', vat_buyer: x.tax_buyer || '',
    vat_address: x.tax_address || c.address || o.customer_address || '', vat_email: x.tax_email || '', vat_pay_method: 'TM/CK', vat_bank: x.bank_account || '',
    vat_rate: String(Number(o.vat_rate) > 0 ? Number(o.vat_rate) : 8), vat_note: '' } : {};
  // Giấy chứng nhận xuất xưởng: đơn vị mua theo thông tin xuất hóa đơn của khách, địa điểm là nơi giao hàng
  const cert = type === 'cn_xuat_xuong' ? { cert_buyer: String(x.tax_name || o.customer_name || '').toUpperCase(), cert_address: x.tax_address || c.address || o.customer_address || '',
    cert_project: '', cert_site: data.orderInfo?.recv_address || o.customer_address || '', cert_result: 'Sản phẩm đủ tiêu chuẩn xuất xưởng.' } : {};
  return { ...vat, ...cert, ...(type === 'don_dat_hang' ? orderFormDefaults(data, prof, docDate, ds) : {}),
    ...(type === 'don_dat_hang_cn' ? { cn_giao_nhan: DDH_CN_GIAO_NHAN, cn_so_ngay: DDH_CN_DAYS, cn_thanh_toan: DDH_CN_THANH_TOAN } : {}),
    [`date_${type}`]: docDate, recv_phone: o.customer_phone || '', recv_address: o.customer_address || '', recv_name: o.customer_name || '', recv_party: o.customer_name || '',
    box_total: '', old_debt: String(Math.round(oldDebt)), note: o.note || '',
    place: type === 'phieu_xuat_kho' ? 'Kho hàng' : `kho hàng thuộc ${prof.legal_name || prof.name}`, handover_rep: prof.representative || '',
    driver_name: data.driver?.name || '', driver_phone: data.driver?.phone || '', vehicle: data.driver?.plate || '', id_no: data.driver?.id_no || '', goods_condition: DEFAULT_TEXTS.goods_condition, attach: '',
    // Hợp đồng vận chuyển: SĐT đại diện bên giao, thời gian vận chuyển (từ ngày chứng từ, tối đa 04 ngày), dòng thu cước dưới bảng hàng
    handover_phone: prof.phone || '', transit_from: docDate, transit_days: '04', freight_collect: 'THU VẬN CHUYỂN KHÁCH HÀNG',
  };
}

// Đơn đặt hàng cá nhân: điều khoản mặc định mục II
export const DDH_CN_GIAO_NHAN = '- Bên B có trách nhiệm bốc hàng lên, bên A có trách nhiệm hạ hàng xuống.';
// Số ngày sản xuất (dòng "Thời gian nhận hàng") điền ở ô riêng, không nằm trong ô điều khoản giao nhận
export const DDH_CN_DAYS = '20';
const CN_TIME_RE = /^[ \t]*-?[ \t]*Thời gian nhận hàng:.*$/im;
// Tách dòng "Thời gian nhận hàng" ra khỏi điều khoản giao nhận (đơn lưu trước khi có ô riêng): trả về điều khoản còn lại và số ngày
export function cnTerms(info) {
  const raw = String(info?.cn_giao_nhan ?? DDH_CN_GIAO_NHAN);
  const m = raw.match(CN_TIME_RE);
  const rest = m ? raw.replace(CN_TIME_RE, '').replace(/\n{2,}/g, '\n').replace(/^\n|\n$/g, '') : raw;
  const old = m ? (m[0].match(/(\d+(?:\s*[-–]\s*\d+)?)\s*ngày/) || [])[1] : undefined;
  const days = info?.cn_so_ngay !== undefined ? String(info.cn_so_ngay) : old !== undefined ? old.replace(/\s+/g, '') : m ? '' : DDH_CN_DAYS;
  return { rest, days };
}
// Dòng in: để trống số ngày thì in chỗ chấm để viết tay
export const cnTimeLine = (days) => `- Thời gian nhận hàng: ${String(days || '').trim() || '........'} ngày kể từ ngày nhận đặt cọc.`;
export const DDH_CN_THANH_TOAN = '- Thanh toán ngay sau khi nhận đủ hàng tại địa điểm nhận hàng.\n- Hồ sơ thanh toán bao gồm:\n+ Đơn đặt hàng (có chữ ký 2 bên)\n+ Biên bản bàn giao hàng hóa (có chữ ký 2 bên)\n- Hình thức thanh toán: Chuyển khoản';
// Đơn đặt hàng: điều khoản mặc định theo mẫu Word "Đơn đặt hàng" của công ty
export const DDH_GIAO_NHAN = '- Hàng có sẵn tại kho và sẽ được giao ngay sau khi nhận đủ tiền đặt cọc.\n- Địa chỉ nhận hàng: Theo yêu cầu bên A\n- Bên B có trách nhiệm bốc hàng lên, bên A có trách nhiệm hạ hàng xuống.';
export const DDH_THANH_TOAN = '- Số tiền còn lại thanh toán sau khi giao hàng (có thể chia làm nhiều đợt thanh toán).\n- Thanh toán: Chuyển khoản hoặc Tiền mặt.\n- Hồ sơ thanh toán bao gồm:\n+ Biên bản giao nhận hàng hóa có chữ ký của hai bên\n+ Giấy đề nghị thanh toán\n+ Hóa đơn giá trị gia tăng';
// Chữ cái đầu không dấu: "TRƯỜNG XUÂN" → "TX"
const initials = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'D').split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).join('');
// Ký hiệu khách trong số đơn: công ty lấy hai chữ cuối của tên ("…THƯƠNG MẠI TRƯỜNG XUÂN" → TX), cá nhân bỏ "Anh / Chị / Ông / Bà"
function custMark(name) {
  const n = String(name || '').trim().replace(/^(anh|chị|ông|bà|cô|chú)\s+/i, '');
  const w = n.split(/\s+/).filter(Boolean);
  return initials((/^công ty/i.test(n) ? w.slice(-2) : w.slice(-3)).join(' '));
}
// Giá trị mặc định của đơn đặt hàng: bên A theo thông tin xuất hóa đơn của khách (hoặc hợp đồng của đơn), bên B theo đơn vị đứng tên
function orderFormDefaults(data, prof, docDate, ds) {
  const o = data.o; const c = data.cust || {}; const x = custExtra(c); const k = data.k;
  const [y, m, d] = String(docDate || '').slice(0, 10).split('-');
  const legal = String(prof.legal_name || prof.name || '');
  const unit = String(legal.split(/\s+/).pop()).slice(0, 2).toUpperCase() === 'HẢ' ? 'TH' : '';
  const name = String(x.tax_name || o.customer_name || '').trim(); const mark = custMark(name);
  const recv = String(data.orderInfo?.recv_address || '').trim();
  return {
    ddh_so: y ? `${d}${m}/${y}/ĐĐH${unit}${mark ? `-${mark}` : ''}` : '', ddh_a_ten: name.toUpperCase(),
    ddh_a_dai_dien: k?.rep_name || x.representative || x.tax_buyer || c.contact || '', ddh_a_chuc_vu: k?.rep_title || x.rep_title || '',
    ddh_a_dia_chi: x.tax_address || c.address || o.customer_address || '', ddh_a_mst: k?.tax_code || x.tax_code || '', ddh_a_dien_thoai: phoneFmt(o.customer_phone || c.phone),
    ddh_a_tai_khoan: x.bank_account || '', ddh_b_dai_dien: prof.representative || '',
    // Thuế theo đơn; đơn chưa tính thuế: khách công ty (có mã số thuế) mặc định 8%
    ddh_vat: String(Number(o.vat_rate) > 0 ? Number(o.vat_rate) : x.tax_code ? 8 : 0),
    ddh_tra_truoc: Number(o.paid_net) > 0 ? String(Math.round(Number(o.paid_net))) : '',
    // Địa chỉ nhận hàng đã sửa riêng cho đơn thì ghi vào điều khoản, không thì "Theo yêu cầu bên A" như mẫu
    ddh_giao_nhan: recv && recv !== String(o.customer_address || '').trim() ? DDH_GIAO_NHAN.replace('Theo yêu cầu bên A', recv) : DDH_GIAO_NHAN,
    ddh_thanh_toan: DDH_THANH_TOAN, ddh_tt_dau: '',
    // Ghi chú đơn giá: mặc định theo Cài đặt → Mẫu in, sửa riêng được cho từng đơn
    ddh_ghi_chu_gia: ds?.types?.don_dat_hang?.text?.order_footer ?? DEFAULT_TEXTS.order_footer,
  };
}

// Hàng khách trả lại của hóa đơn một chuyến (giá trị gồm VAT, sau phí trả hàng): lấy đúng số trong sổ (v_order_invoices);
// không có (hóa đơn bán ngay giao nhiều lần) thì tính theo tỷ lệ số lượng trả
export function invoiceReturned(data) {
  if (data.d?.inv) return Number(data.d.inv.returned_value) || 0;
  const back = (data.dlines || []).reduce((s, l) => s + (Number(l.qty) ? (Number(l.returned_qty) * Number(l.revenue)) / Number(l.qty) : 0), 0);
  const rate = Number(data.o?.vat_rate) || 0;
  return Math.round(back) + Math.round((back * rate) / 100);
}

// Giá trị hóa đơn một chuyến: đúng giá trị trong sổ (đã trừ hàng trả, gồm phần chênh làm tròn VAT của đơn)
export const invoiceTotal = (data) => (data.d?.inv ? Number(data.d.inv.total) || 0 : Number(data.d?.total || 0) - invoiceReturned(data));
// VAT của hóa đơn một chuyến khớp giá trị trong sổ: giá trị hóa đơn − tiền hàng − cước + hàng trả
export const invoiceVat = (data, goods) => (data.d?.inv ? invoiceTotal(data) - goods - Number(data.d.shipping_fee || 0) + invoiceReturned(data) : Number(data.d?.vat || 0));

// Dòng hàng của chứng từ
// Quy cách đóng gói sửa tay trên hộp in (pack_<mã dòng đơn>): thực tế đóng hộp có khi khác quy cách khai ở sản phẩm; trống = tự tính
export const packKey = (ol, i) => `pack_${ol?.id ?? i}`;
export function goodsLines(type, data, info) {
  const useDel = PER_DELIVERY.includes(type) && data.d;
  const byId = Object.fromEntries((data.lines || []).map((l) => [l.id, l]));
  // Dòng bán theo đơn vị quy đổi (hộp, thùng…): in số lượng và đơn giá theo đơn vị đó; quy cách, trọng lượng tính theo đơn vị cơ bản
  const src = useDel ? data.dlines.map((l) => ({ product_id: l.product_id, sku: l.sku, name: l.product_name, unit: l.unit, bq: Number(l.qty), bprice: Number(l.unit_price_net), total: Number(l.revenue), ol: byId[l.order_line_id] }))
    : data.lines.filter((l) => Number(l.eff_qty) > 0).map((l) => ({ product_id: l.product_id, sku: l.sku, name: l.product_name, unit: l.unit, bq: Number(l.eff_qty),
      bprice: Number(l.unit_price) * (1 - Number(l.discount_pct || 0) / 100), total: Number(l.line_total), ol: l }));
  return src.map(({ ol, bq, bprice, ...l }, i) => {
    const p = data.prods[l.product_id] || {}; const conv = Number(ol?.unit_conv) || 1;
    const ps = packSpec(p);
    const auto = conv === 1 ? packing(bq, ps.per, ps.unit, l.unit) : { text: `= ${bq.toLocaleString('vi-VN')} ${String(l.unit || '').toLowerCase()}`, boxes: bq / conv };
    // Thứ tự: sửa trên hộp in → quy cách sửa tay khi lập đơn → tự tính
    const own = String(info?.[packKey(ol, i)] ?? '').trim() || String(ol?.pack_note ?? '').trim();
    const pk = packHidden(type, info) ? { ...auto, text: '' } : own ? { ...auto, text: own } : auto;
    // Hóa đơn / chứng từ giao hàng: không in ghi chú dòng của đơn đặt (ghi chú tính khối lượng…), chỉ in chia thùng
    const note = useDel ? '' : ol?.note || '';
    return { ...l, key: packKey(ol, i), autoPack: String(ol?.pack_note ?? '').trim() || auto.text, unit: conv === 1 ? l.unit : ol.unit_name, qty: bq / conv, price: bprice * conv, note, pack: pk.text, boxes: pk.boxes,
      packUnit: conv !== 1 ? String(ol.unit_name).toLowerCase() : ps.per ? (ps.unit || 'hộp') : null, kg: weightOf(bq, p), sub: [pk.text, note].filter(Boolean).join('\n') };
  });
}
// "hộp" / "thùng" theo quy cách các dòng hàng; trộn nhiều loại thì gọi chung "kiện"
// Tổng số hộp: không tự cộng (thực tế đóng hộp hay khác quy cách) — người dùng điền tay khi in; trống thì để chỗ chấm để viết tay
export const boxText = (info) => String(info?.box_total ?? '').trim() || '........';
export function packLabel(g) { const u = [...new Set(g.map((l) => l.packUnit).filter(Boolean))]; return u.length === 1 ? u[0] : u.length ? 'kiện' : 'hộp'; }
export function totalKg(g) { const w = g.reduce((s, l) => s + (l.kg || 0), 0); return { kg: w, missing: g.filter((l) => l.kg === null).length };
}

// ---------- Dựng khối ----------
export const P = (runs, o = {}) => ({ t: 'p', runs: typeof runs === 'string' ? [{ text: runs }] : runs, ...o });
const L = (label, value, o = {}) => P([{ text: label, b: !!o.lb }, { text: value || '', b: !!o.vb }], o);

function headerLines(prof, opt = {}) {
  const lines = [{ text: prof.name, b: true, size: opt.nameSize || 12 }];
  if (prof.address) lines.push({ text: `Địa chỉ: ${prof.address}` });
  if (opt.compactContact) {
    const c = [prof.phone && `ĐT: ${prof.phone}`, prof.email && `Email: ${prof.email}`].filter(Boolean).join(' - ');
    if (c) lines.push({ text: c });
    if (prof.website) lines.push({ text: `Website: ${prof.website}` });
  } else {
    if (prof.phone) lines.push({ text: `Điện thoại: ${prof.phone}` });
    if (prof.email) lines.push({ text: `Email: ${prof.email}` });
    if (prof.website) lines.push({ text: `Website: ${prof.website}` });
  }
  if (prof.bank_line && opt.bank !== false) lines.push({ text: `STK: ${prof.bank_line}` });
  return lines;
}

export function buildDoc(type, data, ds, info) {
  data = quoteForPrint(data, info);
  if (['hd_van_chuyen', 'de_nghi_tam_ung', 'doi_chieu_sl', 'doi_chieu_tt', 'de_nghi_tt', 'bao_gia'].includes(type)) return buildExtraDoc(type, data, ds, info);
  const prof = profileFor(ds, type, info); const cfg = ds.types[type]; const sep = cfg.sep;
  const N = (v) => fmtNum(v, sep);
  const font = ds.font || 'Arimo';
  const text = (k) => (cfg.text && cfg.text[k] !== undefined && cfg.text[k] !== null ? cfg.text[k] : DEFAULT_TEXTS[k]);
  const blocks = [];

  if (type === 'hoa_don' || type === 'don_dat_hang' || type === 'don_dat_hang_cn') {
    const o = data.o; const isInv = type === 'hoa_don';
    const g = goodsLines(type, data, info);
    blocks.push({ t: 'letterhead', logo: prof.logo, lines: headerLines(prof, { nameSize: 12 }), size: isInv ? 10.5 : 9, gap: isInv ? 2.5 : 2 });
    blocks.push({ t: 'title', text: isInv ? 'HÓA ĐƠN BÁN HÀNG' : 'ĐƠN ĐẶT HÀNG', size: 18, mt: 8 });
    blocks.push(P(dateLine(info[`date_${type}`]), { align: 'center', size: 9.5, mb: 10 }));
    const phone = info.recv_phone || o.customer_phone;
    if (isInv) {
      blocks.push(P([{ text: 'Khách hàng: ', b: true }, { text: `${o.customer_name}${o.customer_phone ? ' - ' + phoneFmt(o.customer_phone) : ''}`, b: true }], { size: 9.5 }));
      blocks.push(P(`Địa chỉ: ${info.recv_address || o.customer_address || ''}`, { size: 9.5 }));
      blocks.push(P(`SĐT: ${phone || ''}`, { size: 9.5, mb: 10 }));
    } else {
      blocks.push(P([{ text: `Bên đặt hàng (Bên A): ${o.customer_name}`, b: true }], { size: 10 }));
      blocks.push(P(`Địa chỉ: ${info.recv_address || o.customer_address || ''}`, { size: 10 }));
      blocks.push(P(`SĐT: ${phone || ''}`, { size: 10 }));
      blocks.push(P([{ text: `Bên nhận đặt hàng (Bên B): ${prof.legal_name || prof.name}`, b: true }], { size: 10 }));
      if (prof.address) blocks.push(P(`Địa chỉ: ${prof.address}`, { size: 10 }));
      if (prof.representative) blocks.push(P(`Người đại diện: ${prof.representative}`, { size: 10 }));
      if (prof.phone) blocks.push(P(`SĐT: ${prof.phone}`, { size: 10 }));
      blocks.push(P([{ text: 'I. TÊN HÀNG, SỐ LƯỢNG VÀ ĐƠN GIÁ', b: true }], { size: 10, mt: 6, mb: 4 }));
    }
    const head = isInv ? ['STT', 'Tên hàng', 'Số lượng', 'ĐVT', 'Đơn giá', 'Thành tiền'] : ['STT', 'Tên hàng', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền'];
    const widths = isInv ? [28, '*', 70, 52, 72, 80] : [28, '*', 44, 44, 72, 82];
    const body = g.map((l, i) => {
      const nameCell = { text: l.name, sub: l.sub };
      const q = { text: N(l.qty), align: 'center' }; const u = { text: l.unit, align: 'center' };
      return [{ text: String(i + 1), align: 'center' }, nameCell, ...(isInv ? [q, u] : [u, q]), { text: N(l.price), align: 'right' }, { text: N(l.total), align: 'right' }];
    });
    const goods = g.reduce((s, l) => s + l.total, 0);
    // Hóa đơn của 1 đợt giao chỉ tính hàng đợt đó, phần cọc trừ theo số đã khấu trừ; cả đơn thì tính theo đơn
    const perDel = isInv && !!data.d;
    const vat = perDel ? invoiceVat(data, goods) : Number(o.vat_total || 0);
    const ship = perDel ? Number(data.d.shipping_fee || 0) : Math.max(0, Number(o.order_total || 0) - Number(o.goods_total || 0) - vat);
    const disc = perDel ? 0 : Math.max(0, goods - Number(o.goods_total || 0));
    const ret = perDel ? invoiceReturned(data) : Number(o.returned_value || 0);
    const paid = perDel ? Number(data.d.deposit_used || 0) : Number(o.paid_net || 0);
    const sumRow = (label, v, bold) => [{ text: '' }, { text: label, colSpan: 4, align: 'right', b: bold }, {}, {}, {}, { text: N(v), align: 'right', b: bold }];
    const rows = [...body];
    let due;
    if (isInv) {
      rows.push([{ text: `Tổng cộng: ${boxText(info)} ${packLabel(g)}`, colSpan: 6, b: true }, {}, {}, {}, {}, {}]);
      const old = Number(info.old_debt || 0);
      const total = goods - disc + old + ship + vat - ret;
      due = total - paid;
      rows.push(sumRow('Tổng tiền hàng:', goods, true));
      if (disc > 0) rows.push(sumRow('Chiết khấu:', -disc));
      rows.push(sumRow('Nợ cũ:', old));
      if (Number(o.vat_rate) > 0) rows.push(sumRow(`VAT ${fmtNum(o.vat_rate)}%`, vat));
      rows.push(sumRow('Tiền vận chuyển', ship));
      if (ret > 0) rows.push(sumRow('Hàng trả lại', -ret));
      rows.push(sumRow('Tổng thanh toán', total));
      rows.push(sumRow(perDel ? 'Khấu trừ tiền cọc' : 'Đã thanh toán', paid));
      rows.push(sumRow('Còn thanh toán', due, true));
      rows.push([{ runs: [{ text: 'Bằng chữ:  ', b: true, i: true }, { text: moneyWords(due), i: true }], colSpan: 6 }, {}, {}, {}, {}, {}]);
    } else {
      due = goods - disc + ship + vat - ret - paid;
      rows.push(sumRow('Tổng tiền hàng:', goods, true));
      if (disc > 0) rows.push(sumRow('Chiết khấu:', -disc, true));
      if (Number(o.vat_rate) > 0) rows.push(sumRow(`VAT ${fmtNum(o.vat_rate)}%:`, vat, true));
      rows.push(sumRow('Tiền vận chuyển:', ship, true));
      if (ret > 0) rows.push(sumRow('Hàng trả lại:', -ret, true));
      rows.push(sumRow('Đặt cọc:', paid, true));
      rows.push(sumRow('Còn thanh toán:', due, true));
      rows.push([{ runs: [{ text: `Bằng chữ: ${moneyWords(due)}.`, b: true, i: true }], colSpan: 6 }, {}, {}, {}, {}, {}]);
      rows.push([{ runs: [{ text: `Ghi chú: ${info.note || ''}`, b: true, i: true }], colSpan: 6 }, {}, {}, {}, {}, {}]);
    }
    blocks.push({ t: 'table', widths, head: head.map((h) => ({ text: h, b: true, align: 'center' })), body: rows, size: 9.5 });
    if (isInv) {
      const notes = text('invoice_notes');
      if (notes && notes.trim()) {
        blocks.push(P([{ text: 'GHI CHÚ:', b: true }], { size: 11, mt: 14, mb: 2 }));
        for (const ln of notes.split('\n')) {
          const lead = (ln.match(/^\s*/)[0].length);
          blocks.push(P(runsOf(ln.trim()), { size: 8.2, indent: lead >= 4 ? 10 : lead >= 2 ? 4 : 0, lh: 1.1 }));
        }
      }
      blocks.push({ t: 'sign', cols: [{ title: 'Người mua hàng' }, { title: 'Người bán hàng' }], mt: 10, size: 9.5, space: 30 });
    } else {
      const ft = type === 'don_dat_hang_cn' ? (cfg.text?.order_footer ?? DEFAULT_TEXTS.order_footer_cn) : text('order_footer');
      if (ft) blocks.push(P([{ text: ft, b: true, i: true }], { align: 'center', size: 9.5, mt: 18 }));
    }
    return { font, blocks, filename: `${isInv ? 'hoa-don' : 'don-dat-hang'}_${perDel ? data.d.code : o.code}.pdf`, title: isInv ? 'Hóa đơn bán hàng' : 'Đơn đặt hàng', code: perDel ? data.d.code : o.code, due };
  }

  if (type === 'bien_ban') {
    const o = data.o; const g = goodsLines(type, data, info);
    blocks.push({ t: 'letterhead', logo: prof.logo, lines: headerLines(prof, { nameSize: 10.5, compactContact: true, bank: false }), size: 10, gap: 4, rule: true, centerTitle: true });
    blocks.push({ t: 'title', text: 'BIÊN BẢN BÀN GIAO HÀNG HÓA', size: 14, mt: 20, mb: 12 });
    blocks.push(P([{ text: `Hôm nay, ${dateLine(info.date_bien_ban, false)}`, i: true }, { text: `, tại ${info.place || ''}, chúng tôi gồm có:` }], { size: 11, lh: 1.35, mb: 3 }));
    const party = (label, name) => P([{ text: `${label}: ${String(name || '').toUpperCase()}`, b: true }], { size: 11, mt: 3 });
    blocks.push(party('A. BÊN GIAO HÀNG', prof.legal_name || prof.name));
    if (prof.address) blocks.push(P(`Địa chỉ: ${prof.address}`, { size: 11, mt: 3 }));
    blocks.push(P(`Đại diện giao hàng: ${info.handover_rep || ''}`, { size: 11, mt: 3 }));
    blocks.push(party('B. BÊN VẬN CHUYỂN', [info.driver_name, info.driver_phone && phoneFmt(info.driver_phone)].filter(Boolean).join(' - ') || '..............................................'));
    blocks.push(party('C. BÊN NHẬN HÀNG', info.recv_party || o.customer_name));
    blocks.push(P(`Địa chỉ: ${data.cust?.address || o.customer_address || ''}`, { size: 11, mt: 3 }));
    blocks.push(P('Bên giao bàn giao cho bên nhận lô hàng chi tiết như sau:', { size: 11, mt: 3, mb: 6 }));
    const rows = g.map((l, i) => [{ text: String(i + 1), align: 'center' }, l.note ? { text: l.name, sub: l.note } : { text: l.name }, { text: N(l.qty), align: 'center' }, { text: String(l.unit || '').toLowerCase(), align: 'center' }, { text: l.pack, align: 'center' }]);
    { const tk = totalKg(g); rows.push([{ text: `Tổng cộng: ${boxText(info)} ${packLabel(g)}${tk.kg > 0 ? ` · Tổng trọng lượng: ${fmtKg(tk.kg, sep)}${tk.missing ? ' (chưa gồm ' + tk.missing + ' mặt hàng chưa khai)' : ''}` : ''}`, colSpan: 5, align: 'right', b: true }, {}, {}, {}, {}]); }
    blocks.push({ t: 'table', widths: [30, '*', 58, 50, 150], head: ['STT', 'Tên hàng hoá', 'Số lượng', 'ĐVT', 'Quy cách đóng gói'].map((h) => ({ text: h, b: true, align: 'center' })), body: rows, size: 10.5, pad: 4 });
    blocks.push(P([{ text: `Địa chỉ giao hàng: ${info.recv_address || o.customer_address || ''}`, b: true }], { size: 11, mt: 6 }));
    blocks.push(P([{ text: `SĐT nhận hàng: ${[info.recv_phone && phoneFmt(info.recv_phone), info.recv_name].filter(Boolean).join(' - ')}`, b: true }], { size: 11, mt: 4 }));
    blocks.push(P(`Tình trạng hàng hóa: ${info.goods_condition || ''}`, { size: 11, mt: 4 }));
    for (const ln of String(text('handover_closing') || '').split('\n').filter(Boolean)) blocks.push(P(ln, { size: 11, mt: 4, lh: 1.35 }));
    blocks.push({ t: 'sign', cols: [{ title: 'ĐẠI DIỆN BÊN GIAO', name: info.handover_rep }, { title: 'LÁI XE', name: info.driver_name }, { title: 'ĐẠI DIỆN BÊN NHẬN' }], mt: 24, size: 11, upper: true, space: 56 });
    const code = data.d ? data.d.code : o.code;
    return { font, blocks, filename: `bien-ban-ban-giao_${code}.pdf`, title: 'Biên bản bàn giao', code };
  }

  if (type === 'phieu_xuat_kho') {
    const o = data.o; const g = goodsLines(type, data, info); const showPrice = cfg.show_price;
    blocks.push({ t: 'cols', cols: [{ width: '*', lines: [{ text: `Đơn vị: ${prof.legal_name || prof.name}`, b: true }, prof.address && { text: `Địa chỉ: ${prof.address}` }].filter(Boolean) },
      cfg.show_form ? { width: 220, align: 'center', lines: text('form_xuat').split('\n').map((t, i) => ({ text: t, b: i === 0, i: i > 0, size: i ? 8 : 9.5 })) } : null].filter(Boolean), size: 10 });
    blocks.push({ t: 'title', text: 'PHIẾU XUẤT KHO', size: 16, mt: 16 });
    blocks.push(P([{ text: dateLine(info.date_phieu_xuat_kho), i: true }], { align: 'center', size: 11 }));
    blocks.push(P(`Số: ${data.d ? data.d.code : o.code}`, { align: 'center', size: 11, mb: 10 }));
    blocks.push(P(`- Họ và tên người nhận hàng: ${info.recv_name || o.customer_name || ''}`, { size: 11, mt: 2 }));
    blocks.push(P(`- Địa chỉ (bộ phận): ${info.recv_address || o.customer_address || ''}`, { size: 11, mt: 2 }));
    blocks.push(P(`- Lý do xuất kho: Xuất bán theo đơn hàng ${o.code}${data.d ? `, phiếu giao ${data.d.code}` : ''}`, { size: 11, mt: 2 }));
    blocks.push(P(`- Xuất tại kho (ngăn lô): ${info.place || ''}`, { size: 11, mt: 2, mb: 8 }));
    const head = ['STT', 'Tên, nhãn hiệu, quy cách hàng hóa', 'Mã số', 'ĐVT', 'Số lượng', ...(showPrice ? ['Đơn giá', 'Thành tiền'] : [])];
    const widths = showPrice ? [26, '*', 52, 36, 56, 62, 76] : [30, '*', 70, 50, 70];
    const rows = g.map((l, i) => [{ text: String(i + 1), align: 'center' }, { text: l.name, sub: l.sub }, { text: l.sku || '', align: 'center' }, { text: l.unit, align: 'center' },
      { text: N(l.qty), align: 'right' }, ...(showPrice ? [{ text: N(l.price), align: 'right' }, { text: N(l.total), align: 'right' }] : [])]);
    const tq = g.reduce((s, l) => s + l.qty, 0); const tt = g.reduce((s, l) => s + l.total, 0);
    rows.push([{ text: '' }, { text: 'Cộng', b: true, align: 'center' }, { text: '' }, { text: '' }, { text: N(tq), align: 'right', b: true }, ...(showPrice ? [{ text: '' }, { text: N(tt), align: 'right', b: true }] : [])]);
    blocks.push({ t: 'table', widths, head: head.map((h) => ({ text: h, b: true, align: 'center' })), body: rows, size: 10, pad: 3 });
    if (showPrice) blocks.push(P(`- Tổng số tiền (viết bằng chữ): ${moneyWords(tt)}`, { size: 11, mt: 8 }));
    { const tk = totalKg(g); if (tk.kg > 0) blocks.push(P(`- Tổng trọng lượng: ${fmtKg(tk.kg, sep)}${tk.missing ? ` (chưa gồm ${tk.missing} mặt hàng chưa khai trọng lượng)` : ''}`, { size: 11, mt: showPrice ? 3 : 8 })); }
    blocks.push(P(`- Số chứng từ gốc kèm theo: ${info.attach || ''}`, { size: 11, mt: 3 }));
    blocks.push(P([{ text: dateLine(info.date_phieu_xuat_kho), i: true }], { align: 'right', size: 11, mt: 10 }));
    blocks.push({ t: 'sign', cols: [{ title: 'NGƯỜI LẬP BIỂU', note: '(Ký, họ tên)' }, { title: 'NGƯỜI NHẬN HÀNG', note: '(Ký, họ tên)' }, { title: 'THỦ KHO', note: '(Ký, họ tên)' },
      { title: String(prof.rep_title || 'Người đại diện').toUpperCase(), note: '(Ký, họ tên, đóng dấu)', name: prof.representative }], mt: 6, size: 9.5, upper: true, space: 52 });
    const code = data.d ? data.d.code : o.code;
    return { font, blocks, filename: `phieu-xuat-kho_${code}.pdf`, title: 'Phiếu xuất kho', code };
  }

  // Phiếu thu / chi
  const p = data.p; const thu = p.direction !== 'chi';
  blocks.push({ t: 'cols', cols: [{ width: '*', lines: [{ text: `Đơn vị: ${prof.legal_name || prof.name}`, b: true }, prof.address && { text: `Địa chỉ: ${prof.address}` }].filter(Boolean) },
    cfg.show_form ? { width: 220, align: 'center', lines: text(thu ? 'form_thu' : 'form_chi').split('\n').map((t, i) => ({ text: t, b: i === 0, i: i > 0, size: i ? 8 : 9.5 })) } : null].filter(Boolean), size: 10 });
  blocks.push({ t: 'title', text: thu ? 'PHIẾU THU' : 'PHIẾU CHI', size: 16, mt: 16 });
  blocks.push(P([{ text: dateLine(info.doc_date), i: true }], { align: 'center', size: 11 }));
  blocks.push(P(`Số: ${p.code}`, { align: 'center', size: 11, mb: 12 }));
  const who = thu ? 'người nộp tiền' : 'người nhận tiền';
  blocks.push(P(`Họ và tên ${who}: ${info.payer_name || ''}`, { size: 11, mt: 4 }));
  blocks.push(P(`Địa chỉ: ${info.payer_address || ''}`, { size: 11, mt: 4 }));
  blocks.push(P(`${thu ? 'Lý do nộp' : 'Lý do chi'}: ${info.reason || ''}`, { size: 11, mt: 4 }));
  blocks.push(P([{ text: 'Số tiền: ' }, { text: `${fmtNum(p.amount, sep)} đồng`, b: true }, { text: `  (Viết bằng chữ): ${moneyWords(p.amount)}` }], { size: 11, mt: 4 }));
  blocks.push(P(`Kèm theo: ${info.attach || '......'} chứng từ gốc.`, { size: 11, mt: 4 }));
  if (p.voided) blocks.push(P([{ text: 'PHIẾU ĐÃ HỦY', b: true }], { size: 12, mt: 6, color: '#b3261e' }));
  blocks.push(P([{ text: dateLine(info.doc_date), i: true }], { align: 'right', size: 11, mt: 10 }));
  blocks.push({ t: 'sign', cols: [{ title: String(prof.rep_title || 'Người đại diện').toUpperCase(), note: '(Ký, họ tên, đóng dấu)', name: prof.representative }, { title: 'NGƯỜI LẬP BIỂU', note: '(Ký, họ tên)' },
    { title: thu ? 'NGƯỜI NỘP TIỀN' : 'NGƯỜI NHẬN TIỀN', note: '(Ký, họ tên)', name: info.payer_name }, { title: 'THỦ QUỸ', note: '(Ký, họ tên)' }], mt: 6, size: 9.5, upper: true, space: 52 });
  blocks.push(P(`Đã nhận đủ số tiền (viết bằng chữ): ${moneyWords(p.amount)}`, { size: 11, mt: 10 }));
  return { font, blocks, filename: `${thu ? 'phieu-thu' : 'phieu-chi'}_${p.code}.pdf`, title: thu ? 'Phiếu thu' : 'Phiếu chi', code: p.code };
}
