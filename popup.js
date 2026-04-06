// ═══════════════════════════════════════════════════════════════
// InvestorScan Pro v5 — popup.js
// Fixed: tab detection, list rendering, right-click open profile,
//        working CSV & DOC exports
// ═══════════════════════════════════════════════════════════════

const PG = 20;

const S = {
  db: [],
  filtered: [],
  selected: new Set(),
  page: 0,
  scoreFilter: 'all',
  liTabId: null,
  ctxTarget: null,   // investor record for context menu
};

// ── DOM ─────────────────────────────────────────────────────────
const G = id => document.getElementById(id);
const scanBtn   = G('scanBtn');
const clrBtn    = G('clrBtn');
const scanUrlEl = G('scanUrl');
const resultsEl = G('results');
const stDB      = G('stDB');
const stFilt    = G('stFilt');
const stSel     = G('stSel');
const dotEl     = G('dot');
const statusTxt = G('statusTxt');
const scanCount = G('scanCount');
const csvBtn    = G('csvBtn');
const docBtn    = G('docBtn');
const selAll    = G('selAll');
const fltQ       = G('fltQ');
const cntryFlt   = G('cntryFlt');
const industryFlt = G('industryFlt');
const ctxMenu   = G('ctxMenu');
const toastEl   = G('toast');

// ── INIT ─────────────────────────────────────────────────────────
(async () => {
  await detectTab();
  await loadFromStorage();
  startLivePoll();
})();

// ── Tab detection — look across ALL tabs for LinkedIn ────────────
async function detectTab() {
  try {
    // First try active tab
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    let liTab = null;

    if (active?.url?.includes('linkedin.com')) {
      liTab = active;
    } else {
      // Search all open tabs for LinkedIn
      const all = await chrome.tabs.query({});
      liTab = all.find(t => t.url && t.url.includes('linkedin.com'));
    }

    if (liTab) {
      S.liTabId = liTab.id;
      dotEl.className = 'dot on';
      statusTxt.innerHTML = `<b>💼 LinkedIn</b> — ${(liTab.title||liTab.url||'').slice(0,42)}`;
      scanBtn.disabled = false;
    } else {
      dotEl.className = 'dot warn';
      statusTxt.innerHTML = 'Open a <b>LinkedIn</b> tab, then click here again';
      scanBtn.disabled = true;
      // Listen for tabs being created/updated
      chrome.tabs.onUpdated.addListener(function handler(tabId, info, tab) {
        if (info.status === 'complete' && tab.url?.includes('linkedin.com')) {
          S.liTabId = tabId;
          dotEl.className = 'dot on';
          statusTxt.innerHTML = `<b>💼 LinkedIn</b> — ${(tab.title||'').slice(0,42)}`;
          scanBtn.disabled = false;
          chrome.tabs.onUpdated.removeListener(handler);
        }
      });
    }
  } catch (e) {
    statusTxt.textContent = 'Error reading tabs: ' + e.message;
  }
}

// ── Load DB from storage ─────────────────────────────────────────
async function loadFromStorage() {
  const res = await chrome.storage.local.get({ investorDb: [] });
  S.db = res.investorDb || [];
  applyFilters();
  render();
  updateStats();
}

// ── Poll storage for new investors added by content script ───────
function startLivePoll() {
  setInterval(async () => {
    const res = await chrome.storage.local.get({ investorDb: [] });
    const newDb = res.investorDb || [];
    if (newDb.length !== S.db.length) {
      const added = newDb.length - S.db.length;
      S.db = newDb;
      scanCount.textContent = `+${added} new`;
      setTimeout(() => { scanCount.textContent = `${S.db.length} total`; }, 2000);
      applyFilters();
      render();
      updateStats();
    }
  }, 1500);
}

// ── Industry → search keyword map ────────────────────────────────
const IND_SEARCH = {
  'SaaS':        'saas',
  'FinTech':     'fintech',
  'EdTech':      'edtech',
  'Web3':        'web3 blockchain',
  'Crypto':      'crypto',
  'AI & ML':     'artificial intelligence',
  'DeepTech':    'deep tech',
  'ClimateTech': 'climate tech',
};

// ── Scan button ──────────────────────────────────────────────────
scanBtn.addEventListener('click', async () => {
  await detectTab();
  if (!S.liTabId) { toast('Open a LinkedIn tab first', 'err'); return; }

  let url = scanUrlEl.value.trim();
  if (!url) { toast('Enter a LinkedIn search URL', 'err'); return; }

  // If industry filter is selected, append that industry term to the LinkedIn search
  const selectedInd = industryFlt.value.trim();
  if (selectedInd && IND_SEARCH[selectedInd]) {
    const term = IND_SEARCH[selectedInd];
    try {
      const u = new URL(url);
      const existing = decodeURIComponent(u.searchParams.get('keywords') || '');
      u.searchParams.set('keywords', existing + ' ' + term);
      url = u.toString();
    } catch {
      url += (url.includes('?') ? '&' : '?') + 'keywords=' + encodeURIComponent(term + ' investor');
    }
    toast(`🔍 Searching for ${selectedInd} investors on LinkedIn…`, 'info');
  }

  scanBtn.classList.add('loading');
  scanBtn.disabled = true;
  const dbBefore = S.db.length;

  // Live scanning status display
  let scanDots = 0;
  const dotAnim = setInterval(() => {
    scanDots = (scanDots + 1) % 4;
    const found = S.db.length - dbBefore;
    statusTxt.innerHTML = `<b>💼 Scanning</b>${'.'.repeat(scanDots)} &nbsp;<span style="color:var(--acc)">${found > 0 ? found + ' found' : 'loading page'}</span>`;
  }, 600);

  try {
    // Navigate LinkedIn tab — active:true prevents throttling
    await chrome.tabs.update(S.liTabId, { url, active: true });

    // Wait for tab to fully load
    await new Promise(resolve => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      const h = (tabId, info) => {
        if (tabId === S.liTabId && info.status === 'complete') {
          chrome.tabs.onUpdated.removeListener(h); finish();
        }
      };
      chrome.tabs.onUpdated.addListener(h);
      setTimeout(finish, 14000);
    });

    // Wait 3s more for React to render the page content
    await new Promise(r => setTimeout(r, 3000));

    // Inject scraper
    await chrome.scripting.executeScript({
      target: { tabId: S.liTabId },
      files: ['content.js'],
    });

    // Poll for up to 120s — LinkedIn loads content in waves
    let polls = 0;
    const poll = setInterval(async () => {
      const res = await chrome.storage.local.get({ investorDb: [] });
      const newDb = res.investorDb || [];
      if (newDb.length !== S.db.length) {
        const added = Math.max(0, newDb.length - S.db.length);
        S.db = newDb;
        if (added > 0) toast(`+${added} investors added`, 'ok');
        applyFilters(); render(); updateStats();
      }
      polls++;
      if (polls >= 120) {
        clearInterval(poll);
        clearInterval(dotAnim);
        const total = S.db.length - dbBefore;
        statusTxt.innerHTML = `<b>💼 Scan complete</b> — <span style="color:var(--acc)">${total} investors found</span>`;
      }
    }, 1000);

  } catch (e) {
    clearInterval(dotAnim);
    toast('Scan error: ' + e.message, 'err');
    statusTxt.innerHTML = `<b>Error:</b> ${e.message}`;
  } finally {
    setTimeout(() => {
      scanBtn.classList.remove('loading');
      scanBtn.disabled = false;
    }, 4000);
  }
});

// ── Clear ────────────────────────────────────────────────────────
clrBtn.addEventListener('click', async () => {
  if (S.db.length && !confirm(`Delete all ${S.db.length} investors from database?`)) return;
  await chrome.storage.local.set({ investorDb: [] });
  S.db = []; S.selected.clear();
  applyFilters(); render(); updateStats();
  toast('Database cleared', 'info');
});

// ── Presets ──────────────────────────────────────────────────────
document.querySelectorAll('.preset').forEach(btn => {
  btn.addEventListener('click', () => {
    scanUrlEl.value = btn.dataset.url;
    toast(`Search: "${btn.textContent}"`, 'info');
  });
});

// ── Filters ──────────────────────────────────────────────────────
fltQ.addEventListener('input',         () => { S.page=0; applyFilters(); render(); updateStats(); });
cntryFlt.addEventListener('change',    () => { S.page=0; applyFilters(); render(); updateStats(); });
industryFlt.addEventListener('change', () => { S.page=0; applyFilters(); render(); updateStats(); });

document.querySelectorAll('.sfb').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.sfb').forEach(b => b.className = 'sfb');
    btn.className = `sfb a-${btn.dataset.s}`;
    S.scoreFilter = btn.dataset.s;
    S.page = 0;
    applyFilters(); render(); updateStats();
  });
});

// ── Shared industry detector (for records stored before v5.1) ──────
const INDUSTRY_MAP = [
  ['AI & ML',     [' ai ', ' ml ', 'artificial intelligence', 'machine learning',
                   'deep learning', 'computer vision', 'nlp', 'generative ai',
                   'genai', 'large language', 'llm', 'data science', 'neural network']],
  ['SaaS',        ['saas', 'software as a service', 'b2b software', 'cloud software',
                   'subscription software', 'cloud platform']],
  ['FinTech',     ['fintech', 'fin tech', 'financial technology', 'payments',
                   'insurtech', 'neobank', 'wealthtech', 'regtech', 'digital banking']],
  ['EdTech',      ['edtech', 'ed tech', 'education technology', 'elearning',
                   'e learning', 'learning platform', 'online education', 'upskilling']],
  ['Web3',        ['web3', 'web 3', 'blockchain', ' nft ', ' defi ', 'decentralized',
                   ' dao ', 'smart contract', 'tokenization']],
  ['Crypto',      [' crypto ', 'cryptocurrency', 'bitcoin', 'ethereum',
                   'digital asset', ' token ', 'stablecoin', 'digital currency']],
  ['DeepTech',    ['deeptech', 'deep tech', 'quantum', 'biotech', 'bio tech',
                   'robotics', 'semiconductor', 'photonics', 'space tech',
                   'synthetic biology', 'hard tech']],
  ['ClimateTech', ['climatetech', 'climate tech', 'cleantech', 'clean energy',
                   'renewable energy', 'sustainability', 'green tech', 'carbon capture',
                   'solar energy', 'wind energy', 'electric vehicle', ' ev ',
                   'net zero', 'decarbonization']],
];

function getIndustries(inv) {
  // Use stored industry array if present and non-empty
  if (Array.isArray(inv.industry) && inv.industry.length > 0) return inv.industry;
  // Fallback: detect on-the-fly for older records
  const t = ' ' + [inv.name, inv.headline, inv.bio, inv.role, inv.firm,
                   ...(inv.matchedKeywords||[])]
    .join(' ').toLowerCase()
    .replace(/[|•·,\/\-\(\)\[\]]/g, ' ') + ' ';
  const found = [];
  for (const [label, keys] of INDUSTRY_MAP) {
    if (keys.some(k => t.includes(k))) found.push(label);
  }
  return found;
}

function applyFilters() {
  const q    = fltQ.value.trim().toLowerCase();
  const ctry = cntryFlt.value.trim().toLowerCase();
  const sf   = S.scoreFilter;
  const ind  = industryFlt.value.trim();   // e.g. "AI & ML" or ""

  S.filtered = S.db.filter(inv => {
    const mq = !q ||
      (inv.name    ||'').toLowerCase().includes(q) ||
      (inv.headline||'').toLowerCase().includes(q) ||
      (inv.role    ||'').toLowerCase().includes(q) ||
      (inv.firm    ||'').toLowerCase().includes(q);

    const mc = !ctry || (inv.location||'').toLowerCase().includes(ctry);

    const sc = inv.score || 0;
    const ms = sf==='all' ? true
             : sf==='top' ? sc >= 80
             : sf==='hi'  ? sc >= 60 && sc < 80
             : sf==='med' ? sc >= 40 && sc < 60 : true;

    const mi = !ind || getIndustries(inv).includes(ind);

    return mq && mc && ms && mi;
  });

  S.filtered.sort((a,b) => (b.score||0) - (a.score||0));
}

// ── Stats ────────────────────────────────────────────────────────
function updateStats() {
  stDB.textContent   = S.db.length;
  stFilt.textContent = S.filtered.length;
  stSel.textContent  = S.selected.size;
  if (S.db.length > 0) scanCount.textContent = `${S.db.length} total`;
}

// ── RENDER ───────────────────────────────────────────────────────
function render() {
  resultsEl.innerHTML = '';

  if (!S.filtered.length) {
    resultsEl.innerHTML = `
      <div class="empty">
        <div class="empty-ico">${S.db.length ? '🔍' : '🔭'}</div>
        <div class="empty-t">${S.db.length ? 'No matches' : 'No investors yet'}</div>
        <div class="empty-s">${S.db.length
          ? 'Clear filters to see all ' + S.db.length + ' investors'
          : '1. Open LinkedIn tab\n2. Pick a Quick preset\n3. Click ⚡ Scan\n4. Right-click any name → Open Profile'
        }</div>
      </div>`;
    return;
  }

  const start = S.page * PG;
  const slice = S.filtered.slice(start, start + PG);
  const pages = Math.ceil(S.filtered.length / PG);

  slice.forEach((inv, i) => {
    const row = buildRow(inv, i);
    resultsEl.appendChild(row);
  });

  if (S.page + 1 < pages) {
    const w = document.createElement('div');
    w.className = 'more-wrap';
    const b = document.createElement('button');
    b.className = 'morebtn';
    b.textContent = `↓ Show more (${S.filtered.length - start - PG} left)`;
    b.onclick = () => { S.page++; render(); };
    w.appendChild(b);
    resultsEl.appendChild(w);
  }
}

function buildRow(inv, idx) {
  const row = document.createElement('div');
  row.className = 'inv-row';
  row.style.animationDelay = `${idx * 15}ms`;

  const isSel  = S.selected.has(inv.profileUrl);
  const init   = (inv.name||'?')[0].toUpperCase();
  const sc     = inv.score || 0;
  const scC    = scoreColors(sc);
  const kws    = (inv.matchedKeywords||[]).slice(0, 3);
  const inds   = getIndustries(inv);   // ['SaaS', 'AI & ML', …]

  // Industry pill colours
  const IND_CLR = {
    'AI & ML':    '#a78bfa', 'SaaS':        '#38bdf8',
    'FinTech':    '#34d399', 'EdTech':      '#fb923c',
    'Web3':       '#c084fc', 'Crypto':      '#fbbf24',
    'DeepTech':   '#f472b6', 'ClimateTech': '#4ade80',
  };

  row.innerHTML = `
    <div class="av">
      ${inv.avatar
        ? `<img src="${h(inv.avatar)}" alt="" onerror="this.style.display='none'">`
        : init}
    </div>
    <div class="inv-info">
      <div class="inv-name" title="Click to open • Right-click for options">${h(inv.name)}</div>
      <div class="inv-role">${h((inv.headline||inv.role||'').slice(0,70))}</div>
      <div class="inv-meta">
        ${inv.location ? `<span class="inv-loc">📍 ${h(inv.location.slice(0,28))}</span>` : ''}
        ${inv.followers ? `<span class="inv-follow">👥 ${fmt(inv.followers)}</span>` : ''}
        ${inv.email ? `<span class="inv-email">✉ ${h(inv.email)}</span>` : ''}
      </div>
      ${inds.length ? `<div class="inv-kws">${inds.map(ind => {
        const clr = IND_CLR[ind] || '#94a3b8';
        return `<span class="kw" style="color:${clr};border-color:${clr}22;background:${clr}11">${h(ind)}</span>`;
      }).join('')}</div>` : ''}
      ${kws.length ? `<div class="inv-kws">${kws.map(k=>`<span class="kw">${h(k)}</span>`).join('')}</div>` : ''}
    </div>
    <div class="inv-right">
      <div class="score-pill"
        style="background:${scC.bg};border:1px solid ${scC.border};color:${scC.text}">
        ${sc} <span style="opacity:.6;font-size:8px">${scoreLabel(sc)}</span>
      </div>
      <input type="checkbox" class="chk" ${isSel ? 'checked' : ''}/>
    </div>`;

  // LEFT-CLICK name → open profile
  row.querySelector('.inv-name').addEventListener('click', () => {
    if (inv.profileUrl) chrome.tabs.create({ url: inv.profileUrl });
  });

  // LEFT-CLICK row (not name/checkbox) → open profile
  row.addEventListener('click', e => {
    if (e.target.classList.contains('chk') || e.target.classList.contains('inv-name')) return;
    if (inv.profileUrl) chrome.tabs.create({ url: inv.profileUrl });
  });

  // RIGHT-CLICK → context menu
  row.addEventListener('contextmenu', e => {
    e.preventDefault();
    S.ctxTarget = inv;
    showCtxMenu(e.clientX, e.clientY);
  });

  // Checkbox
  const cb = row.querySelector('.chk');
  cb.addEventListener('change', e => {
    e.stopPropagation();
    if (cb.checked) S.selected.add(inv.profileUrl);
    else S.selected.delete(inv.profileUrl);
    stSel.textContent = S.selected.size;
  });

  return row;
}

// ── Context Menu ─────────────────────────────────────────────────
function showCtxMenu(x, y) {
  ctxMenu.style.display = 'block';
  // keep within popup bounds (500px wide)
  const menuW = 160, menuH = 100;
  ctxMenu.style.left = Math.min(x, 500 - menuW - 4) + 'px';
  ctxMenu.style.top  = Math.min(y, window.innerHeight - menuH - 4) + 'px';
}

function hideCtxMenu() { ctxMenu.style.display = 'none'; }

G('ctxOpen').addEventListener('click', () => {
  if (S.ctxTarget?.profileUrl) chrome.tabs.create({ url: S.ctxTarget.profileUrl });
  hideCtxMenu();
});

G('ctxCopy').addEventListener('click', () => {
  if (S.ctxTarget?.profileUrl) {
    navigator.clipboard.writeText(S.ctxTarget.profileUrl).then(() => {
      toast('URL copied!', 'ok');
    });
  }
  hideCtxMenu();
});

G('ctxSel').addEventListener('click', () => {
  if (!S.ctxTarget) return;
  const url = S.ctxTarget.profileUrl;
  if (S.selected.has(url)) { S.selected.delete(url); toast('Deselected', ''); }
  else { S.selected.add(url); toast('Selected', 'ok'); }
  stSel.textContent = S.selected.size;
  render();
  hideCtxMenu();
});

// Close ctx menu on click elsewhere
document.addEventListener('click', () => hideCtxMenu());

// ── Select All ───────────────────────────────────────────────────
selAll.addEventListener('click', () => {
  const vis = S.filtered.slice(S.page * PG, (S.page+1) * PG);
  const allSel = vis.every(i => S.selected.has(i.profileUrl));
  if (allSel) vis.forEach(i => S.selected.delete(i.profileUrl));
  else vis.forEach(i => S.selected.add(i.profileUrl));
  stSel.textContent = S.selected.size;
  render();
});

// ── Export data ──────────────────────────────────────────────────
function exportList() {
  if (S.selected.size > 0) return S.db.filter(i => S.selected.has(i.profileUrl));
  return S.filtered.length ? S.filtered : S.db;
}

// ══ CSV export ════════════════════════════════════════════════════
csvBtn.addEventListener('click', () => {
  const data = exportList();
  if (!data.length) { toast('Nothing to export — scan LinkedIn first', 'err'); return; }

  // Wrap a value safely for CSV: quote it, escape inner quotes, replace nulls
  function cell(v) {
    const s = (v === null || v === undefined || v === '') ? '' : String(v);
    return '"' + s.replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';
  }
  function na(v) { return (v === null || v === undefined || String(v).trim() === '') ? 'N/A' : String(v).trim(); }

  const HEADERS = [
    'No.', 'Full Name', 'Investor Type', 'Industry Focus',
    'Headline / Role', 'Company / Firm', 'Location',
    'LinkedIn Score', 'Score Label', 'Email',
    'Followers', 'Keywords Matched', 'LinkedIn Profile URL', 'Date Added'
  ];

  // Sort by industry group
  const IND_ORDER = ['AI & ML','SaaS','FinTech','EdTech','Web3','Crypto','DeepTech','ClimateTech'];
  const sorted = [...data].sort((a, b) => {
    const ai = getIndustries(a), bi = getIndustries(b);
    const ap = ai.length ? IND_ORDER.indexOf(ai[0]) : 99;
    const bp = bi.length ? IND_ORDER.indexOf(bi[0]) : 99;
    return ap !== bp ? ap - bp : (b.score || 0) - (a.score || 0);
  });

  const rows = [HEADERS.map(h => cell(h)).join(',')];
  let lastInd = null, num = 0;

  for (const inv of sorted) {
    const inds    = getIndustries(inv);
    const primary = inds.length ? inds[0] : 'General';

    // Blank separator row between industry groups
    if (primary !== lastInd) {
      if (lastInd !== null) {
        rows.push(''); // blank line
        rows.push(cell('--- ' + primary + ' ---')); // group label row
      } else {
        rows.push(cell('--- ' + primary + ' ---'));
      }
      lastInd = primary;
    }

    num++;
    rows.push([
      cell(num),
      cell(na(inv.name)),
      cell(na(inv.type)),
      cell(inds.length ? inds.join(' | ') : 'General / Other'),
      cell(na(inv.headline || inv.role)),
      cell(na(inv.firm)),
      cell(na(inv.location)),
      cell(inv.score || 0),
      cell(scoreLabel(inv.score || 0)),
      cell(na(inv.email)),
      cell(inv.followers ? fmt(inv.followers) : 'N/A'),
      cell((inv.matchedKeywords || []).join(' | ')),
      cell(na(inv.profileUrl)),
      cell(inv.addedAt ? new Date(inv.addedAt).toLocaleDateString() : 'N/A'),
    ].join(','));
  }

  const csv = '\uFEFF' + rows.join('\r\n'); // BOM for Excel UTF-8
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  dl(blob, `InvestorScan_${ds()}_${data.length}investors.csv`);
  toast(`✓ Downloading CSV — ${data.length} investors`, 'ok');
});

// ══ HTML Report export (opens in browser, Word, Google Docs) ══════
docBtn.addEventListener('click', () => {
  const data = exportList();
  if (!data.length) { toast('Nothing to export — scan LinkedIn first', 'err'); return; }

  function esc(v) {
    return (v === null || v === undefined) ? ''
      : String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
  function na(v) {
    const s = (v === null || v === undefined) ? '' : String(v).trim();
    return s || '<span style="color:#94a3b8">N/A</span>';
  }

  const IND_ORDER  = ['AI & ML','SaaS','FinTech','EdTech','Web3','Crypto','DeepTech','ClimateTech','General'];
  const IND_COLORS = {
    'AI & ML':'#a78bfa','SaaS':'#38bdf8','FinTech':'#34d399',
    'EdTech':'#fb923c','Web3':'#c084fc','Crypto':'#fbbf24',
    'DeepTech':'#f472b6','ClimateTech':'#4ade80','General':'#94a3b8',
  };
  const IND_EMOJI = {
    'AI & ML':'🤖','SaaS':'☁️','FinTech':'💳','EdTech':'🎓',
    'Web3':'🌐','Crypto':'₿','DeepTech':'🔬','ClimateTech':'🌱','General':'🏭',
  };

  // Group investors by primary industry
  const groups = {};
  IND_ORDER.forEach(g => { groups[g] = []; });
  data.forEach(inv => {
    const inds = getIndustries(inv);
    const grp  = inds.length ? inds[0] : 'General';
    if (!groups[grp]) groups[grp] = [];
    groups[grp].push(inv);
  });

  // Sort within each group by score desc
  IND_ORDER.forEach(g => { if (groups[g]) groups[g].sort((a,b)=>(b.score||0)-(a.score||0)); });

  let tablesHtml = '';
  let globalNum  = 0;

  for (const grp of IND_ORDER) {
    const members = groups[grp];
    if (!members || !members.length) continue;
    const col   = IND_COLORS[grp] || '#94a3b8';
    const emoji = IND_EMOJI[grp]  || '🏭';

    let rows = '';
    members.forEach((inv, i) => {
      globalNum++;
      const sc      = inv.score || 0;
      const scCol   = sc>=80?'#15803d':sc>=60?'#b45309':sc>=40?'#4338ca':'#64748b';
      const scLbl   = scoreLabel(sc);
      const inds    = getIndustries(inv);
      const indBadges = inds.map(ind => {
        const c = IND_COLORS[ind]||'#94a3b8';
        return `<span style="display:inline-block;background:${c}22;color:${c};border:1px solid ${c}55;
          border-radius:4px;padding:1px 6px;font-size:10px;margin:1px;">${esc(ind)}</span>`;
      }).join('');
      const bg = i%2===0 ? '#f8fafc' : '#ffffff';

      rows += `<tr style="background:${bg}">
        <td style="color:#6366f1;font-weight:700;text-align:center;padding:8px 6px;border:1px solid #e2e8f0;font-size:11px;">${globalNum}</td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-weight:600;">
          ${inv.profileUrl
            ? `<a href="${esc(inv.profileUrl)}" style="color:#2563eb;text-decoration:none;">${esc(inv.name||'')}</a>`
            : esc(inv.name||'')}
        </td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:12px;color:#374151;">${na(inv.headline||inv.role)}</td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:12px;color:#374151;font-weight:600;">${na(inv.firm)}</td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:12px;">${indBadges||'<span style="color:#94a3b8">—</span>'}</td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:12px;color:#374151;">${na(inv.type)}</td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:12px;color:#059669;">${na(inv.email)}</td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:12px;color:#374151;">${na(inv.location)}</td>
        <td style="padding:8px 6px;border:1px solid #e2e8f0;text-align:center;font-weight:700;color:${scCol};">${sc}<br><span style="font-size:9px;font-weight:400">${scLbl}</span></td>
        <td style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#6b7280;">${esc((inv.matchedKeywords||[]).join(', '))||'<span style="color:#94a3b8">—</span>'}</td>
      </tr>`;
    });

    tablesHtml += `
    <div style="margin-bottom:32px;">
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);color:${col};
        padding:12px 18px;border-radius:10px 10px 0 0;font-size:15px;font-weight:700;
        display:flex;align-items:center;gap:10px;">
        <span style="font-size:20px;">${emoji}</span>
        ${esc(grp)}
        <span style="font-size:11px;color:#64748b;font-weight:400;margin-left:6px;">${members.length} investor${members.length>1?'s':''}</span>
      </div>
      <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-top:none;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="padding:8px 6px;border:1px solid #e2e8f0;font-size:10px;color:#64748b;text-align:center;width:36px;">#</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Full Name</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Headline / Role</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Company / Firm</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Industry Focus</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Investor Type</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Email</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Location</th>
            <th style="padding:8px 6px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:center;">Score</th>
            <th style="padding:8px 10px;border:1px solid #e2e8f0;font-size:11px;color:#374151;text-align:left;">Keywords</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }

  const summaryRows = IND_ORDER
    .filter(g => groups[g] && groups[g].length)
    .map(g => {
      const col = IND_COLORS[g]||'#94a3b8';
      const count = groups[g].length;
      const pct = Math.round(count/data.length*100);
      return `<tr>
        <td style="padding:7px 12px;border:1px solid #e2e8f0;">${IND_EMOJI[g]||''} ${esc(g)}</td>
        <td style="padding:7px 12px;border:1px solid #e2e8f0;font-weight:700;color:${col};">${count}</td>
        <td style="padding:7px 12px;border:1px solid #e2e8f0;">
          <div style="background:#f1f5f9;border-radius:4px;height:10px;width:160px;overflow:hidden;">
            <div style="background:${col};height:100%;width:${pct}%;"></div>
          </div>
        </td>
        <td style="padding:7px 12px;border:1px solid #e2e8f0;color:#64748b;font-size:12px;">${pct}%</td>
      </tr>`;
    }).join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>InvestorScan Pro — Investor Report</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;margin:0;padding:24px 32px;background:#f8fafc;color:#1e293b;}
  h1{font-size:26px;font-weight:800;color:#0f172a;margin:0 0 4px;}
  .meta{font-size:13px;color:#64748b;margin-bottom:28px;}
  .summary{background:#fff;border-radius:10px;padding:20px 24px;margin-bottom:32px;box-shadow:0 1px 4px rgba(0,0,0,.06);}
  .summary h2{font-size:14px;color:#374151;margin:0 0 12px;font-weight:600;}
  @media print{body{padding:16px;}button{display:none;}}
</style>
</head>
<body>
<h1>📡 InvestorScan Pro — Investor Report</h1>
<div class="meta">
  Generated: ${new Date().toLocaleString()} &nbsp;·&nbsp; Total investors: <strong>${data.length}</strong>
  &nbsp;·&nbsp; <a href="#" onclick="window.print();return false;" style="color:#6366f1;">🖨 Print / Save as PDF</a>
</div>

<div class="summary">
  <h2>📊 Industry Breakdown</h2>
  <table style="border-collapse:collapse;">
    <thead><tr>
      <th style="padding:7px 12px;border:1px solid #e2e8f0;text-align:left;font-size:12px;color:#64748b;">Industry</th>
      <th style="padding:7px 12px;border:1px solid #e2e8f0;text-align:left;font-size:12px;color:#64748b;">Count</th>
      <th style="padding:7px 12px;border:1px solid #e2e8f0;text-align:left;font-size:12px;color:#64748b;">Distribution</th>
      <th style="padding:7px 12px;border:1px solid #e2e8f0;text-align:left;font-size:12px;color:#64748b;">Share</th>
    </tr></thead>
    <tbody>${summaryRows}</tbody>
  </table>
</div>

${tablesHtml}

<p style="font-size:11px;color:#94a3b8;margin-top:24px;text-align:center;">InvestorScan Pro v5.3 — linkedin.com data</p>
</body></html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  dl(blob, `InvestorScan_${ds()}_${data.length}investors.html`);
  toast(`✓ Downloading HTML report — ${data.length} investors`, 'ok');
});

// ── Helpers ──────────────────────────────────────────────────────
function scoreColors(sc) {
  if (sc >= 80) return { bg:'#052e16', border:'#16a34a', text:'#4ade80' };
  if (sc >= 60) return { bg:'#1c1917', border:'#ca8a04', text:'#fbbf24' };
  if (sc >= 40) return { bg:'#1e1b4b', border:'#6366f1', text:'#a5b4fc' };
  return { bg:'#1c1917', border:'#475569', text:'#94a3b8' };
}

function scoreLabel(sc) {
  if (sc >= 80) return 'TOP';
  if (sc >= 60) return 'HIGH';
  if (sc >= 40) return 'MED';
  return 'LOW';
}

function fmt(n) {
  if (!n) return '—';
  if (n >= 1e6) return (n/1e6).toFixed(1)+'M';
  if (n >= 1e3) return (n/1e3).toFixed(1)+'K';
  return String(n);
}

function h(s) {
  return (s||'').toString()
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function ds() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
}

function dl(blob, filename) {
  // chrome.downloads is the only reliable way to download from an extension popup.
  // URL.createObjectURL urls get revoked when popup loses focus → corrupt/empty file.
  const reader = new FileReader();
  reader.onload = () => {
    chrome.downloads.download({ url: reader.result, filename, saveAs: false });
  };
  reader.readAsDataURL(blob);
}

let _tt;
function toast(msg, type='') {
  toastEl.textContent = msg;
  toastEl.className = `toast ${type} show`;
  clearTimeout(_tt);
  _tt = setTimeout(() => { toastEl.className = `toast ${type}`; }, 3000);
}
