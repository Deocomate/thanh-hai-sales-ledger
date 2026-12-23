// Chứng từ dựng từ mẫu HTML (templates.js) → tệp PDF bằng pdfmake. Bản xem trước, In và Tải ảnh đều dùng chính tệp PDF này nên giống hệt nhau.
// Bộ chuyển chỉ cần hiểu tập thẻ mà trình sửa mẫu tạo ra: đoạn văn, chữ đậm/nghiêng/gạch, cỡ chữ, màu, bảng (gộp ô, độ rộng cột, có / không viền),
// ảnh, kẻ ngang, ngắt trang, danh sách. Phông Arimo (≈ Arial) và Tinos (≈ Times New Roman) – giấy phép Apache 2.0 – được nhúng nên chữ chọn / sao chép được.
import ArimoR from '../../assets/fonts/Arimo-Regular.ttf?url';
import ArimoB from '../../assets/fonts/Arimo-Bold.ttf?url';
import ArimoI from '../../assets/fonts/Arimo-Italic.ttf?url';
import ArimoBI from '../../assets/fonts/Arimo-BoldItalic.ttf?url';
import TinosR from '../../assets/fonts/TimesNewRoman-Regular.ttf?url';
import TinosB from '../../assets/fonts/TimesNewRoman-Bold.ttf?url';
import TinosI from '../../assets/fonts/TimesNewRoman-Italic.ttf?url';
import TinosBI from '../../assets/fonts/TimesNewRoman-BoldItalic.ttf?url';
import { pageSize, withBaseSize } from './templates.js';

const FONT_URLS = {
  Arimo: { normal: ArimoR, bold: ArimoB, italics: ArimoI, bolditalics: ArimoBI },
  Tinos: { normal: TinosR, bold: TinosB, italics: TinosI, bolditalics: TinosBI },
};
const cache = {};
let pdfMakeP = null;

function b64(buf) {
  const bytes = new Uint8Array(buf); let s = ''; const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
async function fontVfs(family) {
  if (!cache[family]) {
    cache[family] = (async () => {
      const vfs = {}; const def = {};
      await Promise.all(Object.entries(FONT_URLS[family]).map(async ([style, url]) => {
        const r = await fetch(url); if (!r.ok) throw new Error('Không tải được phông chữ');
        const name = `${family}-${style}.ttf`; vfs[name] = b64(await r.arrayBuffer()); def[style] = name;
      }));
      return { vfs, def };
    })().catch((e) => { delete cache[family]; throw e; });
  }
  return cache[family];
}

// ---------- Đơn vị và kiểu chữ ----------
const MM = 72 / 25.4;
// Phông Arimo / Tinos cao tự nhiên ≈ 1,15 cỡ chữ; CSS line-height tính theo cỡ chữ nên chia lại để PDF giãn dòng giống bản xem trước
const NATURAL_LH = 1.15;
function toPt(v, base = 10) {
  const m = String(v || '').trim().match(/^(-?[\d.]+)\s*(pt|px|mm|cm|em|rem|%)?$/i); if (!m) return null;
  const n = parseFloat(m[1]); const u = (m[2] || 'px').toLowerCase();
  return u === 'pt' ? n : u === 'px' ? n * 0.75 : u === 'mm' ? n * MM : u === 'cm' ? n * MM * 10 : u === 'em' || u === 'rem' ? n * base : u === '%' ? (n / 100) * base : null;
}
function styleOf(el) {
  const out = {}; const s = el.getAttribute?.('style'); if (!s) return out;
  for (const part of s.split(';')) { const i = part.indexOf(':'); if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim().replace(/\s*!important$/, ''); }
  return out;
}
const fontOf = (fam) => (/times|tinos|serif/i.test(fam) && !/sans-serif/i.test(fam) ? 'Tinos' : /arial|arimo|helvetica|sans/i.test(fam) ? 'Arimo' : null);
function colorOf(c) {
  if (!c) return undefined; const v = c.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(v)) return v.length === 4 ? '#' + [...v.slice(1)].map((x) => x + x).join('') : v.slice(0, 7);
  const m = v.match(/^rgba?\((\d+)\D+(\d+)\D+(\d+)/i); if (m) return '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('');
  return /^[a-z]+$/i.test(v) ? v : undefined;
}
// Kiểu chữ thừa hưởng: thẻ cha → con
function inherit(ctx, el) {
  const c = { ...ctx }; const tag = el.tagName; const st = styleOf(el);
  if (tag === 'STRONG' || tag === 'B') c.bold = true;
  if (tag === 'EM' || tag === 'I') c.italics = true;
  if (tag === 'U') c.decoration = 'underline';
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') c.decoration = 'lineThrough';
  if (tag === 'SUP') c.sup = true;
  if (tag === 'SUB') c.sub = true;
  if (tag === 'MARK') c.background = '#ffff00';
  if (st['font-size']) { const v = toPt(st['font-size'], ctx.fontSize); if (v) c.fontSize = v; }
  if (st['font-weight']) c.bold = /bold|[6-9]00/.test(st['font-weight']);
  if (st['font-style']) c.italics = /italic|oblique/.test(st['font-style']);
  if (st['text-decoration'] || st['text-decoration-line']) { const d = st['text-decoration'] || st['text-decoration-line']; c.decoration = /underline/.test(d) ? 'underline' : /line-through/.test(d) ? 'lineThrough' : undefined; }
  if (st.color) c.color = colorOf(st.color) ?? c.color;
  if (st['background-color'] && tag !== 'TD' && tag !== 'TH' && tag !== 'TABLE') c.background = colorOf(st['background-color']);
  if (st['font-family']) c.font = fontOf(st['font-family']) || c.font;
  if (st['line-height']) { const n = parseFloat(st['line-height']); if (n) c.lineHeight = /^[\d.]+$/.test(st['line-height']) ? n : (toPt(st['line-height'], c.fontSize) || n * c.fontSize) / c.fontSize; }
  if (st['text-align']) c.align = st['text-align'].replace('start', 'left').replace('end', 'right');
  return c;
}
const runOf = (text, c) => ({ text, bold: c.bold || undefined, italics: c.italics || undefined, decoration: c.decoration, fontSize: c.fontSize, color: c.color, background: c.background, font: c.font, sup: c.sup || undefined, sub: c.sub || undefined });
const isBlockTag = (t) => /^(P|DIV|H[1-6]|TABLE|UL|OL|LI|HR|BLOCKQUOTE)$/.test(t);
const okImage = (src) => /^data:image\/(png|jpe?g);base64,/i.test(src || '');

// Ảnh: độ rộng theo style / thuộc tính width (px → pt), không vượt quá chỗ trống
function imageOf(el, c, maxW) {
  const src = el.getAttribute('src'); if (!okImage(src)) return null;
  const st = styleOf(el); let w = toPt(st.width) || (el.getAttribute('width') ? Number(el.getAttribute('width')) * 0.75 : null);
  if (!w || w > maxW) w = Math.min(maxW, w || maxW);
  return { image: src, width: w, alignment: c.align };
}

// Nội dung chữ của một khối (đoạn văn): mảng run; ảnh nằm giữa chữ tách thành dòng riêng
function inlineParts(node, ctx, maxW, parts = [[]]) {
  for (const ch of node.childNodes) {
    if (ch.nodeType === 3) { const t = ch.nodeValue.replace(/[ \t\r\n]+/g, ' '); if (t) parts[parts.length - 1].push(runOf(t, ctx)); continue; }
    if (ch.nodeType !== 1) continue;
    if (ch.tagName === 'BR') { parts[parts.length - 1].push(runOf('\n', ctx)); continue; }
    if (ch.tagName === 'IMG') { const im = imageOf(ch, ctx, maxW); if (im) { parts.push(im, []); } continue; }
    if (isBlockTag(ch.tagName)) { parts.push({ block: ch }, []); continue; }
    inlineParts(ch, inherit(ctx, ch), maxW, parts);
  }
  return parts;
}
function marginOfEl(st, c) {
  const m = { l: toPt(st['margin-left'], c.fontSize) || 0, t: toPt(st['margin-top'], c.fontSize) || 0, r: toPt(st['margin-right'], c.fontSize) || 0, b: toPt(st['margin-bottom'], c.fontSize) || 0 };
  if (st['padding-left']) m.l += toPt(st['padding-left'], c.fontSize) || 0;
  return [m.l, m.t, m.r, m.b];
}
function paragraph(el, ctx, maxW) {
  const c = inherit(ctx, el); const st = styleOf(el); const margin = marginOfEl(st, c);
  const indent = toPt(st['text-indent'], c.fontSize) || 0;
  const out = [];
  for (const part of inlineParts(el, c, maxW - margin[0] - margin[2])) {
    if (Array.isArray(part)) {
      // Bỏ khoảng trắng đầu/cuối đoạn như trình duyệt
      while (part.length && part[0].text !== '\n' && !part[0].text.trim()) part.shift();
      if (part.length) part[0] = { ...part[0], text: part[0].text.replace(/^ +/, '') };
      if (part.length) out.push({ text: part, alignment: c.align || 'left', lineHeight: (c.lineHeight || 1.2) / NATURAL_LH, fontSize: c.fontSize, ...(indent ? { leadingIndent: indent } : {}) });
    } else if (part.block) out.push(...blockOf(part.block, c, maxW - margin[0] - margin[2]));
    else out.push(part);
  }
  // Đoạn trống vẫn chiếm một dòng (giống min-height trên bản xem trước)
  if (!out.length) out.push({ text: ' ', fontSize: c.fontSize, lineHeight: (c.lineHeight || 1.2) / NATURAL_LH });
  return [out.length === 1 ? { ...out[0], margin } : { stack: out, margin }];
}

// Bảng: độ rộng cột lấy từ <colgroup> (px); cột không ghi độ rộng là cột co giãn
function tableOf(el, ctx, maxW) {
  const c = inherit(ctx, el); const st = styleOf(el); const border = el.getAttribute('data-border') === '1' || el.getAttribute('border') === '1';
  const rows = [...el.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tfoot > tr, :scope > tr')];
  if (!rows.length) return [];
  let ncol = 0; for (const r of rows) ncol = Math.max(ncol, [...r.children].reduce((s, td) => s + (Number(td.getAttribute('colspan')) || 1), 0));
  const cols = [...el.querySelectorAll(':scope > colgroup > col')].map((col) => toPt(styleOf(col).width) || (col.getAttribute('width') ? Number(col.getAttribute('width')) * 0.75 : null));
  // Ô ghi data-colwidth / colwidth (trình soạn) khi không có colgroup
  if (!cols.length && rows[0]) for (const td of rows[0].children) { const w = String(td.getAttribute('colwidth') || '').split(',').map(Number); for (let i = 0; i < (Number(td.getAttribute('colspan')) || 1); i++) cols.push(w[i] ? w[i] * 0.75 : null); }
  while (cols.length < ncol) cols.push(null);
  cols.length = ncol;
  const padX = border ? 4 : 2; const padY = border ? 3 : 1;
  // Bản xem trước ghi lại vị trí bảng có viền ngoài cùng (kéo đường kẻ cột trên trang PDF)
  const track = border && ctx.track && !ctx.inCell ? ctx.track : null;
  const ti = track ? track.tables.push({ n: ncol }) - 1 : -1;
  const fixed = cols.filter(Boolean).reduce((s, w) => s + w, 0); const flex = cols.filter((w) => !w).length;
  // Bảng luôn rộng hết trang (giống CSS width:100%): toàn cột cố định thì chia theo tỷ lệ; tổng vượt trang thì thu nhỏ
  const scale = !flex || fixed > maxW - flex * 20 ? (maxW - flex * 20) / (fixed || 1) : 1;
  const widths = cols.map((w) => (w ? Math.max(8, w * scale - 2 * padX) : '*'));
  const innerW = (i, span) => { let w = 0; for (let k = i; k < i + span; k++) w += typeof widths[k] === 'number' ? widths[k] + 2 * padX : Math.max(20, (maxW - fixed * scale) / Math.max(flex, 1)); return w - 2 * padX; };
  const grid = rows.map(() => Array(ncol).fill(undefined)); let joins = null;
  rows.forEach((tr, ri) => {
    const rc = inherit(c, tr); let ci = 0;
    for (const td of tr.children) {
      while (ci < ncol && grid[ri][ci] !== undefined) ci++;
      if (ci >= ncol) break;
      const cs = Math.min(Number(td.getAttribute('colspan')) || 1, ncol - ci); const rs = Number(td.getAttribute('rowspan')) || 1;
      const tc = inherit(rc, td); const tst = styleOf(td); tc.inCell = true;
      if (td.tagName === 'TH') tc.bold = true;
      const stack = blocksOf(td, tc, innerW(ci, cs));
      const cell = { stack: stack.length ? stack : [{ text: '' }] };
      if (track) markFirstLeaf(cell.stack[0], `ct${ti}:${ri}:${ci}`); // mã phải khác nhau trong cả tệp
      if (cs > 1) cell.colSpan = cs; if (rs > 1) cell.rowSpan = rs;
      // Ô nối dọc (data-join): bỏ đường kẻ trên / dưới để các ô liền nhau trông như một ô gộp
      const jn = td.getAttribute('data-join') || ''; if (jn) cell.border = [true, !jn.includes('t'), true, !jn.includes('b')];
      if (jn) (joins ||= {})[`${ri}:${ci}`] = { jn, rep: td.hasAttribute('data-rep'), mid: /middle/.test(tst['vertical-align'] || ''), full: !!td.textContent.trim() };
      // pdfmake không canh giữa theo chiều dọc: ô gộp nhiều dòng canh giữa thì đẩy xuống nửa chiều cao các dòng một hàng chữ
      if (rs > 1 && /middle/.test(tst['vertical-align'] || '')) cell.margin = [0, ((Math.min(rs, rows.length - ri) - 1) * ((tc.fontSize || 10) * 1.2 + 2 * padY)) / 2, 0, 0];
      const bg = colorOf(tst['background-color'] || tst.background); if (bg) cell.fillColor = bg;
      for (let r = ri; r < Math.min(ri + rs, rows.length); r++) for (let k = ci; k < ci + cs; k++) grid[r][k] = (r === ri && k === ci) ? cell : {};
      ci += cs;
    }
  });
  const body = grid.map((r) => r.map((x) => x || {}));
  if (joins && border && ctx.fit && !ctx.inCell) splitJoins(body, joins, ctx.fit);
  // Dòng đầu toàn chữ đậm (tiêu đề cột) lặp lại khi bảng sang trang
  const first = rows[0]; const headerRows = border && rows.length > 2 && first.textContent.trim() && [...first.querySelectorAll('td,th')].every((td) => !td.textContent.trim() || td.tagName === 'TH' || td.querySelector('strong,b')) ? 1 : 0;
  const margin = marginOfEl(st, c);
  if (track) Object.assign(track.tables[ti], { cols: widths.every((w) => typeof w === 'number') ? widths.map((w) => w + 2 * padX) : null, left: margin[0], fontSize: c.fontSize || 10 });
  return [{ table: { widths, body, dontBreakRows: true, headerRows }, layout: border ? 'tplBorder' : 'tplPlain', margin, fontSize: c.fontSize }];
}

// Nhóm ô nối dọc (data-join) bị ngắt trang: dựng lần đầu chưa biết chỗ ngắt, nên ghi trang của từng hàng (qua một ô không nối dọc của hàng)
// rồi dựng lại với fit.breaks[bảng] = các hàng mở đầu trang mới. Khi đó mỗi phần của nhóm có đường kẻ đóng ở cuối trang / đầu trang sau,
// và ô data-rep (STT, ngày giao) ghi lại ở từng phần: ô canh giữa thì ở dòng giữa phần, còn lại ở dòng đầu phần.
const leafOf = (n) => { while (n && Array.isArray(n.stack) && n.stack.length) n = n.stack[0]; return n; };
const noIds = (n) => JSON.parse(JSON.stringify(n, (k, v) => (k === 'id' ? undefined : v)));
function splitJoins(body, joins, fit) {
  const t = fit.jseq++;
  body.forEach((row, ri) => {
    const c = row.find((x, ci) => x.stack && !joins[`${ri}:${ci}`] && String(leafOf(x)?.text ?? '').trim());
    const leaf = c && leafOf(c);
    if (leaf && !leaf.stack && !leaf.table) { leaf.id ||= `jr${t}:${ri}`; fit.rows.push({ t, ri, id: leaf.id }); }
  });
  const brk = new Set(String(fit.breaks[t] || '').split(',').filter(Boolean).map(Number));
  if (!brk.size) return;
  const ncol = body[0]?.length || 0;
  for (let ci = 0; ci < ncol; ci++) {
    for (let r0 = 0; r0 < body.length; r0++) {
      if (!joins[`${r0}:${ci}`]) continue;
      let r1 = r0; while (r1 + 1 < body.length && joins[`${r1 + 1}:${ci}`] && joins[`${r1}:${ci}`].jn.includes('b')) r1++;
      const parts = [[]];
      for (let r = r0; r <= r1; r++) { if (r > r0 && brk.has(r)) parts.push([]); parts[parts.length - 1].push(r); }
      if (parts.length > 1) {
        const src = [...Array(r1 - r0 + 1).keys()].map((k) => r0 + k).find((r) => joins[`${r}:${ci}`].full);
        // Ô không ghi lại (vd. tổng của nhóm) chỉ nằm ở phần có nó, canh giữa phần đó nếu là ô canh giữa
        const m = src !== undefined ? joins[`${src}:${ci}`] : null; const stack = m ? body[src][ci].stack : null;
        parts.forEach((p, pi) => {
          const at = m?.mid ? p[Math.floor((p.length - 1) / 2)] : p[0]; const show = m?.rep || p.includes(src);
          p.forEach((r, k) => {
            const cell = body[r][ci]; const b = cell.border || [true, true, true, true];
            cell.border = [b[0], k === 0 && pi > 0 ? true : b[1], b[2], k === p.length - 1 && pi < parts.length - 1 ? true : b[3]];
            if (stack) cell.stack = show && r === at ? noIds(stack) : [{ text: '' }];
          });
        });
      }
      r0 = r1;
    }
  }
}

// Gắn mã vào nút lá cuối cùng của một khối (đoạn, nhóm, bảng: ô đầu của hàng cuối)
function markLastLeaf(node, id) {
  let n = node;
  for (;;) {
    if (Array.isArray(n?.stack) && n.stack.length) n = n.stack[n.stack.length - 1];
    else if (n?.table?.body?.length) n = n.table.body[n.table.body.length - 1].find((c) => c && c.stack) || null;
    else break;
  }
  if (!n || n.table || n.ul || n.ol || n.canvas) return null;
  if (!n.id) n.id = id;
  return n.id;
}
// Gắn mã vào nút chữ / ảnh đầu tiên của ô (pdfmake chỉ ghi vị trí cho nút lá)
function markFirstLeaf(node, id) {
  let n = node;
  while (n && Array.isArray(n.stack) && n.stack.length) n = n.stack[0];
  if (n && !n.stack && !n.table && !n.ul && !n.ol && !n.canvas) n.id = id;
}

function blockOf(el, ctx, maxW) {
  const tag = el.tagName;
  if (tag === 'TABLE') return tableOf(el, ctx, maxW);
  if (tag === 'HR') {
    if (el.getAttribute('data-kind') === 'rule') return [{ canvas: [{ type: 'rect', x: 0, y: 0, w: maxW, h: 3, color: '#1f3864' }, { type: 'line', x1: 0, y1: 6, x2: maxW, y2: 6, lineWidth: 0.6, lineColor: '#8ea2c6' }], margin: [0, 0, 0, 8] }];
    const st = styleOf(el); const w = toPt((st['border-top'] || '').split(/\s+/)[0]) || 1;
    return [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: maxW, y2: 0, lineWidth: w, lineColor: colorOf((st['border-top'] || '').split(/\s+/)[2]) || '#000' }], margin: [0, 4, 0, 4] }];
  }
  if (tag === 'DIV' && el.hasAttribute('data-page-break')) return ctx.onePage ? [] : [{ text: '', pageBreak: 'after' }];
  if (tag === 'UL' || tag === 'OL') {
    const c = inherit(ctx, el);
    const items = [...el.children].filter((li) => li.tagName === 'LI').map((li) => { const s = blocksOf(li, inherit(c, li), maxW - 14); return s.length === 1 ? s[0] : { stack: s }; });
    return [{ [tag === 'UL' ? 'ul' : 'ol']: items, margin: [4, 0, 0, 0] }];
  }
  if (tag === 'IMG') { const im = imageOf(el, ctx, maxW); return im ? [im] : []; }
  if (/^(DIV|BLOCKQUOTE|LI)$/.test(tag) && [...el.childNodes].some((n) => n.nodeType === 1 && isBlockTag(n.tagName))) return blocksOf(el, inherit(ctx, el), maxW);
  return paragraph(el, ctx, maxW);
}
// Các khối con của một phần tử (thân trang, ô bảng, mục danh sách); chữ rời gom thành đoạn
function blocksOf(el, ctx, maxW) {
  const out = []; let loose = null;
  const flush = () => { if (loose) { out.push(...paragraph(loose, ctx, maxW)); loose = null; } };
  for (const ch of [...el.childNodes]) {
    if (ch.nodeType === 1 && isBlockTag(ch.tagName)) { flush(); out.push(...blockOf(ch, ctx, maxW)); continue; }
    if (ch.nodeType === 3 && !ch.nodeValue.trim()) continue;
    if (!loose) loose = el.ownerDocument.createElement('p');
    loose.appendChild(ch.cloneNode(true));
  }
  flush();
  return out;
}

const LAYOUTS = {
  tplBorder: { hLineWidth: () => 0.6, vLineWidth: () => 0.6, hLineColor: () => '#000', vLineColor: () => '#000', paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => 3, paddingBottom: () => 3 },
  tplPlain: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 2, paddingRight: () => 2, paddingTop: () => 1, paddingBottom: () => 1 },
};

// ---------- Khối chữ ký ----------
// Khối chữ ký là bảng không viền một hàng, ô có từ hai đoạn trống trở lên (chỗ ký). Hàng bảng không được ngắt nên khối thiếu chỗ một chút
// là cả khối sang trang mới, còn dòng "Hà Nội, ngày…" ngay trên bị bỏ lại trang trước. Gói dòng ngày (đoạn văn ngay trước) cùng khối chữ ký
// thành một khối không ngắt, rồi khi dàn trang thấy khối bị đẩy sang trang mới thì bớt dần dòng trống để ký (còn ít nhất một dòng; lề dưới
// trang vẫn còn chỗ ký) cho vừa trang trước. Bớt hết mà vẫn không vừa thì giữ nguyên số dòng trống và sang trang mới cả khối.
// Đoạn trống được dựng thành một khoảng trắng (dấu cách hoặc khoảng trắng không ngắt) để vẫn chiếm một dòng
const isBlank = (n) => n && typeof n.text === 'string' && !n.text.trim() && !n.stack;
// fit = { seq: số khối đã gặp, ks: số dòng trống muốn giữ của từng khối (theo thứ tự) }
function keepSignTogether(content, fit) {
  for (let i = content.length - 1; i >= 0; i--) {
    const t = content[i];
    const body = t?.table?.body;
    // Đơn đặt hàng công ty: dòng ngày là hàng đầu của chính bảng chữ ký (hai hàng) — giữ cả bảng trên một trang, không bớt chỗ ký
    if (body?.length === 2 && t.layout === 'tplPlain' && body[1].some((c) => Array.isArray(c?.stack) && c.stack.filter(isBlank).length >= 2)) {
      content[i] = { stack: [t], unbreakable: true }; return;
    }
    if (!body || t.layout !== 'tplPlain' || body.length !== 1) continue;
    const cells = body[0].filter((c) => Array.isArray(c?.stack));
    const most = Math.max(0, ...cells.map((c) => c.stack.filter(isBlank).length));
    if (most < 2) continue;
    const n = fit.seq++; const id = `sgn${n}`; const k = Math.min(fit.ks[n] ?? most, most);
    // Giữ k đoạn trống đầu tiên của mỗi ô (theo thứ tự), bỏ phần còn lại
    for (const c of cells) { let m = 0; c.stack = c.stack.filter((x) => !isBlank(x) || ++m <= k); }
    const prev = content[i - 1];
    const withDate = prev && !prev.table && !prev.pageBreak && (prev.text !== undefined || prev.stack);
    markFirstLeaf(withDate ? prev : cells[0]?.stack[0], id);
    // Nội dung ngay trước khối: khối nằm ở trang sau trang của nội dung này nghĩa là bị đẩy sang trang mới
    const before = content[withDate ? i - 2 : i - 1];
    const prevId = before ? markLastLeaf(before, `sgp${n}`) : null;
    content.splice(withDate ? i - 1 : i, withDate ? 2 : 1, { stack: withDate ? [prev, t] : [t], unbreakable: true });
    fit.found.push({ id, n, blanks: most, k, prevId });
    return;
  }
}
// Dựng tệp; khối chữ ký nào bị đẩy sang đầu trang mới thì bớt một dòng trống rồi dựng lại (pdfmake sửa định nghĩa khi dàn trang nên mỗi lần
// dựng lại định nghĩa từ đầu). make(fit) → định nghĩa; onNode: ghi vị trí các nút (bản xem trước); reset: xóa ghi của lần dựng trước
async function renderFitted(make, { onNode, reset, at: seen } = {}) {
  const ks = []; const done = new Set(); const breaks = []; let tries = 0;
  for (;;) {
    const fit = { seq: 0, ks, found: [], jseq: 0, breaks, rows: [] };
    const def = make(fit); const at = {};
    reset?.();
    def.pageBreakBefore = (node) => { if (node.id && node.startPosition) at[node.id] = node.startPosition.pageNumber; onNode?.(node); return false; };
    const blob = await pdfFromDef(def);
    let again = false;
    for (const g of fit.found) {
      const p = at[g.id]; const q = at[g.prevId]; if (done.has(g.n) || !p || !q) continue;
      if (p <= q) { done.add(g.n); continue; }
      // Bớt hết mà vẫn không vừa: trả lại đủ dòng trống, cả khối sang trang mới
      if (g.k > 1) ks[g.n] = g.k - 1; else { ks[g.n] = g.blanks; done.add(g.n); }
      again = true;
    }
    // Chỗ ngắt trang trong bảng có ô nối dọc: khác lần dựng trước thì dựng lại (giới hạn số lần phòng khi dao động)
    if (tries < 4) {
      const pages = {}; for (const r of fit.rows) if (at[r.id]) (pages[r.t] ||= []).push([r.ri, at[r.id]]);
      for (const [t, list] of Object.entries(pages)) {
        const key = list.filter(([, pg], i) => i && pg > list[i - 1][1]).map(([ri]) => ri).join(',');
        if (key !== (breaks[t] || '')) { breaks[t] = key; again = true; }
      }
      if (again) tries++;
    }
    if (!again) { if (seen) Object.assign(seen, at); return blob; }
  }
}

// ---------- Chân trang và số trang ----------
// Chứng từ từ hai trang trở lên: lề dưới rộng ít nhất chừng này (mm) và in "Trang 1/2" ở giữa chân trang. Chứng từ một trang giữ nguyên lề của mẫu
// (nới lề có thể đẩy khối chữ ký sang trang hai) và không đánh số.
const FOOT_MM = { A4: 25, A5: 18 };
const footOf = (doc) => FOOT_MM[doc.paper] || FOOT_MM.A4;
const docStart = (i) => `dst${i}`;
// Dựng thử để biết số trang, rồi dựng lại có chân trang rộng và số trang nếu cần. make(fit, foot) → định nghĩa.
// Tệp gộp nhiều chứng từ: mỗi chứng từ đánh số riêng từ 1; nới lề làm chứng từ một trang tràn sang trang hai thì giữ lề của mẫu, chỉ đánh số.
async function renderNumbered(make, docs, opts = {}) {
  const d0 = docs[0]; const numbered = !opts.onePage && !!pageSize(d0).h;
  let ranges = null; // [{ from, count }] theo từng chứng từ, lấy từ lần dựng trước
  const pass = async (foot) => {
    let total = 1; const at = {}; const use = ranges;
    const footer = (page, n) => {
      total = n;
      const g = use && [...use].reverse().find((x) => page >= x.from);
      if (!g || g.count < 2) return null;
      const h = Math.max(foot || 0, d0.margin?.bottom ?? 10) * MM;
      return { text: `Trang ${page - g.from + 1}/${g.count}`, alignment: 'center', fontSize: 10, color: '#000', margin: [0, Math.max(2, h * 0.45), 0, 0] };
    };
    const blob = await renderFitted((fit) => { const def = make(fit, foot); if (numbered) def.footer = footer; return def; }, { ...opts, at });
    const from = docs.map((_, i) => (i ? at[docStart(i)] : 1));
    const next = from.every(Boolean) ? from.map((f, i) => ({ from: f, count: (from[i + 1] || total + 1) - f })) : [{ from: 1, count: total }];
    const same = JSON.stringify(next) === JSON.stringify(use); ranges = next;
    return { blob, same };
  };
  let out = await pass(0);
  if (!numbered || ranges.every((g) => g.count < 2)) return out.blob;
  const single = ranges.map((g) => g.count < 2);
  let foot = footOf(d0);
  out = await pass(foot);
  if (ranges.some((g, i) => single[i] && g.count > 1)) { foot = 0; out = await pass(foot); }
  // Số trang in ra lấy từ lần dựng trước: lần này chia trang khác thì dựng thêm một lần với số đúng
  if (!out.same) out = await pass(foot);
  return out.blob;
}

// doc: { html, font, paper, orient, margin(mm), title, code } → định nghĩa pdfmake
// foot: lề dưới tối thiểu (mm)
// onePage: cả chứng từ trên một trang dài (xuất ảnh) — không chia trang, bỏ ngắt trang trong mẫu; track: ghi vị trí bảng (xem trước)
export function toPdfDef(doc, { onePage = false, track = null, fit = null, foot = 0 } = {}) {
  const size = pageSize(doc); const m = doc.margin || {};
  const W = size.w * MM; const marg = [m.left ?? 14, m.top ?? 10, m.right ?? 14, Math.max(m.bottom ?? 10, foot)].map((x) => x * MM);
  const body = new DOMParser().parseFromString(`<body>${withBaseSize(doc.html, doc.base)}</body>`, 'text/html').body;
  const fs = doc.base || 10;
  const paged = fit && !onePage && size.h;
  const content = blocksOf(body, { fontSize: fs, font: doc.font || 'Tinos', lineHeight: 1.2, onePage, track, fit: paged ? fit : null }, W - marg[0] - marg[2]);
  if (paged) keepSignTogether(content, fit);
  if (track) for (const t of track.tables) t.left = (t.left || 0) + marg[0];
  // Chữ ký kéo vào chứng từ: doc.signs = [{ img, page, x, y, w }] (pt, tính từ góc trên trái trang). Trang dài (ảnh) nối các trang
  // liền nhau theo phần nội dung nên lùi chữ ký trang sau xuống theo chiều cao vùng nội dung.
  const signs = (doc.signs || []).filter((x) => x.img);
  const bodyH = size.h ? size.h * MM - marg[1] - marg[3] : 0;
  const background = signs.length ? (page) => signs.filter((x) => onePage || x.page === page)
    .map((x) => ({ image: x.img, width: x.w, absolutePosition: { x: x.x, y: x.y + (onePage ? (x.page - 1) * bodyH : 0) } })) : undefined;
  return {
    background,
    pageSize: size.h && !onePage ? { width: W, height: size.h * MM } : { width: W, height: 'auto' }, pageMargins: marg, content,
    info: { title: `${doc.title} ${doc.code || ''}`.trim(), creator: 'Sổ bán hàng gốm sứ' },
    defaultStyle: { font: doc.font || 'Tinos', fontSize: fs, lineHeight: 1.2 / NATURAL_LH },
  };
}

// Một hoặc nhiều chứng từ → một tệp PDF; mỗi chứng từ bắt đầu ở trang mới (khổ giấy theo chứng từ đầu)
// onePage: mỗi chứng từ là một trang dài (xuất ảnh)
export async function pdfBlob(docOrList, { onePage = false } = {}) {
  const docs = Array.isArray(docOrList) ? docOrList : [docOrList];
  return renderNumbered((fit, foot) => {
    const def = toPdfDef(docs[0], { onePage, fit, foot });
    docs.slice(1).forEach((d, i) => {
      const { content } = toPdfDef(d, { onePage, fit });
      // Đánh dấu đầu chứng từ để biết nó bắt đầu ở trang nào (số trang riêng từng chứng từ)
      def.content.push({ text: '', pageBreak: 'after' }, { text: '\u00a0', id: docStart(i + 1), fontSize: 0.1, lineHeight: 0.1 }, ...content);
    });
    // Gộp nhiều chứng từ: không biết trang của từng chứng từ nên không đặt chữ ký
    if (docs.length > 1) { def.info.title = docs.map((d) => d.title).join(', ') + ' ' + (docs[0].code || ''); delete def.background; }
    return def;
  }, docs, { onePage });
}

// Bản xem trước: tệp PDF đúng như khi tải (onePage = như ảnh) kèm vị trí các bảng có viền trên từng trang (pt):
// tables[i] = { n, cols: [độ rộng cột kể cả lề ô], left, pages: { [số trang]: { top, bottom } } } — thứ tự như dataTables() của col-fit.js
export async function pdfPreview(doc, { onePage = false } = {}) {
  let track = null;
  const rows = [];
  // pdfmake gọi hàm này cho mọi nút sau khi dàn trang (mỗi lần dựng lại thì ghi lại từ đầu)
  const blob = await renderNumbered((fit, foot) => { track = { tables: [] }; return toPdfDef(doc, { onePage, track, fit, foot }); }, [doc], { onePage, reset: () => { rows.length = 0; },
    onNode: (node) => { if (node.id && node.startPosition && String(node.id).startsWith('ct')) rows.push([node.id, node.startPosition]); } });
  const seen = new Set();
  for (const [id, pos] of rows) {
    const [ti, ri] = id.slice(2).split(':').map(Number); const t = track.tables[ti]; if (!t) continue;
    const key = `${ti}:${ri}:${pos.pageNumber}`;
    const pg = (t.pages ||= {}); const cur = pg[pos.pageNumber] || (pg[pos.pageNumber] = { top: Infinity, bottom: 0 });
    cur.top = Math.min(cur.top, pos.top - 3.6);
    if (!seen.has(key)) { seen.add(key); cur.bottom = Math.max(cur.bottom, pos.top + t.fontSize * 1.25 + 3.6); }
  }
  return { blob, tables: track.tables };
}

// Định nghĩa pdfmake dựng sẵn (báo cáo tự vẽ) → tệp PDF, dùng chung phông Arimo / Tinos đã nhúng
export async function pdfFromDef(def, layouts = {}) {
  if (!pdfMakeP) pdfMakeP = import('pdfmake/build/pdfmake').then((m) => m.default || m);
  const [pdfMake, a, t] = await Promise.all([pdfMakeP, fontVfs('Arimo'), fontVfs('Tinos')]);
  return new Promise((resolve, reject) => {
    try {
      const d = pdfMake.createPdf(def, { ...LAYOUTS, ...layouts }, { Arimo: a.def, Tinos: t.def }, { ...a.vfs, ...t.vfs });
      // Phông đã nằm sẵn trong vfs nên dựng tài liệu đồng bộ được: lỗi cấu trúc ném ra ngay (vào catch) thay vì nằm trong
      // promise riêng của pdfmake — khi đó getBlob không bao giờ gọi lại và nút xuất PDF quay mãi
      if (!def.images && typeof d._createDoc === 'function' && typeof d._flushDoc === 'function') d._flushDoc(d._createDoc(), (buf) => resolve(d._bufferToBlob(buf)));
      else d.getBlob((b) => resolve(b));
    } catch (e) { reject(e instanceof Error ? e : new Error(String(e))); }
  });
}

// ---------- In ----------
// In chính tệp PDF (cùng cách chia trang với bản xem trước và tệp tải về) qua khung ẩn
export async function printDocs(docOrList) {
  const url = URL.createObjectURL(await pdfBlob(docOrList));
  await new Promise((resolve, reject) => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    f.onload = () => setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); resolve(); } catch (e) { reject(e); } }, 200);
    f.src = url; document.body.appendChild(f);
    // Hộp thoại in còn mở thì vẫn cần khung: dọn sau vài phút
    setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 300000);
  });
}
