// InvestorScan Pro — content.js v5.4
// Maximum capture: auto-scroll, multi-strategy card detection, robust parsing.

(function () {
  'use strict';

  // ─────────────────────────────────────────────────────────────────
  // KEYWORDS & INDUSTRY MAP
  // ─────────────────────────────────────────────────────────────────
  const INV_KW = [
    'angel investor','angel investing','venture capital','vc partner','vc fund',
    'seed investor','seed fund','pre-seed','startup investor','investing in startups',
    'early stage investor','general partner','managing partner','fund manager',
    'micro vc','family office','impact investor','tech investor',
    'series a','series b','backing founders','limited partner',
    'venture partner','investment partner','invest in startups',
    'portfolio company','angel fund','angel network','growth fund',
    'investor at','partner at','principal at','invest in','portfolio companies',
  ];

  const IND_MAP = [
    ['AI & ML',['artificial intelligence','machine learning','deep learning',
      'computer vision','generative ai','large language','llm','data science',
      'neural network','genai','openai','chatgpt',' ai ',' ml ','nlp']],
    ['SaaS',['saas','software as a service','b2b software','cloud software',
      'b2b saas','vertical saas','product-led','cloud platform','enterprise software']],
    ['FinTech',['fintech','fin-tech','financial technology',' payments ',
      'insurtech','neobank','wealthtech','regtech','digital banking',
      'digital payments','open banking','embedded finance','bnpl']],
    ['EdTech',['edtech','ed-tech','education technology','elearning','e-learning',
      'learning platform','online education','upskilling','reskilling','mooc','lms ']],
    ['Web3',['web3','web 3','blockchain','nft','defi','decentralized',
      'dao ','smart contract','dapp','tokenization','layer 2','solana','protocol']],
    ['Crypto',['crypto','cryptocurrency','bitcoin','ethereum','digital asset',
      'stablecoin','altcoin','digital currency','btc ']],
    ['DeepTech',['deeptech','deep tech','quantum computing','biotech','robotics',
      'semiconductor','space tech','synthetic biology','hard tech',
      'advanced manufacturing','nanotechnology','photonics','drone']],
    ['ClimateTech',['climatetech','climate tech','cleantech','clean energy',
      'renewable energy','sustainability','green tech','carbon capture',
      'solar energy','wind energy','electric vehicle','net zero',
      'decarbonization','agritech','food tech',' ev ','energy storage']],
  ];

  function detectIndustries(text) {
    const t = ' ' + (text||'').toLowerCase()
      .replace(/[|•·,\/\-\(\)\[\]@#]/g,' ').replace(/\s+/g,' ') + ' ';
    return IND_MAP.filter(([,keys]) => keys.some(k => t.includes(k))).map(([l]) => l);
  }

  function hasInvKw(text) {
    const t = (text||'').toLowerCase();
    return INV_KW.some(k => t.includes(k));
  }
  function matchedKws(text) {
    const t = (text||'').toLowerCase();
    return INV_KW.filter(k => t.includes(k)).slice(0,8);
  }
  function cleanUrl(href) {
    try {
      const u = new URL(href.startsWith('http') ? href : 'https://www.linkedin.com'+href);
      const p = u.pathname.replace(/\/$/,'');
      return p.match(/^\/in\/[^/?#]+/) ? 'https://www.linkedin.com'+p : '';
    } catch { return ''; }
  }
  function extractEmail(text) {
    const m = (text||'').match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/);
    return m ? m[0] : '';
  }
  function parseFollowers(text) {
    const m = (text||'').replace(/,/g,'').match(/([\d.]+)\s*([KkMm]?)/);
    if (!m) return 0;
    let n = parseFloat(m[1]);
    if (/k/i.test(m[2])) n *= 1000;
    if (/m/i.test(m[2])) n *= 1e6;
    return Math.round(n);
  }
  function firmFromHeadline(h) {
    if (!h) return '';
    const m = h.match(/(?:\bat\b|@)\s*([^|•·,\n]{3,45})/i);
    if (m) return m[1].trim();
    const parts = h.split(/[|•·,]/).map(s=>s.trim()).filter(s=>s.length>2);
    return parts.length > 1 ? parts[parts.length-1] : '';
  }
  function guessType(text) {
    const t = (text||'').toLowerCase();
    if (t.includes('angel'))                                                  return 'Angel Investor';
    if (t.match(/venture capital|managing partner|general partner|\bvc\b/))   return 'Venture Capital';
    if (t.includes('family office'))                                          return 'Family Office';
    if (t.includes('private equity'))                                         return 'Private Equity';
    return 'Investor';
  }
  function calcScore(inv) {
    let s = 0;
    const all = [inv.headline,inv.bio,inv.role,inv.firm].join(' ').toLowerCase();
    [['angel investor',30],['venture capital',28],['vc partner',26],
     ['general partner',24],['managing partner',22],['seed investor',18],
     ['startup investor',15],['early stage investor',14],['pre-seed',12],
     ['micro vc',12],['family office',10],['fund manager',10],
    ].forEach(([kw,w]) => { if(all.includes(kw)) s+=w; });
    INV_KW.forEach(k => { if(all.includes(k)) s+=3; });
    if (inv.followers > 100000) s+=20; else if (inv.followers > 10000) s+=12; else if (inv.followers > 1000) s+=5;
    if (inv.email) s+=8;
    if ((inv.firm||'').toLowerCase().match(/capital|ventures|fund|invest|partners|\bvc\b|angel/)) s+=12;
    if (inv.industry && inv.industry.length) s+=5;
    return Math.min(Math.round(s), 100);
  }
  function scoreLabel(s) { return s>=80?'TOP':s>=60?'HIGH':s>=40?'MED':'LOW'; }
  function scoreColors(s) {
    if(s>=80) return {bg:'#052e16',border:'#16a34a',text:'#4ade80'};
    if(s>=60) return {bg:'#1c1917',border:'#ca8a04',text:'#fbbf24'};
    if(s>=40) return {bg:'#1e1b4b',border:'#6366f1',text:'#a5b4fc'};
    return          {bg:'#1c1917',border:'#475569',text:'#94a3b8'};
  }
  function injectBadge(el, sc) {
    if (!el || el.querySelector('.isp-badge')) return;
    const c = scoreColors(sc);
    const b = document.createElement('span');
    b.className = 'isp-badge';
    b.style.cssText = `display:inline-flex;align-items:center;padding:1px 7px;border-radius:10px;
      background:${c.bg};border:1px solid ${c.border};color:${c.text};
      font-size:10px;font-weight:700;font-family:monospace;margin-left:8px;
      white-space:nowrap;vertical-align:middle;z-index:9999;position:relative;`;
    b.textContent = `📡 ${sc} ${scoreLabel(sc)}`;
    el.appendChild(b);
  }

  // ─────────────────────────────────────────────────────────────────
  // SAVE
  // ─────────────────────────────────────────────────────────────────
  function save(list) {
    if (!list || !list.length) return;
    const valid = list.filter(i => i.name && i.profileUrl);
    if (!valid.length) return;
    chrome.runtime.sendMessage({type:'ADD_INVESTORS', investors:valid}, res => {
      if (chrome.runtime.lastError) {
        chrome.storage.local.get({investorDb:[]}, r => {
          const db = r.investorDb || [];
          const urls = new Set(db.map(x => x.profileUrl));
          valid.forEach(inv => { if (!urls.has(inv.profileUrl)) { db.push(inv); urls.add(inv.profileUrl); } });
          chrome.storage.local.set({investorDb: db});
        });
      } else {
        console.log(`[ISP] +${res?.added} saved (total ${res?.total})`);
      }
    });
  }

  // ─────────────────────────────────────────────────────────────────
  // CARD DETECTION — multi-strategy, handles all LinkedIn layouts
  // ─────────────────────────────────────────────────────────────────
  function getCard(anchor) {
    // Strategy 1: closest list item (standard LinkedIn search layout)
    let card = anchor.closest('li');
    if (card) return card;

    // Strategy 2: closest article
    card = anchor.closest('article');
    if (card) return card;

    // Strategy 3: data-view-name attribute (LinkedIn's component wrapper)
    card = anchor.closest('[data-view-name]');
    if (card) return card;

    // Strategy 4: walk up DOM — find first ancestor that wraps 1-2 profile links
    let el = anchor.parentElement;
    for (let i = 0; i < 12 && el && el !== document.body; i++) {
      const links = el.querySelectorAll('a[href*="/in/"]');
      if (links.length >= 1 && links.length <= 2 &&
          (el.innerText || '').trim().length > 15) {
        return el;
      }
      el = el.parentElement;
    }

    return null;
  }

  // ─────────────────────────────────────────────────────────────────
  // NAME EXTRACTION — multiple strategies
  // ─────────────────────────────────────────────────────────────────
  function extractName(anchor) {
    // 1. aria-hidden span — LinkedIn's primary name slot
    const aria = anchor.querySelector('span[aria-hidden="true"]');
    if (aria) {
      const t = (aria.innerText || aria.textContent || '').trim().split('\n')[0].trim();
      if (t && t.length >= 2 && t.length < 80) return t;
    }

    // 2. Any non-hidden span
    for (const s of anchor.querySelectorAll('span')) {
      if (s.getAttribute('aria-hidden') === 'false') continue;
      if (/visually.hidden|sr.only/i.test(s.className)) continue;
      const t = (s.innerText || s.textContent || '').trim().split('\n')[0].trim();
      if (t && t.length >= 2 && t.length < 80) return t;
    }

    // 3. Anchor's own text (last resort)
    const t = (anchor.innerText || anchor.textContent || '').trim().split('\n')[0].trim();
    return (t && t.length >= 2 && t.length < 80) ? t : '';
  }

  // UI noise to strip from card lines
  const SKIP_LINE = /^(connect|follow|message|pending|withdraw|1st|2nd|3rd|see all|open|view|more|premium|\d+\+?|·|•|,)$/i;
  const FOLLOWER_LINE = /^\d[\d,.]*\s*(k|m)?\s*(follower|connection)/i;

  // ─────────────────────────────────────────────────────────────────
  // MAIN SCRAPER
  // ─────────────────────────────────────────────────────────────────
  // Track already-saved URLs so we never submit duplicates
  const _savedUrls = new Set();

  // Initialise _savedUrls from storage
  chrome.storage.local.get({investorDb:[]}, r => {
    (r.investorDb||[]).forEach(inv => { if (inv.profileUrl) _savedUrls.add(inv.profileUrl); });
    console.log(`[ISP] Pre-loaded ${_savedUrls.size} existing URLs`);
  });

  function scrapeSearchPage() {
    const found = [];
    const isInvSearch = /angel|investor|venture|vc|seed|fund|startup|partner/i.test(location.href);

    // Grab every profile anchor on the page
    const anchors = Array.from(document.querySelectorAll('a[href*="/in/"]'));
    console.log(`[ISP] Found ${anchors.length} profile links on page`);

    for (const anchor of anchors) {
      try {
        const profileUrl = cleanUrl(anchor.href);
        if (!profileUrl) continue;
        if (_savedUrls.has(profileUrl)) continue; // already in DB

        const card = getCard(anchor);
        if (!card) continue;

        // ── Name ──
        const name = extractName(anchor);
        if (!name || /^(linkedin|connect|follow|see|view|message|open|you|premium)/i.test(name)) continue;

        // ── Parse card text into lines ──
        const rawLines = (card.innerText || '').split('\n')
          .map(l => l.trim())
          .filter(l => l.length > 1 && !SKIP_LINE.test(l) && !FOLLOWER_LINE.test(l));

        // Find the name line, take everything after it
        const nameIdx = rawLines.findIndex(l => {
          const first = name.split(' ')[0].toLowerCase();
          return l.toLowerCase().startsWith(first) && l.length < 100;
        });
        const afterName = nameIdx >= 0 ? rawLines.slice(nameIdx + 1) : rawLines.slice(1);

        // ── Headline: first meaningful line after name ──
        // Skip lines that are just the name repeated or very short
        let headline = '', location = '', snippet = '';
        for (let i = 0; i < afterName.length; i++) {
          const ln = afterName[i];
          if (!headline && ln.length >= 3 && ln.toLowerCase() !== name.toLowerCase()) {
            headline = ln;
          } else if (headline && !location && ln.length >= 2 && ln.length < 80) {
            location = ln;
          } else if (headline && location && ln.length > 20) {
            snippet = ln;
            break;
          }
        }

        // ── Image ──
        const img = card.querySelector(
          'img[src*="profile-displayphoto"],img[src*="media.licdn"],' +
          'img[class*="EntityPhoto"],img[class*="presence-entity"],img.evi-image'
        );

        const allText = [name, headline, snippet].join(' ');

        // Include profile if: it's an investor search page OR profile has investor keywords
        if (!isInvSearch && !hasInvKw(allText)) continue;

        _savedUrls.add(profileUrl); // mark as seen immediately to prevent double-add

        const inv = {
          name,
          headline:        headline || '',
          bio:             snippet  || '',
          role:            headline || '',
          firm:            firmFromHeadline(headline),
          followers:       0,
          location:        location || '',
          email:           extractEmail(card.innerText || ''),
          type:            guessType(allText),
          profileUrl,
          avatar:          img?.src || '',
          matchedKeywords: matchedKws(allText),
          industry:        detectIndustries(allText),
          addedAt:         new Date().toISOString(),
          source:          'search',
        };
        inv.score      = calcScore(inv);
        inv.scoreLabel = scoreLabel(inv.score);

        found.push(inv);

        // Badge on the name link
        const badgeHost = anchor.closest('h3,h2,[class*="title"]') || anchor.parentElement;
        if (badgeHost) injectBadge(badgeHost, inv.score);

      } catch (e) { /* skip bad card silently */ }
    }

    if (found.length) {
      console.log(`[ISP] Saving ${found.length} new investors`);
      save(found);
    }
    return found.length;
  }

  // ─────────────────────────────────────────────────────────────────
  // AUTO-SCROLL — loads all LinkedIn results (infinite scroll pages)
  // ─────────────────────────────────────────────────────────────────
  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  async function autoScrollAndScrape() {
    let stalls = 0;
    let lastHeight = 0;
    let totalFound = 0;

    console.log('[ISP] Starting auto-scroll to load all results…');

    while (stalls < 4) {
      // Scroll down one viewport
      window.scrollBy({ top: window.innerHeight, behavior: 'smooth' });
      await sleep(1500); // wait for LinkedIn to load new cards

      const found = scrapeSearchPage();
      totalFound += found;

      const h = document.body.scrollHeight;
      if (h === lastHeight) {
        stalls++;
      } else {
        stalls = 0;
        lastHeight = h;
      }
    }

    console.log(`[ISP] Auto-scroll complete. Total scraped: ${totalFound}`);
    // Final scrape after scroll settles
    setTimeout(() => scrapeSearchPage(), 1000);
  }

  // ─────────────────────────────────────────────────────────────────
  // PROFILE PAGE SCRAPER
  // ─────────────────────────────────────────────────────────────────
  function scrapeProfilePage() {
    const profileUrl = cleanUrl(location.href);
    if (!profileUrl) return null;

    const name = document.querySelector('h1')?.innerText?.trim();
    if (!name) return null;

    const headline = (
      document.querySelector('.text-body-medium.break-words') ||
      document.querySelector('div[class*="headline"]')
    )?.innerText?.trim() || '';

    let bio = '';
    for (const sel of [
      '#about ~ div span[aria-hidden="true"]',
      '#about + div span[aria-hidden="true"]',
      '#about ~ .pvs-list__outer-container span[aria-hidden="true"]',
    ]) {
      const t = document.querySelector(sel)?.innerText?.trim();
      if (t && t.length > 20) { bio = t; break; }
    }

    const location = document.querySelector('.t-black--light')?.innerText?.trim() || '';
    const bodyText  = document.body.innerText || '';
    const fm = bodyText.match(/([\d,.]+[KkMm]?)\s+follower/i);
    const followers = fm ? parseFollowers(fm[1]) : 0;
    const email  = extractEmail(bio + ' ' + bodyText.slice(0, 5000));
    const avatar = document.querySelector('img[class*="profile-photo"],img[class*="EntityPhoto"]')?.src || '';
    const allText = [headline, bio].join(' ');

    const inv = {
      name, headline, bio: bio.slice(0, 400),
      role: headline, firm: firmFromHeadline(headline),
      followers, location, email,
      type: guessType(allText), profileUrl, avatar,
      matchedKeywords: matchedKws(allText),
      industry:        detectIndustries(allText),
      addedAt:         new Date().toISOString(),
      source:          'profile',
    };
    inv.score = calcScore(inv);
    inv.scoreLabel = scoreLabel(inv.score);
    return inv;
  }

  // ─────────────────────────────────────────────────────────────────
  // MAIN
  // ─────────────────────────────────────────────────────────────────
  const isProfile = /\/in\/[^/?#]+$/.test(location.pathname);

  if (isProfile) {
    function tryProfile(n) {
      const inv = scrapeProfilePage();
      if (inv?.name) { save([inv]); console.log('[ISP] Profile saved:', inv.name); }
      else if (n > 0) setTimeout(() => tryProfile(n-1), 2000);
    }
    setTimeout(() => tryProfile(5), 1500);
  } else {
    // Initial scrape (immediate — some content is already loaded)
    setTimeout(() => {
      scrapeSearchPage();
      // Then auto-scroll to load the full list
      setTimeout(() => autoScrollAndScrape(), 1500);
    }, 1000);

    // Mutation observer for dynamically loaded content
    let mt;
    new MutationObserver(() => {
      clearTimeout(mt);
      mt = setTimeout(() => scrapeSearchPage(), 1500);
    }).observe(document.body, {childList:true, subtree:true});
  }

  chrome.runtime.sendMessage({type:'PING'}).catch(() => {});

})();
