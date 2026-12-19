import { collection, doc, runTransaction } from './mock-firebase.js';

function validStock(stock) {
  if (!Number.isSafeInteger(stock) || stock < 0) throw Error('NOSTOCK');
  return stock;
}
export async function recordMovement(db, itemId, delta, coll, log, { absolute = false } = {}) {
  if (!['history', 'receipts'].includes(coll) || !Number.isSafeInteger(delta) || !log || typeof itemId !== 'string' || !itemId) throw Error('INVALID');
  if (absolute ? (coll !== 'history' || log.type !== 'adjust' || delta < 0) :
      (delta === 0 || log.quantity !== Math.abs(delta) ||
       (coll === 'receipts' ? delta < 0 : (delta > 0) !== (log.type === 'add')) ||
       (coll === 'history' && log.type === 'adjust'))) throw Error('INVALID');
  if (Object.keys(log).some(k => ['reversed','reversedBy','reversedAt','reversedAtText','delta'].includes(k))) throw Error('INVALID');
  const itemRef = doc(db, 'items', itemId);
  const eventRef = doc(collection(db, coll));
  return runTransaction(db, async tx => {
    const snap = await tx.get(itemRef);
    if (!snap.exists()) throw Error('NOITEM');
    const before = validStock(snap.data().stock);
    const next = validStock(absolute ? delta : before + delta);
    if (absolute && next === before) return;
    tx.update(itemRef, { stock: next });
    tx.set(eventRef, { ...log, itemId, ...(absolute ? { delta: next - before, quantity: Math.abs(next - before), quantityText: String(next - before) } : {}), timestamp: new Date().toLocaleString('el-GR'), createdAt: Date.now() });
  });
}
// The selected name is only a demo identity, never an authenticated identity.
export async function reverseMovement(db, coll, id, actor, admin = false) {
  if (!['history', 'receipts'].includes(coll) || typeof actor !== 'string' || !actor.trim() || typeof id !== 'string' || !id) throw Error('INVALID');
  const srcRef = doc(db, coll, id);
  const undoRef = doc(collection(db, 'undos'));
  return runTransaction(db, async tx => {
    const src = await tx.get(srcRef);
    if (!src.exists() || src.data().reversed) throw Error('GONE');
    const entry = src.data();
    const owner = coll === 'receipts' ? entry.receivedBy : entry.worker;
    if (!admin && (actor !== owner || (coll === 'receipts' && entry.source !== 'tablet') || entry.type === 'adjust' || !Number.isFinite(entry.createdAt) || Date.now() - entry.createdAt > 48 * 3600000)) throw Error('OWNER');
    const itemRef = doc(db, 'items', entry.itemId);
    const item = await tx.get(itemRef);
    if (!item.exists()) throw Error('NOITEM');
    const qty = entry.quantity;
    if (!Number.isSafeInteger(qty) || qty <= 0) throw Error('INVALID');
    const kind = coll === 'receipts' ? 'receipt' : entry.type === 'adjust' ? 'adjust' : entry.type === 'add' ? 'add' : 'take';
    const delta = kind === 'adjust' ? -entry.delta : kind === 'take' ? qty : -qty;
    if (!Number.isSafeInteger(delta) || (kind === 'adjust' && Math.abs(entry.delta) !== qty)) throw Error('INVALID');
    const next = validStock(validStock(item.data().stock) + delta);
    const now = Date.now(), when = new Date(now).toLocaleString('el-GR');
    tx.update(itemRef, { stock: next });
    tx.update(srcRef, { reversed: true, reversedBy: actor, reversedAt: now, reversedAtText: when });
    tx.set(undoRef, { undoneBy: actor, originalWorker: owner || 'Admin', kind, item: entry.item, itemId: entry.itemId, quantity: qty, quantityText: entry.quantityText || String(qty), destination: entry.destination || '', reason: entry.reason || '', originalTimestamp: entry.timestamp || '', timestamp: when, createdAt: now, sourceId: id, sourceCollection: coll });
  });
}
export function movementError(error) {
  const messages = { NOSTOCK:'Δεν επαρκεί το απόθεμα ή η ποσότητα δεν είναι έγκυρη.', GONE:'Η κίνηση έχει ήδη αναιρεθεί ή δεν υπάρχει.', OWNER:'Αναίρεση μόνο από τον αρχικό εργαζόμενο (στο demo: επιλεγμένο όνομα).', NOITEM:'Το προϊόν δεν υπάρχει πια.' };
  return messages[error.message] || 'Η κίνηση δεν ολοκληρώθηκε. Παρακαλώ δοκιμάστε ξανά.';
}
