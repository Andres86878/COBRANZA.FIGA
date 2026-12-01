/* ==========================================================================
   KROMATIK DESPACHO · Motor de Notas de Despacho, Descuentos y Cobranza
   100% Offline-First · LocalStorage + Respaldo JSON + PDF + WhatsApp
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'kromatik_despacho_v1';
  const ACCOUNTS_KEY = 'kromatik_despacho_accounts_v1';
  const SESSION_KEY = 'kromatik_despacho_session_v1';
  const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const MONTHS_FULL = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  const DEFAULT_SETTINGS = {
    bizName: 'Kromatik Despacho',
    bizRif: 'J-50482910-4',
    bizPhone: '+58 412 530 2211',
    bizEmail: 'ventas@tudistribuidora.com',
    bizAddress: 'Caracas, Venezuela',
    prefix: 'ND-',
    defaultDays: 25,
    currency: '$',
    bsRate: 0,
    bcvUsd: 0,
    bcvEur: 0,
    bcvMode: 'both', // 'both' | 'usd' | 'eur' | 'none'
    bcvAutoSync: true,
    bcvLastSyncDate: '',
    bcvLastSyncAt: '',
    bcvSource: '',
    logoDataUrl: ''
  };

  let currentUser = null;

  let db = {
    settings: { ...DEFAULT_SETTINGS },
    clients: [],
    notes: []
  };

  const ui = {
    view: 'dashboard',
    dashRemFilter: 'all',
    selectedYear: new Date().getFullYear(),
    selectedMonth: new Date().getMonth(),
    statusFilter: 'all',
    notesSearch: '',
    clientFilter: 'all',
    clientsSearch: '',
    activePreviewNoteId: null,
    activeClientDetailId: null,
    quickClientCallback: null,
    confirmCallback: null
  };

  /* ---------- Utilidades ---------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const uid = (prefix = 'id') => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  const esc = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const addDaysISO = (isoDate, days) => {
    const [y, m, d] = (isoDate || todayISO()).split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    dt.setDate(dt.getDate() + (Number(days) || 0));
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  };

  const daysBetweenISO = (fromISO, toISO) => {
    if (!fromISO || !toISO) return 0;
    const [y1, m1, d1] = fromISO.split('-').map(Number);
    const [y2, m2, d2] = toISO.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  };

  const formatDate = (iso) => {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return `${String(d).padStart(2, '0')} ${MONTHS_SHORT[m - 1]} ${y}`;
  };

  const formatDateShort = (iso) => {
    if (!iso) return '—';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return `${String(d).padStart(2, '0')} ${MONTHS_SHORT[m - 1]}`;
  };

  const formatMoney = (amount) => {
    const sym = db.settings.currency || '$';
    const val = Number(amount) || 0;
    const formatted = Math.abs(val).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    const sign = val < 0 ? '-' : '';
    return sym === 'Bs' ? `${sign}Bs ${formatted}` : `${sign}${sym}${formatted}`;
  };

  const formatBsNum = (bsVal) => `Bs ${(Number(bsVal) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const getBcvConversions = (usdAmount, modeOverride = '') => {
    const mode = modeOverride || db.settings.bcvMode || 'both';
    if (mode === 'none' || db.settings.currency === 'Bs') return { showUsd: false, showEur: false, bsUsd: 0, bsEur: 0, rateUsd: 0, rateEur: 0 };
    const amt = Number(usdAmount) || 0;
    const rateUsd = Number(db.settings.bcvUsd) || Number(db.settings.bsRate) || 0;
    const rateEur = Number(db.settings.bcvEur) || 0;
    const showUsd = (mode === 'both' || mode === 'usd') && rateUsd > 0;
    const showEur = (mode === 'both' || mode === 'eur') && rateEur > 0;
    return {
      showUsd,
      showEur,
      rateUsd,
      rateEur,
      bsUsd: showUsd ? round2(amt * rateUsd) : 0,
      bsEur: showEur ? round2(amt * rateEur) : 0
    };
  };

  const formatBs = (usdAmount, modeOverride = '') => {
    const c = getBcvConversions(usdAmount, modeOverride);
    const parts = [];
    if (c.showUsd) parts.push(`BCV $: ${formatBsNum(c.bsUsd)}`);
    if (c.showEur) parts.push(`BCV €: ${formatBsNum(c.bsEur)}`);
    return parts.join(' · ');
  };

  const buildBcvPillsHTML = (usdAmount, modeOverride = '') => {
    const c = getBcvConversions(usdAmount, modeOverride);
    if (!c.showUsd && !c.showEur) return '';
    return `<div class="bcv-pills-inline">
      ${c.showUsd ? `<span class="bcv-mini-pill">BCV $: ${formatBsNum(c.bsUsd)}</span>` : ''}
      ${c.showEur ? `<span class="bcv-mini-pill eur">BCV €: ${formatBsNum(c.bsEur)}</span>` : ''}
    </div>`;
  };

  const buildBcvBoxHTML = (usdAmount, modeOverride = '') => {
    const c = getBcvConversions(usdAmount, modeOverride);
    if (!c.showUsd && !c.showEur) return '';
    return `
      ${c.showUsd ? `<div class="bcv-line usd"><span>BCV Dólar (${formatBsNum(c.rateUsd)})</span><b>${formatBsNum(c.bsUsd)}</b></div>` : ''}
      ${c.showEur ? `<div class="bcv-line eur"><span>BCV Euro (${formatBsNum(c.rateEur)})</span><b>${formatBsNum(c.bsEur)}</b></div>` : ''}
    `;
  };

  const buildBcvInvoiceRowsHTML = (usdAmount, modeOverride = '') => {
    const c = getBcvConversions(usdAmount, modeOverride);
    if (!c.showUsd && !c.showEur) return '';
    return `
      ${c.showUsd ? `<div class="inv-tbs">BCV Dólar (${formatBsNum(c.rateUsd)}): <b style="color:#8CF3FF">${formatBsNum(c.bsUsd)}</b></div>` : ''}
      ${c.showEur ? `<div class="inv-tbs">BCV Euro (${formatBsNum(c.rateEur)}): <b style="color:#DFCCFF">${formatBsNum(c.bsEur)}</b></div>` : ''}
    `;
  };

  const buildBcvTextLines = (usdAmount, modeOverride = '') => {
    const c = getBcvConversions(usdAmount, modeOverride);
    const lines = [];
    if (c.showUsd) lines.push(`💵 En Bs (BCV Dólar ${formatBsNum(c.rateUsd)}): *${formatBsNum(c.bsUsd)}*`);
    if (c.showEur) lines.push(`💶 En Bs (BCV Euro ${formatBsNum(c.rateEur)}): *${formatBsNum(c.bsEur)}*`);
    return lines;
  };

  /* ---------- Actualización automática diaria de Tasas BCV (Dólar y Euro) ---------- */
  let bcvSyncing = false;

  const fetchJsonTimeout = async (url, ms = 6500) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  };

  const setSyncButtonsBusy = (busy) => {
    ['#dashSyncBcvBtn', '#settingsSyncBcvBtn', '#rfFetchNowBtn', '#sbSyncBcvBtn'].forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      el.classList.toggle('is-syncing', busy);
      el.disabled = busy;
    });
  };

  const syncBcvRates = async ({ force = false, silent = false } = {}) => {
    if (bcvSyncing) return false;
    const today = todayISO();
    if (!force && db.settings.bcvLastSyncDate === today && db.settings.bcvUsd > 0 && db.settings.bcvEur > 0) {
      return true;
    }

    bcvSyncing = true;
    setSyncButtonsBusy(true);

    let usd = 0;
    let eur = 0;
    let source = '';

    // 1) Primaria: DolarApi Venezuela (BCV Dólar + BCV Euro por separado)
    try {
      const [dUsd, dEur] = await Promise.all([
        fetchJsonTimeout('https://ve.dolarapi.com/v1/dolares/oficial'),
        fetchJsonTimeout('https://ve.dolarapi.com/v1/euros/oficial')
      ]);
      const pUsd = Number(dUsd?.promedio || dUsd?.venta || dUsd?.compra || 0);
      const pEur = Number(dEur?.promedio || dEur?.venta || dEur?.compra || 0);
      if (pUsd > 0) usd = round2(pUsd);
      if (pEur > 0) eur = round2(pEur);
      if (usd > 0 || eur > 0) source = 'BCV Oficial';
    } catch (_) {
      // Continuar con respaldo CDN
    }

    // 2) Respaldo automático: DolarVZLA CDN estático
    if (usd <= 0 || eur <= 0) {
      try {
        const dVz = await fetchJsonTimeout('https://rates.dolarvzla.com/bcv/current.json');
        const pUsd = Number(dVz?.current?.usd || 0);
        const pEur = Number(dVz?.current?.eur || 0);
        if (usd <= 0 && pUsd > 0) usd = round2(pUsd);
        if (eur <= 0 && pEur > 0) eur = round2(pEur);
        if ((usd > 0 || eur > 0) && !source) source = 'BCV Oficial';
      } catch (_) {
        // Sin conexión o servicios no disponibles
      }
    }

    bcvSyncing = false;
    setSyncButtonsBusy(false);

    if (usd > 0 || eur > 0) {
      if (usd > 0) { db.settings.bcvUsd = usd; db.settings.bsRate = usd; }
      if (eur > 0) db.settings.bcvEur = eur;
      db.settings.bcvLastSyncDate = today;
      db.settings.bcvLastSyncAt = new Date().toISOString();
      db.settings.bcvSource = source || 'BCV Oficial';
      saveDB();
      renderAll();

      // Si el modal de tasas está abierto, actualizar sus inputs
      if ($('#rateModal')?.classList.contains('open')) {
        $('#rfUsd').value = db.settings.bcvUsd || '';
        $('#rfEur').value = db.settings.bcvEur || '';
        $('#rfLastSync').textContent = `Actualizado hoy (${formatDateShort(today)}) · ${db.settings.bcvSource}`;
      }
      if (!silent) {
        toast(`Tasas BCV actualizadas: Dólar ${formatBsNum(db.settings.bcvUsd)} · Euro ${formatBsNum(db.settings.bcvEur)}`, 'ok');
      }
      return true;
    }

    if (!silent) {
      toast('No se pudo conectar al BCV ahora. Puedes escribir las tasas manualmente en "Editar".', 'err');
    }
    return false;
  };

  const initials = (name) => {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  };

  const cleanPhoneForWa = (phone) => {
    let digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 11 && digits.startsWith('0')) digits = '58' + digits.slice(1);
    else if (digits.length === 10 && digits.startsWith('4')) digits = '58' + digits;
    return digits;
  };

  /* ---------- Cálculos ---------- */
  const calcItem = (item) => {
    const qty = Math.max(0, Number(item.qty) || 0);
    const price = Math.max(0, Number(item.price) || 0);
    const discount = clamp(Number(item.discount) || 0, 0, 100);
    const gross = round2(qty * price);
    const discAmt = round2(gross * (discount / 100));
    const net = round2(gross - discAmt);
    return { qty, price, discount, gross, discAmt, net };
  };

  const calcItemsTotals = (items) => {
    let gross = 0;
    let discountTotal = 0;
    let total = 0;
    for (const it of items) {
      const c = calcItem(it);
      gross = round2(gross + c.gross);
      discountTotal = round2(discountTotal + c.discAmt);
      total = round2(total + c.net);
    }
    return { gross, discountTotal, total };
  };

  const getNoteState = (note) => {
    const total = round2(note.total || 0);
    const payments = Array.isArray(note.payments) ? note.payments : [];
    let paidAmount = round2(payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0));
    if (note.status === 'paid' && paidAmount < total) paidAmount = total;

    const balance = Math.max(0, round2(total - paidAmount));
    const isPaid = balance <= 0.009 && (total > 0 || note.status === 'paid');
    const isPartial = !isPaid && paidAmount > 0.009;
    const daysLeft = daysBetweenISO(todayISO(), note.dueDate);
    const isOverdue = !isPaid && daysLeft < 0;
    const isSoon = !isPaid && daysLeft >= 0 && daysLeft <= 5;

    let code = 'pending';
    if (isPaid) code = 'paid';
    else if (isPartial) code = 'partial';
    else if (isOverdue) code = 'overdue';

    const pctPaid = total > 0 ? Math.min(100, Math.round((paidAmount / total) * 100)) : (isPaid ? 100 : 0);

    let badgeText = '';
    if (isPaid) {
      badgeText = note.paidAt ? `Pagada · ${formatDateShort(note.paidAt)}` : 'Pagada';
    } else if (isOverdue) {
      const absD = Math.abs(daysLeft);
      badgeText = `Vencida hace ${absD} ${absD === 1 ? 'día' : 'días'}`;
    } else if (daysLeft === 0) {
      badgeText = 'Vence HOY';
    } else if (isPartial) {
      badgeText = `Abonada (${pctPaid}%) · faltan ${daysLeft}d`;
    } else if (isSoon) {
      badgeText = `Vence en ${daysLeft} ${daysLeft === 1 ? 'día' : 'días'}`;
    } else {
      badgeText = `Sin pagar · faltan ${daysLeft} días`;
    }

    return { total, paidAmount, balance, isPaid, isPartial, isOverdue, isSoon, daysLeft, code, pctPaid, badgeText };
  };

  const getClientById = (id) => db.clients.find((c) => c.id === id) || null;

  const getClientStats = (clientId) => {
    const notes = db.notes.filter((n) => n.clientId === clientId);
    let bought = 0, paid = 0, debt = 0, pendingCount = 0, overdueCount = 0;
    for (const n of notes) {
      const st = getNoteState(n);
      bought = round2(bought + st.total);
      paid = round2(paid + st.paidAmount);
      debt = round2(debt + st.balance);
      if (!st.isPaid) pendingCount++;
      if (st.isOverdue) overdueCount++;
    }
    return { notes, count: notes.length, bought, paid, debt, pendingCount, overdueCount };
  };

  const nextNoteNumber = () => {
    const prefix = db.settings.prefix || 'ND-';
    let maxNum = 0;
    for (const n of db.notes) {
      const match = String(n.number || '').match(/(\d+)\s*$/);
      if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
    }
    return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
  };

  /* ---------- Cuentas Privadas & Cifrado SHA-256 (WebCrypto + Fallback file://) ---------- */
  const normalizeUser = (u) => String(u || '').trim().toLowerCase();

  const sha256JS = (ascii) => {
    const rightRotate = (v, a) => (v >>> a) | (v << (32 - a));
    const maxWord = Math.pow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 = hash[7] + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) + ((e & hash[5]) ^ (~e & hash[6])) + k[i] + (w[i] = i < 16 ? w[i] : (w[i - 16] + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
        const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  };

  const hashPassword = async (password, salt) => {
    const input = `${salt}::kromatik::${password}`;
    if (window.crypto?.subtle) {
      try {
        const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_) {}
    }
    return sha256JS(unescape(encodeURIComponent(input)));
  };

  const loadAccounts = () => {
    try {
      const raw = localStorage.getItem(ACCOUNTS_KEY);
      const list = JSON.parse(raw || '[]');
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  };

  const saveAccounts = (list) => {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
    } catch (_) {
      toast('No se pudo guardar la cuenta (espacio lleno).', 'err');
    }
  };

  const getUserDataKey = (userId) => `kromatik_despacho_data_${userId}`;

  const getActiveSessionUserId = () => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
      if (!raw) return '';
      return JSON.parse(raw)?.userId || '';
    } catch (_) {
      return '';
    }
  };

  const setActiveSession = (userId, remember = true) => {
    const payload = JSON.stringify({ userId, at: Date.now() });
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    if (remember) localStorage.setItem(SESSION_KEY, payload);
    else sessionStorage.setItem(SESSION_KEY, payload);
  };

  const clearActiveSession = () => {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
  };

  const setAuthTab = (tab) => {
    const isReg = tab === 'register';
    $$('#authTabs button').forEach((b) => b.classList.toggle('on', b.dataset.authTab === tab));
    $('#loginForm').hidden = isReg;
    $('#registerForm').hidden = !isReg;
    $('#loginErr').hidden = true;
    $('#regErr').hidden = true;
    setTimeout(() => (isReg ? $('#regName') : $('#loginUser'))?.focus(), 60);
  };

  const resetPasswordEyes = (root = document) => {
    $$('.pass-eye', root).forEach((btn) => {
      const inp = document.getElementById(btn.dataset.togglePass);
      if (inp) inp.type = 'password';
      btn.classList.remove('showing');
      btn.setAttribute('aria-label', 'Mostrar contraseña');
      const use = btn.querySelector('use');
      if (use) use.setAttribute('href', '#i-eye');
    });
  };

  const showAuthGate = (preferredTab = '') => {
    currentUser = null;
    db = { settings: { ...DEFAULT_SETTINGS }, clients: [], notes: [] };
    $('#appShell').hidden = true;
    $('#authGate').hidden = false;
    $('#loginForm').reset();
    $('#registerForm').reset();
    $('#loginRemember').checked = true;
    $('#regLoadDemo').checked = true;
    resetPasswordEyes($('#authGate'));
    const accounts = loadAccounts();
    setAuthTab(preferredTab || (accounts.length ? 'login' : 'register'));
  };

  const enterAppAsUser = (account, { loadDemoIfEmpty = false } = {}) => {
    currentUser = account;
    loadDB(loadDemoIfEmpty);
    $('#authGate').hidden = true;
    $('#appShell').hidden = false;
    $('#editingNoteId').value = '';
    ui.view = 'dashboard';
    $$('.view').forEach((v) => v.classList.toggle('on', v.id === 'view-dashboard'));
    $$('[data-nav]').forEach((btn) => {
      if (btn.classList.contains('nav-item') || btn.closest('.mob-nav')) {
        btn.classList.toggle('on', btn.dataset.nav === 'dashboard');
      }
    });
    initNewNoteForm();
    renderAll();
    if (db.settings.bcvAutoSync !== false) {
      syncBcvRates({ force: false, silent: true });
    }
  };

  const logoutUser = () => {
    clearActiveSession();
    showAuthGate('login');
    toast('Sesión cerrada. Tu cuenta quedó protegida.', 'info');
  };

  /* ---------- Persistencia & Demo ---------- */
  const saveDB = () => {
    if (!currentUser) return;
    try {
      localStorage.setItem(getUserDataKey(currentUser.id), JSON.stringify(db));
    } catch (_) {
      toast('No se pudo guardar (espacio lleno). Descarga una copia JSON en Ajustes.', 'err');
    }
  };

  const buildDemoData = () => {
    const now = new Date();
    const y = now.getFullYear();
    const curM = now.getMonth();
    const mkDate = (monthIdx, day) => {
      const m = clamp(monthIdx, 0, 11);
      const maxD = new Date(y, m + 1, 0).getDate();
      return `${y}-${String(m + 1).padStart(2, '0')}-${String(clamp(day, 1, maxD)).padStart(2, '0')}`;
    };

    const clients = [
      { id: 'cli_1', name: 'Ferretería La Cumbre C.A.', doc: 'J-30491822-5', phone: '0412 558 1920', email: 'compras@ferreterialacumbre.com', address: 'Av. Principal de El Paraíso, Local 12, Caracas', creditDays: 25, notes: 'Paga por Zelle o efectivo USD los viernes.' },
      { id: 'cli_2', name: 'Inversiones El Faro 2024 C.A.', doc: 'J-40912340-1', phone: '0414 312 8845', email: 'administracion@elfaro.ve', address: 'C.C. Concresa, Local 8, Miranda', creditDays: 30, notes: 'Contactar a Carlos para confirmar entrega.' },
      { id: 'cli_3', name: 'AutoRepuestos Mendoza', doc: 'J-31775210-9', phone: '0424 219 4410', email: 'mendoza.repuestos@gmail.com', address: 'Los Cortijos, Caracas', creditDays: 25, notes: 'Suele llevar 10% de descuento por volumen.' },
      { id: 'cli_4', name: 'Comercializadora Santa Fe', doc: 'J-50118932-0', phone: '0412 904 7731', email: '', address: 'Av. Bolívar Norte, Valencia', creditDays: 30, notes: 'Envío por encomienda los lunes.' },
      { id: 'cli_5', name: 'Distribuidora Los Andes', doc: 'J-41209844-6', phone: '0416 618 2209', email: 'pagos@distlosandes.com', address: 'Av. San Martín, Caracas', creditDays: 25, notes: 'Cliente puntual, paga en 20-25 días.' }
    ];

    const makeNote = ({ num, clientId, date, creditDays, items, status = 'pending', payments = [], paidAt = '', obs = '' }) => {
      const totals = calcItemsTotals(items);
      const dueDate = addDaysISO(date, creditDays);
      let finalPayments = payments;
      if (status === 'paid' && !payments.length) {
        finalPayments = [{ id: uid('pay'), amount: totals.total, date: paidAt || date, method: 'Zelle', ref: 'Pago completo' }];
      }
      return {
        id: uid('nd'),
        number: num,
        clientId,
        date,
        dueDate,
        creditDays,
        items,
        ...totals,
        status,
        payments: finalPayments,
        paidAt: status === 'paid' ? (paidAt || finalPayments[0]?.date || date) : '',
        observations: obs,
        createdAt: `${date}T10:00:00`
      };
    };

    const today = todayISO();
    const notes = [
      // Julio (ejemplo con notas verdes pagadas y rojas sin pagar)
      makeNote({
        num: 'ND-0001', clientId: 'cli_1', date: mkDate(6, 4), creditDays: 25, status: 'paid', paidAt: mkDate(6, 26),
        items: [
          { code: 'TAL-800', name: 'Taladro Percutor Industrial 800W', qty: 4, price: 68, discount: 10 },
          { code: 'BRO-12', name: 'Juego de Mechas Titanio 12 Pzas', qty: 10, price: 14.5, discount: 5 },
          { code: 'DIS-45', name: 'Disco Corte Metal 4.5" (Caja x25)', qty: 3, price: 32, discount: 0 }
        ],
        obs: 'Descuento del 10% aplicado en taladros.'
      }),
      makeNote({
        num: 'ND-0002', clientId: 'cli_3', date: mkDate(6, 11), creditDays: 30, status: 'paid', paidAt: mkDate(7, 8),
        items: [
          { code: 'ACE-20W', name: 'Aceite Sintético 20W-50 (Caja 12 Lt)', qty: 6, price: 54, discount: 10 },
          { code: 'FIL-902', name: 'Filtro de Aceite Universal PH-902', qty: 24, price: 6.5, discount: 15 }
        ],
        obs: 'Entregado conforme en Los Cortijos.'
      }),
      makeNote({
        num: 'ND-0003', clientId: 'cli_2', date: mkDate(6, 19), creditDays: 25, status: 'pending',
        items: [
          { code: 'LAM-LED50', name: 'Reflector LED Exterior 50W IP66', qty: 12, price: 18, discount: 10 },
          { code: 'CAB-12', name: 'Rollo Cable THW #12 (100 mts)', qty: 4, price: 49, discount: 5 }
        ],
        obs: 'Pendiente por liquidar saldo de julio.'
      }),

      // Meses recientes
      makeNote({
        num: 'ND-0004', clientId: 'cli_5', date: addDaysISO(today, -48), creditDays: 25, status: 'paid', paidAt: addDaysISO(today, -26),
        items: [
          { code: 'PIN-GAL', name: 'Pintura Caucho Blanco Galón', qty: 18, price: 22, discount: 10 },
          { code: 'ROD-9', name: 'Rodillo Antigota 9" Profesional', qty: 15, price: 5.5, discount: 0 }
        ],
        obs: 'Cancelado a tiempo.'
      }),
      makeNote({
        num: 'ND-0005', clientId: 'cli_4', date: addDaysISO(today, -36), creditDays: 30, status: 'pending',
        items: [
          { code: 'BOM-1HP', name: 'Bomba de Agua Periférica 1 HP', qty: 5, price: 64, discount: 10 },
          { code: 'PRE-AUT', name: 'Presostato Automático Digital', qty: 5, price: 24, discount: 5 }
        ],
        obs: 'Despacho enviado por encomienda.'
      }),
      makeNote({
        num: 'ND-0006', clientId: 'cli_1', date: addDaysISO(today, -22), creditDays: 25, status: 'pending',
        payments: [{ id: uid('pay'), amount: 200, date: addDaysISO(today, -5), method: 'Efectivo USD', ref: 'Primer abono' }],
        items: [
          { code: 'ESM-900', name: 'Esmeril Angular 4.5" 900W', qty: 6, price: 55, discount: 10 },
          { code: 'CER-SEG', name: 'Cerradura de Seguridad Multipunto', qty: 8, price: 38, discount: 15 }
        ],
        obs: 'Abonó $200 en efectivo.'
      }),

      // Mes actual (una pagada hoy en verde, una próxima a vencer y una nueva a 25 días)
      makeNote({
        num: 'ND-0007', clientId: 'cli_5', date: today, creditDays: 0, status: 'paid', paidAt: today,
        items: [
          { code: 'TUB-PVC2', name: 'Tubo PVC Sanitario 2" x 3m', qty: 30, price: 7.2, discount: 5 },
          { code: 'PEG-PVC', name: 'Soldadura Líquida PVC 1/4 Galón', qty: 12, price: 11, discount: 0 }
        ],
        obs: 'Pago de contado vía Zelle.'
      }),
      makeNote({
        num: 'ND-0008', clientId: 'cli_3', date: addDaysISO(today, -21), creditDays: 25, status: 'pending',
        items: [
          { code: 'BAT-12V', name: 'Batería 12V 800A Libre Mantenimiento', qty: 4, price: 115, discount: 10 },
          { code: 'BUJ-IR4', name: 'Kit 4 Bujías Iridium', qty: 10, price: 28, discount: 15 }
        ],
        obs: 'Vence pronto. Recordar por WhatsApp.'
      }),
      makeNote({
        num: 'ND-0009', clientId: 'cli_2', date: today, creditDays: 25, status: 'pending',
        items: [
          { code: 'INV-1500', name: 'Inversor de Corriente 1500W', qty: 2, price: 185, discount: 5 },
          { code: 'REG-220', name: 'Protector de Voltaje 220V', qty: 6, price: 29, discount: 10 }
        ],
        obs: 'Crédito a 25 días.'
      })
    ];

    ui.selectedYear = y;
    ui.selectedMonth = curM;

    return {
      settings: { ...DEFAULT_SETTINGS, bizName: 'Distribuidora Kromatik' },
      clients,
      notes
    };
  };

  const loadDB = (loadDemoIfEmpty = false) => {
    if (!currentUser) return;
    try {
      const raw = localStorage.getItem(getUserDataKey(currentUser.id));
      if (raw) {
        const parsed = JSON.parse(raw);
        db.settings = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };
        if (!db.settings.bcvUsd && db.settings.bsRate > 0) db.settings.bcvUsd = db.settings.bsRate;
        db.clients = Array.isArray(parsed.clients) ? parsed.clients : [];
        db.notes = Array.isArray(parsed.notes) ? parsed.notes : [];
        return;
      }
    } catch (_) {}

    if (loadDemoIfEmpty) {
      db = buildDemoData();
      db.settings.bizName = currentUser.displayName || db.settings.bizName;
    } else {
      db = {
        settings: { ...DEFAULT_SETTINGS, bizName: currentUser.displayName || 'Kromatik Despacho' },
        clients: [],
        notes: []
      };
    }
    saveDB();
  };

  /* ---------- Toasts y Modales ---------- */
  const toast = (msg, type = 'info') => {
    const wrap = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `<i></i><span>${esc(msg)}</span>`;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = '.25s';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  };

  const openModal = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  };

  const closeModal = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    if (!$$('.modal.open').length) document.body.style.overflow = '';
  };

  const askConfirm = ({ title = 'Confirmar', message, okLabel = 'Sí, confirmar', onConfirm }) => {
    $('#confirmTitle').textContent = title;
    $('#confirmMsg').textContent = message;
    $('#confirmOkBtn').textContent = okLabel;
    ui.confirmCallback = onConfirm;
    openModal('confirmModal');
  };

  /* ---------- Navegación ---------- */
  const VIEW_META = {
    dashboard: { eyebrow: 'Inicio', title: 'Resumen de Cobranza' },
    notes: { eyebrow: 'Notas por Mes', title: 'Notas de Despacho' },
    'new-note': { eyebrow: 'Nueva Nota', title: 'Hacer Nota de Despacho' },
    clients: { eyebrow: 'Directorio', title: 'Mis Clientes' },
    settings: { eyebrow: 'Configuración', title: 'Ajustes del Negocio' }
  };

  const navigate = (viewName, opts = {}) => {
    if (!VIEW_META[viewName]) return;
    ui.view = viewName;

    $$('.view').forEach((v) => v.classList.toggle('on', v.id === `view-${viewName}`));
    $$('[data-nav]').forEach((btn) => {
      if (btn.classList.contains('nav-item') || btn.closest('.mob-nav')) {
        btn.classList.toggle('on', btn.dataset.nav === viewName);
      }
    });

    if (viewName === 'new-note' && !opts.keepEditor) {
      if (!$('#editingNoteId').value) initNewNoteForm(opts.presetClientId || '');
    }

    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /* ---------- Render global ---------- */
  const renderShell = () => {
    const meta = VIEW_META[ui.view] || VIEW_META.dashboard;
    $('#viewEyebrow').textContent = meta.eyebrow;
    $('#viewTitle').textContent = (ui.view === 'new-note' && $('#editingNoteId').value)
      ? `Editar ${$('#editingNoteNum').textContent || 'Nota'}`
      : meta.title;

    $('#sidebarBizName').textContent = db.settings.bizName || 'Kromatik Despacho';
    $$('.cur-sym').forEach((el) => { el.textContent = db.settings.currency || '$'; });

    if (currentUser) {
      const init = initials(currentUser.displayName || currentUser.username);
      const handle = currentUser.username.includes('@') ? currentUser.username : `@${currentUser.username}`;
      $('#sbUserAvatar').textContent = init;
      $('#sbUserName').textContent = currentUser.displayName || currentUser.username;
      $('#sbUserHandle').textContent = handle;
      $('#setAccAvatar').textContent = init;
      $('#setAccName').textContent = currentUser.displayName || currentUser.username;
      $('#setAccHandle').textContent = handle;
    }

    const bcvUsd = Number(db.settings.bcvUsd) || 0;
    const bcvEur = Number(db.settings.bcvEur) || 0;
    const usdTxt = bcvUsd > 0 ? formatBsNum(bcvUsd) : 'Sin tasa';
    const eurTxt = bcvEur > 0 ? formatBsNum(bcvEur) : 'Sin tasa';
    const syncDateTxt = db.settings.bcvLastSyncDate
      ? (db.settings.bcvLastSyncDate === todayISO()
          ? `Hoy · ${db.settings.bcvSource || 'BCV'}`
          : `${formatDateShort(db.settings.bcvLastSyncDate)} · ${db.settings.bcvSource || 'BCV'}`)
      : (db.settings.bcvAutoSync ? 'Actualización diaria activa' : 'Modo manual');

    $('#sbBcvUsd').textContent = usdTxt;
    $('#sbBcvEur').textContent = eurTxt;
    $('#sbBcvDate').textContent = syncDateTxt;

    $('#dashBcvUsd').textContent = usdTxt;
    $('#dashBcvEur').textContent = eurTxt;
    $('#dashBcvStatus').textContent = db.settings.bcvLastSyncDate
      ? `BCV actualizado: ${syncDateTxt}`
      : 'Toca "Actualizar hoy" o espera la sincronización BCV';

    $$('#bcvModeSeg button').forEach((b) => {
      b.classList.toggle('on', b.dataset.bcvMode === (db.settings.bcvMode || 'both'));
    });

    let pendingCount = 0, overdueCount = 0, soonCount = 0;
    for (const n of db.notes) {
      const st = getNoteState(n);
      if (!st.isPaid) pendingCount++;
      if (st.isOverdue) overdueCount++;
      if (st.isSoon) soonCount++;
    }

    const bOver = $('#badgeOverdue');
    bOver.textContent = overdueCount;
    bOver.hidden = overdueCount === 0;

    const bPend = $('#badgePending');
    bPend.textContent = pendingCount;
    bPend.hidden = pendingCount === 0;

    const mobDot = $('#mobPendingDot');
    if (mobDot) mobDot.hidden = pendingCount === 0;

    $('#badgeClients').textContent = db.clients.length;

    const pill = $('#liveAlertPill');
    pill.classList.remove('has-alert', 'has-warn');
    if (overdueCount > 0) {
      pill.classList.add('has-alert');
      $('#liveAlertText').textContent = `${overdueCount} ${overdueCount === 1 ? 'vencida' : 'vencidas'}`;
    } else if (soonCount > 0) {
      pill.classList.add('has-warn');
      $('#liveAlertText').textContent = `${soonCount} por vencer`;
    } else if (pendingCount > 0) {
      $('#liveAlertText').textContent = `${pendingCount} por cobrar`;
    } else {
      $('#liveAlertText').textContent = 'Todo al día';
    }
  };

  /* ---------- Vista 1: Inicio ---------- */
  const renderDashboard = () => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();

    let totalPendingAmt = 0, totalPendingCount = 0;
    let overdueAmt = 0, overdueCount = 0, soonCount = 0;
    let monthPaidAmt = 0, monthPaidCount = 0, monthTotalAmt = 0;

    const monthlyPaid = new Array(12).fill(0);
    const monthlyPending = new Array(12).fill(0);
    const activeReminders = [];

    for (const n of db.notes) {
      const st = getNoteState(n);
      const [ny, nm] = (n.date || '').split('-').map(Number);
      const mIdx = (nm || 1) - 1;

      if (!st.isPaid) {
        totalPendingAmt = round2(totalPendingAmt + st.balance);
        totalPendingCount++;
        activeReminders.push({ note: n, st });
      }
      if (st.isOverdue) {
        overdueAmt = round2(overdueAmt + st.balance);
        overdueCount++;
      } else if (st.isSoon) {
        soonCount++;
      }

      if (ny === curYear && mIdx >= 0 && mIdx < 12) {
        monthlyPaid[mIdx] = round2(monthlyPaid[mIdx] + st.paidAmount);
        monthlyPending[mIdx] = round2(monthlyPending[mIdx] + st.balance);
        if (mIdx === curMonth) {
          monthTotalAmt = round2(monthTotalAmt + st.total);
          monthPaidAmt = round2(monthPaidAmt + st.paidAmount);
          if (st.isPaid) monthPaidCount++;
        }
      }
    }

    $('#kpiPendingAmt').textContent = formatMoney(totalPendingAmt);
    $('#kpiPendingCount').textContent = `${totalPendingCount} ${totalPendingCount === 1 ? 'nota por cobrar' : 'notas por cobrar'}`;
    $('#kpiPendingBs').textContent = formatBs(totalPendingAmt);

    $('#kpiOverdueAmt').textContent = formatMoney(overdueAmt);
    $('#kpiOverdueCount').textContent = `${overdueCount} ${overdueCount === 1 ? 'nota vencida' : 'notas vencidas'}`;
    $('#kpiSoonCount').textContent = soonCount > 0 ? `${soonCount} por vencer pronto` : 'Sin urgencias próximas';

    $('#kpiPaidLabel').textContent = `Cobrado en ${MONTHS_FULL[curMonth]}`;
    $('#kpiPaidAmt').textContent = formatMoney(monthPaidAmt);
    $('#kpiPaidCount').textContent = `${monthPaidCount} ${monthPaidCount === 1 ? 'nota pagada' : 'notas pagadas'}`;
    const pctMonth = monthTotalAmt > 0 ? Math.round((monthPaidAmt / monthTotalAmt) * 100) : 0;
    $('#kpiCollectPct').textContent = monthTotalAmt > 0 ? `${pctMonth}% cobrado` : 'Sin notas este mes';

    $('#chartYearLbl').textContent = curYear;

    // Recordatorios filtrados con botones CLAROS con texto
    let filteredRem = activeReminders;
    if (ui.dashRemFilter === 'overdue') filteredRem = activeReminders.filter((r) => r.st.isOverdue);
    else if (ui.dashRemFilter === 'soon') filteredRem = activeReminders.filter((r) => r.st.isSoon);
    filteredRem.sort((a, b) => a.st.daysLeft - b.st.daysLeft);

    const remList = $('#dashRemindersList');
    if (!filteredRem.length) {
      remList.innerHTML = `
        <div class="empty-state">
          <div class="empty-ic"><svg><use href="#i-check"/></svg></div>
          <h3>${ui.dashRemFilter === 'overdue' ? '¡No tienes notas vencidas!' : ui.dashRemFilter === 'soon' ? 'Ninguna nota vence en los próximos 5 días' : '¡Excelente! Todo está cobrado'}</h3>
          <p>Cuando hagas una nota a crédito, aparecerá aquí automáticamente para recordarte cobrarla.</p>
        </div>
      `;
    } else {
      remList.innerHTML = filteredRem.slice(0, 7).map(({ note, st }) => {
        const cli = getClientById(note.clientId);
        const cls = st.isOverdue ? 'overdue' : st.isPartial ? 'partial' : st.isSoon ? 'soon' : 'pending';
        const pillCls = st.isOverdue ? 'overdue' : st.isPartial ? 'partial' : st.isSoon ? 'soon' : 'pending';
        return `
          <article class="rem-item ${cls}">
            <div class="rem-head-row">
              <div>
                <div class="rem-top">
                  <span class="rem-num">${esc(note.number)}</span>
                  <span class="rem-client" data-open-client="${esc(note.clientId)}">${esc(cli?.name || 'Cliente')}</span>
                </div>
                <div class="rem-meta">
                  <span class="st-pill ${pillCls}"><i></i>${esc(st.badgeText)}</span>
                  <span>Vence: <b>${formatDate(note.dueDate)}</b></span>
                </div>
              </div>
              <div class="rem-amt">
                ${formatMoney(st.balance)}
                ${st.isPartial ? `<small>de ${formatMoney(st.total)}</small>` : ''}
                ${buildBcvPillsHTML(st.balance, note.rateType || '')}
              </div>
            </div>
            <div class="rem-acts">
              <button type="button" class="btn btn-ok btn-xs" data-quick-pay="${esc(note.id)}">
                <svg><use href="#i-check"/></svg><span>Ya pagó</span>
              </button>
              <button type="button" class="btn btn-wa btn-xs" data-wa-note="${esc(note.id)}">
                <svg><use href="#i-wa"/></svg><span>Cobrar WA</span>
              </button>
              <button type="button" class="btn btn-g btn-xs" data-open-pay="${esc(note.id)}">
                <svg><use href="#i-coin"/></svg><span>Abonar</span>
              </button>
              <button type="button" class="btn btn-g btn-xs" data-preview-note="${esc(note.id)}">
                <svg><use href="#i-eye"/></svg><span>Ver Nota</span>
              </button>
            </div>
          </article>
        `;
      }).join('');
    }

    // Gráfico mensual
    const maxMonth = Math.max(1, ...monthlyPaid.map((v, i) => v + monthlyPending[i]));
    $('#monthlyChart').innerHTML = MONTHS_SHORT.map((label, i) => {
      const paidV = monthlyPaid[i], pendV = monthlyPending[i], totV = paidV + pendV;
      const paidH = totV > 0 ? Math.max(paidV > 0 ? 7 : 0, Math.round((paidV / maxMonth) * 100)) : 0;
      const pendH = totV > 0 ? Math.max(pendV > 0 ? 7 : 0, Math.round((pendV / maxMonth) * 100)) : 0;
      return `
        <button type="button" class="mcol ${i === curMonth ? 'cur' : ''}" data-jump-month="${i}" data-jump-year="${curYear}" title="${MONTHS_FULL[i]}: Pagado ${formatMoney(paidV)} · Sin pagar ${formatMoney(pendV)}">
          <div class="mcol-bars">
            ${totV === 0
              ? '<div class="mcol-seg empty"></div>'
              : `${pendH > 0 ? `<div class="mcol-seg pending" style="height:${pendH}%"></div>` : ''}
                 ${paidH > 0 ? `<div class="mcol-seg paid" style="height:${paidH}%"></div>` : ''}`
            }
          </div>
          <span>${label}</span>
        </button>
      `;
    }).join('');

    // Clientes con deuda
    const debtors = db.clients
      .map((c) => ({ client: c, stats: getClientStats(c.id) }))
      .filter((x) => x.stats.debt > 0.009)
      .sort((a, b) => b.stats.debt - a.stats.debt)
      .slice(0, 5);

    $('#topDebtorsList').innerHTML = !debtors.length
      ? `<p class="sub-hint">Ningún cliente tiene deuda pendiente.</p>`
      : debtors.map(({ client, stats }) => `
          <div class="debtor-row" data-open-client="${esc(client.id)}">
            <div class="debtor-left">
              <div class="avatar-sm">${esc(initials(client.name))}</div>
              <div class="debtor-info">
                <strong>${esc(client.name)}</strong>
                <span>${stats.pendingCount} ${stats.pendingCount === 1 ? 'nota sin pagar' : 'notas sin pagar'}${stats.overdueCount ? ` · ${stats.overdueCount} vencida(s)` : ''}</span>
              </div>
            </div>
            <span class="debtor-amt">${formatMoney(stats.debt)}</span>
          </div>
        `).join('');
  };

  /* ---------- Vista 2: Notas por Mes ---------- */
  const getFilteredNotesForMonthView = () => {
    const q = ui.notesSearch.trim().toLowerCase();
    return db.notes.filter((n) => {
      const [ny, nm] = (n.date || '').split('-').map(Number);
      if (ny !== ui.selectedYear) return false;
      if (ui.selectedMonth !== -1 && (nm - 1) !== ui.selectedMonth) return false;

      const st = getNoteState(n);
      if (ui.statusFilter === 'paid' && !st.isPaid) return false;
      if (ui.statusFilter === 'pending' && st.isPaid) return false;
      if (ui.statusFilter === 'overdue' && !st.isOverdue) return false;
      if (ui.statusFilter === 'partial' && !st.isPartial) return false;

      if (q) {
        const cli = getClientById(n.clientId);
        const hay = [n.number, cli?.name || '', cli?.doc || '', n.observations || '', ...n.items.map((it) => `${it.code} ${it.name}`)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.number || '').localeCompare(a.number || ''));
  };

  const renderNotesView = () => {
    $('#selectedYearDisplay').textContent = ui.selectedYear;

    const yearNotes = db.notes.filter((n) => Number((n.date || '').slice(0, 4)) === ui.selectedYear);
    const byMonth = Array.from({ length: 12 }, () => ({ count: 0, pending: 0 }));
    let yearPendingCount = 0;

    for (const n of yearNotes) {
      const mIdx = Number((n.date || '').slice(5, 7)) - 1;
      const st = getNoteState(n);
      if (mIdx >= 0 && mIdx < 12) {
        byMonth[mIdx].count++;
        if (!st.isPaid) { byMonth[mIdx].pending++; yearPendingCount++; }
      }
    }

    const allCls = yearNotes.length === 0 ? '' : (yearPendingCount > 0 ? 'has-pending' : 'all-paid');
    $('#monthPills').innerHTML = [
      `<button type="button" class="mpill ${allCls} ${ui.selectedMonth === -1 ? 'on' : ''}" data-month="-1">
        ${yearNotes.length > 0 ? '<i class="mdot"></i>' : ''}
        <b>Todo</b>
        <small>${yearNotes.length}</small>
      </button>`,
      ...MONTHS_SHORT.map((mName, idx) => {
        const info = byMonth[idx];
        const cls = info.count === 0 ? '' : (info.pending > 0 ? 'has-pending' : 'all-paid');
        return `
          <button type="button" class="mpill ${cls} ${ui.selectedMonth === idx ? 'on' : ''}" data-month="${idx}">
            ${info.count > 0 ? '<i class="mdot"></i>' : ''}
            <b>${mName}</b>
            <small>${info.count}</small>
          </button>
        `;
      })
    ].join('');

    const periodNotes = yearNotes.filter((n) => ui.selectedMonth === -1 || (Number((n.date || '').slice(5, 7)) - 1) === ui.selectedMonth);
    let sumTotal = 0, sumPaid = 0, sumPending = 0, cntPaid = 0, cntPending = 0;
    for (const n of periodNotes) {
      const st = getNoteState(n);
      sumTotal = round2(sumTotal + st.total);
      sumPaid = round2(sumPaid + st.paidAmount);
      sumPending = round2(sumPending + st.balance);
      if (st.isPaid) cntPaid++; else cntPending++;
    }

    const periodTitle = ui.selectedMonth === -1 ? `Todo ${ui.selectedYear}` : `${MONTHS_FULL[ui.selectedMonth]} ${ui.selectedYear}`;
    $('#msTitle').textContent = periodTitle;
    $('#msTotal').textContent = formatMoney(sumTotal);
    $('#msCount').textContent = `${periodNotes.length} ${periodNotes.length === 1 ? 'nota' : 'notas'}`;
    $('#msPaid').textContent = formatMoney(sumPaid);
    $('#msPaidCount').textContent = `${cntPaid} pagadas`;
    $('#msPending').textContent = formatMoney(sumPending);
    $('#msPendingCount').textContent = `${cntPending} sin pagar`;
    const pct = sumTotal > 0 ? Math.round((sumPaid / sumTotal) * 100) : 0;
    $('#msPct').textContent = `${pct}%`;
    $('#msProgBar').style.width = `${pct}%`;

    $$('#statusFilterPills .fpill').forEach((b) => b.classList.toggle('on', b.dataset.sf === ui.statusFilter));

    const list = getFilteredNotesForMonthView();
    const listEl = $('#notesList');

    if (!list.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-ic"><svg><use href="#i-doc"/></svg></div>
          <h3>No hay notas en ${esc(periodTitle)}</h3>
          <p>${ui.notesSearch || ui.statusFilter !== 'all' ? 'Prueba cambiando el filtro o limpiando el buscador.' : 'Crea una nueva nota de despacho y aparecerá aquí en verde (pagada) o rojo (sin pagar).'}</p>
          <button type="button" class="btn btn-chroma btn-sm" data-nav="new-note">
            <svg><use href="#i-plus"/></svg><span>Hacer Nota de Despacho</span>
          </button>
        </div>
      `;
      return;
    }

    listEl.innerHTML = list.map((n) => {
      const cli = getClientById(n.clientId);
      const st = getNoteState(n);
      const itemTags = n.items.slice(0, 3).map((it) => {
        const disc = Number(it.discount) > 0 ? ` (-${it.discount}%)` : '';
        return `<span class="nc-tag">${esc(it.code ? `${it.code} · ` : '')}${esc(it.name)} ×${it.qty}${disc}</span>`;
      }).join('');
      const extraTag = n.items.length > 3 ? `<span class="nc-tag">+${n.items.length - 3} más</span>` : '';
      const discTag = n.discountTotal > 0 ? `<span class="nc-tag disc">Descuento: -${formatMoney(n.discountTotal)}</span>` : '';

      return `
        <article class="note-card st-${st.code}">
          <div class="nc-top-grid">
            <div class="nc-main">
              <div class="nc-head">
                <span class="nc-num">${esc(n.number)}</span>
                <span class="nc-client" data-open-client="${esc(n.clientId)}">${esc(cli?.name || 'Cliente')}</span>
                <span class="st-pill ${st.code}"><i></i>${esc(st.badgeText)}</span>
              </div>
              <div class="nc-dates">
                <span>Fecha: <strong>${formatDate(n.date)}</strong></span>
                <span>Cobrar el: <strong>${formatDate(n.dueDate)}</strong></span>
              </div>
              <div class="nc-items-tags">${itemTags}${extraTag}${discTag}</div>
            </div>

            <div class="nc-money">
              <span class="nc-total">${formatMoney(st.total)}</span>
              ${st.isPartial
                ? `<span class="nc-submoney">Abonó ${formatMoney(st.paidAmount)} · Falta ${formatMoney(st.balance)}</span>
                   <div class="nc-pbar"><i style="width:${st.pctPaid}%"></i></div>
                   ${buildBcvPillsHTML(st.balance, n.rateType || '')}`
                : st.isPaid
                  ? `<span class="nc-submoney" style="color:var(--ok)">Pagada 100%</span>`
                  : `<span class="nc-submoney">Falta por cobrar</span>${buildBcvPillsHTML(st.balance, n.rateType || '')}`
              }
            </div>
          </div>

          <div class="nc-actions">
            <div class="nc-acts-primary">
              ${st.isPaid
                ? `<button type="button" class="btn btn-g btn-xs" data-unpay-note="${esc(n.id)}">Marcar sin pagar</button>`
                : `<button type="button" class="btn btn-ok btn-xs" data-quick-pay="${esc(n.id)}"><svg><use href="#i-check"/></svg><span>Ya pagó</span></button>
                   <button type="button" class="btn btn-g btn-xs" data-open-pay="${esc(n.id)}"><svg><use href="#i-coin"/></svg><span>Abonar</span></button>`
              }
              <button type="button" class="btn btn-wa btn-xs" data-wa-note="${esc(n.id)}">
                <svg><use href="#i-wa"/></svg><span>WhatsApp</span>
              </button>
              <button type="button" class="btn btn-g btn-xs" data-preview-note="${esc(n.id)}">
                <svg><use href="#i-print"/></svg><span>Ver / PDF</span>
              </button>
            </div>
            <div class="nc-acts-secondary">
              <button type="button" class="icon-btn" title="Editar nota" data-edit-note="${esc(n.id)}"><svg><use href="#i-edit"/></svg></button>
              <button type="button" class="icon-btn" title="Duplicar nota" data-dup-note="${esc(n.id)}"><svg><use href="#i-copy"/></svg></button>
              <button type="button" class="icon-btn danger" title="Eliminar nota" data-del-note="${esc(n.id)}"><svg><use href="#i-trash"/></svg></button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  };

  /* ---------- Vista 3: Hacer / Editar Nota ---------- */
  const refreshProductSuggestions = () => {
    const codeMap = new Map();
    const names = new Set();
    for (const n of db.notes) {
      for (const it of n.items || []) {
        if (it.code) codeMap.set(it.code.trim(), { name: it.name, price: it.price });
        if (it.name) names.add(it.name.trim());
      }
    }
    $('#codeSuggestions').innerHTML = Array.from(codeMap.entries())
      .map(([code, info]) => `<option value="${esc(code)}">${esc(info.name)} (${formatMoney(info.price)})</option>`).join('');
    $('#productSuggestions').innerHTML = Array.from(names)
      .map((name) => `<option value="${esc(name)}"></option>`).join('');
  };

  const findRememberedProductByCode = (code) => {
    const clean = String(code || '').trim().toLowerCase();
    if (!clean) return null;
    for (let i = db.notes.length - 1; i >= 0; i--) {
      for (const it of db.notes[i].items || []) {
        if (String(it.code || '').trim().toLowerCase() === clean) return it;
      }
    }
    return null;
  };

  const populateClientSelect = (selectedId = '') => {
    const sel = $('#noteClientSelect');
    const sorted = [...db.clients].sort((a, b) => a.name.localeCompare(b.name));
    const currentVal = selectedId || sel.value;

    sel.innerHTML = `<option value="">— Toca para elegir un cliente (${sorted.length}) —</option>` +
      sorted.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.phone ? ` · ${esc(c.phone)}` : ''}</option>`).join('');

    if (currentVal && sorted.some((c) => c.id === currentVal)) sel.value = currentVal;
    renderSelectedClientPreview();
  };

  const renderSelectedClientPreview = () => {
    const cli = getClientById($('#noteClientSelect').value);
    const card = $('#selectedClientCard');
    if (!cli) { card.hidden = true; return; }
    const stats = getClientStats(cli.id);
    card.hidden = false;
    $('#cpName').textContent = cli.name;
    $('#cpDoc').textContent = cli.doc || 'Sin RIF / Cédula';
    const debtEl = $('#cpDebt');
    if (stats.debt > 0.009) {
      debtEl.className = 'cp-debt debt';
      debtEl.textContent = `Te debe ${formatMoney(stats.debt)}`;
    } else {
      debtEl.className = 'cp-debt ok';
      debtEl.textContent = 'Al día · Sin deuda';
    }
    $('#cpPhone').textContent = cli.phone ? `Tel: ${cli.phone}` : 'Sin teléfono';
    $('#cpAddr').textContent = cli.address ? `Dir: ${cli.address}` : '';
  };

  const syncStatusUI = () => {
    const st = $('#noteStatus').value;
    const due = $('#noteDueDate').value;
    $$('#statusQuickSeg button').forEach((b) => b.classList.toggle('on', b.dataset.st === st));

    const box = $('#statusExplainBox');
    const txt = $('#statusExplainText');
    if (st === 'paid') {
      box.className = 'status-hint-box paid';
      txt.innerHTML = `Quedará guardada en <b>VERDE (Pagada)</b>. No aparecerá como deuda pendiente.`;
    } else {
      box.className = 'status-hint-box pending';
      txt.innerHTML = `Quedará guardada en <b>ROJO (Sin pagar)</b> y te recordaremos cobrar el <b>${formatDate(due)}</b>.`;
    }
  };

  const updateDuePreview = () => {
    const diff = daysBetweenISO($('#noteDate').value, $('#noteDueDate').value);
    $$('#termChips button').forEach((b) => b.classList.toggle('on', Number(b.dataset.days) === diff));
    syncStatusUI();
  };

  const setCreditDays = (days) => {
    const base = $('#noteDate').value || todayISO();
    $('#noteDueDate').value = addDaysISO(base, days);
    if (!$('#editingNoteId').value) {
      $('#noteStatus').value = Number(days) === 0 ? 'paid' : 'pending';
    }
    updateDuePreview();
  };

  const createItemRow = (item = { code: '', name: '', qty: 1, price: '', discount: 0 }, focusCode = false) => {
    const tbody = $('#itemsTbody');
    const sym = db.settings.currency || '$';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="idx-cell"></td>
      <td class="cell-code" data-label="Código"><input type="text" class="tbl-inp it-code mono" list="codeSuggestions" placeholder="Ej: COD-01" value="${esc(item.code ?? '')}"></td>
      <td class="cell-name" data-label="Producto / Descripción"><input type="text" class="tbl-inp it-name" list="productSuggestions" placeholder="Nombre del producto..." value="${esc(item.name ?? '')}"></td>
      <td class="cell-qty" data-label="Cant."><input type="number" class="tbl-inp num it-qty" min="0.01" step="any" value="${item.qty ?? 1}"></td>
      <td class="cell-price" data-label="Precio (${esc(sym)})"><input type="number" class="tbl-inp num it-price" min="0" step="0.01" placeholder="0.00" value="${item.price === '' || item.price === undefined ? '' : item.price}"></td>
      <td class="cell-disc" data-label="Desc. %">
        <div class="disc-inp-wrap">
          <input type="number" class="tbl-inp num it-disc" min="0" max="100" step="0.5" placeholder="0" value="${item.discount ?? 0}">
          <span>%</span>
        </div>
      </td>
      <td class="row-total-cell">
        <div>
          <b class="it-net">${formatMoney(0)}</b>
          <small class="it-saved"></small>
        </div>
      </td>
      <td class="cell-act">
        <button type="button" class="icon-btn danger it-del" title="Quitar producto" aria-label="Quitar producto">
          <svg><use href="#i-x"/></svg>
        </button>
      </td>
    `;
    tbody.appendChild(tr);
    recalcEditorTotals();
    if (focusCode) tr.querySelector('.it-code').focus();
    return tr;
  };

  const readEditorItems = () => $$('#itemsTbody tr').map((tr) => ({
    code: tr.querySelector('.it-code').value.trim(),
    name: tr.querySelector('.it-name').value.trim(),
    qty: Number(tr.querySelector('.it-qty').value) || 0,
    price: Number(tr.querySelector('.it-price').value) || 0,
    discount: clamp(Number(tr.querySelector('.it-disc').value) || 0, 0, 100)
  }));

  const recalcEditorTotals = () => {
    const rows = $$('#itemsTbody tr');
    let gross = 0, discTotal = 0, netTotal = 0, validItems = 0;

    rows.forEach((tr, i) => {
      tr.querySelector('.idx-cell').textContent = i + 1;
      const c = calcItem({
        qty: tr.querySelector('.it-qty').value,
        price: tr.querySelector('.it-price').value,
        discount: tr.querySelector('.it-disc').value
      });
      if (tr.querySelector('.it-name').value.trim() || c.price > 0) validItems++;

      tr.querySelector('.it-net').textContent = formatMoney(c.net);
      tr.querySelector('.it-saved').textContent = c.discAmt > 0 ? `Descuento -${formatMoney(c.discAmt)}` : '';

      gross = round2(gross + c.gross);
      discTotal = round2(discTotal + c.discAmt);
      netTotal = round2(netTotal + c.net);
    });

    $('#totItemsCount').textContent = validItems;
    $('#totGross').textContent = formatMoney(gross);
    $('#totDiscount').textContent = discTotal > 0 ? `-${formatMoney(discTotal)}` : formatMoney(0);
    $('#totNet').textContent = formatMoney(netTotal);

    const bcvBox = $('#totBsPreview');
    const bcvHtml = buildBcvBoxHTML(netTotal, $('#noteRateType')?.value || db.settings.bcvMode);
    bcvBox.innerHTML = bcvHtml;
    bcvBox.hidden = !bcvHtml;
  };

  const initNewNoteForm = (presetClientId = '') => {
    $('#editingNoteId').value = '';
    $('#editingBanner').hidden = true;
    $('#saveNoteBtnTxt').textContent = 'Guardar Nota de Despacho';

    populateClientSelect(presetClientId);
    refreshProductSuggestions();

    const today = todayISO();
    const cli = getClientById(presetClientId);
    const days = cli ? (Number(cli.creditDays) ?? db.settings.defaultDays) : (Number(db.settings.defaultDays) || 25);

    $('#noteNumber').value = nextNoteNumber();
    $('#noteDate').value = today;
    $('#noteDueDate').value = addDaysISO(today, days);
    $('#noteStatus').value = days === 0 ? 'paid' : 'pending';
    $('#noteRateType').value = db.settings.bcvMode || 'both';
    $('#noteObservations').value = '';
    $('#bulkDiscInput').value = '';

    $('#itemsTbody').innerHTML = '';
    createItemRow({ code: '', name: '', qty: 1, price: '', discount: 0 });
    updateDuePreview();
  };

  const loadNoteIntoEditor = (noteId, duplicate = false) => {
    const note = db.notes.find((n) => n.id === noteId);
    if (!note) return;

    navigate('new-note', { keepEditor: true });
    refreshProductSuggestions();
    populateClientSelect(note.clientId);

    if (duplicate) {
      const today = todayISO();
      $('#editingNoteId').value = '';
      $('#editingBanner').hidden = true;
      $('#saveNoteBtnTxt').textContent = 'Guardar Nota de Despacho';
      $('#noteNumber').value = nextNoteNumber();
      $('#noteDate').value = today;
      $('#noteDueDate').value = addDaysISO(today, note.creditDays || db.settings.defaultDays || 25);
      $('#noteStatus').value = 'pending';
    } else {
      const st = getNoteState(note);
      $('#editingNoteId').value = note.id;
      $('#editingBanner').hidden = false;
      $('#editingNoteNum').textContent = note.number;
      $('#saveNoteBtnTxt').textContent = 'Guardar Cambios';
      $('#noteNumber').value = note.number;
      $('#noteDate').value = note.date;
      $('#noteDueDate').value = note.dueDate;
      $('#noteStatus').value = st.isPaid ? 'paid' : 'pending';
    }

    $('#noteObservations').value = note.observations || '';
    $('#noteRateType').value = note.rateType || db.settings.bcvMode || 'both';
    $('#itemsTbody').innerHTML = '';
    (note.items || []).forEach((it) => createItemRow(it));
    if (!note.items || !note.items.length) createItemRow();
    updateDuePreview();
    recalcEditorTotals();
    renderShell();
  };

  const handleSaveNote = (e) => {
    e.preventDefault();
    const clientId = $('#noteClientSelect').value;
    if (!clientId) {
      toast('Primero elige un cliente o toca "+ Nuevo cliente".', 'err');
      $('#noteClientSelect').focus();
      return;
    }

    const rawItems = readEditorItems().filter((it) => it.name || it.code || it.price > 0);
    if (!rawItems.length) {
      toast('Escribe al menos un producto con su precio.', 'err');
      return;
    }
    if (rawItems.find((it) => !it.name || it.qty <= 0 || it.price < 0)) {
      toast('Revisa que cada producto tenga nombre, cantidad y precio.', 'err');
      return;
    }

    const totals = calcItemsTotals(rawItems);
    const date = $('#noteDate').value || todayISO();
    const dueDate = $('#noteDueDate').value || date;
    const creditDays = Math.max(0, daysBetweenISO(date, dueDate));
    const status = $('#noteStatus').value;
    const rateType = $('#noteRateType').value || 'both';
    const number = $('#noteNumber').value.trim() || nextNoteNumber();
    const observations = $('#noteObservations').value.trim();
    const editingId = $('#editingNoteId').value;

    let savedNote;
    if (editingId) {
      const idx = db.notes.findIndex((n) => n.id === editingId);
      if (idx === -1) return;
      const prev = db.notes[idx];
      let payments = Array.isArray(prev.payments) ? [...prev.payments] : [];
      let paidAt = prev.paidAt || '';

      if (status === 'paid') {
        const sumP = round2(payments.reduce((a, p) => a + (Number(p.amount) || 0), 0));
        if (sumP < totals.total) {
          payments.push({ id: uid('pay'), amount: round2(totals.total - sumP), date: todayISO(), method: 'Pago completo', ref: '' });
        }
        paidAt = paidAt || todayISO();
      } else {
        const sumP = round2(payments.reduce((a, p) => a + (Number(p.amount) || 0), 0));
        if (sumP >= totals.total) { payments = []; paidAt = ''; }
      }

      savedNote = { ...prev, number, clientId, date, dueDate, creditDays, items: rawItems, ...totals, status, rateType, payments, paidAt, observations };
      db.notes[idx] = savedNote;
      toast(`Nota ${number} actualizada.`, 'ok');
    } else {
      const payments = status === 'paid'
        ? [{ id: uid('pay'), amount: totals.total, date, method: 'Pago de contado', ref: '' }]
        : [];
      savedNote = {
        id: uid('nd'), number, clientId, date, dueDate, creditDays, items: rawItems, ...totals,
        status, rateType, payments, paidAt: status === 'paid' ? date : '', observations, createdAt: new Date().toISOString()
      };
      db.notes.push(savedNote);
      toast(`¡Nota ${number} guardada en ${status === 'paid' ? 'VERDE (Pagada)' : 'ROJO (Sin pagar)'}!`, 'ok');
    }

    saveDB();
    const [ny, nm] = savedNote.date.split('-').map(Number);
    ui.selectedYear = ny || new Date().getFullYear();
    ui.selectedMonth = (nm || 1) - 1;
    ui.statusFilter = 'all';

    $('#editingNoteId').value = '';
    $('#editingBanner').hidden = true;
    navigate('notes');
    openNotePreview(savedNote.id);
  };

  /* ---------- Vista 4: Clientes ---------- */
  const renderClientsView = () => {
    const q = ui.clientsSearch.trim().toLowerCase();
    $$('#clientFilterPills .fpill').forEach((b) => b.classList.toggle('on', b.dataset.cf === ui.clientFilter));

    const list = db.clients
      .map((c) => ({ client: c, stats: getClientStats(c.id) }))
      .filter(({ client, stats }) => {
        if (ui.clientFilter === 'debt' && stats.debt <= 0.009) return false;
        if (ui.clientFilter === 'clear' && stats.debt > 0.009) return false;
        if (q && !`${client.name} ${client.doc} ${client.phone} ${client.address}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => b.stats.debt - a.stats.debt || a.client.name.localeCompare(b.client.name));

    const grid = $('#clientsGrid');
    if (!list.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1">
          <div class="empty-ic"><svg><use href="#i-users"/></svg></div>
          <h3>${db.clients.length ? 'No encontramos ese cliente' : 'Aún no tienes clientes guardados'}</h3>
          <p>Agrega a tus clientes una sola vez y quedarán listos para hacerles notas de despacho rápido.</p>
          <button type="button" class="btn btn-chroma btn-sm" id="emptyAddClientBtn">
            <svg><use href="#i-plus"/></svg><span>Agregar Primer Cliente</span>
          </button>
        </div>
      `;
      $('#emptyAddClientBtn')?.addEventListener('click', () => openClientModal());
      return;
    }

    grid.innerHTML = list.map(({ client, stats }) => {
      const hasDebt = stats.debt > 0.009;
      return `
        <article class="client-card ${hasDebt ? 'has-debt' : 'is-clear'}">
          <div class="cc-top">
            <div class="cc-id">
              <div class="avatar-sm">${esc(initials(client.name))}</div>
              <div>
                <h3>${esc(client.name)}</h3>
                <span>${esc(client.doc || 'Sin RIF')} · Paga en ${client.creditDays ?? db.settings.defaultDays}d</span>
              </div>
            </div>
            <span class="st-pill ${hasDebt ? (stats.overdueCount ? 'overdue' : 'pending') : 'paid'}">
              <i></i>${hasDebt ? (stats.overdueCount ? `${stats.overdueCount} vencida` : `${stats.pendingCount} sin pagar`) : 'Al día'}
            </span>
          </div>

          <div class="cc-info">
            <span>Tel: ${esc(client.phone || '—')}</span>
            ${client.address ? `<span>Dir: ${esc(client.address)}</span>` : ''}
            ${client.notes ? `<span style="color:var(--ash)">${esc(client.notes)}</span>` : ''}
          </div>

          <div class="cc-stats">
            <div class="cc-stat">
              <small>Total comprado (${stats.count})</small>
              <b>${formatMoney(stats.bought)}</b>
            </div>
            <div class="cc-stat ${hasDebt ? 'debt' : 'ok'}">
              <small>${hasDebt ? 'Te debe' : 'Cuenta'}</small>
              <b>${hasDebt ? formatMoney(stats.debt) : 'Solvente'}</b>
            </div>
          </div>

          <div class="cc-acts">
            <button type="button" class="btn btn-p btn-xs" data-new-note-client="${esc(client.id)}">
              <svg><use href="#i-plus"/></svg><span>Hacer Nota</span>
            </button>
            <button type="button" class="btn btn-g btn-xs" data-open-client="${esc(client.id)}">
              <svg><use href="#i-eye"/></svg><span>Ver Historial</span>
            </button>
            <button type="button" class="icon-btn" title="Editar" data-edit-client="${esc(client.id)}"><svg><use href="#i-edit"/></svg></button>
            <button type="button" class="icon-btn danger" title="Eliminar" data-del-client="${esc(client.id)}"><svg><use href="#i-trash"/></svg></button>
          </div>
        </article>
      `;
    }).join('');
  };

  /* ---------- Modales Cliente y Estado de Cuenta ---------- */
  const openClientModal = (clientId = '', onSaved = null) => {
    ui.quickClientCallback = onSaved;
    const cli = clientId ? getClientById(clientId) : null;
    $('#clientModalTitle').textContent = cli ? 'Editar Cliente' : 'Agregar Cliente Nuevo';
    $('#cfId').value = cli?.id || '';
    $('#cfName').value = cli?.name || '';
    $('#cfDoc').value = cli?.doc || '';
    $('#cfPhone').value = cli?.phone || '';
    $('#cfCreditDays').value = cli ? (cli.creditDays ?? db.settings.defaultDays) : (db.settings.defaultDays || 25);
    $('#cfEmail').value = cli?.email || '';
    $('#cfAddress').value = cli?.address || '';
    $('#cfNotes').value = cli?.notes || '';
    openModal('clientModal');
    setTimeout(() => $('#cfName').focus(), 120);
  };

  const handleSaveClient = (e) => {
    e.preventDefault();
    const id = $('#cfId').value;
    const payload = {
      name: $('#cfName').value.trim(),
      doc: $('#cfDoc').value.trim(),
      phone: $('#cfPhone').value.trim(),
      creditDays: Math.max(0, Number($('#cfCreditDays').value) || 0),
      email: $('#cfEmail').value.trim(),
      address: $('#cfAddress').value.trim(),
      notes: $('#cfNotes').value.trim()
    };
    if (!payload.name || !payload.phone) {
      toast('Escribe el nombre y el teléfono del cliente.', 'err');
      return;
    }

    let savedId = id;
    if (id) {
      const idx = db.clients.findIndex((c) => c.id === id);
      if (idx !== -1) db.clients[idx] = { ...db.clients[idx], ...payload };
      toast('Cliente actualizado.', 'ok');
    } else {
      savedId = uid('cli');
      db.clients.push({ id: savedId, ...payload, createdAt: new Date().toISOString() });
      toast(`¡Cliente "${payload.name}" guardado!`, 'ok');
    }

    saveDB();
    closeModal('clientModal');
    renderAll();

    if (typeof ui.quickClientCallback === 'function') {
      const cb = ui.quickClientCallback;
      ui.quickClientCallback = null;
      cb(savedId);
    }
  };

  const openClientDetail = (clientId) => {
    const cli = getClientById(clientId);
    if (!cli) return;
    ui.activeClientDetailId = clientId;
    const stats = getClientStats(clientId);
    const sorted = [...stats.notes].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    $('#cdModalTitle').textContent = cli.name;
    $('#cdModalBody').innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:13px;color:var(--mist)">
        <span>Tel: <strong class="mono">${esc(cli.phone || '—')}</strong></span>
        ${cli.doc ? `<span>RIF/CI: <strong class="mono">${esc(cli.doc)}</strong></span>` : ''}
        <span>Plazo: <strong>${cli.creditDays ?? db.settings.defaultDays} días</strong></span>
      </div>
      ${cli.address ? `<div style="font-size:12.5px;color:var(--ash)">Dirección: ${esc(cli.address)}</div>` : ''}
      <div class="cd-kpis">
        <div class="cd-kpi"><small>Total comprado</small><b>${formatMoney(stats.bought)}</b></div>
        <div class="cd-kpi g"><small>Ya te pagó</small><b>${formatMoney(stats.paid)}</b></div>
        <div class="cd-kpi ${stats.debt > 0.009 ? 'r' : 'g'}"><small>Te debe hoy</small><b>${formatMoney(stats.debt)}</b></div>
      </div>
      <div>
        <div style="font-size:12px;font-weight:500;color:var(--mist);margin-bottom:8px">Notas de despacho (${sorted.length}) · Toca cualquiera para verla:</div>
        <div class="cd-notes">
          ${!sorted.length
            ? '<p class="sub-hint">Todavía no tiene notas registradas.</p>'
            : sorted.map((n) => {
                const st = getNoteState(n);
                return `
                  <div class="cd-note-row ${st.code}" data-preview-note="${esc(n.id)}">
                    <div>
                      <strong class="mono" style="color:var(--cyan);margin-right:8px">${esc(n.number)}</strong>
                      <span style="font-size:12.5px;color:var(--mist)">${formatDate(n.date)}</span>
                      <span class="st-pill ${st.code}" style="margin-left:8px"><i></i>${esc(st.badgeText)}</span>
                    </div>
                    <div class="mono" style="text-align:right">
                      <strong>${formatMoney(st.total)}</strong>
                      ${!st.isPaid && st.isPartial ? `<div style="font-size:11px;color:#FF94A8">Falta ${formatMoney(st.balance)}</div>` : ''}
                    </div>
                  </div>
                `;
              }).join('')
          }
        </div>
      </div>
    `;
    openModal('clientDetailModal');
  };

  /* ---------- Pagos y Abonos ---------- */
  const quickMarkPaid = (noteId) => {
    const note = db.notes.find((n) => n.id === noteId);
    if (!note) return;
    const st = getNoteState(note);
    if (st.isPaid) return;

    if (!Array.isArray(note.payments)) note.payments = [];
    note.payments.push({ id: uid('pay'), amount: st.balance, date: todayISO(), method: 'Pago completo', ref: '' });
    note.status = 'paid';
    note.paidAt = todayISO();

    saveDB();
    renderAll();
    if (ui.activePreviewNoteId === noteId && $('#previewModal').classList.contains('open')) openNotePreview(noteId);
    toast(`¡Listo! Nota ${note.number} marcada en VERDE (Pagada).`, 'ok');
  };

  const reopenNoteAsPending = (noteId) => {
    const note = db.notes.find((n) => n.id === noteId);
    if (!note) return;
    askConfirm({
      title: `¿Marcar ${note.number} sin pagar?`,
      message: 'La nota volverá a aparecer en ROJO (Pendiente por cobrar) y se quitará el registro de pago.',
      okLabel: 'Sí, poner sin pagar',
      onConfirm: () => {
        note.status = 'pending';
        note.payments = [];
        note.paidAt = '';
        saveDB();
        renderAll();
        if (ui.activePreviewNoteId === noteId && $('#previewModal').classList.contains('open')) openNotePreview(noteId);
        toast(`Nota ${note.number} marcada como sin pagar.`, 'info');
      }
    });
  };

  const openPaymentModal = (noteId) => {
    const note = db.notes.find((n) => n.id === noteId);
    if (!note) return;
    const cli = getClientById(note.clientId);
    const st = getNoteState(note);

    $('#pfNoteId').value = note.id;
    $('#pfAmount').value = st.balance > 0 ? st.balance.toFixed(2) : '';
    $('#pfAmount').max = st.balance > 0 ? st.balance.toFixed(2) : '';
    $('#pfDate').value = todayISO();
    $('#pfRef').value = '';

    $('#paySummaryBox').innerHTML = `
      <div><small>${esc(note.number)} · Total</small><b>${formatMoney(st.total)}</b></div>
      <div><small>Ya pagó</small><b style="color:var(--ok)">${formatMoney(st.paidAmount)}</b></div>
      <div><small>Falta</small><b style="color:#FF94A8">${formatMoney(st.balance)}</b></div>
    `;

    const payments = note.payments || [];
    $('#payHistoryBox').innerHTML = payments.length
      ? `<span class="pay-history-title">Pagos registrados (${esc(cli?.name || '')})</span>` +
        payments.map((p) => `<div class="ph-row"><span>${formatDate(p.date)} · ${esc(p.method)}${p.ref ? ` (${esc(p.ref)})` : ''}</span><b>+${formatMoney(p.amount)}</b></div>`).join('')
      : `<span class="sub-hint">Todavía no hay abonos en esta nota.</span>`;

    openModal('paymentModal');
  };

  const handleSavePayment = (e) => {
    e.preventDefault();
    const note = db.notes.find((n) => n.id === $('#pfNoteId').value);
    if (!note) return;

    const st = getNoteState(note);
    const amount = round2(Number($('#pfAmount').value) || 0);
    if (amount <= 0) { toast('Escribe un monto mayor a 0.', 'err'); return; }

    const clamped = Math.min(amount, st.balance);
    if (!Array.isArray(note.payments)) note.payments = [];
    const payDate = $('#pfDate').value || todayISO();

    note.payments.push({ id: uid('pay'), amount: clamped, date: payDate, method: $('#pfMethod').value, ref: $('#pfRef').value.trim() });

    const nextSt = getNoteState(note);
    if (nextSt.isPaid) {
      note.status = 'paid';
      note.paidAt = payDate;
      toast(`¡Nota ${note.number} pagada por completo (Verde)!`, 'ok');
    } else {
      note.status = 'pending';
      toast(`Abono de ${formatMoney(clamped)} guardado. Falta ${formatMoney(nextSt.balance)}.`, 'ok');
    }

    saveDB();
    closeModal('paymentModal');
    renderAll();
  };

  /* ---------- Vista Previa, PDF y WhatsApp ---------- */
  const buildInvoiceHTML = (note) => {
    const cli = getClientById(note.clientId);
    const st = getNoteState(note);
    const s = db.settings;

    const logoHtml = s.logoDataUrl
      ? `<img class="inv-logo" src="${s.logoDataUrl}" alt="Logo">`
      : `<div class="inv-logo" style="display:grid;place-items:center">
           <svg width="30" height="30" viewBox="0 0 120 120">
             <polygon points="49.8,66.2 67.2,48.8 108,110 76.5,110" fill="#5D34D9"/>
             <polygon points="14,10 38,10 38,110 14,110" fill="#00C8E0"/>
             <polygon points="43,44 77,10 106,10 43,73" fill="#FF2E88"/>
           </svg>
         </div>`;

    const stampCls = st.isPaid ? 'paid' : st.isPartial ? 'partial' : 'pending';
    const stampTxt = st.isPaid
      ? `✓ PAGADA${note.paidAt ? ` · ${formatDateShort(note.paidAt)}` : ''}`
      : st.isPartial
        ? `ABONADA · FALTA ${formatMoney(st.balance)}`
        : st.isOverdue ? 'SIN PAGAR · VENCIDA' : 'PENDIENTE DE PAGO';

    const rowsHtml = (note.items || []).map((it, idx) => {
      const c = calcItem(it);
      return `
        <tr>
          <td class="c mono">${idx + 1}</td>
          <td class="mono">${esc(it.code || '—')}</td>
          <td><strong>${esc(it.name)}</strong></td>
          <td class="c mono">${c.qty}</td>
          <td class="r mono">${formatMoney(c.price)}</td>
          <td class="c">${c.discount > 0 ? `<span class="inv-disc-tag">-${c.discount}%</span>` : '<span style="color:#9BA0B8">0%</span>'}</td>
          <td class="r mono"><strong>${formatMoney(c.net)}</strong></td>
        </tr>
      `;
    }).join('');

    const payListHtml = (note.payments && note.payments.length)
      ? `<div class="inv-notes" style="margin-top:10px">
           <strong>Pagos / Abonos registrados</strong>
           ${note.payments.map((p) => `<div>• ${formatDate(p.date)} — ${esc(p.method)}: <b>${formatMoney(p.amount)}</b>${p.ref ? ` (${esc(p.ref)})` : ''}</div>`).join('')}
         </div>`
      : '';

    return `
      <div class="inv">
        <div class="inv-head">
          <div class="inv-biz">
            ${logoHtml}
            <div>
              <h2>${esc(s.bizName || 'Kromatik Despacho')}</h2>
              <p>
                ${s.bizRif ? `RIF: ${esc(s.bizRif)}<br>` : ''}
                ${s.bizAddress ? `${esc(s.bizAddress)}<br>` : ''}
                ${[s.bizPhone, s.bizEmail].filter(Boolean).map(esc).join(' · ')}
              </p>
            </div>
          </div>
          <div class="inv-meta">
            <span class="inv-doc-label">Nota de Despacho</span>
            <span class="inv-doc-num">${esc(note.number)}</span>
            <span class="inv-stamp ${stampCls}">${esc(stampTxt)}</span>
          </div>
        </div>

        <div class="inv-parties">
          <div class="inv-box">
            <small>Cliente</small>
            <strong>${esc(cli?.name || 'Cliente')}</strong>
            <p>
              ${cli?.doc ? `RIF / Cédula: ${esc(cli.doc)}<br>` : ''}
              ${cli?.phone ? `Teléfono: ${esc(cli.phone)}<br>` : ''}
              ${cli?.address ? `Dirección: ${esc(cli.address)}` : ''}
            </p>
          </div>
          <div class="inv-box">
            <small>Fechas y Plazo</small>
            <strong>${note.creditDays ? `Crédito a ${note.creditDays} días` : 'Pago de contado'}</strong>
            <p>
              Emitida el: <b>${formatDate(note.date)}</b><br>
              Vence el: <b>${formatDate(note.dueDate)}</b><br>
              Productos: <b>${note.items.length}</b>
            </p>
          </div>
        </div>

        <div class="inv-table-scroll">
          <table class="inv-table">
            <thead>
              <tr>
                <th class="c">#</th>
                <th>Código</th>
                <th>Producto / Descripción</th>
                <th class="c">Cant.</th>
                <th class="r">Precio</th>
                <th class="c">Desc. %</th>
                <th class="r">Total</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>

        <div class="inv-bottom">
          <div>
            <div class="inv-notes">
              <strong>Observaciones</strong>
              ${esc(note.observations || 'Mercancía entregada conforme.')}
            </div>
            ${payListHtml}
          </div>
          <div class="inv-totals">
            <div class="inv-trow"><span>Subtotal</span><strong class="mono">${formatMoney(note.gross)}</strong></div>
            <div class="inv-trow disc"><span>Descuento</span><strong class="mono">${note.discountTotal > 0 ? `-${formatMoney(note.discountTotal)}` : formatMoney(0)}</strong></div>
            <div class="inv-tgrand"><span>TOTAL</span><b>${formatMoney(note.total)}</b></div>
            ${st.isPartial ? `
              <div class="inv-trow"><span>Abonado</span><strong class="mono" style="color:#3DDC97">-${formatMoney(st.paidAmount)}</strong></div>
              <div class="inv-trow"><span>Falta por pagar</span><strong class="mono" style="color:#FF889E">${formatMoney(st.balance)}</strong></div>
            ` : ''}
            ${buildBcvInvoiceRowsHTML(st.isPaid ? note.total : st.balance, note.rateType || '')}
          </div>
        </div>

        <div class="inv-sigs">
          <div class="inv-sig">Entregado por (${esc(s.bizName)})</div>
          <div class="inv-sig">Recibido conforme (${esc(cli?.name || 'Cliente')})</div>
        </div>

        <div class="inv-foot">
          <span>Kromatik Despacho</span>
          <span>${esc(note.number)} · ${formatDate(note.date)}</span>
        </div>
      </div>
    `;
  };

  const openNotePreview = (noteId) => {
    const note = db.notes.find((n) => n.id === noteId);
    if (!note) return;
    ui.activePreviewNoteId = noteId;
    const st = getNoteState(note);

    $('#previewModalTitle').textContent = `Nota ${note.number}`;
    $('#invoiceSheet').innerHTML = buildInvoiceHTML(note);

    const btn = $('#pvTogglePaidBtn');
    if (st.isPaid) {
      btn.className = 'btn btn-g btn-xs';
      btn.textContent = 'Marcar sin pagar';
    } else {
      btn.className = 'btn btn-ok btn-xs';
      btn.textContent = '✓ Ya pagó';
    }
    openModal('previewModal');
  };

  const buildNoteSummaryText = (note) => {
    const cli = getClientById(note.clientId);
    const st = getNoteState(note);
    const lines = [
      `*${db.settings.bizName || 'Kromatik Despacho'}*`,
      `📋 *Nota de Despacho ${note.number}*`,
      `👤 Cliente: ${cli?.name || 'Cliente'}`,
      `📅 Fecha: ${formatDate(note.date)} | Vence: ${formatDate(note.dueDate)}`,
      '',
      '*Productos:*',
      ...note.items.map((it) => {
        const c = calcItem(it);
        const disc = c.discount > 0 ? ` (-${c.discount}%)` : '';
        return `• ${it.code ? `[${it.code}] ` : ''}${it.name} ×${c.qty} = ${formatMoney(c.net)}${disc}`;
      }),
      ''
    ];
    if (note.discountTotal > 0) {
      lines.push(`Subtotal: ${formatMoney(note.gross)}`);
      lines.push(`Descuento: -${formatMoney(note.discountTotal)}`);
    }
    lines.push(`💰 *Total: ${formatMoney(note.total)}*`);
    if (st.isPaid) lines.push('✅ Estado: *PAGADA*');
    else if (st.isPartial) lines.push(`🟡 Abonado: ${formatMoney(st.paidAmount)} | *Falta: ${formatMoney(st.balance)}*`);
    else if (st.isOverdue) lines.push(`🔴 Recordatorio amistoso: nota vencida hace ${Math.abs(st.daysLeft)} días. Saldo pendiente: *${formatMoney(st.balance)}*.`);
    else lines.push(`🔴 Pendiente por cobrar (vence el ${formatDate(note.dueDate)}).`);

    const bcvLines = buildBcvTextLines(st.isPaid ? note.total : st.balance, note.rateType || '');
    if (bcvLines.length) lines.push(...bcvLines);
    return lines.join('\n');
  };

  const sendNoteWhatsApp = (noteId) => {
    const note = db.notes.find((n) => n.id === noteId);
    if (!note) return;
    const phone = cleanPhoneForWa(getClientById(note.clientId)?.phone || '');
    const text = encodeURIComponent(buildNoteSummaryText(note));
    window.open(phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener');
  };

  const sendClientStatementWhatsApp = (clientId) => {
    const cli = getClientById(clientId);
    if (!cli) return;
    const stats = getClientStats(clientId);
    const pending = stats.notes.filter((n) => !getNoteState(n).isPaid);
    const lines = [`*${db.settings.bizName}*`, `Hola *${cli.name}*, aquí tienes tu resumen de cuenta:`, ''];
    if (!pending.length) {
      lines.push('✅ Tu cuenta está *100% al día* sin saldos pendientes. ¡Gracias!');
    } else {
      lines.push('*Notas pendientes:*');
      pending.forEach((n) => {
        const st = getNoteState(n);
        lines.push(`• ${n.number} (${formatDateShort(n.date)}) — Falta: *${formatMoney(st.balance)}*`);
      });
      lines.push('', `💰 *Total pendiente: ${formatMoney(stats.debt)}*`);
      const bcvLines = buildBcvTextLines(stats.debt);
      if (bcvLines.length) lines.push(...bcvLines);
    }
    const phone = cleanPhoneForWa(cli.phone);
    const enc = encodeURIComponent(lines.join('\n'));
    window.open(phone ? `https://wa.me/${phone}?text=${enc}` : `https://wa.me/?text=${enc}`, '_blank', 'noopener');
  };

  const printNote = (noteId) => {
    const note = db.notes.find((n) => n.id === noteId);
    if (!note) return;
    $('#printArea').innerHTML = buildInvoiceHTML(note);
    window.print();
  };

  /* ---------- Exportar Excel/CSV & Respaldos JSON ---------- */
  const exportCurrentNotesCSV = () => {
    const list = getFilteredNotesForMonthView();
    if (!list.length) { toast('No hay notas en esta vista para exportar.', 'err'); return; }
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Nota', 'Fecha', 'Vencimiento', 'Cliente', 'RIF', 'Estado', 'Subtotal', 'Descuento', 'Total', 'Pagado', 'Falta', 'Bs (BCV Dolar)', 'Bs (BCV Euro)', 'Productos'];
    const rows = list.map((n) => {
      const cli = getClientById(n.clientId), st = getNoteState(n);
      const bcv = getBcvConversions(st.isPaid ? n.total : st.balance, 'both');
      const prods = n.items.map((it) => `${it.code ? `[${it.code}] ` : ''}${it.name} x${it.qty}${it.discount ? ` (-${it.discount}%)` : ''}`).join(' | ');
      return [n.number, n.date, n.dueDate, cli?.name || '', cli?.doc || '', st.isPaid ? 'PAGADA' : st.isPartial ? 'ABONADA' : st.isOverdue ? 'VENCIDA' : 'SIN PAGAR', n.gross.toFixed(2), n.discountTotal.toFixed(2), n.total.toFixed(2), st.paidAmount.toFixed(2), st.balance.toFixed(2), bcv.bsUsd ? bcv.bsUsd.toFixed(2) : '', bcv.bsEur ? bcv.bsEur.toFixed(2) : '', prods].map(cell).join(',');
    });
    const blob = new Blob(['\uFEFF' + [headers.map(cell).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    const period = ui.selectedMonth === -1 ? `${ui.selectedYear}` : `${ui.selectedYear}-${MONTHS_SHORT[ui.selectedMonth]}`;
    a.href = URL.createObjectURL(blob);
    a.download = `Notas_Despacho_${period}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Archivo Excel descargado.', 'ok');
  };

  const exportBackupJSON = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), app: 'Kromatik Despacho', version: 1, ...db }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Copia_Kromatik_Despacho_${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Copia de seguridad descargada.', 'ok');
  };

  const importBackupJSON = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!Array.isArray(parsed.clients) || !Array.isArray(parsed.notes)) throw new Error();
        db.settings = { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) };
        db.clients = parsed.clients;
        db.notes = parsed.notes;
        saveDB();
        renderAll();
        toast(`Copia restaurada: ${db.clients.length} clientes y ${db.notes.length} notas.`, 'ok');
      } catch (_) {
        toast('Ese archivo no es una copia válida.', 'err');
      }
    };
    reader.readAsText(file);
  };

  /* ---------- Ajustes ---------- */
  const renderSettingsView = () => {
    const s = db.settings;
    $('#setBizName').value = s.bizName || '';
    $('#setBizRif').value = s.bizRif || '';
    $('#setBizPhone').value = s.bizPhone || '';
    $('#setBizEmail').value = s.bizEmail || '';
    $('#setBizAddress').value = s.bizAddress || '';
    $('#setPrefix').value = s.prefix || 'ND-';
    $('#setDefaultDays').value = s.defaultDays ?? 25;
    $('#setCurrency').value = s.currency || '$';
    $('#setBcvUsd').value = s.bcvUsd || '';
    $('#setBcvEur').value = s.bcvEur || '';
    $('#setBcvMode').value = s.bcvMode || 'both';
    $('#setBcvAutoSync').checked = s.bcvAutoSync !== false;
    $('#clearLogoBtn').hidden = !s.logoDataUrl;
  };

  const handleSaveSettings = (e) => {
    e.preventDefault();
    db.settings.bizName = $('#setBizName').value.trim() || 'Kromatik Despacho';
    db.settings.bizRif = $('#setBizRif').value.trim();
    db.settings.bizPhone = $('#setBizPhone').value.trim();
    db.settings.bizEmail = $('#setBizEmail').value.trim();
    db.settings.bizAddress = $('#setBizAddress').value.trim();
    db.settings.prefix = $('#setPrefix').value.trim() || 'ND-';
    db.settings.defaultDays = clamp(Number($('#setDefaultDays').value) || 0, 0, 365);
    db.settings.currency = $('#setCurrency').value || '$';
    db.settings.bcvUsd = Math.max(0, Number($('#setBcvUsd').value) || 0);
    db.settings.bcvEur = Math.max(0, Number($('#setBcvEur').value) || 0);
    db.settings.bsRate = db.settings.bcvUsd;
    db.settings.bcvMode = $('#setBcvMode').value || 'both';
    db.settings.bcvAutoSync = $('#setBcvAutoSync').checked;
    saveDB();
    renderAll();
    toast('Cambios guardados.', 'ok');
  };

  /* ---------- Render maestro ---------- */
  const renderAll = () => {
    renderShell();
    if (ui.view === 'dashboard') renderDashboard();
    if (ui.view === 'notes') renderNotesView();
    if (ui.view === 'new-note') { populateClientSelect($('#noteClientSelect').value); recalcEditorTotals(); }
    if (ui.view === 'clients') renderClientsView();
    if (ui.view === 'settings') renderSettingsView();
  };

  /* ---------- Eventos ---------- */
  const bindEvents = () => {
    // Pestañas Login / Registro y Ojito de Contraseña
    document.addEventListener('click', (e) => {
      const tabBtn = e.target.closest('[data-auth-tab]');
      if (tabBtn) {
        setAuthTab(tabBtn.dataset.authTab);
        return;
      }

      const eyeBtn = e.target.closest('[data-toggle-pass]');
      if (eyeBtn) {
        const inp = document.getElementById(eyeBtn.dataset.togglePass);
        if (!inp) return;
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        eyeBtn.classList.toggle('showing', show);
        eyeBtn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
        const use = eyeBtn.querySelector('use');
        if (use) use.setAttribute('href', show ? '#i-eye-off' : '#i-eye');
        return;
      }

      const navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        if (navBtn.dataset.nav === 'new-note') $('#editingNoteId').value = '';
        navigate(navBtn.dataset.nav);
        return;
      }

      const closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) { closeModal(closeBtn.dataset.closeModal); return; }
      if (e.target.classList.contains('modal')) { closeModal(e.target.id); return; }

      const mcol = e.target.closest('[data-jump-month]');
      if (mcol) {
        ui.selectedMonth = Number(mcol.dataset.jumpMonth);
        ui.selectedYear = Number(mcol.dataset.jumpYear);
        ui.statusFilter = 'all';
        navigate('notes');
        return;
      }

      const mpill = e.target.closest('.mpill[data-month]');
      if (mpill) { ui.selectedMonth = Number(mpill.dataset.month); renderNotesView(); return; }

      const qp = e.target.closest('[data-quick-pay]');
      if (qp) { quickMarkPaid(qp.dataset.quickPay); return; }

      const unp = e.target.closest('[data-unpay-note]');
      if (unp) { reopenNoteAsPending(unp.dataset.unpayNote); return; }

      const op = e.target.closest('[data-open-pay]');
      if (op) { openPaymentModal(op.dataset.openPay); return; }

      const pv = e.target.closest('[data-preview-note]');
      if (pv) { openNotePreview(pv.dataset.previewNote); return; }

      const wa = e.target.closest('[data-wa-note]');
      if (wa) { sendNoteWhatsApp(wa.dataset.waNote); return; }

      const ed = e.target.closest('[data-edit-note]');
      if (ed) { loadNoteIntoEditor(ed.dataset.editNote, false); return; }

      const dup = e.target.closest('[data-dup-note]');
      if (dup) { loadNoteIntoEditor(dup.dataset.dupNote, true); return; }

      const delN = e.target.closest('[data-del-note]');
      if (delN) {
        const note = db.notes.find((n) => n.id === delN.dataset.delNote);
        if (!note) return;
        askConfirm({
          title: `¿Eliminar ${note.number}?`,
          message: `Se borrará la nota ${note.number} de forma permanente.`,
          okLabel: 'Sí, eliminar',
          onConfirm: () => {
            db.notes = db.notes.filter((n) => n.id !== note.id);
            saveDB(); renderAll(); toast(`Nota ${note.number} eliminada.`, 'info');
          }
        });
        return;
      }

      const openCli = e.target.closest('[data-open-client]');
      if (openCli) { openClientDetail(openCli.dataset.openClient); return; }

      const newNoteCli = e.target.closest('[data-new-note-client]');
      if (newNoteCli) { $('#editingNoteId').value = ''; navigate('new-note', { presetClientId: newNoteCli.dataset.newNoteClient }); return; }

      const editCli = e.target.closest('[data-edit-client]');
      if (editCli) { openClientModal(editCli.dataset.editClient); return; }

      const delCli = e.target.closest('[data-del-client]');
      if (delCli) {
        const cli = getClientById(delCli.dataset.delClient);
        if (!cli) return;
        const stats = getClientStats(cli.id);
        askConfirm({
          title: '¿Eliminar cliente?',
          message: stats.count > 0 ? `"${cli.name}" tiene ${stats.count} nota(s) guardada(s). ¿Seguro que deseas eliminarlo?` : `¿Seguro que deseas eliminar a "${cli.name}"?`,
          okLabel: 'Sí, eliminar',
          onConfirm: () => {
            db.clients = db.clients.filter((c) => c.id !== cli.id);
            saveDB(); renderAll(); toast('Cliente eliminado.', 'info');
          }
        });
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openModals = $$('.modal.open');
        if (openModals.length) closeModal(openModals[openModals.length - 1].id);
      }
    });

    // Topbar & KPIs clicables
    $('#liveAlertPill').addEventListener('click', () => { ui.selectedMonth = -1; ui.statusFilter = 'pending'; navigate('notes'); });
    $('#kpiPendingCard').addEventListener('click', () => { ui.selectedYear = new Date().getFullYear(); ui.selectedMonth = -1; ui.statusFilter = 'pending'; navigate('notes'); });
    $('#kpiOverdueCard').addEventListener('click', () => { ui.selectedYear = new Date().getFullYear(); ui.selectedMonth = -1; ui.statusFilter = 'overdue'; navigate('notes'); });
    $('#kpiPaidCard').addEventListener('click', () => { const now = new Date(); ui.selectedYear = now.getFullYear(); ui.selectedMonth = now.getMonth(); ui.statusFilter = 'paid'; navigate('notes'); });

    $('#dashRemFilter').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-rf]');
      if (!btn) return;
      ui.dashRemFilter = btn.dataset.rf;
      $$('#dashRemFilter button').forEach((b) => b.classList.toggle('on', b === btn));
      renderDashboard();
    });

    // Notas por Mes
    $('#prevYearBtn').addEventListener('click', () => { ui.selectedYear--; renderNotesView(); });
    $('#nextYearBtn').addEventListener('click', () => { ui.selectedYear++; renderNotesView(); });
    $('#notesSearch').addEventListener('input', (e) => { ui.notesSearch = e.target.value; renderNotesView(); });
    $('#statusFilterPills').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-sf]');
      if (!btn) return;
      ui.statusFilter = btn.dataset.sf;
      renderNotesView();
    });
    $('#exportCsvBtn').addEventListener('click', exportCurrentNotesCSV);

    // Editor
    $('#noteClientSelect').addEventListener('change', () => {
      renderSelectedClientPreview();
      const cli = getClientById($('#noteClientSelect').value);
      if (cli && !$('#editingNoteId').value && cli.creditDays !== undefined) setCreditDays(cli.creditDays);
    });
    $('#quickAddClientBtn').addEventListener('click', () => {
      openClientModal('', (newId) => {
        populateClientSelect(newId);
        const cli = getClientById(newId);
        if (cli) setCreditDays(cli.creditDays ?? db.settings.defaultDays);
      });
    });

    $('#noteDate').addEventListener('change', () => {
      const activeTerm = $('#termChips button.on');
      if (activeTerm) setCreditDays(Number(activeTerm.dataset.days));
      else updateDuePreview();
    });
    $('#noteDueDate').addEventListener('change', updateDuePreview);
    $('#termChips').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-days]');
      if (btn) setCreditDays(Number(btn.dataset.days));
    });
    $('#statusQuickSeg').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-st]');
      if (!btn) return;
      $('#noteStatus').value = btn.dataset.st;
      syncStatusUI();
    });
    $('#noteRateType').addEventListener('change', recalcEditorTotals);

    $$('.disc-presets button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pct = Number(btn.dataset.disc) || 0;
        $$('#itemsTbody .it-disc').forEach((inp) => { inp.value = pct; });
        recalcEditorTotals();
        toast(`Descuento del ${pct}% aplicado a todos los productos.`, 'info');
      });
    });
    $('#applyBulkDiscBtn').addEventListener('click', () => {
      const pct = clamp(Number($('#bulkDiscInput').value) || 0, 0, 100);
      $$('#itemsTbody .it-disc').forEach((inp) => { inp.value = pct; });
      recalcEditorTotals();
      toast(`Descuento del ${pct}% aplicado a todos los productos.`, 'info');
    });

    $('#addRowBtn').addEventListener('click', () => createItemRow({ code: '', name: '', qty: 1, price: '', discount: 0 }, true));
    $('#itemsTbody').addEventListener('input', (e) => {
      if (e.target.classList.contains('it-code')) {
        const rem = findRememberedProductByCode(e.target.value);
        if (rem) {
          const tr = e.target.closest('tr');
          if (!tr.querySelector('.it-name').value.trim()) tr.querySelector('.it-name').value = rem.name || '';
          if (!tr.querySelector('.it-price').value) tr.querySelector('.it-price').value = rem.price ?? '';
        }
      }
      recalcEditorTotals();
    });
    $('#itemsTbody').addEventListener('click', (e) => {
      const del = e.target.closest('.it-del');
      if (!del) return;
      const tbody = $('#itemsTbody');
      if (tbody.children.length <= 1) {
        const tr = tbody.firstElementChild;
        tr.querySelector('.it-code').value = '';
        tr.querySelector('.it-name').value = '';
        tr.querySelector('.it-qty').value = 1;
        tr.querySelector('.it-price').value = '';
        tr.querySelector('.it-disc').value = 0;
      } else {
        del.closest('tr').remove();
      }
      recalcEditorTotals();
    });
    $('#itemsTbody').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('input')) {
        e.preventDefault();
        const tr = e.target.closest('tr');
        if (tr === $('#itemsTbody').lastElementChild) {
          createItemRow({ code: '', name: '', qty: 1, price: '', discount: Number(tr.querySelector('.it-disc').value) || 0 }, true);
        } else {
          tr.nextElementSibling.querySelector('.it-code').focus();
        }
      }
    });

    $('#resetNoteBtn').addEventListener('click', () => initNewNoteForm());
    $('#cancelEditBtn').addEventListener('click', () => { initNewNoteForm(); navigate('notes'); });
    $('#noteForm').addEventListener('submit', handleSaveNote);

    // Clientes
    $('#clientsSearch').addEventListener('input', (e) => { ui.clientsSearch = e.target.value; renderClientsView(); });
    $('#clientFilterPills').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-cf]');
      if (btn) { ui.clientFilter = btn.dataset.cf; renderClientsView(); }
    });
    $('#addClientBtn').addEventListener('click', () => openClientModal());
    $('#clientForm').addEventListener('submit', handleSaveClient);

    $('#cdWaBtn').addEventListener('click', () => { if (ui.activeClientDetailId) sendClientStatementWhatsApp(ui.activeClientDetailId); });
    $('#cdNewNoteBtn').addEventListener('click', () => {
      const cid = ui.activeClientDetailId;
      closeModal('clientDetailModal');
      $('#editingNoteId').value = '';
      navigate('new-note', { presetClientId: cid });
    });

    // Pagos
    $('#payFullQuickBtn').addEventListener('click', () => {
      const note = db.notes.find((n) => n.id === $('#pfNoteId').value);
      if (note) $('#pfAmount').value = getNoteState(note).balance.toFixed(2);
    });
    $('#paymentForm').addEventListener('submit', handleSavePayment);

    // Preview PDF
    $('#pvTogglePaidBtn').addEventListener('click', () => {
      const id = ui.activePreviewNoteId;
      const note = db.notes.find((n) => n.id === id);
      if (!note) return;
      if (getNoteState(note).isPaid) reopenNoteAsPending(id);
      else quickMarkPaid(id);
    });
    $('#pvCopyBtn').addEventListener('click', async () => {
      const note = db.notes.find((n) => n.id === ui.activePreviewNoteId);
      if (!note) return;
      try { await navigator.clipboard.writeText(buildNoteSummaryText(note)); toast('Texto copiado.', 'ok'); }
      catch (_) { toast('No se pudo copiar automáticamente.', 'err'); }
    });
    $('#pvWaBtn').addEventListener('click', () => { if (ui.activePreviewNoteId) sendNoteWhatsApp(ui.activePreviewNoteId); });
    $('#pvPrintBtn').addEventListener('click', () => { if (ui.activePreviewNoteId) printNote(ui.activePreviewNoteId); });

    // Tasas BCV (Dólar y Euro) + actualización automática día a día
    const openRateModal = () => {
      $('#rfUsd').value = db.settings.bcvUsd || '';
      $('#rfEur').value = db.settings.bcvEur || '';
      $('#rfMode').value = db.settings.bcvMode || 'both';
      $('#rfAutoSync').checked = db.settings.bcvAutoSync !== false;
      $('#rfLastSync').textContent = db.settings.bcvLastSyncDate
        ? `Última sincronización: ${formatDate(db.settings.bcvLastSyncDate)} (${db.settings.bcvSource || 'BCV'})`
        : 'Aún no sincronizado hoy';
      openModal('rateModal');
    };

    $('#quickRateBtn').addEventListener('click', openRateModal);
    $('#dashEditBcvBtn').addEventListener('click', openRateModal);
    $('#sbSyncBcvBtn').addEventListener('click', () => syncBcvRates({ force: true }));
    $('#dashSyncBcvBtn').addEventListener('click', () => syncBcvRates({ force: true }));
    $('#settingsSyncBcvBtn').addEventListener('click', () => syncBcvRates({ force: true }));
    $('#rfFetchNowBtn').addEventListener('click', () => syncBcvRates({ force: true }));

    $('#bcvModeSeg').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-bcv-mode]');
      if (!btn) return;
      db.settings.bcvMode = btn.dataset.bcvMode;
      saveDB();
      renderAll();
    });

    $('#rateForm').addEventListener('submit', (e) => {
      e.preventDefault();
      db.settings.bcvUsd = Math.max(0, Number($('#rfUsd').value) || 0);
      db.settings.bcvEur = Math.max(0, Number($('#rfEur').value) || 0);
      db.settings.bsRate = db.settings.bcvUsd;
      db.settings.bcvMode = $('#rfMode').value || 'both';
      db.settings.bcvAutoSync = $('#rfAutoSync').checked;
      db.settings.bcvLastSyncDate = todayISO();
      db.settings.bcvSource = 'Manual / BCV';
      saveDB(); closeModal('rateModal'); renderAll();
      toast('Tasas BCV guardadas.', 'ok');
    });

    // Verificación automática al cambiar de día (si se deja abierta o se vuelve al día siguiente)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && db.settings.bcvAutoSync !== false) {
        if (db.settings.bcvLastSyncDate !== todayISO()) {
          syncBcvRates({ force: false, silent: true });
        }
      }
    });
    setInterval(() => {
      if (db.settings.bcvAutoSync !== false && db.settings.bcvLastSyncDate !== todayISO()) {
        syncBcvRates({ force: false, silent: true });
      }
    }, 3600000);

    $('#confirmOkBtn').addEventListener('click', () => {
      const cb = ui.confirmCallback; ui.confirmCallback = null;
      closeModal('confirmModal');
      if (typeof cb === 'function') cb();
    });

    // Formularios de Autenticación (Registro, Login, Cambiar contraseña, Cerrar sesión)
    $('#registerForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#regErr');
      errEl.hidden = true;

      const displayName = $('#regName').value.trim();
      const username = normalizeUser($('#regUser').value);
      const pass = $('#regPass').value;
      const pass2 = $('#regPass2').value;
      const withDemo = $('#regLoadDemo').checked;

      if (!displayName || username.length < 3) {
        errEl.textContent = 'Escribe tu nombre/negocio y un usuario o correo de al menos 3 caracteres.';
        errEl.hidden = false;
        return;
      }
      if (pass.length < 4) {
        errEl.textContent = 'La contraseña debe tener al menos 4 caracteres.';
        errEl.hidden = false;
        return;
      }
      if (pass !== pass2) {
        errEl.textContent = 'Las contraseñas no coinciden. Revísalas usando el ojito.';
        errEl.hidden = false;
        return;
      }

      const accounts = loadAccounts();
      if (accounts.some((a) => a.username === username)) {
        errEl.textContent = 'Ese usuario o correo ya tiene una cuenta creada. Inicia sesión o usa otro.';
        errEl.hidden = false;
        return;
      }

      const salt = uid('salt');
      const passHash = await hashPassword(pass, salt);
      const newAcc = {
        id: uid('usr'),
        username,
        displayName,
        salt,
        passHash,
        createdAt: new Date().toISOString()
      };

      accounts.push(newAcc);
      saveAccounts(accounts);
      setActiveSession(newAcc.id, true);
      enterAppAsUser(newAcc, { loadDemoIfEmpty: withDemo });
      toast(`¡Bienvenido, ${displayName}! Tu cuenta privada está lista.`, 'ok');
    });

    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#loginErr');
      errEl.hidden = true;

      const username = normalizeUser($('#loginUser').value);
      const pass = $('#loginPass').value;
      const remember = $('#loginRemember').checked;

      const accounts = loadAccounts();
      const acc = accounts.find((a) => a.username === username);
      if (!acc) {
        errEl.textContent = 'Usuario o contraseña incorrectos. Si es tu primera vez, toca "Crear Cuenta".';
        errEl.hidden = false;
        return;
      }

      const candidateHash = await hashPassword(pass, acc.salt);
      if (candidateHash !== acc.passHash) {
        errEl.textContent = 'Usuario o contraseña incorrectos. Verifica con el ojito.';
        errEl.hidden = false;
        return;
      }

      setActiveSession(acc.id, remember);
      enterAppAsUser(acc, { loadDemoIfEmpty: false });
      toast(`¡Hola de nuevo, ${acc.displayName}!`, 'ok');
    });

    $('#changePassForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!currentUser) return;
      const oldP = $('#cpOldPass').value;
      const newP = $('#cpNewPass').value;
      const newP2 = $('#cpNewPass2').value;

      const oldHash = await hashPassword(oldP, currentUser.salt);
      if (oldHash !== currentUser.passHash) {
        toast('La contraseña actual no es correcta.', 'err');
        return;
      }
      if (newP.length < 4) {
        toast('La nueva contraseña debe tener al menos 4 caracteres.', 'err');
        return;
      }
      if (newP !== newP2) {
        toast('Las contraseñas nuevas no coinciden.', 'err');
        return;
      }

      const newSalt = uid('salt');
      const newHash = await hashPassword(newP, newSalt);
      const accounts = loadAccounts();
      const idx = accounts.findIndex((a) => a.id === currentUser.id);
      if (idx !== -1) {
        accounts[idx].salt = newSalt;
        accounts[idx].passHash = newHash;
        saveAccounts(accounts);
        currentUser = accounts[idx];
      }
      $('#changePassForm').reset();
      resetPasswordEyes($('#changePassForm'));
      toast('Contraseña actualizada con éxito.', 'ok');
    });

    ['#sbLogoutBtn', '#topLogoutBtn', '#settingsLogoutBtn'].forEach((sel) => {
      $(sel)?.addEventListener('click', () => {
        askConfirm({
          title: 'Cerrar sesión',
          message: 'Se bloqueará el acceso y tendrás que escribir tu usuario y contraseña para volver a entrar.',
          okLabel: 'Sí, salir',
          onConfirm: logoutUser
        });
      });
    });

    // Ajustes
    $('#settingsForm').addEventListener('submit', handleSaveSettings);
    $('#setLogoFile').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        db.settings.logoDataUrl = String(reader.result || '');
        saveDB(); renderSettingsView(); toast('Logo guardado para tus PDF.', 'ok');
      };
      reader.readAsDataURL(file);
    });
    $('#clearLogoBtn').addEventListener('click', () => {
      db.settings.logoDataUrl = ''; $('#setLogoFile').value = '';
      saveDB(); renderSettingsView(); toast('Logo quitado.', 'info');
    });
    $('#exportJsonBtn').addEventListener('click', exportBackupJSON);
    $('#importJsonInput').addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) importBackupJSON(f);
      e.target.value = '';
    });
    $('#loadDemoBtn').addEventListener('click', () => {
      askConfirm({
        title: 'Cargar ejemplos',
        message: 'Se cargarán clientes y notas de prueba (incluyendo notas en Julio y este mes) para probar el sistema.',
        okLabel: 'Sí, cargar',
        onConfirm: () => { db = buildDemoData(); saveDB(); navigate('dashboard'); toast('Ejemplos cargados.', 'ok'); }
      });
    });
    $('#clearAllBtn').addEventListener('click', () => {
      askConfirm({
        title: '¿Empezar en blanco?',
        message: 'Se borrarán todos los clientes y notas para que empieces desde cero con tu negocio real.',
        okLabel: 'Sí, borrar todo',
        onConfirm: () => { db.clients = []; db.notes = []; saveDB(); navigate('dashboard'); toast('¡Listo! Sistema en blanco para tu negocio.', 'ok'); }
      });
    });
  };

  bindEvents();

  // Arrancar verificando si hay sesión activa
  const activeUserId = getActiveSessionUserId();
  const activeAcc = activeUserId ? loadAccounts().find((a) => a.id === activeUserId) : null;
  if (activeAcc) {
    enterAppAsUser(activeAcc, { loadDemoIfEmpty: false });
  } else {
    showAuthGate();
  }
})();
