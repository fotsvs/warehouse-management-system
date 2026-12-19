// Security helpers shared by the demo UI. Not a substitute for server-side authorization.
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
}
export function csvCell(value) {
  let text = String(value ?? '');
  // Neutralize formulas even after leading whitespace/control characters.
  if (/^[\s\u0000-\u001f]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/u.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
export function safeImageUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
export function mountImage(holder, value, onOpen) {
  const url = safeImageUrl(value);
  if (!holder || !url) return;
  const img = document.createElement('img');
  img.className = 'product-img';
  img.alt = 'Εικόνα προϊόντος';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => {
    const fallback = document.createElement('div');
    fallback.className = 'no-img'; fallback.textContent = '📦';
    img.replaceWith(fallback);
  }, { once: true });
  img.addEventListener('click', () => onOpen(url));
  holder.replaceWith(img);
  img.src = url;
}
const fields = {
  items: { strings: 'name code imageUrl supplier supplier2 unit category subcategory childcategory subchildcategory', numbers: 'stock minStock boxMultiplier' },
  workers: { strings: 'name', numbers: '' },
  history: { strings: 'worker item itemId quantityText reason destination timestamp type reversedBy reversedAtText', numbers: 'quantity createdAt delta reversedAt', booleans: 'reversed' },
  receipts: { strings: 'itemId item unit receivedBy source timestamp reversedBy reversedAtText', numbers: 'quantity boxes boxMultiplier createdAt reversedAt', booleans: 'reversed' },
  undos: { strings: 'undoneBy originalWorker kind item itemId quantityText destination reason originalTimestamp timestamp sourceId sourceCollection', numbers: 'quantity createdAt' },
  settings: { strings: '', numbers: '' }
};
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o) && [Object.prototype, null].includes(Object.getPrototypeOf(o));
const validKey = s => typeof s === 'string' && s.length > 0 && s.length <= 160 && !/[\/\u0000-\u001f]/.test(s) && !['__proto__','prototype','constructor'].includes(s);
export function validateBackup(data) {
  if (!plain(data)) throw Error('Invalid collections');
  let count = 0;
  for (const [collection, rows] of Object.entries(data)) {
    if (!own(fields,collection) || !plain(rows)) throw Error('Invalid collection');
    const spec = fields[collection];
    for (const [id, row] of Object.entries(rows)) {
      if (++count > 10000 || !validKey(id) || !plain(row)) throw Error('Invalid record');
      for (const [key, val] of Object.entries(row)) {
        const string = spec.strings.split(' ').filter(Boolean).includes(key);
        const number = spec.numbers.split(' ').filter(Boolean).includes(key);
        const bool = (spec.booleans || '').split(' ').filter(Boolean).includes(key);
        if (string ? typeof val !== 'string' || val.length > 4096 : number ? !Number.isSafeInteger(val) || (key !== 'delta' && val < 0) : bool ? typeof val !== 'boolean' : true) throw Error('Invalid field: ' + key);
        if (key === 'imageUrl' && val && !safeImageUrl(val)) throw Error('Invalid image');
      }
      if (collection === 'items' && (typeof row.name !== 'string' || !row.name.trim() || !Number.isSafeInteger(row.stock) || row.stock < 0 || !['cleaning','electrical'].includes(row.category))) throw Error('Invalid item');
      if (collection === 'workers' && (typeof row.name !== 'string' || !row.name.trim())) throw Error('Invalid worker');
      if (['history','receipts','undos'].includes(collection) && (typeof row.item !== 'string' || !Number.isSafeInteger(row.quantity) || row.quantity < 0)) throw Error('Invalid movement');
    }
  }
  return count;
}
