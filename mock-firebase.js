import { validateBackup } from "./security.js";
// mock-firebase.js — In-memory / localStorage Sandbox για το Portfolio Preview
// Δεν περιέχει κανένα πραγματικό API key ή σύνδεση σε εξωτερική βάση.

const STORAGE_KEY = 'portfolio_warehouse_demo_v1';
const AUTH_KEY = 'portfolio_warehouse_demo_auth';
const listeners = [];

const now = Date.now();
const min = 60 * 1000;
const hr = 60 * min;
const day = 24 * hr;

function fmt(ts) {
    return new Date(ts).toLocaleString('el-GR');
}

function defaultSeed() {
    return {
        workers: {
            'ΠΑΠΑΔΟΠΟΥΛΟΣ Γ.': { name: 'ΠΑΠΑΔΟΠΟΥΛΟΣ Γ.' },
            'ΚΩΝΣΤΑΝΤΙΝΟΥ Μ.': { name: 'ΚΩΝΣΤΑΝΤΙΝΟΥ Μ.' },
            'ΝΙΚΟΛΑΟΥ Δ.': { name: 'ΝΙΚΟΛΑΟΥ Δ.' },
            'ΓΕΩΡΓΙΟΥ Α.': { name: 'ΓΕΩΡΓΙΟΥ Α.' }
        },
        items: {
            'item-01': {
                name: 'Χλωρίνη Συμπυκνωμένη 4L',
                code: '100101',
                imageUrl: '',
                supplier: 'Alpha Clean',
                supplier2: 'ProSupply',
                stock: 18,
                unit: 'τμχ',
                minStock: 6,
                boxMultiplier: 4,
                category: 'cleaning',
                subcategory: 'Απολυμαντικά',
                childcategory: 'Χλωρίνες',
                subchildcategory: 'Γενικά'
            },
            'item-02': {
                name: 'Γάντια Νιτριλίου Μαύρα (L)',
                code: '100102',
                imageUrl: '',
                supplier: 'MedSafe',
                supplier2: '',
                stock: 4,
                unit: 'Πακέτα',
                minStock: 8,
                boxMultiplier: 10,
                category: 'cleaning',
                subcategory: 'Αναλώσιμα Προστασίας',
                childcategory: 'Γάντια',
                subchildcategory: 'Large'
            },
            'item-03': {
                name: 'Γάντια Νιτριλίου Μαύρα (M)',
                code: '100103',
                imageUrl: '',
                supplier: 'MedSafe',
                supplier2: '',
                stock: 15,
                unit: 'Πακέτα',
                minStock: 8,
                boxMultiplier: 10,
                category: 'cleaning',
                subcategory: 'Αναλώσιμα Προστασίας',
                childcategory: 'Γάντια',
                subchildcategory: 'Medium'
            },
            'item-04': {
                name: 'Χαρτί Χειρός Ζ-Fold (Κούτα)',
                code: '100104',
                imageUrl: '',
                supplier: 'PaperLine',
                supplier2: 'Alpha Clean',
                stock: 24,
                unit: 'Πακέτα',
                minStock: 10,
                boxMultiplier: 12,
                category: 'cleaning',
                subcategory: 'Χαρτικά',
                childcategory: 'Χειροπετσέτες',
                subchildcategory: 'Γενικά'
            },
            'item-05': {
                name: 'Σακούλες Απορριμμάτων 90x110',
                code: '100105',
                imageUrl: '',
                supplier: 'PlastPack',
                supplier2: '',
                stock: 3,
                unit: 'Συσκ.',
                minStock: 5,
                boxMultiplier: 0,
                category: 'cleaning',
                subcategory: 'Σακούλες',
                childcategory: 'Βαρέως Τύπου',
                subchildcategory: 'Γενικά'
            },
            'item-06': {
                name: 'Υγρό Πιάτων Επαγγελματικό 5L',
                code: '100106',
                imageUrl: '',
                supplier: 'Alpha Clean',
                supplier2: '',
                stock: 9,
                unit: 'τμχ',
                minStock: 4,
                boxMultiplier: 2,
                category: 'cleaning',
                subcategory: 'Καθαριστικά Κουζίνας',
                childcategory: 'Γενικά',
                subchildcategory: 'Γενικά'
            },
            'item-07': {
                name: 'Λάμπα LED E27 12W Ψυχρό',
                code: '200101',
                imageUrl: '',
                supplier: 'ElectroHellas',
                supplier2: 'VoltTech',
                stock: 22,
                unit: 'τμχ',
                minStock: 10,
                boxMultiplier: 10,
                category: 'electrical',
                subcategory: 'Φωτισμός',
                childcategory: 'Λαμπτήρες LED',
                subchildcategory: 'E27'
            },
            'item-08': {
                name: 'Ασφάλεια Αυτόματη 16A B-Curve',
                code: '200102',
                imageUrl: '',
                supplier: 'VoltTech',
                supplier2: '',
                stock: 3,
                unit: 'τμχ',
                minStock: 5,
                boxMultiplier: 0,
                category: 'electrical',
                subcategory: 'Πίνακες & Ασφάλειες',
                childcategory: 'Μικροαυτόματοι',
                subchildcategory: 'Γενικά'
            },
            'item-09': {
                name: 'Μονωτική Ταινία Μαύρη 19mm',
                code: '200103',
                imageUrl: '',
                supplier: 'ElectroHellas',
                supplier2: '',
                stock: 14,
                unit: 'τμχ',
                minStock: 6,
                boxMultiplier: 10,
                category: 'electrical',
                subcategory: 'Αναλώσιμα Εγκαταστάσεων',
                childcategory: 'Ταινίες',
                subchildcategory: 'Γενικά'
            },
            'item-10': {
                name: 'Καλώδιο NYM-J 3x2.5mm (Κουλούρα)',
                code: '200104',
                imageUrl: '',
                supplier: 'CableNet',
                supplier2: 'VoltTech',
                stock: 2,
                unit: 'Κούτες',
                minStock: 2,
                boxMultiplier: 0,
                category: 'electrical',
                subcategory: 'Καλώδια',
                childcategory: 'NYM-J',
                subchildcategory: 'Γενικά'
            }
        },
        history: {
            'hist-01': {
                worker: 'ΠΑΠΑΔΟΠΟΥΛΟΣ Γ.',
                item: 'Αναλώσιμα Προστασίας: Γάντια Νιτριλίου Μαύρα (L) (Γάντια - Large)',
                itemId: 'item-02',
                quantity: 2,
                quantityText: '2 Πακέτα',
                reason: '',
                destination: 'Έδρα',
                timestamp: fmt(now - 2 * hr),
                createdAt: now - 2 * hr
            },
            'hist-02': {
                worker: 'ΚΩΝΣΤΑΝΤΙΝΟΥ Μ.',
                item: 'Φωτισμός: Λάμπα LED E27 12W Ψυχρό (Λαμπτήρες LED - E27)',
                itemId: 'item-07',
                quantity: 10,
                quantityText: '1 Κούτες (10 τμχ)',
                reason: 'Αντικατάσταση φωτισμού αποθήκης Β',
                destination: 'Μεσολόγγι',
                timestamp: fmt(now - 6 * hr),
                createdAt: now - 6 * hr
            },
            'hist-03': {
                worker: 'ΝΙΚΟΛΑΟΥ Δ.',
                item: 'Απολυμαντικά: Χλωρίνη Συμπυκνωμένη 4L (Χλωρίνες)',
                itemId: 'item-01',
                quantity: 4,
                quantityText: '1 Κούτες (4 τμχ)',
                reason: '',
                destination: 'Έδρα',
                timestamp: fmt(now - 1 * day),
                createdAt: now - 1 * day
            },
            'hist-04': {
                worker: 'ΓΕΩΡΓΙΟΥ Α.',
                item: 'Αναλώσιμα Προστασίας: Γάντια Νιτριλίου Μαύρα (M) (Γάντια - Medium)',
                itemId: 'item-03',
                quantity: 1,
                quantityText: '+1 Πακέτα',
                reason: 'Επιστροφή κλειστού πακέτου',
                type: 'add',
                timestamp: fmt(now - 26 * hr),
                createdAt: now - 26 * hr
            },
            'hist-05': {
                worker: 'ΠΑΠΑΔΟΠΟΥΛΟΣ Γ.',
                item: 'Σακούλες: Σακούλες Απορριμμάτων 90x110 (Βαρέως Τύπου)',
                itemId: 'item-05',
                quantity: 3,
                quantityText: '3 Συσκ.',
                reason: '',
                destination: 'Μεσολόγγι',
                timestamp: fmt(now - 3 * day),
                createdAt: now - 3 * day
            }
        },
        receipts: {
            'rec-01': {
                itemId: 'item-01',
                item: 'Απολυμαντικά: Χλωρίνη Συμπυκνωμένη 4L',
                quantity: 12,
                unit: 'τμχ',
                boxes: 3,
                boxMultiplier: 4,
                receivedBy: 'ΚΩΝΣΤΑΝΤΙΝΟΥ Μ.',
                source: 'tablet',
                timestamp: fmt(now - 5 * hr),
                createdAt: now - 5 * hr
            },
            'rec-02': {
                itemId: 'item-07',
                item: 'Φωτισμός: Λάμπα LED E27 12W Ψυχρό',
                quantity: 20,
                unit: 'τμχ',
                boxes: 2,
                boxMultiplier: 10,
                receivedBy: 'Admin',
                source: 'admin',
                timestamp: fmt(now - 2 * day),
                createdAt: now - 2 * day
            },
            'rec-03': {
                itemId: 'item-04',
                item: 'Χαρτικά: Χαρτί Χειρός Ζ-Fold (Κούτα)',
                quantity: 24,
                unit: 'Πακέτα',
                boxes: 2,
                boxMultiplier: 12,
                receivedBy: 'ΠΑΠΑΔΟΠΟΥΛΟΣ Γ.',
                source: 'tablet',
                timestamp: fmt(now - 5 * day),
                createdAt: now - 5 * day
            }
        },
        undos: {
            'undo-01': {
                undoneBy: 'ΝΙΚΟΛΑΟΥ Δ.',
                originalWorker: 'ΝΙΚΟΛΑΟΥ Δ.',
                kind: 'take',
                item: 'Αναλώσιμα Εγκαταστάσεων: Μονωτική Ταινία Μαύρη 19mm (Ταινίες)',
                itemId: 'item-09',
                quantity: 2,
                quantityText: '2 τμχ',
                destination: 'Έδρα',
                reason: '',
                originalTimestamp: fmt(now - 8 * hr - 3 * min),
                timestamp: fmt(now - 8 * hr),
                createdAt: now - 8 * hr
            }
        },
        settings: {}
    };
}

function loadState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && parsed.items) return parsed;
        }
    } catch (e) {}
    const seed = defaultSeed();
    saveState(seed, false);
    return seed;
}

function saveState(state, broadcast = true) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
    if (broadcast) notifyAll();
}

let state = loadState();

window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
        state = loadState();
        notifyAll();
    }
    if (e.key === AUTH_KEY) {
        authListeners.forEach(cb => cb(isLoggedIn() ? { email: 'demo@portfolio.local', uid: 'demo-user' } : null));
    }
});

function genId(prefix = 'doc') {
    return `${prefix}-${globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)}`;
}

function buildSnapshot(colName, constraints = []) {
    const bucket = state[colName] || {};
    let entries = Object.entries(bucket).map(([id, data]) => ({ id, data: structuredClone(data) }));

    for (const c of constraints) {
        if (c.type === 'where') {
            entries = entries.filter(({ data }) => {
                const v = data[c.field];
                if (c.op === '==') return v === c.value;
                if (c.op === '!=') return v !== c.value;
                if (c.op === '>=') return v >= c.value;
                if (c.op === '>') return v > c.value;
                if (c.op === '<=') return v <= c.value;
                if (c.op === '<') return v < c.value;
                return true;
            });
        }
    }
    for (const c of constraints) {
        if (c.type === 'orderBy') {
            const dir = c.dir === 'desc' ? -1 : 1;
            entries.sort((a, b) => {
                const av = a.data[c.field] ?? 0;
                const bv = b.data[c.field] ?? 0;
                if (typeof av === 'string' && typeof bv === 'string') return dir * av.localeCompare(bv, 'el');
                return dir * ((av > bv ? 1 : 0) - (av < bv ? 1 : 0));
            });
        }
    }
    for (const c of constraints) {
        if (c.type === 'limit') {
            entries = entries.slice(0, c.n);
        }
    }

    const docs = entries.map(({ id, data }) => ({
        id,
        exists: () => true,
        data: () => structuredClone(data)
    }));

    return {
        empty: docs.length === 0,
        size: docs.length,
        docs,
        forEach(fn) { docs.forEach(fn); },
        docChanges() {
            return docs.map(d => ({ type: 'added', doc: d }));
        }
    };
}

function notifyAll() {
    listeners.forEach(l => {
        if (!l.active) return;
        const snap = buildSnapshot(l.colName, l.constraints);
        const prevIds = l.prevIds;
        const nextIds = new Set(snap.docs.map(d => d.id));
        const changes = [];
        snap.docs.forEach(d => {
            if (!prevIds.has(d.id)) changes.push({ type: 'added', doc: d });
        });
        l.prevIds = nextIds;
        snap.docChanges = () => changes;
        l.cb(snap);
    });
}

export function initializeApp(cfg) { return { name: '[DEFAULT]', options: cfg }; }
export function getFirestore() { return { _mock: true }; }
export function enableIndexedDbPersistence() { return Promise.resolve(); }

export function collection(_db, name) {
    return { _kind: 'collection', name };
}

export function doc(parent, id) {
    if (parent && parent._kind === 'collection') {
        return { _kind: 'doc', colName: parent.name, id: id || genId('doc') };
    }
    const colName = arguments[1];
    const docId = arguments[2] || genId('doc');
    return { _kind: 'doc', colName, id: docId };
}

export function where(field, op, value) { return { type: 'where', field, op, value }; }
export function orderBy(field, dir = 'asc') { return { type: 'orderBy', field, dir }; }
export function limit(n) { return { type: 'limit', n }; }

export function query(colRef, ...constraints) {
    return { _kind: 'query', name: colRef.name, constraints };
}

export function increment(n) { return { _op: 'increment', value: n }; }

function applyPatch(target, patch) {
    const out = { ...target };
    for (const [k, v] of Object.entries(patch)) {
        if (['__proto__','constructor','prototype'].includes(k)) throw Error('Invalid field');
        if (v && typeof v === 'object' && v._op === 'increment') {
            out[k] = (Number(out[k]) || 0) + Number(v.value);
        } else {
            out[k] = structuredClone(v);
        }
    }
    return out;
}

export function onSnapshot(target, cb) {
    const colName = target.name;
    const constraints = target.constraints || [];
    const entry = { colName, constraints, cb, active: true, prevIds: new Set() };
    listeners.push(entry);
    setTimeout(() => {
        if (!entry.active) return;
        const snap = buildSnapshot(colName, constraints);
        entry.prevIds = new Set(snap.docs.map(d => d.id));
        cb(snap);
    }, 30);
    return () => { entry.active = false; };
}

export async function getDocs(target) {
    return buildSnapshot(target.name, target.constraints || []);
}

// All mutations share an exclusive same-origin Web Lock (where available).
// Without Web Locks, serialize within this tab only; not a production database.
let mutationQueue = Promise.resolve();
const auditCollections = new Set(['history','receipts','undos']);
const reversalKeys = new Set(['reversed','reversedBy','reversedAt','reversedAtText']);
const allowedCollections = new Set(['items','workers','history','receipts','undos','settings']);
function assertRef(ref) {
    if (!allowedCollections.has(ref.colName) || typeof ref.id !== 'string' || !ref.id || ['__proto__','constructor','prototype'].includes(ref.id)) throw Error('Invalid document reference');
}
function applyOperation(draft, op) {
    const { docRef: ref } = op;
    assertRef(ref);
    const bucket = draft[ref.colName] ||= {};
    const existing = Object.hasOwn(bucket, ref.id) ? bucket[ref.id] : undefined;
    if (auditCollections.has(ref.colName)) {
        if (op.type === 'delete' || (op.type === 'set' && existing)) throw Error('AUDIT_IMMUTABLE');
        if (op.type === 'update') {
            if (ref.colName === 'undos' || !existing || existing.reversed ||
                Object.keys(op.patch).length !== reversalKeys.size ||
                Object.keys(op.patch).some(k => !reversalKeys.has(k)) ||
                op.patch.reversed !== true || typeof op.patch.reversedBy !== 'string' || !op.patch.reversedBy.trim() ||
                !Number.isSafeInteger(op.patch.reversedAt) || op.patch.reversedAt < 0 ||
                typeof op.patch.reversedAtText !== 'string') throw Error('AUDIT_IMMUTABLE');
        }
    }
    if (op.type === 'delete') { delete bucket[ref.id]; return; }
    if (op.type === 'update' && !existing) throw Error('Document missing');
    const next = op.type === 'set' ? structuredClone(op.data) : applyPatch(existing, op.patch);
    if (ref.colName === 'items' && (!Number.isSafeInteger(next.stock) || next.stock < 0)) throw Error('NOSTOCK');
    validateBackup({ [ref.colName]: { [ref.id]: next } });
    Object.defineProperty(bucket, ref.id, { value: next, enumerable: true, writable: true, configurable: true });
}
async function mutate(fn) {
    const work = async () => {
        const raw = localStorage.getItem(STORAGE_KEY);
        const draft = structuredClone(raw ? JSON.parse(raw) : state);
        const result = await fn(draft);
        // Persist first; never claim success if storage failed.
        localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
        state = draft;
        try { notifyAll(); } catch (e) { console.error('Demo rendering error', e); }
        return result;
    };
    if (globalThis.navigator?.locks) return navigator.locks.request(STORAGE_KEY, work);
    const pending = mutationQueue.then(work);
    mutationQueue = pending.catch(() => {});
    return pending;
}
export async function addDoc(colRef, data) {
    const ref = doc(colRef);
    await setDoc(ref, data);
    return { id: ref.id };
}
export async function setDoc(docRef, data) {
    return mutate(draft => applyOperation(draft, { type:'set', docRef, data }));
}
export async function updateDoc(docRef, patch) {
    if (auditCollections.has(docRef.colName)) throw Error('AUDIT_IMMUTABLE');
    return mutate(draft => applyOperation(draft, { type:'update', docRef, patch }));
}
export async function deleteDoc(docRef) {
    return mutate(draft => applyOperation(draft, { type:'delete', docRef }));
}
export function writeBatch() {
    const ops = [];
    return {
        set(docRef, data) { ops.push({ type:'set', docRef, data }); },
        update(docRef, patch) { ops.push({ type:'update', docRef, patch }); },
        delete(docRef) { ops.push({ type:'delete', docRef }); },
        commit() { return mutate(draft => { if (ops.some(op => op.type === 'update' && auditCollections.has(op.docRef.colName))) throw Error('AUDIT_IMMUTABLE'); for (const op of ops) applyOperation(draft, op); }); }
    };
}
export async function runTransaction(_db, updateFn) {
    return mutate(async draft => {
        const staged = [];
        const tx = {
            async get(ref) {
                assertRef(ref);
                const bucket = draft[ref.colName] || {};
                const raw = Object.hasOwn(bucket, ref.id) ? bucket[ref.id] : undefined;
                return { id:ref.id, exists:() => raw !== undefined, data:() => structuredClone(raw) };
            },
            set(docRef,data) { staged.push({type:'set',docRef,data}); },
            update(docRef,patch) { staged.push({type:'update',docRef,patch}); },
            delete(docRef) { staged.push({type:'delete',docRef}); }
        };
        const result = await updateFn(tx);
        // Validate reversals against the original draft before any staged write.
        for (const op of staged) {
            if (op.type !== 'update' || !auditCollections.has(op.docRef.colName)) continue;
            const original = draft[op.docRef.colName]?.[op.docRef.id];
            const undo = staged.filter(u => u.type === 'set' && u.docRef.colName === 'undos' &&
                u.data.sourceCollection === op.docRef.colName && u.data.sourceId === op.docRef.id &&
                u.data.undoneBy === op.patch.reversedBy && u.data.itemId === original?.itemId &&
                u.data.quantity === original?.quantity);
            const stock = staged.filter(u => u.docRef.colName === 'items' && u.docRef.id === original?.itemId);
            const before = draft.items?.[original?.itemId]?.stock;
            const delta = op.docRef.colName === 'receipts' || original?.type === 'add' ? -original?.quantity :
                original?.type === 'adjust' ? -original?.delta : original?.quantity;
            if (undo.length !== 1 || stock.length !== 1 || stock[0].type !== 'update' ||
                !Number.isSafeInteger(before) || !Number.isSafeInteger(delta) ||
                stock[0].patch.stock !== before + delta) throw Error('AUDIT_IMMUTABLE');
        }
        for (const op of staged) applyOperation(draft,op);
        return result;
    });
}

const authListeners = [];
function isLoggedIn() {
    return sessionStorage.getItem(AUTH_KEY) !== 'logged_out';
}

export function getAuth() { return { _mockAuth: true }; }

export function onAuthStateChanged(_auth, cb) {
    authListeners.push(cb);
    setTimeout(() => {
        cb(isLoggedIn() ? { email: 'demo@portfolio.local', uid: 'demo-user' } : null);
    }, 10);
    return () => {
        const idx = authListeners.indexOf(cb);
        if (idx >= 0) authListeners.splice(idx, 1);
    };
}

export async function signInWithEmailAndPassword(_auth, email, password) {
    if (!email || !password) throw new Error('auth/invalid-credential');
    sessionStorage.setItem(AUTH_KEY, 'logged_in');
    const user = { email, uid: 'demo-user' };
    authListeners.forEach(cb => cb(user));
    return { user };
}

export async function signOut() {
    sessionStorage.setItem(AUTH_KEY, 'logged_out');
    authListeners.forEach(cb => cb(null));
}

window.resetPortfolioDemo = function() {
    return mutate(draft => { Object.assign(draft, defaultSeed()); });
};
