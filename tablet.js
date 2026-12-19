import { recordMovement, reverseMovement, movementError } from "./inventory.js";
import { esc, csvCell, safeImageUrl, mountImage, validateBackup } from "./security.js";
import { initializeApp, getFirestore, collection, onSnapshot, doc, updateDoc, increment, addDoc, setDoc, getDocs, query, where, orderBy, runTransaction, enableIndexedDbPersistence } from "./mock-firebase.js";

        const app = initializeApp({});
        const db = getFirestore(app);
        
        enableIndexedDbPersistence(db).catch((err) => { console.warn("Offline persistence issue:", err); });

        const searchInput = document.getElementById('search-input');
        const searchToggleBtn = document.getElementById('search-toggle-btn');
        const searchBoxWrapper = document.getElementById('search-box-wrapper');

        const cleaningContainer = document.getElementById('cleaning-container');
        const electricalContainer = document.getElementById('electrical-container');
        const loadingMsg = document.getElementById('loading-msg');
        const workerSelect = document.getElementById('worker-name');
        const newWorkerInput = document.getElementById('new-worker-input');
        const destinationSelect = document.getElementById('destination-select');
        let unsubscribeWorkers = null;
        let unsubscribeItems = null;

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

        function showToast(message) {
            const toast = document.getElementById("toast");
            toast.innerText = message;
            toast.className = "toast show";
            setTimeout(() => { toast.className = toast.className.replace("show", ""); }, 2500);
        }

        workerSelect.addEventListener('change', function() {
            if (this.value === '__NEW_WORKER__') { newWorkerInput.style.display = 'block'; newWorkerInput.focus(); } 
            else { newWorkerInput.style.display = 'none'; newWorkerInput.value = ''; }
        });
        newWorkerInput.addEventListener('keypress', function(e) { if (e.key === 'Enter') { e.preventDefault(); newWorkerInput.blur(); } });

        let html5QrCode = null;
        let isCameraActive = false;

        document.getElementById('camera-btn').addEventListener('click', () => {
            document.getElementById('barcode-modal').style.display = 'flex';
            if (!html5QrCode) {
                html5QrCode = new Html5Qrcode("reader");
            }
            html5QrCode.start(
                { facingMode: "environment" },
                { fps: 10, qrbox: { width: 250, height: 250 } },
                onScanSuccess,
                onScanFailure
            ).then(() => {
                isCameraActive = true;
            }).catch((err) => {
                console.error("Δεν ήταν δυνατή η εκκίνηση της κάμερας.", err);
                alert("Δεν ήταν δυνατή η πρόσβαση στην πίσω κάμερα.");
                document.getElementById('barcode-modal').style.display = 'none';
            });
        });

        function playScanBeep() {
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const oscillator = ctx.createOscillator();
                const gainNode = ctx.createGain();
                oscillator.connect(gainNode);
                gainNode.connect(ctx.destination);
                oscillator.type = 'sine';
                oscillator.frequency.setValueAtTime(1200, ctx.currentTime);
                gainNode.gain.setValueAtTime(0.25, ctx.currentTime);
                gainNode.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
                oscillator.start();
                oscillator.stop(ctx.currentTime + 0.15);
            } catch (e) {}
        }

        function onScanSuccess(decodedText, decodedResult) {
            if (html5QrCode && isCameraActive) {
                playScanBeep();
                html5QrCode.stop().then(() => {
                    isCameraActive = false;
                    document.getElementById('barcode-modal').style.display = 'none';
                    searchInput.value = decodedText;
                    searchBoxWrapper.style.display = 'block';
                    searchToggleBtn.classList.add('active');
                    applySearchFilter();
                    document.querySelectorAll(`.item-card[data-code="${CSS.escape(decodedText)}"]`).forEach(c => {
                        c.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    });
                }).catch(() => {});
            }
        }

        function onScanFailure(error) { }

        document.getElementById('close-camera-btn').addEventListener('click', () => {
            if (html5QrCode && isCameraActive) {
                html5QrCode.stop().then(() => {
                    isCameraActive = false;
                    document.getElementById('barcode-modal').style.display = 'none';
                }).catch(() => {
                    document.getElementById('barcode-modal').style.display = 'none';
                });
            } else {
                document.getElementById('barcode-modal').style.display = 'none';
            }
        });

        searchToggleBtn.addEventListener('click', () => {
            if (searchBoxWrapper.style.display === 'none' || searchBoxWrapper.style.display === '') {
                searchBoxWrapper.style.display = 'block'; searchToggleBtn.classList.add('active'); searchInput.focus();
            } else {
                searchBoxWrapper.style.display = 'none'; searchToggleBtn.classList.remove('active'); searchInput.value = ''; applySearchFilter();
            }
        });

        searchInput.addEventListener('input', applySearchFilter);

        function applySearchFilter() {
            const term = searchInput.value.toLowerCase();
            
            document.querySelectorAll('details').forEach(d => { 
                d.open = false; 
                d.style.display = 'block'; 
            });
            const divider = document.querySelector('.divider');
            if(divider) divider.style.display = 'block';

            document.querySelectorAll('.item-card').forEach(card => {
                const searchStr = card.dataset.search.toLowerCase();
                if (searchStr.includes(term)) {
                    card.style.display = 'flex';
                    if (term !== "") {
                        let parent = card.parentElement;
                        while (parent && parent.id !== 'main-app') {
                            if (parent.tagName === 'DETAILS') { parent.open = true; }
                            parent = parent.parentElement;
                        }
                    }
                } else {
                    card.style.display = 'none';
                }
            });

            if (term !== "") {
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

        const undoModal = document.getElementById('undo-modal');
        const undoList = document.getElementById('undo-list');
        const undoSelect = document.getElementById('undo-worker-select');
        let undoEntries = [];

        function fillUndoWorkers() {
            undoSelect.innerHTML = '<option value="" disabled selected>-- Επιλέξτε Όνομα --</option>';
            Array.from(workerSelect.options).forEach(o => {
                if (!o.value || o.value === '__NEW_WORKER__') return;
                const opt = document.createElement('option'); opt.value = o.value; opt.textContent = o.textContent; undoSelect.appendChild(opt);
            });
            const cur = workerSelect.value;
            if (cur && cur !== '__NEW_WORKER__' && Array.from(undoSelect.options).some(o => o.value === cur)) undoSelect.value = cur;
        }

        async function loadUndoEntries() {
            undoList.innerHTML = '<div class="undo-empty">Φόρτωση...</div>';
            const since = Date.now() - 48 * 60 * 60 * 1000;
            try {
                const [hSnap, rSnap] = await Promise.all([
                    getDocs(query(collection(db, "history"), where("createdAt", ">=", since), orderBy("createdAt", "desc"))),
                    getDocs(query(collection(db, "receipts"), where("createdAt", ">=", since), orderBy("createdAt", "desc")))
                ]);
                undoEntries = [];
                hSnap.forEach(d => {
                    const x = d.data();
                    if (x.reversed || !x.itemId || x.type === 'adjust') return;
                    undoEntries.push({ coll: 'history', id: d.id, kind: x.type === 'add' ? 'add' : 'take', worker: x.worker || '', item: x.item || '', itemId: x.itemId, quantity: x.quantity || 0, qtyText: x.quantityText || String(x.quantity), destination: x.destination || '', reason: x.reason || '', timestamp: x.timestamp || '', createdAt: x.createdAt || 0 });
                });
                rSnap.forEach(d => {
                    const x = d.data();
                    if (x.reversed || x.source !== 'tablet' || !x.itemId) return;
                    undoEntries.push({ coll: 'receipts', id: d.id, kind: 'receipt', worker: x.receivedBy || '', item: x.item || '', itemId: x.itemId, quantity: x.quantity || 0, qtyText: `+${x.quantity} ${x.unit || ''}${x.boxes ? ` (${x.boxes} κούτες)` : ''}`.trim(), destination: '', reason: '', timestamp: x.timestamp || '', createdAt: x.createdAt || 0 });
                });
                undoEntries.sort((a, b) => b.createdAt - a.createdAt);
                renderUndoList();
            } catch (e) {
                undoList.innerHTML = '<div class="undo-empty">⚠️ Δεν ήταν δυνατή η φόρτωση. Ελέγξτε τη σύνδεση.</div>';
            }
        }

        function renderUndoList() {
            undoList.innerHTML = '';
            if (undoEntries.length === 0) { undoList.innerHTML = '<div class="undo-empty">Δεν υπάρχουν κινήσεις τις τελευταίες 48 ώρες.</div>'; return; }
            const verbs = { take: 'πήρε', add: 'πρόσθεσε', receipt: 'παρέλαβε' };
            undoEntries.forEach(entry => {
                const row = document.createElement('div'); row.className = 'undo-row';
                const main = document.createElement('div'); main.className = 'undo-row-main';
                const line1 = document.createElement('div');
                const b = document.createElement('b'); b.textContent = entry.worker;
                line1.appendChild(b);
                line1.appendChild(document.createTextNode(` ${verbs[entry.kind]} ${entry.qtyText} — ${entry.item}`));
                const line2 = document.createElement('div'); line2.className = 'undo-row-sub';
                const extra = [entry.timestamp, entry.destination ? `📍 ${entry.destination}` : '', entry.reason ? `📝 ${entry.reason}` : ''].filter(Boolean);
                line2.textContent = extra.join(' · ');
                main.appendChild(line1); main.appendChild(line2);
                const btn = document.createElement('button'); btn.className = 'undo-row-btn'; btn.textContent = '↩️ Αναίρεση';
                btn.addEventListener('click', () => performUndo(entry, btn));
                row.appendChild(main); row.appendChild(btn);
                undoList.appendChild(row);
            });
        }

        async function performUndo(entry, btn) {
            const undoer = undoSelect.value;
            if (undoer && undoer !== entry.worker) { alert("Αναίρεση μόνο από τον αρχικό εργαζόμενο."); return; }
            if (!undoer) { alert('⚠️ Επιλέξτε πρώτα το όνομά σας!'); undoSelect.focus(); return; }
            const verbs = { take: 'πήρε', add: 'πρόσθεσε', receipt: 'παρέλαβε' };
            if (!confirm(`Αναίρεση: ${entry.worker} ${verbs[entry.kind]} ${entry.qtyText} — ${entry.item};\n\nΗ αναίρεση θα καταγραφεί στο όνομά σας (${undoer}).`)) return;
            btn.disabled = true;
            try {
                await reverseMovement(db, entry.coll, entry.id, undoer);
                showToast('↩️ Η κίνηση αναιρέθηκε');
                undoEntries = undoEntries.filter(e => !(e.coll === entry.coll && e.id === entry.id));
                renderUndoList();
            } catch (e) {
                btn.disabled = false;
                if (e.message === 'GONE') { alert('Αυτή η κίνηση έχει ήδη αναιρεθεί.'); loadUndoEntries(); }
                else if (e.message === 'OWNER') alert(movementError(e));
                else if (e.message === 'NOSTOCK') alert('⚠️ Δεν μπορεί να αναιρεθεί: το τρέχον απόθεμα δεν επαρκεί.');
                else if (e.message === 'NOITEM') alert('⚠️ Το προϊόν δεν υπάρχει πια.');
                else alert('⚠️ Η αναίρεση δεν ολοκληρώθηκε. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.');
            }
        }

        document.getElementById('undo-open-btn').addEventListener('click', () => {
            fillUndoWorkers();
            undoModal.style.display = 'flex';
            loadUndoEntries();
        });
        document.getElementById('undo-close-btn').addEventListener('click', () => { undoModal.style.display = 'none'; });
        undoModal.addEventListener('click', (e) => { if (e.target === undoModal) undoModal.style.display = 'none'; });

        async function resolveWorker() {
            let worker = workerSelect.value;
            if (!worker || worker === "-- Επιλέξτε Όνομα --") { alert("⚠️ Παρακαλώ επιλέξτε το όνομά σας!"); workerSelect.focus(); return null; }
            if (worker === '__NEW_WORKER__') {
                worker = newWorkerInput.value.trim().toUpperCase();
                if (!worker) { alert("⚠️ Πληκτρολογήστε το όνομά σας!"); newWorkerInput.focus(); return null; }
                try { await setDoc(doc(db, "workers", worker), { name: worker }); } catch(e) { alert("Το όνομα δεν αποθηκεύτηκε. Δοκιμάστε ξανά."); return null; }
            }
            return worker;
        }

        let receiveTimer = null;
        function setReceiveMode(on) {
            document.body.classList.toggle('receive-mode', on);
            document.getElementById('receive-banner').style.display = on ? 'flex' : 'none';
            document.getElementById('receive-toggle-btn').classList.toggle('active', on);
            clearTimeout(receiveTimer);
            if (on) receiveTimer = setTimeout(() => setReceiveMode(false), 3 * 60 * 1000);
        }
        document.getElementById('receive-toggle-btn').addEventListener('click', () => {
            if (document.body.classList.contains('receive-mode')) { setReceiveMode(false); return; }
            const w = workerSelect.value;
            if (!w || w === "-- Επιλέξτε Όνομα --") { alert("⚠️ Επιλέξτε πρώτα το όνομά σας για να καταγραφεί η παραλαβή στο όνομά σας!"); workerSelect.focus(); return; }
            setReceiveMode(true);
        });
        document.getElementById('receive-exit-btn').addEventListener('click', () => setReceiveMode(false));

        function resetTabletUI() {
            document.querySelectorAll('details').forEach(d => d.open = false);
            workerSelect.selectedIndex = 0; newWorkerInput.style.display = 'none'; newWorkerInput.value = '';
            destinationSelect.value = 'Έδρα';
            searchInput.value = ''; searchBoxWrapper.style.display = 'none'; searchToggleBtn.classList.remove('active');
            
            document.querySelectorAll('.reason-input').forEach(inp => inp.value = '');
            
            applySearchFilter(); window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        function loadData() {
            if (unsubscribeWorkers) unsubscribeWorkers();
            if (unsubscribeItems) unsubscribeItems();

            unsubscribeWorkers = onSnapshot(collection(db, "workers"), (snapshot) => {
                const currentSelection = workerSelect.value; const defaultOpt = workerSelect.options[0];
                workerSelect.innerHTML = ''; workerSelect.appendChild(defaultOpt);
                const workers = []; snapshot.forEach(docSnap => { workers.push({ id: docSnap.id, name: docSnap.data().name }); });
                workers.sort((a, b) => a.name.localeCompare(b.name)).forEach(w => {
                    const opt = document.createElement('option'); opt.value = w.name; opt.textContent = w.name; workerSelect.appendChild(opt);
                });
                const newOpt = document.createElement('option'); newOpt.value = "__NEW_WORKER__"; newOpt.textContent = "➕ Άλλος / Νέος Εργαζόμενος";
                workerSelect.appendChild(newOpt);
                if (currentSelection && currentSelection !== "__NEW_WORKER__" && Array.from(workerSelect.options).some(o => o.value === currentSelection)) { workerSelect.value = currentSelection; }
            });

            unsubscribeItems = onSnapshot(collection(db, "items"), (snapshot) => {
                const openStates = new Set();
                document.querySelectorAll('details[open]').forEach(d => {
                    const summary = d.querySelector('summary');
                    if (summary) openStates.add(summary.textContent.trim());
                });

                cleaningContainer.innerHTML = ''; electricalContainer.innerHTML = ''; loadingMsg.style.display = 'none';
                const tree = { cleaning: { items: [], children: Object.create(null) }, electrical: { items: [], children: Object.create(null) } };
                
                snapshot.forEach((docSnapshot) => {
                    const item = docSnapshot.data(); 
                    item.id = docSnapshot.id;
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

                const renderNode = (container, node, levelClass, summaryClass) => {
                    if (node.items && node.items.length > 0) {
                        const grid = document.createElement('div'); grid.className = 'sub-inventory-section';
                        node.items.sort((a, b) => a.name.localeCompare(b.name)).forEach(item => {
                            const isOutOfStock = item.stock <= 0;
                            const minStock = item.minStock !== undefined ? parseInt(item.minStock) : 5;
                            const isLowStock = item.stock <= minStock;
                            const stockColor = isLowStock && !isOutOfStock ? '#e53e3e' : '#3182ce';
                            const warningIcon = isLowStock && !isOutOfStock ? '⚠️' : '';
                            const unit = item.unit || 'τμχ';
                            
                            const imageHtml = `<div class="no-img image-placeholder">📦</div>`;

                            const searchString = `${item.name} ${item.code || ''} ${item.subcategory} ${item.childcategory} ${item.subchildcategory}`;

                            let boxMult = item.boxMultiplier && item.boxMultiplier > 1 ? parseInt(item.boxMultiplier) : 0;
                            
                            let buttonsHtml = '';
                            if (boxMult > 0) {
                                buttonsHtml = `
                                    <button class="take-btn" id="btn-unit-${esc(item.id)}" ${isOutOfStock ? 'disabled' : ''}>Πήρα ${esc(unit)}</button>
                                    <button class="take-btn" id="btn-box-${esc(item.id)}" style="background-color: #3182ce;" ${isOutOfStock ? 'disabled' : ''}>Πήρα Κούτα</button>
                                `;
                            } else {
                                buttonsHtml = `
                                    <button class="take-btn" id="btn-${esc(item.id)}" ${isOutOfStock ? 'disabled' : ''}>${isOutOfStock ? 'Τελείωσε' : 'Αφαίρεση'}</button>
                                `;
                            }

                            const card = document.createElement('div'); card.className = 'item-card';
                            card.dataset.search = searchString;
                            card.dataset.code = item.code || '';
                            card.innerHTML = `
                                <div class="card-top">
                                    ${imageHtml}
                                    <div class="item-name">
                                        <span>${esc(item.name)}</span>
                                        ${item.code ? `<span class="item-code">Κωδ: ${esc(item.code)}</span>` : ''}
                                    </div>
                                </div>
                                <div class="item-stock" style="color: ${stockColor}">${esc(item.stock)} ${esc(unit)} ${warningIcon}</div>
                                
                                <div class="action-area">
                                    <input type="number" id="input-${esc(item.id)}" class="qty-input" placeholder="Ποσότητα..." min="1" inputmode="numeric" pattern="[0-9]*">
                                    <div class="btn-row normal-actions">
                                        ${buttonsHtml}
                                        <button class="take-btn add-btn" id="add-${esc(item.id)}">➕ Προσθήκη</button>
                                    </div>
                                    <div class="btn-row receive-actions">
                                        ${boxMult > 0
                                            ? `<button class="take-btn rcv-btn" id="rcv-${esc(item.id)}">📥 Παραλαβή ${esc(unit)}</button>
                                               <button class="take-btn rcv-btn" id="rcv-box-${esc(item.id)}" style="background-color: #3182ce;">📥 Παραλαβή Κούτα</button>`
                                            : `<button class="take-btn rcv-btn" id="rcv-${esc(item.id)}">📥 Παραλαβή</button>`}
                                    </div>
                                </div>
                                <input type="text" id="reason-${esc(item.id)}" class="reason-input normal-actions" placeholder="Αιτιολογία (υποχρ. στην Προσθήκη)...">
                            `;
                            grid.appendChild(card);
                            
                            setTimeout(() => {
                                if (!card.isConnected) return;
                                mountImage(card.querySelector(".image-placeholder"), item.imageUrl, openImageModal);

                                const inputField = document.getElementById(`input-${item.id}`);
                                const reasonField = document.getElementById(`reason-${item.id}`);

                                const handleTake = async (isBox) => {
                                    const worker = await resolveWorker(); if (!worker) return;

                                    let inputVal = parseInt(inputField.value); if (isNaN(inputVal) || inputVal <= 0) inputVal = 1;
                                    let reasonText = reasonField.value.trim();
                                    let destination = destinationSelect.value || 'Έδρα';

                                    let multiplier = isBox ? boxMult : 1;
                                    let totalToRemove = inputVal * multiplier;

                                    

                                    inputField.blur(); reasonField.blur();
                                    if(document.activeElement) document.activeElement.blur();

                                    

                                    let logParts = [];
                                    if(item.childcategory && item.childcategory !== 'Γενικά') logParts.push(item.childcategory);
                                    if(item.subchildcategory && item.subchildcategory !== 'Γενικά') logParts.push(item.subchildcategory);
                                    let logSuffix = logParts.length > 0 ? ` (${logParts.join(' - ')})` : '';

                                    let historyQtyText = isBox 
                                        ? `${inputVal} Κούτες (${totalToRemove} ${unit})` 
                                        : `${totalToRemove} ${unit}`;

                                    try { await recordMovement(db, item.id, -totalToRemove, "history", {
                                        worker: worker, 
                                        item: `${item.subcategory}: ${item.name}${logSuffix}`,
                                        itemId: item.id,
                                        quantity: totalToRemove, 
                                        quantityText: historyQtyText,
                                        reason: reasonText,
                                        destination: destination,
                                        timestamp: new Date().toLocaleString('el-GR'), 
                                        createdAt: Date.now()
                                    }); } catch (e) { alert(movementError(e)); return; }

                                    showToast(`✅ Αφαιρέθηκαν ${historyQtyText}`);
                                    inputField.value = ''; reasonField.value = '';
                                    setTimeout(() => { resetTabletUI(); }, 2500);
                                };

                                const handleAdd = async () => {
                                    const worker = await resolveWorker(); if (!worker) return;
                                    let v = parseInt(inputField.value); if (isNaN(v) || v <= 0) v = 1;
                                    const reasonText = reasonField.value.trim();
                                    if (!reasonText) { alert("⚠️ Γράψτε την αιτιολογία (π.χ. επιστροφή / αλλαγή νούμερου)!"); reasonField.focus(); return; }

                                    inputField.blur(); reasonField.blur();
                                    if(document.activeElement) document.activeElement.blur();

                                    

                                    let logParts = [];
                                    if(item.childcategory && item.childcategory !== 'Γενικά') logParts.push(item.childcategory);
                                    if(item.subchildcategory && item.subchildcategory !== 'Γενικά') logParts.push(item.subchildcategory);
                                    let logSuffix = logParts.length > 0 ? ` (${logParts.join(' - ')})` : '';

                                    try { await recordMovement(db, item.id, v, "history", {
                                        worker: worker,
                                        item: `${item.subcategory}: ${item.name}${logSuffix}`,
                                        itemId: item.id,
                                        quantity: v,
                                        quantityText: `+${v} ${unit}`,
                                        reason: reasonText,
                                        type: 'add',
                                        timestamp: new Date().toLocaleString('el-GR'),
                                        createdAt: Date.now()
                                    }); } catch (e) { alert(movementError(e)); return; }

                                    showToast(`✅ Προστέθηκαν ${v} ${unit}`);
                                    inputField.value = ''; reasonField.value = '';
                                    setTimeout(() => { resetTabletUI(); }, 2500);
                                };

                                const handleReceive = async (isBox) => {
                                    const worker = await resolveWorker(); if (!worker) return;
                                    let v = parseInt(inputField.value); if (isNaN(v) || v <= 0) v = 1;
                                    const boxes = (isBox === true && boxMult > 0) ? v : 0;
                                    if (boxes) v = boxes * boxMult;
                                    inputField.blur();
                                    if(document.activeElement) document.activeElement.blur();

                                    
                                    try { await recordMovement(db, item.id, v, "receipts", {
                                        itemId: item.id,
                                        item: `${item.subcategory}: ${item.name}`,
                                        quantity: v,
                                        unit: unit,
                                        ...(boxes ? { boxes: boxes, boxMultiplier: boxMult } : {}),
                                        receivedBy: worker,
                                        source: 'tablet',
                                        timestamp: new Date().toLocaleString('el-GR'),
                                        createdAt: Date.now()
                                    }); } catch (e) { alert(movementError(e)); return; }

                                    showToast(boxes ? `📥 Παραλαβή: +${boxes} κούτες (${v} ${unit}) — ${item.name}` : `📥 Παραλαβή: +${v} ${unit} — ${item.name}`);
                                    inputField.value = '';
                                    if (document.body.classList.contains('receive-mode')) setReceiveMode(true);
                                };

                                const onEnter = () => { if (document.body.classList.contains('receive-mode')) handleReceive(false); else handleTake(false); };

                                document.getElementById(`add-${item.id}`).addEventListener('click', handleAdd);
                                document.getElementById(`rcv-${item.id}`).addEventListener('click', () => handleReceive(false));
                                if (boxMult > 0) document.getElementById(`rcv-box-${item.id}`).addEventListener('click', () => handleReceive(true));
                                if (isOutOfStock) {
                                    inputField.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (document.body.classList.contains('receive-mode')) handleReceive(false); } });
                                }

                                if (!isOutOfStock) {
                                    if (boxMult > 0) {
                                        document.getElementById(`btn-unit-${item.id}`).addEventListener('click', () => handleTake(false));
                                        document.getElementById(`btn-box-${item.id}`).addEventListener('click', () => handleTake(true));
                                        
                                        inputField.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } });
                                        reasonField.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } });
                                    } else {
                                        document.getElementById(`btn-${item.id}`).addEventListener('click', () => handleTake(false));
                                        inputField.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } });
                                        reasonField.addEventListener('keypress', (e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } });
                                    }
                                }
                            }, 0);
                        });
                        container.appendChild(grid);
                    }
                    if (node.children) {
                        Object.keys(node.children).sort().forEach(childKey => {
                            const details = document.createElement('details'); details.className = levelClass;
                            details.innerHTML = `<summary class="${esc(summaryClass)}">${esc(childKey)}</summary><div class="node-container" style="padding-top: 8px; padding-bottom: 5px;"></div>`;
                            renderNode(details.querySelector('.node-container'), node.children[childKey], 'sub-child-details', 'sub-child-summary');
                            container.appendChild(details);
                        });
                    }
                };

                const renderCategory = (container, catData) => {
                    if(!catData || !catData.children) return;
                    Object.keys(catData.children).sort().forEach(subKey => {
                        const details = document.createElement('details'); details.className = 'sub-details';
                        details.innerHTML = `<summary class="sub-summary">${esc(subKey)}</summary><div class="node-container" style="padding-top: 10px;"></div>`;
                        renderNode(details.querySelector('.node-container'), catData.children[subKey], 'child-details', 'child-summary');
                        container.appendChild(details);
                    });
                };

                renderCategory(cleaningContainer, tree.cleaning); renderCategory(electricalContainer, tree.electrical);

                applySearchFilter();

                if (searchInput.value.trim() === '') {
                    document.querySelectorAll('details').forEach(d => {
                        const summary = d.querySelector('summary');
                        if (summary && openStates.has(summary.textContent.trim())) { d.open = true; }
                    });
                }
            });
        }

        loadData();
// Delegated numeric input handler (works for dynamic product cards).
document.addEventListener("input", e => { if (e.target.matches('input[type="number"][inputmode="numeric"]')) e.target.value = e.target.value.replace(/[^0-9]/g, ""); });
