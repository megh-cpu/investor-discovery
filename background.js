// InvestorScan Pro — background.js
// Simple: content script sends investors → we save to storage.

chrome.runtime.onInstalled.addListener(() => {
  console.log('[ISP] Installed');
});

chrome.runtime.onMessage.addListener((msg, sender, respond) => {

  // Content script sends scraped investors
  if (msg.type === 'ADD_INVESTORS') {
    chrome.storage.local.get({ investorDb: [] }, res => {
      const db = res.investorDb || [];
      const existingUrls = new Set(db.map(r => r.profileUrl));
      let added = 0;

      for (const inv of (msg.investors || [])) {
        if (!inv.name || !inv.profileUrl) continue;
        if (existingUrls.has(inv.profileUrl)) continue;
        db.push(inv);
        existingUrls.add(inv.profileUrl);
        added++;
      }

      chrome.storage.local.set({ investorDb: db }, () => {
        console.log(`[ISP] Added ${added} investors. Total: ${db.length}`);
        respond({ ok: true, added, total: db.length });
      });
    });
    return true; // async
  }

  if (msg.type === 'CLEAR_DB') {
    chrome.storage.local.set({ investorDb: [] }, () => respond({ ok: true }));
    return true;
  }

  if (msg.type === 'PING') {
    respond({ ok: true });
    return true;
  }
});
