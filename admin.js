import { recordMovement, reverseMovement, movementError } from "./inventory.js";
import { esc, csvCell, safeImageUrl, mountImage, validateBackup } from "./security.js";
import { initializeApp, getFirestore, collection, onSnapshot, doc, updateDoc, increment, addDoc, deleteDoc, setDoc, getDocs, query, orderBy, limit, where, writeBatch, runTransaction, enableIndexedDbPersistence } from "./mock-firebase.js";

        const app = initializeApp({});
        const db = getFirestore(app);
        
        enableIndexedDbPersistence(db).catch((err) => { console.warn("Offline persistence issue:", err); });

        const logoutBtn = document.getElementById('logout-btn');

        const cleaningContainer = document.getElementById('cleaning-container');
        const electricalContainer = document.getElementById('electrical-container');
        const historyContainer = document.getElementById('history-container');
        const workersListContainer = document.getElementById('workers-list-container');
        
        const categorySelect = document.getElementById('new-category');
        const cleaningWrapper = document.getElementById('group-cleaning-wrapper');
        const electricalWrapper = document.getElementById('group-electrical-wrapper');
        const subcleaningSelect = document.getElementById('subcategory-cleaning');
        const newCleaningText = document.getElementById('new-cleaning-text');
        const subelectricalSelect = document.getElementById('subcategory-electrical');
        const newElectricalText = document.getElementById('new-electrical-text');
        const workerInputName = document.getElementById('worker-input-name');
        const addWorkerBtn = document.getElementById('add-worker-btn');
        
        let unsubscribeWorkers, unsubscribeItems, unsubscribeHistory, unsubscribeConsumption, unsubscribeReceipts, unsubscribeUndos, backupTimer;
        let consumptionChartInstance = null;
        let globalHistoryLogs = [];
        let currentDestFilter = 'all';
        let lowStockMode = false; 
        let globalItemsData = []; 
        let isItemsLoaded = false;

        function getAllItemIds(node) {
            let ids = [];
            if (node.items && node.items.length > 0) ids = ids.concat(node.items.map(i => i.id));
            if (node.children) Object.values(node.children).forEach(childNode => { ids = ids.concat(getAllItemIds(childNode)); });
            return ids;
        }

        const imageModal = document.getElementById('image-modal');
        const enlargedImg = document.getElementById('enlarged-img');
        const closeImageBtn = document.getElementById('close-image-btn');

        function openImageModal(url) {
            const safe = safeImageUrl(url); if (!safe) return; enlargedImg.src = safe;
            imageModal.style.display = 'flex';
        }

        closeImageBtn.addEventListener('click', () => {
            imageModal.style.display = 'none';
            enlargedImg.src = '';
        });

        imageModal.addEventListener('click', (e) => {
            if (e.target === imageModal) {
                imageModal.style.display = 'none';
                enlargedImg.src = '';
            }
        });

        function requestNotificationPermission() {
            if ('Notification' in window && Notification.permission === 'default') {
                Notification.requestPermission();
            }
        }

        function playNotificationSound() {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const oscillator = ctx.createOscillator();
                const gainNode = ctx.createGain();
                oscillator.connect(gainNode);
                gainNode.connect(ctx.destination);
                oscillator.type = 'sine';
                oscillator.frequency.setValueAtTime(880, ctx.currentTime);
                gainNode.gain.setValueAtTime(0.3, ctx.currentTime);
                gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
                oscillator.start();
                oscillator.stop(ctx.currentTime + 0.6);
            } catch (e) {}
        }


        const undoVerbs = { adjust: 'διόρθωσε', take: 'πήρε', add: 'πρόσθεσε', receipt: 'παρέλαβε' };

        function showUndoNotification(u) {
            playNotificationSound();
            if ('Notification' in window && Notification.permission === 'granted') {
                const notif = new Notification('↩️ Αναίρεση από Tablet', {
                    body: `${u.undoneBy} αναίρεσε: ${u.originalWorker} ${Object.hasOwn(undoVerbs,u.kind) ? undoVerbs[u.kind] : ''} ${u.quantityText}\n${u.item}`,
                    tag: 'stock-undo-' + Date.now()
                });
                setTimeout(() => notif.close(), 8000);
            }
        }

        function renderUndosList(undos) {
            const container = document.getElementById('undos-container');
            container.innerHTML = '';
            if (undos.length === 0) { container.innerHTML = '<div style="color: #94a3b8; font-size: 14px; text-align: center;">Δεν έχουν γίνει αναιρέσεις.</div>'; return; }
            undos.forEach(u => {
                const div = document.createElement('div'); div.className = 'undo-log-row';
                const dest = u.destination ? ` · ${u.destination === 'Μεσολόγγι' ? '🚚' : '🏢'} ${esc(u.destination)}` : '';
                const reason = u.reason ? ` · 📝 ${esc(u.reason)}` : '';
                div.innerHTML = `
                    <div class="undo-log-main">
                        <div><span class="undo-badge">↩️ ΑΝΑΙΡΕΣΗ</span><span class="history-worker">${esc(u.undoneBy)}</span> αναίρεσε</div>
                        <div class="undo-orig">${esc(u.originalWorker)} ${Object.hasOwn(undoVerbs,u.kind) ? undoVerbs[u.kind] : ''} <b>${esc(u.quantityText)}</b> — ${esc(u.item)}${dest}${reason}</div>
                        <div class="undo-orig">Αρχική κίνηση: ${esc(u.originalTimestamp)}</div>
                    </div>
                    <span class="history-time" style="flex-shrink:0;">${esc(u.timestamp)}</span>
                `;
                container.appendChild(div);
            });
        }

        const BACKUP_COLLECTIONS = ['items', 'workers', 'history', 'receipts', 'undos', 'settings'];
        const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

        async function downloadBackup() {
            const out = {};
            for (const name of BACKUP_COLLECTIONS) {
                const snap = await getDocs(collection(db, name));
                out[name] = {};
                snap.forEach(d => { out[name][d.id] = d.data(); });
            }
            const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), collections: out }, null, 1)], { type: 'application/json' });
            const fileName = `backup-${localDay()}.json`;
            if (window.showSaveFilePicker) {
                try {
                    const handle = await window.showSaveFilePicker({ suggestedName: fileName, types: [{ description: 'Αρχείο backup', accept: { 'application/json': ['.json'] } }] });
                    const writable = await handle.createWritable();
                    await writable.write(blob); await writable.close();
                } catch (err) {
                    if (err && err.name === 'AbortError') return;
                    throw err;
                }
            } else {
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = fileName;
                document.body.appendChild(a); a.click(); document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 5000);
            }
            try { localStorage.setItem('lastLocalBackupDay', localDay()); localStorage.setItem('lastLocalBackupTs', String(Date.now())); } catch (e) {}
            refreshBackupPill();
        }

        document.getElementById('backup-banner').addEventListener('click', async () => {
            try { await downloadBackup(); } catch (e) { alert('⚠️ Το backup δεν κατέβηκε. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.'); }
        });

        function refreshBackupPill() {
            const banner = document.getElementById('backup-banner');
            let ts = 0;
            try { ts = Number(localStorage.getItem('lastLocalBackupTs') || 0); } catch (e) {}
            if (!ts) {
                banner.className = 'info'; banner.textContent = '💾 Backup: —';
                banner.title = 'Δεν έχει γίνει ακόμα backup σε αυτόν τον υπολογιστή. Πατήστε για backup (θα επιλέξετε πού να αποθηκευτεί).';
                return;
            }
            const hours = (Date.now() - ts) / 3600000;
            const whenTxt = new Date(ts).toLocaleString('el-GR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
            if (hours <= 30) {
                banner.className = 'ok'; banner.textContent = '✅ Backup';
                banner.title = `Τελευταίο backup: ${whenTxt}. Πατήστε για νέο backup (θα επιλέξετε πού να αποθηκευτεί).`;
            } else {
                banner.className = 'warn'; banner.textContent = '⚠️ Backup';
                banner.title = `Τελευταίο backup: ${whenTxt}. Πατήστε για νέο backup (θα επιλέξετε πού να αποθηκευτεί).`;
            }
        }

        document.getElementById('restore-btn').addEventListener('click', () => document.getElementById('restore-file').click());
        document.getElementById('restore-file').addEventListener('change', async (e) => {
            const f = e.target.files[0]; e.target.value = '';
            if (!f) return;
            let data;
            try {
                if (f.size > 20 * 1024 * 1024) throw Error("Backup too large");
                data = JSON.parse(await f.text()).collections;
                validateBackup(data);
            } catch (err) { alert('⚠️ Αυτό δεν είναι έγκυρο αρχείο backup.'); return; }
            const names = Object.keys(data).filter(n => BACKUP_COLLECTIONS.includes(n));
            const total = names.reduce((a, n) => a + Object.keys(data[n] || {}).length, 0);
            if (!total) { alert('⚠️ Το αρχείο δεν περιέχει δεδομένα.'); return; }
            if (!confirm(`Επαναφορά ${total} εγγράφων από το αρχείο "${f.name}";\n\nΤα προϊόντα και οι εργαζόμενοι με ίδιο ID θα ενημερωθούν. Οι υπάρχουσες εγγραφές ιστορικού δεν αντικαθίστανται. Το απόθεμα μπορεί να διαφέρει από το ιστορικό μετά την επαναφορά.`)) return;
            if (!confirm('ΤΕΛΕΥΤΑΙΑ ΕΠΙΒΕΒΑΙΩΣΗ: Να γίνει η επαναφορά τώρα;')) return;
            try {
                const count = await runTransaction(db, async tx => {
                    let written = 0;
                    const pending = [];
                    for (const name of names) {
                        for (const [id, d] of Object.entries(data[name])) {
                            const ref = doc(db, name, id);
                            if (["history","receipts","undos"].includes(name) && (await tx.get(ref)).exists()) continue;
                            pending.push([ref, d]);
                        }
                    }
                    for (const [ref,d] of pending) { tx.set(ref,d); written++; }
                    return written;
                });
                alert(`✅ Η επαναφορά ολοκληρώθηκε (${count} έγγραφα).`);
            } catch (err) { alert('⚠️ Η επαναφορά απέτυχε. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.'); }
        });

        let adminQr = null; let adminScanActive = false;
        function playScanBeep() {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const o = ctx.createOscillator(); const g = ctx.createGain();
                o.connect(g); g.connect(ctx.destination); o.type = 'sine';
                o.frequency.setValueAtTime(1200, ctx.currentTime);
                g.gain.setValueAtTime(0.25, ctx.currentTime);
                g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
                o.start(); o.stop(ctx.currentTime + 0.15);
            } catch (e) {}
        }
        function closeScanModal() { document.getElementById('scan-modal').style.display = 'none'; }
        document.getElementById('admin-scan-btn').addEventListener('click', () => {
            if (typeof Html5Qrcode === 'undefined') { alert('Δεν φορτώθηκε η βιβλιοθήκη σκαναρίσματος. Ελέγξτε τη σύνδεση στο internet.'); return; }
            document.getElementById('scan-modal').style.display = 'flex';
            if (!adminQr) adminQr = new Html5Qrcode('scan-reader');
            adminQr.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 250, height: 250 } }, (text) => {
                if (!adminScanActive) return;
                adminScanActive = false; playScanBeep();
                adminQr.stop().then(() => {
                    closeScanModal();
                    const input = document.getElementById('admin-search-input');
                    input.value = text;
                    input.dispatchEvent(new Event('input'));
                    const first = Array.from(document.querySelectorAll('.item-card')).find(c => c.style.display !== 'none');
                    if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }).catch(() => closeScanModal());
            }, () => {}).then(() => { adminScanActive = true; }).catch(() => {
                alert('Δεν ήταν δυνατή η πρόσβαση στην κάμερα. Ελέγξτε ότι επιτρέπεται η χρήση κάμερας για αυτή τη σελίδα.');
                closeScanModal();
            });
        });
        document.getElementById('scan-close-btn').addEventListener('click', () => {
            if (adminQr && adminScanActive) { adminScanActive = false; adminQr.stop().then(closeScanModal).catch(closeScanModal); }
            else closeScanModal();
        });

        function showReceiptNotification(r) {
            playNotificationSound();
            if ('Notification' in window && Notification.permission === 'granted') {
                const notif = new Notification('📥 Νέα Παραλαβή', {
                    body: `${r.receivedBy} παρέλαβε: +${r.quantity} ${r.unit || ''}\n${r.item}`,
                    tag: 'stock-receipt-' + Date.now()
                });
                setTimeout(() => notif.close(), 8000);
            }
        }

        function showTakeNotification(log) {
            playNotificationSound();
            if ('Notification' in window && Notification.permission === 'granted') {
                const qty = log.quantityText || log.quantity;
                const isAdd = log.type === 'add';
                const notif = new Notification(isAdd ? '➕ Προσθήκη / Επιστροφή Υλικού' : '📦 Αφαίρεση Υλικού', {
                    body: isAdd ? `${log.worker} πρόσθεσε: ${qty}\n${log.item}${log.reason ? '\n📝 ' + log.reason : ''}` : `${log.worker} πήρε: ${qty}\n${log.item}`,
                    tag: 'stock-take-' + Date.now()
                });
                setTimeout(() => notif.close(), 8000);
            }
        }

        logoutBtn.addEventListener('click', async () => {
            if (confirm('Επαναφορά αρχικών δεδομένων demo;')) {
                if (typeof window.resetPortfolioDemo === 'function') await window.resetPortfolioDemo();
                location.reload();
            }
        });

        requestNotificationPermission();
        loadData();

        document.getElementById('toggle-add-panel-btn').addEventListener('click', () => {
            const panel = document.getElementById('admin-panel');
            const btn = document.getElementById('toggle-add-panel-btn');
            const isHidden = panel.style.display === 'none';
            panel.style.display = isHidden ? 'flex' : 'none';
            btn.textContent = isHidden ? '➖ Απόκρυψη Φόρμας' : '➕ Προσθήκη Νέου Προϊόντος';
        });

        document.getElementById('dashboard-title').addEventListener('click', () => {
            location.reload();
        });

        document.getElementById('low-stock-btn').addEventListener('click', (e) => {
            lowStockMode = !lowStockMode;
            e.target.style.background = lowStockMode ? '#b91c1c' : '#ef4444';
            e.target.textContent = lowStockMode ? 'Όλα τα είδη' : '⚠️ Είδη σε Έλλειψη';
            if (!lowStockMode) {
                document.querySelectorAll('details').forEach(d => { d.open = false; });
            }
            applyAdminSearch(); 
        });

        document.getElementById('admin-search-input').addEventListener('input', () => {
            if (document.getElementById('admin-search-input').value === '' && !lowStockMode) {
                document.querySelectorAll('details').forEach(d => { d.open = false; });
            }
            applyAdminSearch();
        });

        function applyAdminSearch() {
            const term = document.getElementById('admin-search-input').value.toLowerCase();
            const divider = document.querySelector('.divider');
            if(divider) divider.style.display = 'block';

            if (term === "" && !lowStockMode) {
                document.querySelectorAll('details').forEach(d => { d.style.display = 'block'; });
                document.querySelectorAll('.item-card').forEach(card => { card.style.display = 'flex'; });
            } else {
                document.querySelectorAll('details').forEach(d => { d.open = false; d.style.display = 'block'; });
                
                document.querySelectorAll('.item-card').forEach(card => {
                    const searchStr = card.dataset.search.toLowerCase();
                    const stock = parseInt(card.dataset.stock);
                    const limit = parseInt(card.dataset.limit);
                    
                    let matchesSearch = searchStr.includes(term);
                    let matchesLowStock = lowStockMode ? (stock <= limit) : true;

                    if (matchesSearch && matchesLowStock) {
                        card.style.display = 'flex';
                        let parent = card.parentElement;
                        while (parent && parent.id !== 'main-app') {
                            if (parent.tagName === 'DETAILS') { parent.open = true; }
                            parent = parent.parentElement;
                        }
                    } else {
                        card.style.display = 'none';
                    }
                });

                document.querySelectorAll('details').forEach(d => {
                    const hasVisibleItems = Array.from(d.querySelectorAll('.item-card')).some(card => card.style.display === 'flex');
                    if (!hasVisibleItems) { d.style.display = 'none'; }
                });
                
                const mainCleaning = document.getElementById('main-cleaning');
                const mainElectrical = document.getElementById('main-electrical');
                if (divider && mainCleaning && mainElectrical) {
                    if (mainCleaning.style.display === 'none' || mainElectrical.style.display === 'none') {
                        divider.style.display = 'none';
                    }
                }
            }
        }

        let totAll = []; let totRows = []; let totLog = []; let totLabel = 'Από την αρχή'; let totView = 'prod'; let totDir = 'desc'; let totFlOpen = false; const totOpen = new Set();
        const el = (id) => document.getElementById(id);
        const totMonthKey = (ts) => { const d = new Date(ts); return d.getFullYear() * 12 + d.getMonth(); };
        const totMonthLabel = (k) => { const d = new Date(Math.floor(k / 12), k % 12, 1); const t = d.toLocaleDateString('el-GR', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
        const totFmt = (t) => t ? new Date(t).toLocaleDateString('el-GR') : '—';
        const totFmtDT = (r) => r.ts ? new Date(r.ts).toLocaleString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : (r.tsText || '—');
        const totNorm = (v) => String(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ς/g, 'σ');
        const totDay = (str, end) => { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d).getTime() + (end ? 86400000 - 1 : 0); };
        const monthStart = (k) => new Date(Math.floor(k / 12), k % 12, 1).getTime();
        const monthEnd = (k) => new Date(Math.floor(k / 12), k % 12 + 1, 1).getTime() - 1;

        const TOT_SORTS = {
            prod: [['total', 'Ποσότητα'], ['count', 'Αριθμός παραλαβών'], ['name', 'Όνομα'], ['first', 'Πρώτη παραλαβή'], ['last', 'Τελευταία παραλαβή']],
            log: [['date', 'Ημερομηνία'], ['qty', 'Ποσότητα'], ['name', 'Όνομα']]
        };
        function totSetDir(d) { totDir = d; el('tot-dir').textContent = d === 'desc' ? '↓ Φθίνουσα' : '↑ Αύξουσα'; }
        function totSetSortOptions() {
            el('tot-sort').innerHTML = TOT_SORTS[totView].map(o => `<option value="${o[0]}">${o[1]}</option>`).join('');
            totSetDir('desc');
        }
        function totCmp(key, a, b) {
            const m = totDir === 'desc' ? -1 : 1;
            if (key === 'name') return m * a.name.localeCompare(b.name, 'el');
            if (key === 'first' || key === 'last' || key === 'date') {
                const f = key === 'first' ? 'first' : (key === 'last' ? 'last' : 'ts');
                if (!a[f] && !b[f]) return 0; if (!a[f]) return 1; if (!b[f]) return -1;
                return m * (a[f] - b[f]);
            }
            return m * (a[key] - b[key]);
        }

        function totFillSelects() {
            const nowKey = totMonthKey(Date.now());
            const dated = totAll.filter(r => r.ts);
            const firstKey = dated.length ? Math.min(...dated.map(r => totMonthKey(r.ts))) : nowKey;
            let months = '';
            for (let k = nowKey; k >= firstKey; k--) months += `<option value="m:${k}">${totMonthLabel(k)}</option>`;
            el('tot-period').innerHTML = `<option value="all">Από την αρχή</option><option value="this">Αυτός ο μήνας</option><option value="last">Προηγούμενος μήνας</option><option value="3m">Τελευταίοι 3 μήνες</option><option value="year">Φέτος</option><optgroup label="Συγκεκριμένος μήνας">${months}</optgroup><option value="custom">Προσαρμοσμένο εύρος…</option>`;
            const cats = Array.from(new Set(totAll.map(r => r.cat))).sort((a, b) => a.localeCompare(b, 'el'));
            el('tot-cat').innerHTML = '<option value="">Όλες</option>' + cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
            const bys = Array.from(new Set(totAll.map(r => r.by))).sort((a, b) => a.localeCompare(b, 'el'));
            el('tot-by').innerHTML = '<option value="">Όλοι</option>' + bys.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
        }

        function totRange() {
            const v = el('tot-period').value; const nowKey = totMonthKey(Date.now()); const y = new Date().getFullYear();
            if (v === 'all') return { on: false, label: 'Από την αρχή' };
            if (v === 'this') return { on: true, from: monthStart(nowKey), to: monthEnd(nowKey), label: totMonthLabel(nowKey) };
            if (v === 'last') return { on: true, from: monthStart(nowKey - 1), to: monthEnd(nowKey - 1), label: totMonthLabel(nowKey - 1) };
            if (v === '3m') return { on: true, from: monthStart(nowKey - 2), to: Infinity, label: 'Τελευταίοι 3 μήνες' };
            if (v === 'year') return { on: true, from: monthStart(y * 12), to: Infinity, label: `Φέτος (${y})` };
            if (v.startsWith('m:')) { const k = Number(v.slice(2)); return { on: true, from: monthStart(k), to: monthEnd(k), label: totMonthLabel(k) }; }
            const df = el('tot-dfrom').value, dt = el('tot-dto').value;
            if (!df && !dt) return { on: false, label: 'Από την αρχή' };
            let f = df ? totDay(df, false) : -Infinity, t = dt ? totDay(dt, true) : Infinity;
            if (f > t) { const x = f; f = t; t = x; }
            return { on: true, from: f, to: t, label: `${df ? totFmt(f) : 'Αρχή'} – ${dt ? totFmt(t) : 'Σήμερα'}` };
        }

        function renderTotals() {
            el('tot-custom').style.display = el('tot-period').value === 'custom' ? 'inline-flex' : 'none';
            const rg = totRange(); totLabel = rg.label;
            const cat = el('tot-cat').value, by = el('tot-by').value, src = el('tot-src').value;
            const term = totNorm(el('tot-search').value.trim());
            const sortBy = el('tot-sort').value;
            const advCount = [cat, by, src].filter(Boolean).length;
            el('tot-adv-btn').innerHTML = '⚙️ Φίλτρα' + (advCount ? ` <b>${advCount}</b>` : '');
            el('tot-adv-btn').classList.toggle('on', advCount > 0);

            let undated = 0;
            const filtered = totAll.filter(r => {
                if (rg.on) { if (!r.ts) { undated++; return false; } if (r.ts < rg.from || r.ts > rg.to) return false; }
                if (cat && r.cat !== cat) return false;
                if (by && r.by !== by) return false;
                if (src && r.src !== src) return false;
                if (term && !totNorm(r.name).includes(term)) return false;
                return true;
            });
            const agg = Object.create(null);
            filtered.forEach(r => {
                if (!agg[r.key]) agg[r.key] = { name: r.name, cat: r.cat, unit: r.unit, total: 0, count: 0, first: 0, last: 0, list: [] };
                const a = agg[r.key];
                a.total += r.qty; a.count++; a.unit = r.unit || a.unit; a.list.push(r);
                a.last = Math.max(a.last, r.ts);
                if (r.ts && (!a.first || r.ts < a.first)) a.first = r.ts;
            });
            totRows = Object.values(agg);
            totRows.forEach(a => a.list.sort((x, y) => y.ts - x.ts));
            totRows.sort((a, b) => totCmp(sortBy, a, b));
            totLog = filtered.slice().sort((a, b) => totCmp(sortBy, a, b));

            const receivers = new Set(filtered.map(r => r.by)).size;
            el('tot-stats').innerHTML = `<span><b>${filtered.length}</b>παραλαβές</span><span><b>${totRows.length}</b>προϊόντα</span><span><b>${receivers}</b>παραλήπτες</span><button class="tot-fl-btn" id="tot-fl-btn">${totFlOpen ? '▾' : '▸'} Πρώτη / τελευταία παραλαβή</button><span class="per">📅 ${esc(totLabel)}</span>`;

            const datedAll = filtered.filter(r => r.ts);
            if (datedAll.length) {
                const firstR = datedAll.reduce((m, r) => r.ts < m.ts ? r : m), lastR = datedAll.reduce((m, r) => r.ts > m.ts ? r : m);
                const desc = (r) => `${esc(totFmtDT(r))} · <em>+${r.qty} ${esc(r.unit)}</em><br>${esc(r.name)} · ${esc(r.by)}`;
                el('tot-fl').innerHTML = `<div><b>🥇 Πρώτη παραλαβή</b><br>${desc(firstR)}</div><div><b>🕐 Τελευταία παραλαβή</b><br>${desc(lastR)}</div>`;
            } else { el('tot-fl').innerHTML = ''; el('tot-fl-btn').style.display = 'none'; }
            el('tot-fl').style.display = (totFlOpen && datedAll.length) ? 'grid' : 'none';

            const container = el('totals-container');
            if (!filtered.length) { container.innerHTML = '<div style="color:#94a3b8; text-align:center; padding: 25px 0;">Δεν βρέθηκαν παραλαβές με αυτά τα φίλτρα.</div>'; return; }
            const note = undated ? `<div class="tot-meta" style="padding-top:12px;">ℹ️ ${undated} παλιές καταγραφές χωρίς ημερομηνία δεν συμπεριλήφθηκαν (εμφανίζονται στο «Από την αρχή»).</div>` : '';
            const badge = (r) => `<span class="tot-badge ${r.src === 'admin' ? 'admin' : ''}">${r.src === 'tablet' ? 'Tablet' : 'Admin'}</span>`;

            if (totView === 'prod') {
                const max = Math.max(...totRows.map(r => r.total));
                container.innerHTML = totRows.map((r, i) => `
                    <div class="tot-row" data-i="${i}">
                        <div class="tot-top"><span class="tot-name"><i>${totOpen.has(r.name) ? '▼' : '▶'}</i>${esc(r.name)}</span><span class="tot-qty">${r.total} ${esc(r.unit)}</span></div>
                        <div class="tot-bar"><i style="width:${Math.max(3, Math.round(r.total / max * 100))}%"></i></div>
                        <div class="tot-meta">${r.count} ${r.count === 1 ? 'παραλαβή' : 'παραλαβές'} · πρώτη: ${totFmt(r.first)} · τελευταία: ${totFmt(r.last)}</div>
                        ${totOpen.has(r.name) ? `<div class="tot-detail">${r.list.map(x => `<div class="tot-detail-row"><span>${x.ts && x.ts === r.first ? '🥇 ' : ''}${esc(totFmtDT(x))}</span><b>+${x.qty} ${esc(x.unit)}${x.boxes ? ` <small>(${esc(x.boxes)} κούτες)</small>` : ''}</b><span>${esc(x.by)}${badge(x)}</span></div>`).join('')}</div>` : ''}
                    </div>`).join('') + note;
            } else {
                const LIMIT = 300;
                container.innerHTML = '<div class="tot-log-row head"><span>Ημερομηνία</span><span>Προϊόν</span><span>Ποσότητα</span><span>Παραλήπτης</span></div>' +
                    totLog.slice(0, LIMIT).map(r => `<div class="tot-log-row"><span>${esc(totFmtDT(r))}</span><span>${esc(r.name)}</span><b>+${r.qty} ${esc(r.unit)}${r.boxes ? ` <small>(${esc(r.boxes)} κούτες)</small>` : ''}</b><span>${esc(r.by)}${badge(r)}</span></div>`).join('') +
                    (totLog.length > LIMIT ? `<div class="tot-meta" style="padding-top:12px;">Εμφανίζονται οι ${LIMIT} πιο πρόσφατες από ${totLog.length}. Το Excel περιέχει όλες.</div>` : '') + note;
            }
        }

        el('totals-btn').addEventListener('click', async () => {
            el('totals-modal').style.display = 'flex';
            const container = el('totals-container');
            container.innerHTML = '<div style="color:#94a3b8; text-align:center; padding: 25px 0;">Φόρτωση...</div>';
            try {
                const snap = await getDocs(collection(db, "receipts"));
                totAll = [];
                snap.forEach(d => {
                    const r = d.data(); const qty = Number(r.quantity) || 0; if (r.reversed || !qty) return;
                    const name = r.item || '(άγνωστο)';
                    totAll.push({ key: r.itemId || name, name, cat: name.includes(':') ? name.split(':')[0].trim() : 'Άλλο', unit: r.unit || '', qty, boxes: r.boxes || 0, ts: r.createdAt || 0, tsText: r.timestamp || '', by: r.receivedBy || 'Admin', src: r.source === 'tablet' ? 'tablet' : 'admin' });
                });
                el('tot-search').value = ''; el('tot-dfrom').value = ''; el('tot-dto').value = '';
                el('tot-adv').style.display = 'none'; totFlOpen = false;
                totFillSelects(); totSetSortOptions(); renderTotals();
            } catch (e) { container.innerHTML = '<div style="color:#fca5a5; text-align:center; padding: 25px 0;">⚠️ Δεν ήταν δυνατή η φόρτωση. Ελέγξτε τη σύνδεση.</div>'; }
        });
        ['tot-period', 'tot-cat', 'tot-by', 'tot-src', 'tot-dfrom', 'tot-dto'].forEach(id => el(id).addEventListener('change', renderTotals));
        el('tot-search').addEventListener('input', renderTotals);
        el('tot-stats').addEventListener('click', (e) => { if (e.target.id === 'tot-fl-btn') { totFlOpen = !totFlOpen; renderTotals(); } });
        el('tot-adv-btn').addEventListener('click', () => { const a = el('tot-adv'); a.style.display = a.style.display === 'grid' ? 'none' : 'grid'; });
        el('tot-sort').addEventListener('change', () => { const k = el('tot-sort').value; totSetDir((k === 'name' || k === 'first') ? 'asc' : 'desc'); renderTotals(); });
        el('tot-dir').addEventListener('click', () => { totSetDir(totDir === 'desc' ? 'asc' : 'desc'); renderTotals(); });
        el('tot-reset').addEventListener('click', () => {
            el('tot-search').value = ''; el('tot-cat').value = ''; el('tot-by').value = ''; el('tot-src').value = '';
            el('tot-period').value = 'all'; el('tot-dfrom').value = ''; el('tot-dto').value = ''; renderTotals();
        });
        el('tot-tabs').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            totView = b.dataset.v; el('tot-tabs').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b)); totSetSortOptions(); renderTotals();
        }));
        el('totals-container').addEventListener('click', (e) => {
            const row = e.target.closest('.tot-row'); if (!row || e.target.closest('.tot-detail')) return;
            const r = totRows[Number(row.dataset.i)]; if (!r) return;
            if (totOpen.has(r.name)) totOpen.delete(r.name); else totOpen.add(r.name);
            const st = el('totals-container').scrollTop; renderTotals(); el('totals-container').scrollTop = st;
        });
        el('totals-csv-btn').addEventListener('click', () => {
            if (!totLog.length) return;
            const q = csvCell;
            let csv = `\uFEFFΠερίοδος:,${q(totLabel)}\n`;
            if (totView === 'prod') {
                csv += 'Προϊόν,Κατηγορία,Σύνολο,Μονάδα,Αριθμός Παραλαβών,Πρώτη Παραλαβή,Τελευταία Παραλαβή\n';
                totRows.forEach(r => { csv += `${q(r.name)},${q(r.cat)},${q(r.total)},${q(r.unit)},${q(r.count)},${q(r.first ? totFmt(r.first) : '')},${q(r.last ? totFmt(r.last) : '')}\n`; });
            } else {
                csv += 'Ημερομηνία,Προϊόν,Κατηγορία,Ποσότητα,Μονάδα,Παραλήπτης,Πηγή\n';
                totLog.forEach(r => { csv += `${q(totFmtDT(r))},${q(r.name)},${q(r.cat)},${q(r.qty)},${q(r.unit)},${q(r.by)},${q(r.src === 'tablet' ? 'Tablet' : 'Admin')}\n`; });
            }
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a'); a.href = url; a.download = `${totView === 'prod' ? 'synola' : 'analytika'}-paralavon-${localDay()}.csv`;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        });
        el('close-totals-btn').addEventListener('click', () => { el('totals-modal').style.display = 'none'; });

        document.getElementById('order-list-btn').addEventListener('click', () => {
            const container = document.getElementById('order-list-container');
            container.innerHTML = '';
            
            const suppliersDict = Object.create(null);
            globalItemsData.forEach(item => {
                const limit = item.minStock !== undefined ? parseInt(item.minStock) : 5;
                if (item.stock <= limit) {
                    const sup1 = (item.supplier && item.supplier.trim() !== "") ? item.supplier.trim() : 'Χωρίς Ορισμένο Προμηθευτή';
                    if (!suppliersDict[sup1]) suppliersDict[sup1] = [];
                    suppliersDict[sup1].push(item);

                    if (item.supplier2 && item.supplier2.trim() !== "") {
                        const sup2 = item.supplier2.trim();
                        if (!suppliersDict[sup2]) suppliersDict[sup2] = [];
                        suppliersDict[sup2].push(item);
                    }
                }
            });

            if (Object.keys(suppliersDict).length === 0) {
                container.innerHTML = '<div style="color: #94a3b8; text-align:center;">Δεν υπάρχουν είδη σε έλλειψη! 🎉</div>';
            } else {
                Object.keys(suppliersDict).sort().forEach(sup => {
                    const block = document.createElement('div');
                    block.className = 'supplier-block';
                    let html = `<div class="supplier-title">🛒 ${esc(sup)}</div>`;
                    
                    suppliersDict[sup].sort((a,b) => (a.name || '').localeCompare(b.name || '')).forEach(item => {
                        const limit = item.minStock !== undefined ? item.minStock : 5;
                        const unit = item.unit || 'τμχ';
                        html += `
                            <div class="order-item-row">
                                <span class="order-item-name">${esc(item.name)} <span class="order-item-details">(${esc(item.subcategory)})</span></span>
                                <span>Απόθεμα: <span class="order-item-stock">${esc(item.stock)} ${esc(unit)}</span> / Όριο: ${esc(limit)}</span>
                            </div>
                        `;
                    });
                    block.innerHTML = html;
                    container.appendChild(block);
                });
            }
            document.getElementById('order-modal').style.display = 'flex';
        });

        document.getElementById('close-order-btn').addEventListener('click', () => { document.getElementById('order-modal').style.display = 'none'; });

        categorySelect.addEventListener('change', function() {
            if (this.value === 'cleaning') { cleaningWrapper.style.display = 'flex'; electricalWrapper.style.display = 'none'; } 
            else { cleaningWrapper.style.display = 'none'; electricalWrapper.style.display = 'flex'; }
        });
        subcleaningSelect.addEventListener('change', function() {
            if (this.value === '__NEW__') { newCleaningText.style.display = 'block'; newCleaningText.focus(); } else { newCleaningText.style.display = 'none'; newCleaningText.value = ''; }
        });
        subelectricalSelect.addEventListener('change', function() {
            if (this.value === '__NEW__') { newElectricalText.style.display = 'block'; newElectricalText.focus(); } else { newElectricalText.style.display = 'none'; newElectricalText.value = ''; }
        });
        workerInputName.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); addWorkerBtn.click(); } });

        addWorkerBtn.addEventListener('click', async () => {
            let name = workerInputName.value.trim().toUpperCase(); if (!name) name = 'ΝΕΟΣ ΕΡΓΑΖΟΜΕΝΟΣ';
            try { await setDoc(doc(db, "workers", name), { name: name }); } catch(e) { alert("Ο εργαζόμενος δεν αποθηκεύτηκε."); return; }
            workerInputName.value = '';
        });

        ['clear-history-btn','clear-undos-btn','clear-changes-btn','clear-receipts-btn'].forEach(id => {
            const button = document.getElementById(id);
            button.disabled = true;
            button.textContent = 'Ιστορικό διατηρείται';
            button.title = 'Η διαγραφή του audit trail δεν επιτρέπεται από το UI του demo.';
        });

        document.getElementById('export-csv-btn').addEventListener('click', async () => {
            try {
                const querySnapshot = await getDocs(collection(db, "history"));
                if (querySnapshot.empty) { alert('Δεν υπάρχουν δεδομένα.'); return; }
                
                let csv = "Ημερομηνία,Εργαζόμενος,Προϊόν,Ποσότητα,Προορισμός,Αιτιολογία,Τύπος,Αναιρέθηκε\n";
                let allLogs = [];
                querySnapshot.forEach(doc => allLogs.push(doc.data()));

                if (currentDestFilter !== 'all') {
                    allLogs = allLogs.filter(l => l.destination === currentDestFilter);
                }
                if (allLogs.length === 0) { alert('Δεν υπάρχουν δεδομένα για αυτό το φίλτρο.'); return; }

                allLogs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
                
                allLogs.forEach(l => { 
                    let r = l.reason || "";
                    let qText = l.quantityText ? l.quantityText : `${l.quantity}`;
                    let dest = l.destination || "";
                    let typeLabel = l.type === 'add' ? 'Προσθήκη/Επιστροφή' : (l.type === 'adjust' ? 'Διόρθωση' : 'Αφαίρεση');
                    csv += [l.timestamp,l.worker,l.item,qText,dest,r,typeLabel,l.reversed ? "ΝΑΙ" : "ΟΧΙ"].map(csvCell).join(",") + "\n"; 
                });
                const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' }); 
                const url = URL.createObjectURL(blob);
                const filenameSuffix = currentDestFilter === 'all' ? 'ola' : (currentDestFilter === 'Έδρα' ? 'edra' : 'mesologgi');
                const a = document.createElement('a'); a.href = url; a.download = `istoriko_apothikis_${filenameSuffix}.csv`; document.body.appendChild(a); a.click(); document.body.removeChild(a);
            } catch(e) { alert("Σφάλμα κατά την εξαγωγή του ιστορικού."); }
        });

        function renderEverything() {
            if(!isItemsLoaded) return;
            
            const openStates = new Set();
            document.querySelectorAll('details[open]').forEach(d => {
                const summary = d.querySelector('summary');
                if (summary) openStates.add(summary.textContent.trim());
            });

            cleaningContainer.innerHTML = ''; electricalContainer.innerHTML = '';
            const tree = { cleaning: { items: [], children: Object.create(null) }, electrical: { items: [], children: Object.create(null) } };
            
            globalItemsData.forEach((item) => {
                const cat = item.category === 'electrical' ? 'electrical' : 'cleaning';
                let sub = item.subcategory || 'Γενικά'; let child = item.childcategory || 'Γενικά'; let subchild = item.subchildcategory || 'Γενικά';
                if (!tree[cat]) tree[cat] = { items: [], children: Object.create(null) };
                if (!tree[cat].children[sub]) tree[cat].children[sub] = { items: [], children: Object.create(null) };
                let subNode = tree[cat].children[sub];
                if (child === 'Γενικά' && subchild === 'Γενικά') { subNode.items.push(item); } 
                else if (child !== 'Γενικά' && subchild === 'Γενικά') {
                    if (!subNode.children[child]) subNode.children[child] = { items: [], children: Object.create(null) };
                    subNode.children[child].items.push(item);
                } else if (child === 'Γενικά' && subchild !== 'Γενικά') {
                    if (!subNode.children[subchild]) subNode.children[subchild] = { items: [], children: Object.create(null) };
                    subNode.children[subchild].items.push(item);
                } else {
                    if (!subNode.children[child]) subNode.children[child] = { items: [], children: Object.create(null) };
                    let childNode = subNode.children[child];
                    if (!childNode.children[subchild]) childNode.children[subchild] = { items: [], children: Object.create(null) };
                    childNode.children[subchild].items.push(item);
                }
            });

            const renderNode = (container, node, levelClass, summaryClass, levelIndex) => {
                if (node.items && node.items.length > 0) {
                    const grid = document.createElement('div'); grid.className = 'sub-inventory-section';
                    
                    node.items.sort((a, b) => (a.name || '').localeCompare(b.name || '')).forEach((item) => {
                        const minStock = item.minStock !== undefined ? parseInt(item.minStock) : 5;
                        const unit = item.unit || 'τμχ';
                        const isLowStock = item.stock <= minStock;
                        const stockColor = isLowStock && item.stock > 0 ? '#e53e3e' : '#38bdf8';

                        let boxBreakdownHtml = '';
                        if (item.boxMultiplier && item.boxMultiplier > 1) {
                            const fullBoxes = Math.floor(item.stock / item.boxMultiplier);
                            const remainder = item.stock % item.boxMultiplier;
                            const boxText = remainder > 0 ? `${fullBoxes} κούτες + ${remainder} ${unit}` : `${fullBoxes} κούτες`;
                            boxBreakdownHtml = `<div style="font-size: 13px; color: #94a3b8; margin-top: -4px; margin-bottom: 8px;">≈ ${esc(boxText)}</div>`;
                        }

                        const imageHtml = `<div class="no-img image-placeholder">📦</div>`;

                        const searchString = `${item.name} ${item.code || ''} ${item.supplier || ''} ${item.supplier2 || ''} ${item.subcategory} ${item.childcategory} ${item.subchildcategory}`;

                        const card = document.createElement('div'); card.className = 'item-card';
                        card.dataset.search = searchString;
                        card.dataset.stock = item.stock;
                        card.dataset.limit = minStock;

                        card.innerHTML = `
                            <div class="card-top">
                                <div style="position:relative; margin-left: 10px;">
                                    ${imageHtml}
                                    <button class="btn-edit-item" id="edit-img-${esc(item.id)}" style="position:absolute; bottom:-5px; right:-5px; background:white; border-radius:50%; padding:2px; font-size:12px; border:1px solid #ccc; box-shadow:0 2px 4px rgba(0,0,0,0.2);" title="Αλλαγή Εικόνας">🖼️</button>
                                </div>
                                <div class="item-name">
                                    <div style="display:flex; align-items:center; gap:6px;">
                                        <span>${esc(item.name)}</span><button class="btn-edit-item" id="edit-name-${esc(item.id)}" style="font-size:14px;" title="Μετονομασία Είδους">✏️</button>
                                    </div>
                                    <div style="display:flex; align-items:center; gap:5px; margin-top:2px;">
                                        <span class="item-code">${item.code ? `Κωδ: ${esc(item.code)}` : 'Χωρίς Κωδικό'}</span><button class="btn-edit-item" id="edit-code-${esc(item.id)}" style="font-size:12px;" title="Αλλαγή Κωδικού">✏️</button>
                                    </div>
                                    
                                    <div class="item-suppliers">
                                        <div class="supplier-row">🚚 1ος: ${esc(item.supplier || '-')} <button class="btn-edit-item" id="edit-sup-${esc(item.id)}" title="Αλλαγή 1ου Προμηθευτή">✏️</button></div>
                                        <div class="supplier-row">🚚 2ος: ${esc(item.supplier2 || '-')} <button class="btn-edit-item" id="edit-sup2-${esc(item.id)}" title="Αλλαγή 2ου Προμηθευτή">✏️</button></div>
                                    </div>
                                </div>
                            </div>
                            
                            <div class="item-stock" style="color: ${stockColor}">
                                ${esc(item.stock)} <span class="item-unit">${esc(unit)} <button class="btn-edit-item" id="edit-unit-${esc(item.id)}" style="font-size:12px;" title="Αλλαγή Μονάδας">✏️</button></span> 
                            </div>
                            ${boxBreakdownHtml}
                            <div class="item-limit">
                                Όριο: ${minStock} <button class="btn-edit-item" id="edit-min-${esc(item.id)}" style="font-size:12px;" title="Αλλαγή Ορίου">✏️</button>
                                | Κούτα: ${esc(item.boxMultiplier > 1 ? item.boxMultiplier + ' ' + unit : '-')} <button class="btn-edit-item" id="edit-box-${esc(item.id)}" style="font-size:12px;" title="Αλλαγή Τεμαχίων ανά Κούτα">✏️</button>
                            </div>

                            <div class="input-row"><input type="number" id="input-${esc(item.id)}" class="restock-input" placeholder="Ποσότητα προσ/αφαίρ." inputmode="numeric" pattern="[0-9]*"></div>
                            <div class="action-buttons"><button class="btn-add-stock" id="add-${esc(item.id)}">+</button><button class="btn-sub-stock" id="sub-${esc(item.id)}">-</button></div>
                            <button class="btn-adjust" id="adj-${esc(item.id)}" title="Διόρθωση του αποθέματος μετά από καταμέτρηση">🔧 Διόρθωση αποθέματος</button>
                            <button class="btn-delete" id="del-${esc(item.id)}">Διαγραφή</button>
                        `;
                        grid.appendChild(card);
                        setTimeout(() => {
                            if (!card.isConnected) return;
                            mountImage(card.querySelector(".image-placeholder"), item.imageUrl, openImageModal);

                            document.getElementById(`edit-img-${item.id}`).addEventListener('click', () => { let val = prompt(`Νέο Link Εικόνας (URL):`, item.imageUrl || ""); if (val !== null) { if (val.trim() && !safeImageUrl(val.trim())) { alert('Μόνο έγκυρες HTTPS εικόνες.'); return; } updateDoc(doc(db, "items", item.id), { imageUrl: safeImageUrl(val.trim()) }).catch(()=>{}); } });
                            document.getElementById(`edit-name-${item.id}`).addEventListener('click', () => { let val = prompt(`Νέο όνομα για το είδος:`, item.name); if (val !== null && val.trim() !== "" && val.trim() !== item.name) { updateDoc(doc(db, "items", item.id), { name: val.trim() }).catch(()=>{}); } });
                            document.getElementById(`edit-code-${item.id}`).addEventListener('click', () => { let val = prompt(`Νέος κωδικός για "${item.name}":`, item.code || ""); if (val !== null && val.trim() !== item.code) { updateDoc(doc(db, "items", item.id), { code: val.trim() }).catch(()=>{}); } });
                            
                            document.getElementById(`edit-sup-${item.id}`).addEventListener('click', () => { let val = prompt(`Νέος 1ος Προμηθευτής:`, item.supplier || ""); if (val !== null) { updateDoc(doc(db, "items", item.id), { supplier: val.trim() }).catch(()=>{}); } });
                            document.getElementById(`edit-sup2-${item.id}`).addEventListener('click', () => { let val = prompt(`Νέος 2ος Προμηθευτής:`, item.supplier2 || ""); if (val !== null) { updateDoc(doc(db, "items", item.id), { supplier2: val.trim() }).catch(()=>{}); } });
                            
                            document.getElementById(`edit-unit-${item.id}`).addEventListener('click', () => { let val = prompt(`Νέα Μονάδα Μέτρησης (π.χ. τμχ, Λίτρα, Κιλά):`, item.unit || "τμχ"); if (val !== null && val.trim() !== "") { updateDoc(doc(db, "items", item.id), { unit: val.trim() }).catch(()=>{}); } });
                            document.getElementById(`edit-min-${item.id}`).addEventListener('click', () => { let val = prompt(`Νέο Όριο Έλλειψης (Αριθμός):`, minStock); if (val !== null && !isNaN(parseInt(val))) { updateDoc(doc(db, "items", item.id), { minStock: parseInt(val) }).catch(()=>{}); } });
                            document.getElementById(`edit-box-${item.id}`).addEventListener('click', () => { let val = prompt(`Πόσα ${unit} περιέχει μία Κούτα; (Γράψε αριθμό ή 0 αν δεν έχει κούτα):`, item.boxMultiplier || ""); if (val !== null && !isNaN(parseInt(val))) { updateDoc(doc(db, "items", item.id), { boxMultiplier: parseInt(val) }).catch(()=>{}); } });

                            document.getElementById(`input-${item.id}`).addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById(`add-${item.id}`).click(); } });
                            document.getElementById(`add-${item.id}`).addEventListener('click', async () => {
                                let val = parseInt(document.getElementById(`input-${item.id}`).value); if (isNaN(val) || val <= 0) val = 1;
                                document.getElementById(`input-${item.id}`).value = '';
                                const unitTxt = item.unit || 'τμχ';
                                try { await recordMovement(db, item.id, val, "receipts", {item: `${item.subcategory}: ${item.name}`, quantity: val, unit: unitTxt, receivedBy: "Admin", source: "admin"}); } catch(e) { alert(movementError(e)); }
                            });
                            document.getElementById(`sub-${item.id}`).addEventListener('click', async () => {
                                let val = parseInt(document.getElementById(`input-${item.id}`).value); if (isNaN(val) || val <= 0) val = 1;
                                try { await recordMovement(db, item.id, -val, "history", {worker:"Admin", item:`${item.subcategory}: ${item.name}`, quantity:val, quantityText:`${val} ${unit}`, destination:"Έδρα"}); document.getElementById(`input-${item.id}`).value = ''; } catch(e) { alert(movementError(e)); }
                            });
                            document.getElementById(`adj-${item.id}`).addEventListener('click', async () => {
                                const raw = prompt(`Σωστό απόθεμα για "${item.name}" μετά την καταμέτρηση\n(τώρα: ${item.stock} ${unit}):`, item.stock);
                                if (raw === null) return;
                                const newStock = parseInt(raw);
                                if (isNaN(newStock) || newStock < 0) { alert('⚠️ Γράψτε έναν έγκυρο αριθμό (0 ή μεγαλύτερο).'); return; }
                                try { await recordMovement(db, item.id, newStock, "history", {worker:"Admin", item:`${item.subcategory}: ${item.name}`, type:"adjust"}, {absolute:true}); } catch(e) { alert(movementError(e)); }
                            });
                            document.getElementById(`del-${item.id}`).addEventListener('click', () => { if (confirm(`Διαγραφή του είδους "${item.name}";`)) { deleteDoc(doc(db, "items", item.id)).catch(()=>{}); } });
                        }, 0);
                    });
                    container.appendChild(grid);
                }
                if (node.children) {
                    Object.keys(node.children).sort().forEach((childKey) => {
                        const uniqueGrpId = 'grp-' + Math.random().toString(36).substr(2, 9);
                        const details = document.createElement('details'); details.className = levelClass;
                        details.innerHTML = `
                            <summary class="${summaryClass}">
                                <div style="display:flex; align-items:center; gap:8px;">
                                    <span>${esc(childKey)}</span>
                                    <button class="btn-edit-group" id="${esc(uniqueGrpId)}" title="Μετονομασία Υποομάδας">✏️</button>
                                </div>
                            </summary>
                            <div class="node-container" style="padding-top: 8px; padding-bottom: 5px;"></div>
                        `;
                        setTimeout(() => {
                            if (!details.isConnected) return;
                            document.getElementById(uniqueGrpId).addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); let newName = prompt(`Μετονομασία υποομάδας "${childKey}":`, childKey); if (newName !== null && newName.trim() !== "" && newName.trim() !== childKey) { const finalName = newName.trim(); const ids = getAllItemIds(node.children[childKey]); const fieldToUpdate = levelIndex === 1 ? 'childcategory' : 'subchildcategory'; ids.forEach(id => updateDoc(doc(db, "items", id), { [fieldToUpdate]: finalName }).catch(()=>{})); } });
                        }, 0);

                        renderNode(details.querySelector('.node-container'), node.children[childKey], 'sub-child-details', 'sub-child-summary', levelIndex + 1); 
                        container.appendChild(details);
                    });
                }
            };

            const renderCategory = (container, catData) => {
                if(!catData || !catData.children) return;
                
                Object.keys(catData.children).sort().forEach((subKey) => {
                    const uniqueCatId = 'cat-' + Math.random().toString(36).substr(2, 9);
                    const details = document.createElement('details'); details.className = 'sub-details';
                    details.innerHTML = `
                        <summary class="sub-summary">
                            <div style="display:flex; align-items:center; gap:8px;">
                                <span>${esc(subKey)}</span>
                                <button class="btn-edit-group" id="${esc(uniqueCatId)}" title="Μετονομασία Ομάδας">✏️</button>
                            </div>
                        </summary>
                        <div class="node-container" style="padding-top: 10px;"></div>
                    `;
                    
                    setTimeout(() => {
                        if (!details.isConnected) return;
                        document.getElementById(uniqueCatId).addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); let newName = prompt(`Μετονομασία Ομάδας "${subKey}":`, subKey); if (newName !== null && newName.trim() !== "" && newName.trim() !== subKey) { const finalName = newName.trim(); const ids = getAllItemIds(catData.children[subKey]); ids.forEach(id => updateDoc(doc(db, "items", id), { subcategory: finalName }).catch(()=>{})); } });
                    }, 0);

                    renderNode(details.querySelector('.node-container'), catData.children[subKey], 'child-details', 'child-summary', 1); 
                    container.appendChild(details);
                });
            };
            
            renderCategory(cleaningContainer, tree.cleaning); renderCategory(electricalContainer, tree.electrical);

            document.querySelectorAll('details').forEach(d => {
                const summary = d.querySelector('summary');
                if (summary && openStates.has(summary.textContent.trim())) { d.open = true; }
            });

            applyAdminSearch(); 
        }

        function renderHistoryList() {
            const movements = globalHistoryLogs.filter(log => log.type !== 'add' && log.type !== 'adjust');
            const filtered = currentDestFilter === 'all'
                ? movements
                : movements.filter(log => log.destination === currentDestFilter);

            historyContainer.innerHTML = '';
            if (filtered.length === 0) { historyContainer.innerHTML = '<div style="color: #94a3b8; font-size: 14px; text-align: center;">Δεν υπάρχουν καταγεγραμμένες κινήσεις.</div>'; return; }

            filtered.forEach(log => {
                const div = document.createElement('div'); div.className = 'history-item';
                const isAdd = log.type === 'add';
                let reasonHtml = log.reason ? `<div style="font-size: 13px; color: #facc15; margin-top: 4px;">📝 ${esc(log.reason)}</div>` : '';
                let qtyDisplay = log.quantityText ? log.quantityText : `${log.quantity}`;
                let destBadge = log.destination
                    ? `<span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:10px; margin-left:8px; background:${log.destination === 'Μεσολόγγι' ? '#1e3a5f' : '#1a3a2a'}; color:${log.destination === 'Μεσολόγγι' ? '#38bdf8' : '#38a169'};">${log.destination === 'Μεσολόγγι' ? '🚚' : '🏢'} ${esc(log.destination)}</span>`
                    : '';

                div.innerHTML = `
                    <div style="text-align: left; flex: 1; padding-right: 10px;">
                        <div><span class="history-worker">${esc(log.worker)}</span> ${isAdd ? `<span>πρόσθεσε <b style="color:#10b981;">${esc(qtyDisplay)}</b> στο <b>${esc(log.item)}</b></span><span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:10px; margin-left:8px; background:#3b2a0a; color:#f59e0b;">➕ Αλλαγή/Επιστροφή</span>` : `<span>αφαίρεσε <b>${esc(qtyDisplay)}</b> από <b>${esc(log.item)}</b></span>${destBadge}`}</div>
                        ${reasonHtml}
                    </div>
                    <div style="display:flex; align-items:center; flex-shrink: 0;">
                        <span class="history-time">${esc(log.timestamp)}</span>
                        <button class="btn-undo" title="Ακύρωση αυτής της κίνησης">↩️ Αναίρεση</button>
                    </div>
                `;
                const undoBtn = div.querySelector('.btn-undo');
                if (log.reversed) { undoBtn.disabled = true; undoBtn.textContent = 'Αναιρέθηκε'; }
                undoBtn.addEventListener('click', async () => {
                    if (!log.itemId) { alert("Αυτή είναι παλιά εγγραφή και δεν μπορεί να αναιρεθεί αυτόματα."); return; }
                    const undoMsg = isAdd ? `Θέλετε να ακυρώσετε την προσθήκη και να αφαιρεθούν ${log.quantity} από τη βάση;` : `Θέλετε να ακυρώσετε την αφαίρεση και να επιστραφούν τα ${log.quantity} στη βάση;`;
                    if (confirm(undoMsg)) {
                        try { await reverseMovement(db, "history", log.id, "Admin", true); } catch(e) { alert(movementError(e)); }
                    }
                });
                historyContainer.appendChild(div);
            });
        }

        function renderChangesList() {
            const container = document.getElementById('changes-container');
            const changes = globalHistoryLogs.filter(log => log.type === 'add' || log.type === 'adjust');
            container.innerHTML = '';
            if (changes.length === 0) { container.innerHTML = '<div style="color: #94a3b8; font-size: 14px; text-align: center;">Δεν υπάρχουν αλλαγές ή επιστροφές.</div>'; return; }

            changes.forEach(log => {
                const isAdjust = log.type === 'adjust';
                const div = document.createElement('div'); div.className = 'history-item';
                let reasonHtml = (!isAdjust && log.reason) ? `<div style="font-size: 13px; color: #facc15; margin-top: 4px;">📝 ${esc(log.reason)}</div>` : '';
                const mainHtml = isAdjust
                    ? `<span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:10px; margin-right:8px; background:#1e3a5f; color:#38bdf8;">🔧 Διόρθωση</span><span><b>${esc(log.item)}</b>: <b>${esc(log.quantityText)}</b></span>`
                    : `<span class="history-worker">${esc(log.worker)}</span> <span>πρόσθεσε <b style="color:#10b981;">${esc(log.quantityText || log.quantity)}</b> στο <b>${esc(log.item)}</b></span><span style="font-size:11px; font-weight:700; padding:2px 8px; border-radius:10px; margin-left:8px; background:#3b2a0a; color:#f59e0b;">➕ Αλλαγή/Επιστροφή</span>`;
                div.innerHTML = `
                    <div style="text-align: left; flex: 1; padding-right: 10px;">
                        <div>${mainHtml}</div>
                        ${reasonHtml}
                    </div>
                    <div style="display:flex; align-items:center; flex-shrink: 0;">
                        <span class="history-time">${esc(log.timestamp)}</span>
                        <button class="btn-undo" title="Ακύρωση">↩️ Αναίρεση</button>
                    </div>
                `;
                const undoBtn = div.querySelector('.btn-undo');
                if (log.reversed) { undoBtn.disabled = true; undoBtn.textContent = 'Αναιρέθηκε'; }
                undoBtn.addEventListener('click', async () => {
                    if (!log.itemId) { alert("Αυτή είναι παλιά εγγραφή και δεν μπορεί να αναιρεθεί αυτόματα."); return; }
                    const change = isAdjust ? (log.delta || 0) : log.quantity;
                    const msg = isAdjust ? 'Θέλετε να ακυρώσετε τη διόρθωση και να επανέλθει το προηγούμενο απόθεμα;' : `Θέλετε να ακυρώσετε την προσθήκη και να αφαιρεθούν ${log.quantity} από τη βάση;`;
                    if (confirm(msg)) {
                        try { await reverseMovement(db, "history", log.id, "Admin", true); } catch(e) { alert(movementError(e)); }
                    }
                });
                container.appendChild(div);
            });
        }

        document.querySelectorAll('.dest-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                currentDestFilter = btn.dataset.dest;
                document.querySelectorAll('.dest-filter-btn').forEach(b => {
                    b.classList.remove('active');
                    b.style.background = '#334155'; b.style.color = '#e2e8f0';
                });
                btn.classList.add('active');
                btn.style.background = '#38bdf8'; btn.style.color = '#0f172a';
                renderHistoryList();
            });
        });

        function loadData() {
            if (unsubscribeWorkers) unsubscribeWorkers();
            if (unsubscribeItems) unsubscribeItems();
            if (unsubscribeHistory) unsubscribeHistory();
            if (unsubscribeConsumption) unsubscribeConsumption();
            if (unsubscribeReceipts) unsubscribeReceipts();
            if (unsubscribeUndos) unsubscribeUndos();
            if (backupTimer) clearInterval(backupTimer);

            unsubscribeWorkers = onSnapshot(collection(db, "workers"), (snapshot) => {
                workersListContainer.innerHTML = ''; const workers = [];
                snapshot.forEach(docSnap => { workers.push({ id: docSnap.id, name: docSnap.data().name }); });
                document.getElementById('worker-count').textContent = `(${workers.length})`;

                if (workers.length === 0) { workersListContainer.innerHTML = '<div style="color: #94a3b8; font-size: 14px;">Δεν υπάρχουν εργαζόμενοι.</div>'; return; }
                workers.sort((a, b) => (a.name || '').localeCompare(b.name || '')).forEach(w => {
                    const chip = document.createElement('div'); chip.className = 'worker-chip';
                    chip.innerHTML = `<span>${esc(w.name)}</span><div class="worker-chip-btns"><button class="btn-edit-worker" title="Μετονομασία">✏️</button><button class="btn-del-worker" title="Διαγραφή">✕</button></div>`;
                    chip.querySelector('.btn-edit-worker').addEventListener('click', () => {
                        let newName = prompt(`Νέο όνομα για "${w.name}":`, w.name);
                        if (newName && newName.trim() !== "") {
                            newName = newName.trim().toUpperCase();
                            if (newName !== w.name) { 
                                setDoc(doc(db, "workers", newName), { name: newName }).catch(()=>{});
                                deleteDoc(doc(db, "workers", w.id)).catch(()=>{});
                            }
                        }
                    });
                    chip.querySelector('.btn-del-worker').addEventListener('click', () => { if (confirm(`Διαγραφή "${w.name}";`)) { deleteDoc(doc(db, "workers", w.id)).catch(()=>{}); } });
                    workersListContainer.appendChild(chip);
                });
            });

            unsubscribeItems = onSnapshot(collection(db, "items"), (snapshot) => {
                globalItemsData = [];
                const cleaningSet = new Set(); const electricalSet = new Set();
                const childSet = new Set(); const subchildSet = new Set();
                const supplierSet = new Set();
                
                const unitSet = new Set(['τμχ', 'Πακέτα', 'Ζευγάρια', 'Λίτρα', 'ml', 'Κιλά', 'Γραμ.', 'Συσκ.', 'Μεζούρες', 'Κούτες']);

                snapshot.forEach(doc => {
                    const data = doc.data(); data.id = doc.id; globalItemsData.push(data);
                    if (data.subcategory) { if (data.category === 'electrical') electricalSet.add(data.subcategory.trim()); else cleaningSet.add(data.subcategory.trim()); }
                    if (data.childcategory && data.childcategory !== 'Γενικά') childSet.add(data.childcategory.trim());
                    if (data.subchildcategory && data.subchildcategory !== 'Γενικά') subchildSet.add(data.subchildcategory.trim());
                    if (data.supplier && data.supplier.trim() !== '') supplierSet.add(data.supplier.trim());
                    if (data.supplier2 && data.supplier2.trim() !== '') supplierSet.add(data.supplier2.trim());
                    if (data.unit && data.unit.trim() !== '') unitSet.add(data.unit.trim());
                });

                const refreshDropdown = (selectEl, set) => {
                    const current = selectEl.value; const promptOpt = selectEl.options[0]; const newOpt = selectEl.options[selectEl.options.length - 1];
                    selectEl.innerHTML = ''; selectEl.appendChild(promptOpt);
                    Array.from(set).sort().forEach(sub => { const opt = document.createElement('option'); opt.value = sub; opt.textContent = sub; selectEl.appendChild(opt); });
                    selectEl.appendChild(newOpt);
                    if (Array.from(selectEl.options).some(o => o.value === current)) selectEl.value = current;
                };
                refreshDropdown(subcleaningSelect, cleaningSet); refreshDropdown(subelectricalSelect, electricalSet);

                const updateDatalist = (id, set) => {
                    const dl = document.getElementById(id);
                    if(dl) { dl.innerHTML = ''; Array.from(set).sort().forEach(val => { const opt = document.createElement('option'); opt.value = val; dl.appendChild(opt); }); }
                };
                updateDatalist('child-list', childSet); updateDatalist('subchild-list', subchildSet); updateDatalist('supplier-list', supplierSet); updateDatalist('unit-list', unitSet);

                isItemsLoaded = true;
                renderEverything();
            });

            const historyQuery = query(collection(db, "history"), orderBy("createdAt", "desc"));
            let historyInitialLoadDone = false;
            unsubscribeHistory = onSnapshot(historyQuery, (snapshot) => {
                if (historyInitialLoadDone) {
                    snapshot.docChanges().forEach((change) => {
                        if (change.type === 'added' && change.doc.data().type !== 'adjust') {
                            showTakeNotification(change.doc.data());
                        }
                    });
                }
                historyInitialLoadDone = true;
                globalHistoryLogs = []; snapshot.forEach(docSnap => { globalHistoryLogs.push({ ...docSnap.data(), id: docSnap.id }); });
                renderHistoryList();
                renderChangesList();
            });

            const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
            const consumptionQuery = query(collection(db, "history"), where("createdAt", ">=", thirtyDaysAgo));
            unsubscribeConsumption = onSnapshot(consumptionQuery, (snapshot) => {
                const totals = Object.create(null);
                snapshot.forEach(docSnap => {
                    const data = docSnap.data();
                    if (data.reversed || data.type === 'adjust') return;
                    const key = data.item || 'Άγνωστο';
                    const qty = typeof data.quantity === 'number' ? data.quantity : 0;
                    totals[key] = (totals[key] || 0) + (data.type === 'add' ? -qty : qty);
                });

                const sorted = Object.entries(totals).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 10);
                renderConsumptionChart(sorted);
            });

            refreshBackupPill();
            backupTimer = setInterval(refreshBackupPill, 30 * 60 * 1000);

            let undosInitialLoadDone = false;
            unsubscribeUndos = onSnapshot(query(collection(db, "undos"), orderBy("createdAt", "desc"), limit(100)), (snapshot) => {
                if (undosInitialLoadDone) {
                    snapshot.docChanges().forEach((change) => { if (change.type === 'added') showUndoNotification(change.doc.data()); });
                }
                undosInitialLoadDone = true;
                const undos = []; snapshot.forEach(d => undos.push({ ...d.data(), id: d.id }));
                renderUndosList(undos);
            });

            const receiptsQuery = query(collection(db, "receipts"), orderBy("createdAt", "desc"), limit(50));
            let receiptsInitialLoadDone = false;
            unsubscribeReceipts = onSnapshot(receiptsQuery, (snapshot) => {
                if (receiptsInitialLoadDone) {
                    snapshot.docChanges().forEach((change) => {
                        if (change.type === 'added' && change.doc.data().source === 'tablet') showReceiptNotification(change.doc.data());
                    });
                }
                receiptsInitialLoadDone = true;
                const receiptsContainer = document.getElementById('receipts-container');
                receiptsContainer.innerHTML = '';
                const receipts = []; snapshot.forEach(docSnap => { receipts.push({ ...docSnap.data(), id: docSnap.id }); });
                if (receipts.length === 0) { receiptsContainer.innerHTML = '<div style="color: #94a3b8; font-size: 14px; text-align: center;">Δεν υπάρχουν καταγεγραμμένες παραλαβές ακόμα.</div>'; return; }

                receipts.forEach(r => {
                    const div = document.createElement('div'); div.className = 'history-item';
                    let receivedByHtml = r.receivedBy ? ` — παρέλαβε <span class="history-worker">${esc(r.receivedBy)}</span>` : '';
                    div.innerHTML = `
                        <div style="text-align: left; flex: 1; padding-right: 10px;">
                            <div><span style="color:#10b981; font-weight:700;">+${esc(r.quantity)} ${esc(r.unit || '')}${r.boxes ? ` (${esc(r.boxes)} κούτες)` : ''}</span> <span>στο <b>${esc(r.item)}</b></span>${receivedByHtml}</div>
                        </div>
                        <div style="display:flex; align-items:center; flex-shrink: 0;">
                            <span class="history-time">${esc(r.timestamp)}</span>
                            <button class="btn-undo" title="Ακύρωση αυτής της παραλαβής">↩️ Αναίρεση</button>
                        </div>
                    `;
                    const undoBtn = div.querySelector('.btn-undo');
                    if (r.reversed) { undoBtn.disabled = true; undoBtn.textContent = 'Αναιρέθηκε'; }
                    undoBtn.addEventListener('click', async () => {
                        if (!r.itemId) { alert("Αυτή είναι παλιά εγγραφή και δεν μπορεί να αναιρεθεί αυτόματα."); return; }
                        if (confirm(`Θέλετε να ακυρώσετε την παραλαβή και να αφαιρεθούν ${r.quantity} ${r.unit || ''} από το απόθεμα;`)) {
                            try { await reverseMovement(db, "receipts", r.id, "Admin", true); } catch(e) { alert(movementError(e)); }
                        }
                    });
                    receiptsContainer.appendChild(div);
                });
            });
        }

        function renderConsumptionChart(sortedEntries) {
            const canvas = document.getElementById('consumption-chart');
            const emptyMsg = document.getElementById('consumption-chart-empty');

            if (consumptionChartInstance) { consumptionChartInstance.destroy(); consumptionChartInstance = null; }

            if (typeof Chart === 'undefined') { canvas.style.display = 'none'; emptyMsg.style.display = 'block'; emptyMsg.textContent = 'Το γράφημα δεν είναι διαθέσιμο εκτός σύνδεσης.'; return; }
            if (!sortedEntries || sortedEntries.length === 0) {
                canvas.style.display = 'none';
                emptyMsg.style.display = 'block';
                return;
            }
            canvas.style.display = 'block';
            emptyMsg.style.display = 'none';

            const labels = sortedEntries.map(([name]) => name.length > 40 ? name.slice(0, 40) + '…' : name);
            const values = sortedEntries.map(([, qty]) => qty);

            consumptionChartInstance = new Chart(canvas.getContext('2d'), {
                type: 'bar',
                data: {
                    labels: labels,
                    datasets: [{
                        label: 'Ποσότητα (τελ. 30 ημέρες)',
                        data: values,
                        backgroundColor: '#38bdf8',
                        borderRadius: 4
                    }]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { beginAtZero: true, ticks: { color: '#94a3b8' }, grid: { color: '#334155' } },
                        y: { ticks: { color: '#e2e8f0', font: { size: 12 } }, grid: { display: false } }
                    }
                }
            });
        }

        const addItemInputs = ['new-name', 'new-code', 'new-image', 'new-supplier', 'new-supplier2', 'new-stock', 'new-unit', 'new-box-multiplier', 'new-min-stock', 'new-cleaning-text', 'new-electrical-text', 'new-childcategory', 'new-subchildcategory'];
        addItemInputs.forEach(id => { const el = document.getElementById(id); if (el) { el.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('add-item-btn').click(); } }); } });

        document.getElementById('add-item-btn').addEventListener('click', async () => {
            let name = document.getElementById('new-name').value.trim(); if (!name) name = "Χωρίς Όνομα"; 
            let code = document.getElementById('new-code').value.trim();
            let imageUrl = document.getElementById('new-image').value.trim();
            if (imageUrl && !safeImageUrl(imageUrl)) { alert("Μόνο έγκυρες HTTPS εικόνες."); return; }
            
            let supplier = document.getElementById('new-supplier').value.trim();
            let supplier2 = document.getElementById('new-supplier2').value.trim();
            
            let stock = parseInt(document.getElementById('new-stock').value); if (isNaN(stock) || stock < 0) stock = 0; 
            let boxMultiplier = parseInt(document.getElementById('new-box-multiplier').value); if (isNaN(boxMultiplier) || boxMultiplier <= 0) boxMultiplier = 0; 
            
            let unit = document.getElementById('new-unit').value.trim() || "τμχ";
            let minStock = parseInt(document.getElementById('new-min-stock').value); if (isNaN(minStock) || minStock < 0) minStock = 5; 

            const category = categorySelect.value || 'cleaning';
            const childcategory = document.getElementById('new-childcategory').value.trim() || 'Γενικά'; 
            const subchildcategory = document.getElementById('new-subchildcategory').value.trim() || 'Γενικά';
            let subcategory = category === 'cleaning' ? (subcleaningSelect.value === '__NEW__' ? document.getElementById('new-cleaning-text').value.trim() : subcleaningSelect.value) : (subelectricalSelect.value === '__NEW__' ? document.getElementById('new-electrical-text').value.trim() : subelectricalSelect.value);
            if (!subcategory || subcategory === "-- Επιλέξτε Όνομα --") subcategory = "Γενικά"; 
            
            try { await addDoc(collection(db, "items"), { 
                name: name, code: code, imageUrl: imageUrl, 
                supplier: supplier, supplier2: supplier2, 
                stock: stock, unit: unit, minStock: minStock, boxMultiplier: boxMultiplier,
                category: category, subcategory: subcategory, childcategory: childcategory, subchildcategory: subchildcategory 
            }); } catch(e) { alert("Το προϊόν δεν αποθηκεύτηκε. Ελέγξτε τα πεδία."); return; }
            
            document.getElementById('new-name').value = ''; document.getElementById('new-code').value = ''; document.getElementById('new-image').value = ''; 
            document.getElementById('new-supplier').value = ''; document.getElementById('new-supplier2').value = '';
            document.getElementById('new-stock').value = ''; document.getElementById('new-min-stock').value = ''; document.getElementById('new-box-multiplier').value = '';
            document.getElementById('new-unit').value = ''; document.getElementById('new-childcategory').value = ''; document.getElementById('new-subchildcategory').value = ''; 
            subcleaningSelect.value = ''; document.getElementById('new-cleaning-text').value = ''; document.getElementById('new-cleaning-text').style.display = 'none';
            subelectricalSelect.value = ''; document.getElementById('new-electrical-text').value = ''; document.getElementById('new-electrical-text').style.display = 'none';

            document.getElementById('admin-panel').style.display = 'none';
            document.getElementById('toggle-add-panel-btn').textContent = '➕ Προσθήκη Νέου Προϊόντος';
        });
// Delegated numeric input handler (works for dynamic product cards).
document.addEventListener("input", e => { if (e.target.matches('input[type="number"][inputmode="numeric"]')) e.target.value = e.target.value.replace(/[^0-9]/g, ""); });
