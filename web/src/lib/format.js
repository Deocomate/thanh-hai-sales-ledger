// Số hiển thị dạng 1,000,000 (dấu phẩy ngăn hàng nghìn, dấu chấm thập phân) — giống mẫu hóa đơn của cửa hàng
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

// Thiết lập "Định dạng tiền tệ": hiển thị giá với tối đa 0–2 chữ số thập phân
let nfm = nf; let dec = 0;
export function setPriceDecimals(n) { const d = [0, 1, 2].includes(Number(n)) ? Number(n) : 0; if (d !== dec) { dec = d; nfm = d ? new Intl.NumberFormat('en-US', { maximumFractionDigits: d }) : nf; } }
export const money = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? '—' : dec ? nfm.format(Number(v)) : nf.format(Math.round(Number(v))));
export const moneyD = (v) => (v === null || v === undefined || v === '' ? '—' : nf.format(Math.round(Number(v))) + ' đ');
export const qty = (v) => (v === null || v === undefined || v === '' ? '—' : nf2.format(Number(v)));
export const pct = (v) => (v === null || v === undefined ? '—' : nf2.format(Number(v) * 100) + '%');
export const short = (v) => {
  if (v === null || v === undefined) return '—';
  const n = Number(v), a = Math.abs(n);
  if (a >= 1e9) return nf2.format(n / 1e9) + ' tỷ';
  if (a >= 1e6) return nf2.format(Math.round(n / 1e5) / 10) + ' tr';
  if (a >= 1e3) return nf.format(Math.round(n / 1e3)) + 'k';
  return nf.format(n);
};

export function dmy(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, dd] = s.split('-');
  return dd && m && y ? `${dd}/${m}/${y}` : s;
}
export function dmyhm(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
// Ngày nghiệp vụ (ngày bán, ngày trả…) kèm giờ lập phiếu khi phiếu được lập đúng ngày đó; lập bù / nhập lại sau thì chỉ hiện ngày,
// để cột "Thời gian" không bao giờ hiện ngày sửa / ngày nhập liệu thay cho ngày bán.
export function dayTime(date, ts) {
  if (!date) return dmyhm(ts);
  const t = ts ? dmyhm(ts) : '';
  return t.startsWith(dmy(date)) ? t : dmy(date);
}

// Ngày theo giờ Việt Nam, dạng yyyy-mm-dd
export function todayVN() {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export function monthStart(iso) { return iso.slice(0, 8) + '01'; }
export function monthEnd(iso) {
  const d = new Date(iso.slice(0, 8) + '01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10);
}
export function addMonths(iso, n) {
  const d = new Date(iso.slice(0, 8) + '01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10);
}
export const monthLabel = (iso) => `T${Number(iso.slice(5, 7))}/${iso.slice(0, 4)}`;

// Đọc số người dùng gõ: "1.500.000", "1,5tr", "200k"
export function parseNum(s) {
  if (s === null || s === undefined) return null;
  if (typeof s === 'number') return s;
  let t = String(s).trim().toLowerCase().replace(/\s|đ|vnd/g, '');
  if (t === '') return null;
  let mul = 1;
  if (/(tr|triệu)$/.test(t)) { mul = 1e6; t = t.replace(/(tr|triệu)$/, ''); }
  else if (/(k|nghìn|ngàn)$/.test(t)) { mul = 1e3; t = t.replace(/(k|nghìn|ngàn)$/, ''); }
  else if (/tỷ$/.test(t)) { mul = 1e9; t = t.replace(/tỷ$/, ''); }
  if (mul > 1) t = t.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else t = t.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n * mul : NaN;
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
}));

export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
// Tìm theo từng từ, không phân biệt dấu và thứ tự: "ngoi xanh" khớp "Ngói âm dương xanh"
export const match = (text, q) => {
  if (!q) return true;
  const t = norm(text);
  return norm(q).split(/\s+/).every((w) => !w || t.includes(w));
};

// Tên hàng gọn: bỏ thông số ghi sau tên (" - L180 x W190 x D8 - 1.34", " - 15.5v/m2; 2.3v/md"); số nằm trong tên (15x44, 25cm) giữ nguyên.
const SPEC_TAIL = /\s+[-–]\s+(?:[LWHDRØ]\s?\d|\d+(?:[.,]\d+)?\s*(?:$|[-–;]|(?:v|viên|kg)(?:\s*\/|\s*$))).*$/iu;
export const plainName = (name) => String(name || '').replace(SPEC_TAIL, '').trim();

// Tìm và xếp theo độ khớp (như KiotViet): lọc giống match(), rồi đưa món khớp sát nhất lên đầu TRƯỚC khi cắt bớt.
// keys(x) = { codes: [mã, SKU, mã vạch, SĐT…], name, text: các chữ khác chỉ dùng để lọc }.
// Thứ tự: mã trùng hẳn → mã bắt đầu bằng → tên trùng → tên bắt đầu bằng → cụm từ ở đầu một từ trong tên
// → mọi từ là đầu một từ trong tên → cụm từ giữa tên → mã chứa → còn lại; cùng mức thì tên ngắn hơn trước.
export function searchRank(list, q, keys, limit = Infinity) {
  const items = list || [];
  const qn = norm(q).trim().replace(/\s+/g, ' ');
  if (!qn) return limit === Infinity ? items : items.slice(0, limit);
  const words = qn.split(' ');
  const scored = [];
  items.forEach((x, i) => {
    const k = keys(x);
    const codes = (k.codes || []).filter((c) => c !== null && c !== undefined && c !== '').map((c) => norm(c).trim());
    const name = norm(k.name).trim().replace(/\s+/g, ' ');
    const all = `${codes.join(' ')} ${name} ${norm(k.text || '')}`;
    if (!words.every((w) => all.includes(w))) return;
    const nameWords = name.split(/[^a-z0-9]+/).filter(Boolean);
    const score = codes.some((c) => c === qn) ? 0
      : codes.some((c) => c.startsWith(qn)) ? 1
        : name === qn ? 2
          : name.startsWith(qn) ? 3
            : ` ${name}`.includes(` ${qn}`) ? 4
              : words.every((w) => nameWords.some((nw) => nw.startsWith(w))) ? 5
                : name.includes(qn) ? 6
                  : codes.some((c) => c.includes(qn)) ? 7 : 8;
    scored.push([score, name.length, i, x]);
  });
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return (limit === Infinity ? scored : scored.slice(0, limit)).map((r) => r[3]);
}

// Quy cách hàng hóa: bỏ phần trùng lặp (vd. chất liệu và màu cùng là "Gốm đỏ" → chỉ ghi một lần)
export const specText = (s) => { const seen = new Set(); return String(s || '').split(',').filter((x) => { const k = x.trim().toLowerCase(); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; }).join(',').trim(); };
