/**
 * Amazon A+ Content Bulk Manager & Live Audit Studio
 * Client-side Controller & UI State Engine
 */

// Application State
const state = {
  activeTab: 'listings-tab',
  currentPage: 1,
  limit: 50,
  totalPages: 0,
  currentFilter: 'ALL',
  searchQuery: '',
  selectedAsins: new Set(),
  activeBatchJobId: null,
  batchPollInterval: null,
  currentModalAsin: null,
  modalTrigger: null,
  isSandbox: null,
  isVercel: false,
  spApiConfigured: false,
  amazonHost: null,
  uploadedSlides: {},
  localSlides: {},
  uploadedSlidesAsin: null,
  localSlidesAsin: null,
  assetTargetAsin: null,
  catalogStatus: 'loading',
  browserFolder: {
    rootName: '',
    totalFolders: 0,
    readyFolders: 0,
    completeFolders: 0,
    asins: new Map()
  },
  clientBatchRunning: false,
  clientBatchCancelRequested: false
};

// LocalStorage Persistence Keys
const STORAGE_KEYS = {
  SPAPI: 'aplus_spapi_credentials',
  DB: 'aplus_db_credentials',
  GRAPHICS_DIR: 'aplus_graphics_dir'
};

// Modern Floating Toast Notification
function showToast(message, type = 'info', duration = 4500) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `app-toast ${type}`;
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const text = document.createElement('span');
  text.textContent = message;
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'toast-dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss notification');
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => toast.remove());
  toast.append(text, dismiss);

  container.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 350);
  }, duration);
}

function saveCredentialsToStorage() {
  try {
    // Remove credentials saved by older versions. Secrets belong in server configuration.
    localStorage.removeItem(STORAGE_KEYS.SPAPI);

    // Persist connection preferences only; never persist a database password.
    const prevDb = JSON.parse(localStorage.getItem(STORAGE_KEYS.DB) || '{}');
    const host = document.getElementById('cfgDbHost')?.value?.trim();
    const port = document.getElementById('cfgDbPort')?.value?.trim();
    const user = document.getElementById('cfgDbUser')?.value?.trim();
    const database = document.getElementById('cfgDbName')?.value?.trim();
    const amazonTable = document.getElementById('cfgDbAmazonTable')?.value?.trim();
    const productsTable = document.getElementById('cfgDbProductsTable')?.value?.trim();
    const marketplaceCol = document.getElementById('cfgDbMarketplaceCol')?.value?.trim();
    const marketplaceVal = document.getElementById('cfgDbMarketplaceVal')?.value?.trim();
    const categoryCol = document.getElementById('cfgDbCategoryCol')?.value?.trim();
    const categoryVal = document.getElementById('cfgDbCategoryVal')?.value?.trim();
    const amzJoinKey = document.getElementById('cfgDbAmzJoinKey')?.value?.trim();
    const prodJoinKey = document.getElementById('cfgDbProdJoinKey')?.value?.trim();

    const dbData = {
      host: (host !== undefined && host !== '') ? host : (prevDb.host || ''),
      port: (port !== undefined && port !== '') ? port : (prevDb.port || '3306'),
      user: (user !== undefined && user !== '') ? user : (prevDb.user || ''),
      database: (database !== undefined && database !== '') ? database : (prevDb.database || ''),
      amazonTable: (amazonTable !== undefined && amazonTable !== '') ? amazonTable : (prevDb.amazonTable || ''),
      productsTable: (productsTable !== undefined && productsTable !== '') ? productsTable : (prevDb.productsTable || ''),
      marketplaceCol: (marketplaceCol !== undefined && marketplaceCol !== '') ? marketplaceCol : (prevDb.marketplaceCol || ''),
      marketplaceVal: (marketplaceVal !== undefined && marketplaceVal !== '') ? marketplaceVal : (prevDb.marketplaceVal || ''),
      categoryCol: (categoryCol !== undefined && categoryCol !== '') ? categoryCol : (prevDb.categoryCol || ''),
      categoryVal: (categoryVal !== undefined && categoryVal !== '') ? categoryVal : (prevDb.categoryVal || ''),
      amzJoinKey: (amzJoinKey !== undefined && amzJoinKey !== '') ? amzJoinKey : (prevDb.amzJoinKey || ''),
      prodJoinKey: (prodJoinKey !== undefined && prodJoinKey !== '') ? prodJoinKey : (prevDb.prodJoinKey || '')
    };
    localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(dbData));

    // A+ Graphics Root Directory
    const gDir = document.getElementById('cfgGraphicsDir')?.value?.trim() || document.getElementById('slideManagerBaseDirInput')?.value?.trim();
    if (gDir) localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, gDir);
  } catch (err) {
    console.warn('Failed saving credentials to storage:', err);
  }
}

function restoreCredentialsFromStorage() {
  try {
    // Clear secrets kept by prior versions of this page in browser local storage.
    localStorage.removeItem(STORAGE_KEYS.SPAPI);

    const dbStr = localStorage.getItem(STORAGE_KEYS.DB);
    if (dbStr) {
      const db = JSON.parse(dbStr);
      if (Object.hasOwn(db, 'password')) {
        delete db.password;
        localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(db));
      }
      if (db.host && document.getElementById('cfgDbHost')) document.getElementById('cfgDbHost').value = db.host;
      if (db.port && document.getElementById('cfgDbPort')) document.getElementById('cfgDbPort').value = db.port;
      if (db.user && document.getElementById('cfgDbUser')) document.getElementById('cfgDbUser').value = db.user;
      if (db.database && document.getElementById('cfgDbName')) document.getElementById('cfgDbName').value = db.database;
      if (db.amazonTable && document.getElementById('cfgDbAmazonTable')) document.getElementById('cfgDbAmazonTable').value = db.amazonTable;
      if (db.productsTable && document.getElementById('cfgDbProductsTable')) document.getElementById('cfgDbProductsTable').value = db.productsTable;
      if (db.marketplaceCol && document.getElementById('cfgDbMarketplaceCol')) document.getElementById('cfgDbMarketplaceCol').value = db.marketplaceCol;
      if (db.marketplaceVal && document.getElementById('cfgDbMarketplaceVal')) document.getElementById('cfgDbMarketplaceVal').value = db.marketplaceVal;
      if (db.categoryCol && document.getElementById('cfgDbCategoryCol')) document.getElementById('cfgDbCategoryCol').value = db.categoryCol;
      if (db.categoryVal && document.getElementById('cfgDbCategoryVal')) document.getElementById('cfgDbCategoryVal').value = db.categoryVal;
      if (db.amzJoinKey && document.getElementById('cfgDbAmzJoinKey')) document.getElementById('cfgDbAmzJoinKey').value = db.amzJoinKey;
      if (db.prodJoinKey && document.getElementById('cfgDbProdJoinKey')) document.getElementById('cfgDbProdJoinKey').value = db.prodJoinKey;
    }

    const savedGraphicsDir = localStorage.getItem(STORAGE_KEYS.GRAPHICS_DIR) || '';
    if (document.getElementById('cfgGraphicsDir') && savedGraphicsDir) document.getElementById('cfgGraphicsDir').value = savedGraphicsDir;
    if (document.getElementById('slideManagerBaseDirInput') && savedGraphicsDir) document.getElementById('slideManagerBaseDirInput').value = savedGraphicsDir;
  } catch (err) {
    console.warn('Failed restoring credentials from storage:', err);
  }
}

function getActiveSpapiCredentials() {
  const clientId = document.getElementById('cfgClientId')?.value?.trim() || '';
  const clientSecret = document.getElementById('cfgClientSecret')?.value?.trim() || '';
  const refreshToken = document.getElementById('cfgRefreshToken')?.value?.trim() || '';
  const sellerId = document.getElementById('cfgSellerId')?.value?.trim() || '';
  const awsRegion = document.getElementById('cfgAwsRegion')?.value?.trim() || 'eu-west-1';
  const marketplaceId = document.getElementById('cfgMarketplace')?.value?.trim() || 'A21TJRUUN4KGV';
  const isSandbox = document.getElementById('cfgSandboxMode')?.checked || false;

  return {
    clientId,
    clientSecret,
    refreshToken,
    sellerId,
    awsRegion,
    marketplaceId,
    isSandbox
  };
}

// DOM Ready initialization
document.addEventListener('DOMContentLoaded', () => {
  // Restore cached credentials from localStorage immediately (prevents empty inputs on refresh)
  restoreCredentialsFromStorage();

  // Restore cached listings from localStorage immediately (prevents empty table during initial load/navigation)
  try {
    const cached = localStorage.getItem('aplus_cached_listings');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        state.allListings = parsed;
        state.loadedItems = parsed;
        state.catalogStatus = 'stale';
        setCatalogStatus('stale', 'Saved catalog · checking server');
        paginateAndRenderClientListings();
      }
    }
  } catch (e) {
    console.warn('Could not read cached listings:', e);
  }

  initNavigation();
  fetchListings();
  fetchConfig();
  fetchDbConfig();
  initTableEvents();
  initSlideManager();
  initBulkQueue();
  initSettings();
  initModals();
});

// ==========================================================================
// 1. Navigation & Tabs
// ==========================================================================
function initNavigation() {
  const tabs = document.querySelectorAll('.nav-tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const targetId = tab.getAttribute('data-tab');
      switchTab(targetId);
    });
  });

  const refreshBtn = document.getElementById('refreshDataBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      const icon = refreshBtn.querySelector('.icon');
      if (icon) icon.classList.add('spinning');
      refreshBtn.disabled = true;

      try {
        const refreshed = await fetchListings();
        if (!refreshed) throw new Error('The server could not refresh the catalog.');
        showToast('Catalog refreshed.', 'success');
      } catch (err) {
        showToast('Could not refresh the catalog: ' + err.message, 'error');
      } finally {
        if (icon) icon.classList.remove('spinning');
        refreshBtn.disabled = false;
      }
    });
  }

  document.getElementById('openBulkUploadBtn').addEventListener('click', () => {
    switchTab('queue-tab');
  });

}

function switchTab(tabId) {
  state.activeTab = tabId;
  const pageCopy = {
    'listings-tab': ['Catalog', 'Review listing status and identify the next action.'],
    'slides-tab': ['Slide manager', 'Prepare and verify the seven images for an ASIN.'],
    'queue-tab': ['Publication queue', 'Monitor submissions and simulation results.'],
    'settings-tab': ['Settings', 'Configure marketplace access, OMS data, assets, and imports.']
  }[tabId];

  if (pageCopy) {
    document.getElementById('pageTitle').textContent = pageCopy[0];
    document.getElementById('pageDescription').textContent = pageCopy[1];
  }

  document.querySelectorAll('.nav-tab').forEach(t => {
    const isActive = t.getAttribute('data-tab') === tabId;
    t.classList.toggle('active', isActive);
    t.setAttribute('aria-selected', String(isActive));
  });

  document.querySelectorAll('.tab-content').forEach(c => {
    c.classList.toggle('active', c.id === tabId);
  });
}

// ==========================================================================
// 2. Fetch Listings & Render Audit Grid (650+ items)
// ==========================================================================
async function fetchListings() {
  state.catalogStatus = state.allListings?.length ? 'stale' : 'loading';
  setCatalogStatus(state.catalogStatus, state.allListings?.length ? 'Saved catalog · refreshing' : 'Loading catalog…');

  try {
    const res = await fetch('/api/listings?all=true');
    if (!res.ok) throw new Error(`Catalog request failed (${res.status})`);
    const data = await res.json();
    if (!data || !Array.isArray(data.items)) throw new Error('Catalog response was invalid');

    // A successful server response is authoritative, including an empty catalog.
    state.allListings = data.items;
    state.catalogStatus = 'ready';
    state.selectedAsins.clear();
    try { localStorage.setItem('aplus_cached_listings', JSON.stringify(state.allListings)); } catch (_) {}
    setCatalogStatus('ready', data.items.length ? 'Catalog loaded' : 'Catalog is empty');
    paginateAndRenderClientListings();
    updateSelectedCounter();
    return true;
  } catch (err) {
    console.error('Failed to load listings:', err);
    if (state.allListings && state.allListings.length > 0) {
      state.catalogStatus = 'stale';
      setCatalogStatus('stale', 'Saved catalog · server unavailable');
      paginateAndRenderClientListings();
    } else {
      state.catalogStatus = 'error';
      setCatalogStatus('error', 'Catalog unavailable');
      updateKpis(null);
      renderTable([]);
      renderPagination(0, 1, 0);
    }
    return false;
  }
}

function setCatalogStatus(status, message) {
  const badge = document.getElementById('catalogLoadStatus');
  if (!badge) return;
  badge.dataset.state = status;
  badge.textContent = message;
}

function paginateAndRenderClientListings() {
  let list = state.allListings || [];

  // Filter by status
  if (state.currentFilter && state.currentFilter !== 'ALL') {
    if (state.currentFilter === 'APPROVED') {
      list = list.filter(item => item.status === 'APPROVED' || item.liveOnAmazon);
    } else if (state.currentFilter === 'DRAFT') {
      list = list.filter(item => (item.status === 'DRAFT' || !item.status) && !item.liveOnAmazon);
    } else {
      list = list.filter(item => item.status === state.currentFilter);
    }
  }

  // Filter by search
  if (state.searchQuery) {
    const q = state.searchQuery.toLowerCase();
    list = list.filter(item => 
      (item.asin || '').toLowerCase().includes(q) ||
      (item.sku || '').toLowerCase().includes(q) ||
      (item.title || '').toLowerCase().includes(q)
    );
  }

  // Compute metrics across ALL items
  const all = state.allListings || [];
  const approvedCount = all.filter(l => l.status === 'APPROVED' || l.liveOnAmazon).length;
  const liveCount = all.filter(l => l.liveOnAmazon).length;
  const submittedCount = all.filter(l => l.status === 'SUBMITTED').length;
  const rejectedCount = all.filter(l => l.status === 'REJECTED').length;
  const draftCount = all.filter(l => (l.status === 'DRAFT' || !l.status) && !l.liveOnAmazon).length;

  const metrics = {
    total: all.length,
    approved: approvedCount,
    submitted: submittedCount,
    rejected: rejectedCount,
    draft: draftCount,
    liveOnAmazon: liveCount
  };
  updateKpis(metrics);

  const totalCount = list.length;
  const totalPages = Math.ceil(totalCount / state.limit);
  if (totalPages > 0) state.currentPage = Math.min(state.currentPage, totalPages);
  else state.currentPage = 1;
  const startIndex = (state.currentPage - 1) * state.limit;
  const pagedItems = list.slice(startIndex, startIndex + state.limit);

  state.loadedItems = pagedItems;
  renderTable(pagedItems);
  renderPagination(totalCount, state.currentPage, totalPages);
}

function updateKpis(metrics) {
  if (!metrics) return;
  document.getElementById('kpiTotal').textContent = metrics.total;
  document.getElementById('kpiLive').textContent = metrics.liveOnAmazon ?? 0;
  document.getElementById('kpiSubmitted').textContent = metrics.submitted;
  document.getElementById('kpiErrors').textContent = metrics.rejected;
  document.getElementById('kpiDraft').textContent = metrics.draft;
  
  const pillAll = document.getElementById('pillAllCount');
  if (pillAll) pillAll.textContent = metrics.total;

  const livePct = metrics.total > 0 ? (((metrics.liveOnAmazon ?? 0) / metrics.total) * 100).toFixed(1) : 0;
  document.getElementById('kpiLivePercent').textContent = `${livePct}% verified live`;
}

function renderTable(items) {
  const tbody = document.getElementById('listingsTableBody');
  tbody.replaceChildren();
  const rows = Array.isArray(items) ? items : [];
  const catalog = state.allListings || [];

  const renderEmptyState = (title, description, actionLabel, action) => {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 9;
    cell.className = 'empty-state-cell';
    const heading = document.createElement('strong');
    heading.textContent = title;
    const copy = document.createElement('p');
    copy.textContent = description;
    cell.append(heading, copy);
    if (actionLabel && action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary btn-sm';
      button.textContent = actionLabel;
      button.addEventListener('click', action);
      cell.append(button);
    }
    row.append(cell);
    tbody.append(row);
  };

  if (rows.length === 0) {
    if (state.catalogStatus === 'loading') {
      renderEmptyState('Loading catalog', 'Fetching the current catalog from the application server.');
    } else if (state.catalogStatus === 'error') {
      renderEmptyState('Catalog unavailable', 'The server could not return catalog data. Check the connection or retry.', 'Retry', () => fetchListings());
    } else if (catalog.length === 0) {
      renderEmptyState('No catalog listings', 'Connect the OMS database or import a SKU and ASIN file to load real listings.', 'Open settings', () => switchTab('settings-tab'));
    } else {
      const title = state.searchQuery ? 'No matching listings' : 'No listings in this status';
      const description = state.searchQuery
        ? 'Try a different ASIN, SKU, or product title.'
        : 'Change the status filter to see listings in other states.';
      renderEmptyState(title, description, 'Show all listings', () => {
        state.searchQuery = '';
        document.getElementById('searchInput').value = '';
        state.currentFilter = 'ALL';
        state.currentPage = 1;
        state.selectedAsins.clear();
        document.querySelectorAll('.pill-btn').forEach(button => button.classList.toggle('active', button.dataset.filter === 'ALL'));
        paginateAndRenderClientListings();
        updateSelectedCounter();
      });
    }
    const selectAll = document.getElementById('selectAllCheckbox');
    selectAll.checked = false;
    selectAll.indeterminate = false;
    updateSelectedCounter();
    return;
  }

  rows.forEach(item => {
    const asin = String(item.asin || '');
    const sku = String(item.sku || '—');
    const title = String(item.title || 'Untitled listing');
    const row = document.createElement('tr');

    const selectCell = document.createElement('td');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'row-checkbox';
    checkbox.dataset.asin = asin;
    checkbox.checked = state.selectedAsins.has(asin);
    checkbox.setAttribute('aria-label', `Select ${asin || 'listing'}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.selectedAsins.add(asin);
      else state.selectedAsins.delete(asin);
      updateSelectedCounter();
    });
    selectCell.append(checkbox);
    row.append(selectCell);

    const asinCell = document.createElement('td');
    if (/^B0[A-Z0-9]{8}$/i.test(asin) && state.amazonHost) {
      const link = document.createElement('a');
      link.className = 'asin-code';
      link.href = `https://www.${state.amazonHost}/dp/${encodeURIComponent(asin)}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = 'View product page on Amazon';
      link.textContent = `${asin} ↗`;
      asinCell.append(link);
    } else {
      asinCell.textContent = asin || '—';
    }
    row.append(asinCell);

    const skuCell = document.createElement('td');
    const skuLabel = document.createElement('span');
    skuLabel.className = 'sku-code';
    skuLabel.textContent = sku;
    skuCell.append(skuLabel);
    row.append(skuCell);

    const titleCell = document.createElement('td');
    const titleLabel = document.createElement('div');
    titleLabel.className = 'product-cell';
    titleLabel.title = title;
    titleLabel.textContent = title;
    titleCell.append(titleLabel);
    row.append(titleCell);

    const layoutCell = document.createElement('td');
    const browserSlides = state.browserFolder?.asins?.get(asin.toUpperCase());
    if (Number(item.slideCount) > 0) {
      layoutCell.textContent = `${item.slideCount} modules`;
    } else if (browserSlides && browserSlides.size > 0) {
      layoutCell.textContent = `${browserSlides.size} local slides`;
    } else {
      layoutCell.textContent = '—';
    }
    row.append(layoutCell);

    const normalizedStatus = String(item.status || '').toUpperCase();
    const statusCell = document.createElement('td');
    const statusBadge = document.createElement('span');
    statusBadge.className = 'pill-badge';
    if (normalizedStatus === 'SUBMITTED') {
      statusBadge.classList.add('pill-submitted');
      statusBadge.textContent = 'In review';
    } else if (normalizedStatus === 'REJECTED') {
      statusBadge.classList.add('pill-danger');
      statusBadge.textContent = 'Rejected';
    } else if (normalizedStatus === 'APPROVED') {
      statusBadge.classList.add('pill-approved');
      statusBadge.textContent = 'Approved';
    } else if (normalizedStatus === 'SIMULATED') {
      statusBadge.classList.add('pill-sandbox');
      statusBadge.textContent = 'Sandbox run';
    } else if (normalizedStatus === 'FAILED') {
      statusBadge.classList.add('pill-danger');
      statusBadge.textContent = 'Publish failed';
    } else {
      statusBadge.classList.add('pill-draft');
      statusBadge.textContent = normalizedStatus === 'DRAFT' ? 'Draft' : 'Unknown';
    }
    statusCell.append(statusBadge);
    row.append(statusCell);

    const liveCell = document.createElement('td');
    const liveBadge = document.createElement('span');
    liveBadge.className = 'pill-badge';
    if (item.liveOnAmazon) {
      liveBadge.classList.add('pill-approved');
      liveBadge.textContent = 'Live';
      liveBadge.title = 'Verified live on Amazon';
    } else if (item.auditTimestamp) {
      liveBadge.classList.add('pill-danger');
      liveBadge.textContent = 'Not live';
      liveBadge.title = 'Last audit did not find a live A+ record';
    } else if (item.publicationMode === 'SANDBOX') {
      liveBadge.classList.add('pill-sandbox');
      liveBadge.textContent = 'Simulated';
      liveBadge.title = 'A sandbox submission does not indicate a live Amazon listing';
    } else {
      liveBadge.classList.add('pill-draft');
      liveBadge.textContent = 'Not checked';
      liveBadge.title = 'Run an audit to check live status';
    }
    liveCell.append(liveBadge);
    row.append(liveCell);

    const moderationCell = document.createElement('td');
    const errors = Array.isArray(item.moderationErrors) ? item.moderationErrors : [];
    const warnings = Array.isArray(item.moderationWarnings) ? item.moderationWarnings : [];
    const publishError = item.lastPublishError ? [String(item.lastPublishError)] : [];
    const issueDetails = publishError.length ? publishError : errors;
    if (issueDetails.length) {
      const errorsButton = document.createElement('button');
      errorsButton.type = 'button';
      errorsButton.className = 'btn btn-xs btn-danger view-errors-btn';
      errorsButton.textContent = publishError.length ? 'View publish error' : `View errors (${errors.length})`;
      errorsButton.addEventListener('click', () => openErrorModal(item, publishError.length ? 'Publication failed' : 'Moderation feedback'));
      moderationCell.append(errorsButton);
    } else if (warnings.length) {
      moderationCell.textContent = `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`;
      moderationCell.className = 'moderation-warning';
    } else {
      moderationCell.textContent = normalizedStatus === 'REJECTED' ? 'Details unavailable' : '—';
    }
    row.append(moderationCell);

    const actionsCell = document.createElement('td');
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const auditButton = document.createElement('button');
    auditButton.type = 'button';
    auditButton.className = 'btn btn-xs btn-secondary audit-asin-btn';
    auditButton.dataset.asin = asin;
    auditButton.textContent = 'Audit';
    auditButton.title = 'Check live status';
    auditButton.disabled = state.isSandbox !== false || !state.spApiConfigured;
    if (state.isSandbox !== false) auditButton.title = state.isSandbox ? 'Live status audits are unavailable in Sandbox mode' : 'Checking API mode';
    else if (!state.spApiConfigured) auditButton.title = 'Configure SP-API credentials before auditing';
    auditButton.addEventListener('click', () => auditListing(asin, auditButton));
    const publishButton = document.createElement('button');
    publishButton.type = 'button';
    publishButton.className = 'btn btn-xs btn-primary update-single-btn';
    publishButton.dataset.asin = asin;
    publishButton.textContent = 'Publish';
    publishButton.title = 'Publish A+ content to this listing';
    publishButton.addEventListener('click', async () => {
      if (confirm(`Publish A+ content to ${asin} on the selected Amazon marketplace?`)) {
        await startBatch([asin]);
      }
    });
    actions.append(auditButton, publishButton);
    actionsCell.append(actions);
    row.append(actionsCell);

    tbody.append(row);
  });

  const selectAll = document.getElementById('selectAllCheckbox');
  const checkboxes = Array.from(tbody.querySelectorAll('.row-checkbox'));
  const checkedCount = checkboxes.filter(checkbox => checkbox.checked).length;
  selectAll.checked = checkedCount > 0 && checkedCount === checkboxes.length;
  selectAll.indeterminate = checkedCount > 0 && checkedCount < checkboxes.length;
  updateSelectedCounter();
}

async function auditListing(asin, button) {
  const originalLabel = button.textContent;
  button.textContent = 'Checking…';
  button.disabled = true;
  try {
    const activeCreds = getActiveSpapiCredentials();
    const res = await fetch('/api/audit-asin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        asin,
        credentials: activeCreds.clientId ? activeCreds : undefined
      })
    });
    const result = await res.json();
    if (!res.ok || !result.success) throw new Error(result.error || result.message || 'Audit request failed');

    const item = (state.allListings || []).find(entry => (entry.asin || '').toUpperCase() === asin.toUpperCase());
    if (item) {
      item.liveOnAmazon = Boolean(result.isLive);
      if (result.isLive) {
        item.status = 'APPROVED';
        item.moderationErrors = [];
      }
      item.auditTimestamp = result.auditTimestamp || new Date().toISOString();
      try { localStorage.setItem('aplus_cached_listings', JSON.stringify(state.allListings)); } catch (_) {}
    }
    paginateAndRenderClientListings();
    showToast(result.isLive ? `${asin} is verified live on Amazon.` : `No live A+ record was found for ${asin}.`, result.isLive ? 'success' : 'info');
  } catch (err) {
    showToast(`Could not verify ${asin}: ${err.message}`, 'error');
  } finally {
    button.textContent = originalLabel;
    button.disabled = false;
  }
}
function updateSelectedCounter() {
  const count = state.selectedAsins.size;
  const countEl = document.getElementById('selectedCount');
  if (countEl) countEl.textContent = count;
  const batchBtn = document.getElementById('batchSelectedBtn');
  if (batchBtn) batchBtn.disabled = count === 0;
  const auditBtn = document.getElementById('auditSelectedBtn');
  if (auditBtn) auditBtn.disabled = count === 0 || state.isSandbox !== false || !state.spApiConfigured;
  const visible = Array.from(document.querySelectorAll('#listingsTableBody .row-checkbox'));
  const selectedOnPage = visible.filter(checkbox => checkbox.checked).length;
  const selectAll = document.getElementById('selectAllCheckbox');
  if (selectAll) {
    selectAll.checked = visible.length > 0 && selectedOnPage === visible.length;
    selectAll.indeterminate = selectedOnPage > 0 && selectedOnPage < visible.length;
  }
}

function renderPagination(total, page, totalPages) {
  state.currentPage = totalPages === 0 ? 1 : page;
  state.totalPages = totalPages;

  const start = total ? (page - 1) * state.limit + 1 : 0;
  const end = Math.min(page * state.limit, total);

  document.getElementById('paginationInfo').textContent = total ? `Showing ${start}–${end} of ${total} listings` : '0 listings';
  document.getElementById('pageIndicator').textContent = totalPages ? `Page ${page} of ${totalPages}` : '—';

  document.getElementById('prevPageBtn').disabled = page <= 1;
  document.getElementById('nextPageBtn').disabled = totalPages === 0 || page >= totalPages;
}

// Table Controls & Filters
function initTableEvents() {
  // Search with debounce
  let searchTimeout = null;
  document.getElementById('searchInput').addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      state.searchQuery = e.target.value.trim();
      state.currentPage = 1;
      state.selectedAsins.clear();
      paginateAndRenderClientListings();
      updateSelectedCounter();
    }, 300);
  });

  // Filter Pills
  document.querySelectorAll('.pill-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.currentFilter = btn.getAttribute('data-filter');
      state.currentPage = 1;
      state.selectedAsins.clear();
      paginateAndRenderClientListings();
      updateSelectedCounter();
    });
  });

  // Select all checkbox
  document.getElementById('selectAllCheckbox').addEventListener('change', (e) => {
    const checkboxes = document.querySelectorAll('#listingsTableBody .row-checkbox');
    checkboxes.forEach(cb => {
      cb.checked = e.target.checked;
      const asin = cb.getAttribute('data-asin');
      if (e.target.checked) state.selectedAsins.add(asin);
      else state.selectedAsins.delete(asin);
    });
    updateSelectedCounter();
  });

  // Pagination clicks
  document.getElementById('prevPageBtn').addEventListener('click', () => {
    if (state.currentPage > 1) {
      state.currentPage--;
      state.selectedAsins.clear();
      paginateAndRenderClientListings();
      updateSelectedCounter();
    }
  });

  document.getElementById('nextPageBtn').addEventListener('click', () => {
    if (state.currentPage < state.totalPages) {
      state.currentPage++;
      state.selectedAsins.clear();
      paginateAndRenderClientListings();
      updateSelectedCounter();
    }
  });

  // Batch selected
  document.getElementById('batchSelectedBtn').addEventListener('click', () => {
    const asins = Array.from(state.selectedAsins);
    if (asins.length === 0) {
      showToast('Select at least one catalog listing first.', 'error');
      return;
    }
    if (confirm(`Start bulk A+ update for ${asins.length} selected listings?`)) {
      startBatch(asins);
    }
  });

  // Audit selected
  const auditSelectedBtn = document.getElementById('auditSelectedBtn');
  if (auditSelectedBtn) {
    auditSelectedBtn.addEventListener('click', async () => {
      const asins = Array.from(state.selectedAsins);
      if (asins.length === 0) return;

      const originalLabel = auditSelectedBtn.textContent;
      auditSelectedBtn.disabled = true;
      let auditedCount = 0;
      let liveCount = 0;
      let failedCount = 0;

      auditSelectedBtn.textContent = `Checking 0/${asins.length}`;

      if (state.isSandbox !== false) {
        auditSelectedBtn.textContent = originalLabel;
        auditSelectedBtn.disabled = state.selectedAsins.size === 0 || state.isSandbox !== false || !state.spApiConfigured;
        showToast(state.isSandbox ? 'Live status audits are unavailable in Sandbox mode.' : 'Configure SP-API credentials before auditing.', 'error');
        return;
      }
      const activeCreds = getActiveSpapiCredentials();
      for (let i = 0; i < asins.length; i++) {
        const asin = asins[i];
        auditSelectedBtn.textContent = `Checking ${i + 1}/${asins.length}`;

        try {
          const res = await fetch('/api/audit-asin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              asin,
              credentials: (activeCreds && activeCreds.clientId) ? activeCreds : undefined
            })
          });
          const result = await res.json();
          if (res.ok && result && result.success) {
            auditedCount++;
            if (result.isLive) liveCount++;

            const updateListingItem = (it) => {
              if (!it) return;
              it.liveOnAmazon = Boolean(result.isLive);
              if (result.isLive) {
                it.status = 'APPROVED';
                it.moderationErrors = [];
              }
              it.auditTimestamp = result.auditTimestamp || new Date().toISOString();
            };

            if (state.allListings) updateListingItem(state.allListings.find(it => (it.asin || '').toUpperCase() === asin.toUpperCase()));
            if (state.loadedItems) updateListingItem(state.loadedItems.find(it => (it.asin || '').toUpperCase() === asin.toUpperCase()));
          } else {
            failedCount++;
          }
        } catch (_) {
          failedCount++;
        }
      }

      try {
        localStorage.setItem('aplus_cached_listings', JSON.stringify(state.allListings));
      } catch (_) {}

      paginateAndRenderClientListings();
      auditSelectedBtn.textContent = originalLabel;
      auditSelectedBtn.disabled = false;
      showToast(`Audit complete: ${auditedCount} checked, ${liveCount} verified live, ${failedCount} unavailable.`, failedCount ? 'error' : 'success');
    });
  }

  // Upload SKU & ASIN modal button
  const uploadSkuAsinBtn = document.getElementById('openSkuAsinUploadBtn');
  if (uploadSkuAsinBtn) {
    uploadSkuAsinBtn.addEventListener('click', () => {
      openModal('skuAsinUploadModal');
    });
  }

  // Download an empty CSV template.
  const downloadCsvBtn = document.getElementById('downloadCsvBtn');
  if (downloadCsvBtn) {
    downloadCsvBtn.addEventListener('click', () => {
      window.location.href = '/api/download-sku-asin-template';
    });
  }

  // Clear loaded listings button
  const clearBtn = document.getElementById('clearListingsBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (confirm('Clear every listing from this application catalog? Reload from the OMS database or import a file to restore listings.')) {
        clearBtn.disabled = true;
        try {
          const res = await fetch('/api/clear-listings', { method: 'POST' });
          const result = await res.json();
          if (!res.ok || !result.success) throw new Error(result.message || 'The server could not clear the catalog.');
          state.allListings = [];
          state.loadedItems = [];
          state.selectedAsins.clear();
          state.catalogStatus = 'ready';
          try { localStorage.setItem('aplus_cached_listings', '[]'); } catch (_) {}
          setCatalogStatus('ready', 'Catalog is empty');
          renderTable([]);
          renderPagination(0, 1, 0);
          updateKpis({ total: 0, approved: 0, submitted: 0, rejected: 0, draft: 0, liveOnAmazon: 0 });
          updateSelectedCounter();
          showToast('Catalog cleared.', 'success');
        } catch (err) {
          showToast(`Could not clear the catalog: ${err.message}`, 'error');
        } finally {
          clearBtn.disabled = false;
        }
      }
    });
  }
}

// ==========================================================================
// 3. 7-Slide Manager & Dropzones
// ==========================================================================
function initSlideManager() {
  const asinInput = document.getElementById('slideManagerAsinInput');
  if (asinInput) {
    state.assetTargetAsin = asinInput.value.trim().toUpperCase() || null;
    asinInput.addEventListener('input', () => {
      const nextAsin = asinInput.value.trim().toUpperCase() || null;
      if (nextAsin === state.assetTargetAsin) return;
      state.assetTargetAsin = nextAsin;
      state.uploadedSlides = {};
      state.localSlides = {};
      state.uploadedSlidesAsin = null;
      state.localSlidesAsin = null;
      for (let index = 1; index <= 7; index++) {
        const preview = document.getElementById(`preview${index}`);
        if (preview) renderSlidePreview(preview, '', '', 'No image selected');
      }
    });
  }

  const cards = document.querySelectorAll('.slide-card');
  cards.forEach(card => {
    const dropzone = card.querySelector('.slide-dropzone');
    const fileInput = card.querySelector('.file-input');
    const slideNum = card.getAttribute('data-slide');

    dropzone.addEventListener('click', event => {
      if (event.target !== fileInput) fileInput.click();
    });
    dropzone.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        fileInput.click();
      }
    });

    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleFileSelect(slideNum, e.target.files[0]);
      }
    });

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragging');
    });

    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragging');
    });

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragging');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFileSelect(slideNum, e.dataTransfer.files[0]);
      }
    });
  });

  document.getElementById('validateSlideSetBtn').addEventListener('click', async () => {
    const btn = document.getElementById('validateSlideSetBtn');
    const originalLabel = btn.textContent;
    btn.textContent = 'Checking files…';
    btn.disabled = true;
    try {
      await validateSlideAssets();
    } catch (err) {
      showToast(`Could not validate slide files: ${err.message}`, 'error');
    } finally {
      btn.textContent = originalLabel;
      btn.disabled = false;
    }
  });

  const loadLocalBtn = document.getElementById('loadLocalSlidesBtn');
  if (loadLocalBtn) {
    loadLocalBtn.addEventListener('click', async () => {
      const asinInput = document.getElementById('slideManagerAsinInput');
      const baseDirInput = document.getElementById('slideManagerBaseDirInput');
      const statusSpan = document.getElementById('loadLocalSlidesStatus');
      const asin = asinInput ? asinInput.value.trim().toUpperCase() : '';
      const baseDir = baseDirInput ? baseDirInput.value.trim() : '';
      if (!/^B0[A-Z0-9]{8}$/.test(asin)) {
        if (statusSpan) statusSpan.textContent = 'Enter a valid ASIN first.';
        return;
      }

      loadLocalBtn.textContent = 'Loading…';
      loadLocalBtn.disabled = true;
      try {
        if (state.browserFolder?.asins?.has(asin)) {
          const loadedCount = await loadAsinSlidesFromBrowserFolder(asin);
          showToast(`${loadedCount} slide file${loadedCount === 1 ? '' : 's'} loaded for ${asin} from '${state.browserFolder.rootName}'.`, loadedCount ? 'success' : 'info');
          return;
        }

        if (state.isVercel && !state.browserFolder?.rootName) {
          const msg = 'Use "Browse folder" (or "Browse & scan local folder" in Settings) to select your local A+ folder in the browser.';
          if (statusSpan) statusSpan.textContent = msg;
          showToast(msg, 'info');
          return;
        }

        const query = baseDir ? `?baseDir=${encodeURIComponent(baseDir)}` : '';
        const res = await fetch(`/api/asin-slides/${encodeURIComponent(asin)}${query}`);
        if (!res.ok) throw new Error(`Asset request failed (${res.status})`);
        const data = await res.json();
        state.localSlides = {};
        state.localSlidesAsin = asin;
        if (data && data.slides && data.slides.length > 0) {
          data.slides.forEach(s => {
            if (s.slideIndex < 1 || s.slideIndex > 7 || !String(s.url || '').startsWith('/api/asin-slide-image/')) return;
            state.localSlides[s.slideIndex] = s;
            const preview = document.getElementById(`preview${s.slideIndex}`);
            if (preview) {
              renderSlidePreview(preview, s.url, s.fileName, `${(s.size / 1024).toFixed(0)} KB on application host`);
            }
          });
          const loadedCount = Object.keys(state.localSlides).length;
          statusSpan.textContent = `${loadedCount} slide files found for ${asin}.`;
          showToast(`${loadedCount} slide files found for ${asin}.`, loadedCount ? 'success' : 'info');
        } else {
          const emptyMsg = state.browserFolder?.rootName
            ? `No slide files found for ${asin} in '${state.browserFolder.rootName}'.`
            : `No slide files found for ${asin}.`;
          statusSpan.textContent = emptyMsg;
          showToast(emptyMsg, 'info');
        }
      } catch (err) {
        statusSpan.textContent = `Could not load assets: ${err.message}`;
        showToast(`Could not load slide files: ${err.message}`, 'error');
      } finally {
        loadLocalBtn.textContent = 'Load ASIN assets';
        loadLocalBtn.disabled = false;
      }
    });
  }

  const localFolderInput = document.getElementById('localFolderInput');
  if (localFolderInput) {
    localFolderInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      const statusSpan = document.getElementById('loadLocalSlidesStatus');
      if (statusSpan) {
        statusSpan.textContent = 'Scanning selected folder…';
        statusSpan.style.color = '';
      }

      const summary = indexBrowserFolderFiles(files);
      const asin = document.getElementById('slideManagerAsinInput').value.trim().toUpperCase();
      if (!/^B0[A-Z0-9]{8}$/.test(asin)) {
        const msg = `Indexed '${summary.rootName}' (${summary.readyFolders} ASIN folders with slides). Enter a Target ASIN and click Load ASIN assets.`;
        if (statusSpan) statusSpan.textContent = msg;
        showToast(msg, summary.readyFolders ? 'success' : 'info');
        e.target.value = '';
        return;
      }

      if (!state.browserFolder.asins.has(asin)) {
        const msg = `Scanned '${summary.rootName}' (${summary.readyFolders} ASIN folders ready), but no folder named ${asin} was found.`;
        if (statusSpan) statusSpan.textContent = msg;
        showToast(msg, 'info');
        e.target.value = '';
        return;
      }

      const loadedCount = await loadAsinSlidesFromBrowserFolder(asin);
      showToast(`Loaded ${loadedCount} slide file${loadedCount === 1 ? '' : 's'} for ${asin}.`, loadedCount ? 'success' : 'info');
      e.target.value = '';
    });
  }

  document.getElementById('applyToAsinBtn').addEventListener('click', async () => {
    const asinInput = document.getElementById('slideManagerAsinInput');
    const asin = asinInput ? asinInput.value.trim().toUpperCase() : '';
    if (!/^B0[A-Z0-9]{8}$/.test(asin)) return showToast('Enter a valid target ASIN.', 'error');
    const item = (state.allListings || []).find(listing => String(listing.asin).toUpperCase() === asin);
    if (!item) return showToast('Load this listing into the catalog before publishing.', 'error');
    const validation = await validateSlideAssets();
    if (validation.validCount !== 7) {
      showToast('Resolve all seven slide checks before publishing.', 'error');
      return;
    }
    startBatch([asin], true);
  });
}

function getSlideMatchPriority(fileName) {
  for (let slideNum = 1; slideNum <= 7; slideNum++) {
    const patterns = [
      new RegExp('^A\\+?\\s*' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^A\\s*\\+\\s*' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^A[-_]?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^Slide[-_ ]?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^0?' + slideNum + '[-_ ].*\\.(jpe?g|png)$', 'i'),
      new RegExp('^0?' + slideNum + '\\.(jpe?g|png)$', 'i')
    ];
    for (let priority = 0; priority < patterns.length; priority++) {
      if (patterns[priority].test(fileName)) {
        return { slideNum, priority };
      }
    }
  }
  return null;
}

function indexBrowserFolderFiles(files) {
  const asinCandidates = new Map(); // Map<FOLDER_UPPER, Map<slideNum, { file, depth, priority }>>
  const allFolders = new Set();
  let rootName = '';

  for (const file of files) {
    const relPath = String(file.webkitRelativePath || file.name || '');
    const parts = relPath.split('/').filter(Boolean);
    if (!rootName && parts.length > 0) rootName = parts[0];

    if (parts.length >= 3) {
      allFolders.add(parts[1].toUpperCase());
    } else if (parts.length === 2) {
      allFolders.add(parts[0].toUpperCase());
    }

    if (!/\.(jpe?g|png)$/i.test(file.name)) continue;
    const match = getSlideMatchPriority(file.name);
    if (!match) continue;

    // Locate the ASIN folder segment (preferring immediate parent folder over deeper nested folders)
    let folderKey = '';
    let depth = 0;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (/^B0[A-Z0-9]{8}$/i.test(parts[i])) {
        folderKey = parts[i].toUpperCase();
        depth = (parts.length - 2) - i;
        break;
      }
    }
    if (!folderKey) {
      folderKey = (parts.length >= 3 ? parts[parts.length - 2] : parts[0] || '').toUpperCase();
      depth = 0;
    }
    if (!folderKey) continue;

    allFolders.add(folderKey);
    if (!asinCandidates.has(folderKey)) asinCandidates.set(folderKey, new Map());
    const slideMap = asinCandidates.get(folderKey);
    const existing = slideMap.get(match.slideNum);
    if (!existing || depth < existing.depth || (depth === existing.depth && match.priority < existing.priority)) {
      slideMap.set(match.slideNum, { file, depth, priority: match.priority });
    }
  }

  const asins = new Map();
  let readyFolders = 0;
  let completeFolders = 0;
  for (const [key, slideEntryMap] of asinCandidates.entries()) {
    const fileMap = new Map();
    for (const [slideNum, entry] of slideEntryMap.entries()) {
      fileMap.set(slideNum, entry.file);
    }
    if (fileMap.size > 0) {
      asins.set(key, fileMap);
      readyFolders++;
      if (fileMap.size === 7) completeFolders++;
    }
  }

  const totalFolders = Math.max(allFolders.size, readyFolders);
  state.browserFolder = {
    rootName: rootName || 'Selected folder',
    totalFolders,
    readyFolders,
    completeFolders,
    asins
  };

  const catalogAsins = new Set((state.allListings || []).map(l => String(l.asin || '').toUpperCase()).filter(Boolean));
  let catalogMatches = 0;
  for (const asinKey of asins.keys()) {
    if (catalogAsins.has(asinKey)) catalogMatches++;
  }

  const cfgInput = document.getElementById('cfgGraphicsDir');
  const slideInput = document.getElementById('slideManagerBaseDirInput');
  const syncInputWithRoot = (inputEl) => {
    if (!inputEl) return;
    const current = inputEl.value.trim();
    const endsWithRoot = current && (current === rootName || current.endsWith(`/${rootName}`) || current.endsWith(`\\${rootName}`));
    if (!endsWithRoot && rootName) {
      inputEl.value = rootName;
    }
  };
  syncInputWithRoot(cfgInput);
  syncInputWithRoot(slideInput);

  const badge = document.getElementById('assetsDirStatusBadge');
  if (badge) {
    badge.textContent = readyFolders > 0
      ? `Browser Ready (${completeFolders} full · ${readyFolders} ASINs)`
      : 'Browser Folder Empty';
    badge.className = readyFolders > 0 ? 'pill-badge pill-approved' : 'pill-badge pill-draft';
  }

  const callout = document.getElementById('assetsDirScanCallout');
  if (callout) {
    callout.style.display = 'block';
    callout.className = `status-callout ${readyFolders > 0 ? 'success' : 'warning'}`;
    const matchText = catalogAsins.size > 0 ? `; ${catalogMatches} match loaded catalog listings` : '';
    callout.textContent = `Scanned local folder '${state.browserFolder.rootName}' in browser: ${totalFolders} folders found, ${readyFolders} with slide images (${completeFolders} have all 7 slides${matchText}). Ready for Slide manager and Publication queue.`;
  }

  if (state.allListings?.length) {
    paginateAndRenderClientListings();
  }

  return { ...state.browserFolder, catalogMatches };
}

async function loadAsinSlidesFromBrowserFolder(asin) {
  const cleanAsin = String(asin || '').trim().toUpperCase();
  const statusSpan = document.getElementById('loadLocalSlidesStatus');
  const fileMap = state.browserFolder?.asins?.get(cleanAsin);
  if (!fileMap || fileMap.size === 0) return 0;

  if (statusSpan) {
    statusSpan.textContent = `Loading slides for ${cleanAsin} from '${state.browserFolder.rootName}'…`;
    statusSpan.style.color = '';
  }

  state.uploadedSlides = {};
  state.uploadedSlidesAsin = cleanAsin;
  state.localSlides = {};
  state.localSlidesAsin = null;

  for (let index = 1; index <= 7; index++) {
    const preview = document.getElementById(`preview${index}`);
    if (preview) renderSlidePreview(preview, '', '', 'No image selected');
  }

  let loadedCount = 0;
  for (let slideNum = 1; slideNum <= 7; slideNum++) {
    const file = fileMap.get(slideNum);
    if (file) {
      await handleFileSelect(slideNum, file);
      loadedCount++;
    }
  }

  if (statusSpan) {
    statusSpan.textContent = `Loaded ${loadedCount} slide files for ${cleanAsin} from '${state.browserFolder.rootName}'. Run preflight before publishing.`;
  }
  return loadedCount;
}

function renderSlidePreview(preview, src, fileName, detail) {
  preview.replaceChildren();
  if (src) {
    const image = document.createElement('img');
    image.src = src;
    image.alt = fileName || 'Selected slide image';
    image.loading = 'lazy';
    preview.append(image);
  }
  const name = document.createElement('p');
  name.className = 'slide-file-name';
  name.textContent = fileName || 'Slide image';
  const size = document.createElement('small');
  size.textContent = detail;
  preview.append(name, size);
}

async function validateSlideAssets() {
  const asin = document.getElementById('slideManagerAsinInput').value.trim().toUpperCase();
  const baseDir = document.getElementById('slideManagerBaseDirInput').value.trim();
  const tier = document.getElementById('aplusContentTier').value;
  const maxWidth = tier === 'PREMIUM' ? 1464 : 970;
  const maxHeight = 600;
  const maxBytes = 2 * 1024 * 1024;

  let uploadedSlides = state.uploadedSlidesAsin === asin ? state.uploadedSlides : {};
  let localSlides = state.localSlidesAsin === asin ? state.localSlides : {};
  if (Object.keys(uploadedSlides).length === 0 && Object.keys(localSlides).length === 0 && /^B0[A-Z0-9]{8}$/.test(asin)) {
    if (state.browserFolder?.asins?.has(asin)) {
      await loadAsinSlidesFromBrowserFolder(asin);
      uploadedSlides = state.uploadedSlidesAsin === asin ? state.uploadedSlides : {};
    } else if (!state.isVercel) {
      const query = baseDir ? `?baseDir=${encodeURIComponent(baseDir)}` : '';
      const response = await fetch(`/api/asin-slides/${encodeURIComponent(asin)}${query}`);
      if (!response.ok) throw new Error(`Asset request failed (${response.status})`);
      const data = await response.json();
      localSlides = Object.fromEntries((data.slides || []).filter(slide => slide.slideIndex >= 1 && slide.slideIndex <= 7).map(slide => [slide.slideIndex, slide]));
      state.localSlides = localSlides;
      state.localSlidesAsin = asin;
    }
  }

  const results = await Promise.all(Array.from({ length: 7 }, async (_, index) => {
    const slideIndex = index + 1;
    const uploaded = uploadedSlides[slideIndex];
    const local = localSlides[slideIndex];
    const fileName = uploaded?.name || local?.fileName || '';
    const size = uploaded?.size ?? local?.size ?? 0;
    let width = uploaded?.width || 0;
    let height = uploaded?.height || 0;
    const supported = uploaded ? Boolean(uploaded.dataBase64) : Boolean(local && /\.(jpe?g|png)$/i.test(fileName));

    if (local && !uploaded && local.url && !width && !height) {
      const dimensions = await readImageDimensions(local.url);
      width = dimensions.width;
      height = dimensions.height;
    }

    const issues = [];
    if (!uploaded && !local) issues.push('Missing image');
    else if (!supported) issues.push('Unsupported or unreadable image');
    else {
      if (!width || !height) issues.push('Dimensions unavailable');
      else if (width > maxWidth || height > maxHeight) issues.push(`Exceeds ${maxWidth} × ${maxHeight}px limit`);
      if (size > maxBytes) issues.push('Output exceeds 2 MB');
    }

    return {
      slideIndex,
      fileName,
      width,
      height,
      size,
      valid: issues.length === 0,
      message: issues.length ? issues.join(' · ') : `${width} × ${height}px · ${(size / 1024).toFixed(0)} KB`
    };
  }));

  const checklist = document.getElementById('preflightChecklist');
  checklist.replaceChildren();
  results.forEach(result => {
    const item = document.createElement('div');
    item.className = `check-item ${result.valid ? 'check-pass' : 'check-fail'}`;
    const icon = document.createElement('span');
    icon.className = 'check-icon';
    icon.textContent = result.valid ? '✓' : '—';
    const details = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `Slide ${result.slideIndex}${result.fileName ? ` · ${result.fileName}` : ''}`;
    const message = document.createElement('p');
    message.textContent = result.message;
    details.append(title, message);
    item.append(icon, details);
    checklist.append(item);
  });

  const validCount = results.filter(result => result.valid).length;
  showToast(`${validCount} of 7 slide files meet the configured file checks.`, validCount === 7 ? 'success' : 'info');
  return { results, validCount };
}

function readImageDimensions(src) {
  return new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => resolve({ width: 0, height: 0 });
    image.src = src;
  });
}

function isSupportedImageFile(file) {
  if (!file) return false;
  const hasValidExt = /\.(jpe?g|png)$/i.test(file.name || '');
  const hasValidMime = !file.type || /^image\/(jpeg|png)$/i.test(file.type);
  return hasValidExt && hasValidMime;
}

/**
 * Efficiently downscale and compress images client-side to ensure serverless request payloads stay < 4 MB
 */
function compressImageFile(file, maxWidth = 1464, maxHeight = 1080, quality = 0.82) {
  return new Promise((resolve) => {
    if (!isSupportedImageFile(file)) {
      return resolve({ dataBase64: null, size: 0, originalSize: file ? file.size : 0, width: 0, height: 0 });
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        // Scale proportionally if larger than maximum allowable dimensions
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve({ dataBase64: null, size: 0, originalSize: file.size, width: 0, height: 0 });
        // Clean white background in case of transparent PNGs
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        try {
          const compressedBase64 = canvas.toDataURL('image/jpeg', quality);
          const approxBytes = Math.round((compressedBase64.length * 3) / 4);
          resolve({ dataBase64: compressedBase64, width, height, size: approxBytes, originalSize: file.size });
        } catch (_) {
          resolve({ dataBase64: null, size: 0, originalSize: file.size, width: 0, height: 0 });
        }
      };
      img.onerror = () => {
        resolve({ dataBase64: null, width: 0, height: 0, size: 0, originalSize: file.size });
      };
      img.src = e.target.result;
    };
    reader.onerror = () => {
      resolve({ dataBase64: null, size: 0, originalSize: file ? file.size : 0, width: 0, height: 0 });
    };
    reader.readAsDataURL(file);
  });
}

async function handleFileSelect(slideNum, file) {
  const currentAsin = document.getElementById('slideManagerAsinInput')?.value?.trim().toUpperCase();
  if (!/^B0[A-Z0-9]{8}$/.test(currentAsin || '')) {
    showToast('Enter a target ASIN before selecting slide assets.', 'error');
    return;
  }
  if (state.uploadedSlidesAsin !== currentAsin) state.uploadedSlides = {};
  state.uploadedSlidesAsin = currentAsin;
  if (!state.uploadedSlides) state.uploadedSlides = {};
  const preview = document.getElementById(`preview${slideNum}`);
  if (!isSupportedImageFile(file)) {
    showToast('Choose a JPEG or PNG image.', 'error');
    return;
  }
  if (preview) renderSlidePreview(preview, '', file.name, 'Preparing image…');

  const tier = document.getElementById('aplusContentTier')?.value || 'PREMIUM';
  const maxWidth = tier === 'PREMIUM' ? 1464 : 970;
  const maxHeight = 600;

  const res = await compressImageFile(file, maxWidth, maxHeight, 0.82);
  if (!res.dataBase64) {
    delete state.uploadedSlides[slideNum];
    if (preview) renderSlidePreview(preview, '', file.name, 'The image could not be read. Choose another file.');
    showToast(`Could not read ${file.name}. Choose another image.`, 'error');
    return;
  }

  state.uploadedSlides[slideNum] = {
    slideIndex: parseInt(slideNum, 10),
    name: file.name,
    size: res.size,
    width: res.width,
    height: res.height,
    dataBase64: res.dataBase64
  };

  if (preview) {
    const origKb = (res.originalSize / 1024).toFixed(0);
    const compKb = (res.size / 1024).toFixed(0);
    renderSlidePreview(preview, res.dataBase64, file.name, `${compKb} KB · optimized from ${origKb} KB · ${res.width} × ${res.height}px`);
  }
}

// ==========================================================================
// 4. Publication Queue
// ==========================================================================
function initBulkQueue() {
  document.getElementById('startBulkAllBtn').addEventListener('click', () => {
    const count = state.allListings?.length || 0;
    if (!count) return showToast('Load a catalog before starting a bulk update.', 'error');
    if (confirm(`Start publication for all ${count} catalog listings?`)) startBatch();
  });

  document.getElementById('stopQueueBtn').addEventListener('click', async () => {
    const button = document.getElementById('stopQueueBtn');
    button.disabled = true;
    if (state.clientBatchRunning) {
      state.clientBatchCancelRequested = true;
      appendLog('Cancellation requested. The current listing will finish before the queue stops.', 'info');
      return;
    }
    try {
      const res = await fetch('/api/cancel-batch', { method: 'POST' });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'The queue could not be cancelled.');
      appendLog('Cancellation requested. The current listing will finish before the queue stops.', 'info');
    } catch (err) {
      button.disabled = false;
      showToast(`Could not cancel the queue: ${err.message}`, 'error');
    }
  });

  document.getElementById('clearLogsBtn').addEventListener('click', () => {
    const terminal = document.getElementById('terminalLog');
    terminal.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'queue-empty';
    empty.textContent = 'Log cleared.';
    terminal.append(empty);
  });

  const slideHeadline = document.getElementById('includeBannerHeadline');
  const queueHeadline = document.getElementById('queueIncludeBannerHeadline');
  if (slideHeadline && queueHeadline) {
    slideHeadline.addEventListener('change', event => { queueHeadline.checked = event.target.checked; });
    queueHeadline.addEventListener('change', event => { slideHeadline.checked = event.target.checked; });
  }

  const slideType = document.getElementById('premiumModuleTypeSelect');
  const queueType = document.getElementById('queuePremiumTypeSelect');
  if (slideType && queueType) {
    slideType.addEventListener('change', event => { queueType.value = event.target.value; });
    queueType.addEventListener('change', event => { slideType.value = event.target.value; });
  }

  const slideTier = document.getElementById('aplusContentTier');
  const queueTier = document.getElementById('queueAplusTier');
  if (slideTier && queueTier) {
    const syncTier = value => {
      slideTier.value = value;
      queueTier.value = value;
      if (slideType) slideType.disabled = value === 'STANDARD';
      if (queueType) queueType.disabled = value === 'STANDARD';
      const dimensions = value === 'PREMIUM' ? '1464 × 600 px' : '970 × 600 px';
      document.querySelectorAll('.slide-dim').forEach(label => { label.textContent = dimensions; });
    };
    slideTier.addEventListener('change', event => syncTier(event.target.value));
    queueTier.addEventListener('change', event => syncTier(event.target.value));
    syncTier(queueTier.value);
  }
  pollBatchStatus();
}

async function buildCompressedClientSlidesForAsin(asin, tier) {
  const cleanAsin = String(asin || '').trim().toUpperCase();
  const fileMap = state.browserFolder?.asins?.get(cleanAsin);
  if (!fileMap || fileMap.size === 0) return null;

  const maxWidth = tier === 'PREMIUM' ? 1464 : 970;
  const maxHeight = 600;
  const qualities = [0.82, 0.68, 0.54];

  for (let qIdx = 0; qIdx < qualities.length; qIdx++) {
    const quality = qualities[qIdx];
    const slides = [];
    for (let slideNum = 1; slideNum <= 7; slideNum++) {
      const file = fileMap.get(slideNum);
      if (!file) {
        throw new Error(`Slide ${slideNum} is missing for ${cleanAsin} in '${state.browserFolder.rootName}'.`);
      }
      const compressed = await compressImageFile(file, maxWidth, maxHeight, quality);
      if (!compressed.dataBase64) {
        throw new Error(`Slide ${slideNum} (${file.name}) is not a readable JPEG or PNG image.`);
      }
      slides.push({
        slideIndex: slideNum,
        name: file.name,
        size: compressed.size,
        dataBase64: compressed.dataBase64
      });
    }

    const approxPayloadBytes = JSON.stringify(slides).length;
    if (approxPayloadBytes <= 3.5 * 1024 * 1024 || qIdx === qualities.length - 1) {
      return slides;
    }
  }
  return null;
}

async function runClientBulkPublish(targetAsins, { includeClientSlides, tier, premiumType, includeHeadline, activeCreds, baseDir }) {
  const startButton = document.getElementById('startBulkAllBtn');
  const stopButton = document.getElementById('stopQueueBtn');
  const catalogMap = new Map((state.allListings || []).map(item => [String(item.asin || '').toUpperCase(), item]));

  if (state.batchPollInterval) {
    clearInterval(state.batchPollInterval);
    state.batchPollInterval = null;
  }

  state.clientBatchRunning = true;
  state.clientBatchCancelRequested = false;

  startButton.disabled = true;
  stopButton.disabled = false;
  document.getElementById('terminalLog').replaceChildren();
  document.getElementById('queueProgressBar').style.width = '0%';
  document.getElementById('queueProgressText').textContent = `0 / ${targetAsins.length} completed (0%)`;
  document.getElementById('queueEstimatedTime').textContent = 'Estimate available after the first listing';
  ['qProcessed', 'qSuccess', 'qFailed'].forEach(id => { document.getElementById(id).textContent = '0'; });

  const startTime = Date.now();
  let processed = 0;
  let successful = 0;
  let failed = 0;

  appendLog(`Client-assisted queue started for ${targetAsins.length} listing${targetAsins.length === 1 ? '' : 's'}.`, 'info');
  if (state.browserFolder?.rootName) {
    appendLog(`Using browser-scanned folder '${state.browserFolder.rootName}' (${state.browserFolder.readyFolders} ASIN folders ready).`, 'info');
  }

  try {
    for (let i = 0; i < targetAsins.length; i++) {
      if (state.clientBatchCancelRequested) break;

      const asin = targetAsins[i];
      const listing = catalogMap.get(asin);
      appendLog(`[${new Date().toLocaleTimeString()}] Processing ${asin} (${listing?.sku || 'SKU unavailable'}).`, 'info');

      try {
        let clientSlides;
        if (includeClientSlides && targetAsins.length === 1 && state.uploadedSlidesAsin === asin && Object.keys(state.uploadedSlides).length) {
          clientSlides = Object.values(state.uploadedSlides).map(slide => ({
            slideIndex: slide.slideIndex,
            name: slide.name,
            size: slide.size,
            dataBase64: slide.dataBase64
          }));
        } else if (state.browserFolder?.asins?.has(asin)) {
          clientSlides = await buildCompressedClientSlidesForAsin(asin, tier);
        }

        const payloadObj = {
          asin,
          credentials: activeCreds.clientId ? activeCreds : undefined,
          clientSlides,
          tier,
          premiumType,
          includeHeadline,
          baseDir,
          listing: listing ? { asin: listing.asin, sku: listing.sku, title: listing.title, status: listing.status, liveOnAmazon: listing.liveOnAmazon, slideCount: listing.slideCount } : undefined
        };
        const payloadStr = JSON.stringify(payloadObj);
        if (payloadStr.length > 4 * 1024 * 1024) {
          const mb = (payloadStr.length / (1024 * 1024)).toFixed(1);
          throw new Error(`The request for ${asin} is ${mb} MB, exceeding the 4 MB serverless limit.`);
        }

        const res = await fetch('/api/publish-asin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadStr
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || data.error || `Request failed (${res.status})`);

        if (Array.isArray(data.logs)) {
          data.logs.slice(1).forEach(line => appendLog(line, /\bfailed\b|\berror\b/i.test(line) ? 'error' : 'info'));
        }

        if (data.item && listing) {
          Object.assign(listing, data.item);
        }
        if (data.success) {
          successful++;
        } else {
          failed++;
          if (!data.logs?.some(l => /failed/i.test(l))) {
            appendLog(`${asin} failed: ${data.error || 'Unknown publish error'}`, 'error');
          }
        }
      } catch (err) {
        failed++;
        if (listing) {
          listing.status = 'FAILED';
          listing.lastPublishError = err.message;
        }
        appendLog(`${asin} failed: ${err.message}`, 'error');
      }

      processed++;
      const percent = targetAsins.length ? Math.round((processed / targetAsins.length) * 100) : 0;
      document.getElementById('queueProgressBar').style.width = `${percent}%`;
      document.getElementById('queueProgressText').textContent = `${processed} / ${targetAsins.length} completed (${percent}%)`;
      document.getElementById('qProcessed').textContent = processed;
      document.getElementById('qSuccess').textContent = successful;
      document.getElementById('qFailed').textContent = failed;

      const remaining = Math.max(0, targetAsins.length - processed);
      if (remaining > 0 && !state.clientBatchCancelRequested) {
        const avgMs = (Date.now() - startTime) / processed;
        const estSec = Math.ceil((avgMs * remaining) / 1000);
        document.getElementById('queueEstimatedTime').textContent = `Estimated time remaining: ${Math.floor(estSec / 60)}m ${estSec % 60}s`;
      }
    }
  } finally {
    state.clientBatchRunning = false;
    startButton.disabled = false;
    stopButton.disabled = true;

    const cancelled = state.clientBatchCancelRequested;
    state.clientBatchCancelRequested = false;

    document.getElementById('queueProgressText').textContent = `${processed} / ${targetAsins.length} processed · ${successful} succeeded · ${failed} failed`;
    document.getElementById('queueEstimatedTime').textContent = cancelled ? 'Cancelled' : 'Completed';
    appendLog(cancelled ? 'Job cancelled.' : 'Job completed.', failed ? 'error' : 'success');

    try { localStorage.setItem('aplus_cached_listings', JSON.stringify(state.allListings)); } catch (_) {}
    paginateAndRenderClientListings();
  }
  return true;
}

async function startBatch(asins = null, includeClientSlides = false) {
  if (state.clientBatchRunning) {
    showToast('A publication queue is already running.', 'error');
    return false;
  }

  switchTab('queue-tab');
  const startButton = document.getElementById('startBulkAllBtn');
  const stopButton = document.getElementById('stopQueueBtn');
  const catalog = state.allListings || [];
  if (!asins?.length && !catalog.length) {
    showToast('Load a catalog before starting a publication job.', 'error');
    return false;
  }

  if (asins?.length) {
    const listingMap = new Map(catalog.map(item => [String(item.asin || '').toUpperCase(), item]));
    const missing = asins.filter(asin => !listingMap.has(String(asin).toUpperCase()));
    if (missing.length) {
      showToast(`Add ${missing.join(', ')} to the catalog before publishing.`, 'error');
      return false;
    }
  }

  const targetAsins = (asins?.length ? asins : catalog.map(l => l.asin))
    .map(a => String(a || '').trim().toUpperCase())
    .filter(Boolean);

  const activeCreds = getActiveSpapiCredentials();
  const tier = document.getElementById('queueAplusTier')?.value || 'PREMIUM';
  const premiumType = document.getElementById('queuePremiumTypeSelect')?.value || 'PREMIUM_FULL_BACKGROUND_IMAGE';
  const includeHeadline = Boolean(document.getElementById('queueIncludeBannerHeadline')?.checked);
  const baseDir = document.getElementById('slideManagerBaseDirInput')?.value?.trim()
    || document.getElementById('cfgGraphicsDir')?.value?.trim()
    || localStorage.getItem(STORAGE_KEYS.GRAPHICS_DIR)
    || undefined;

  const hasUploadedSingle = includeClientSlides && targetAsins.length === 1 && state.uploadedSlidesAsin === targetAsins[0] && Object.keys(state.uploadedSlides).length > 0;
  const hasBrowserAssets = Boolean(state.browserFolder?.asins?.size);

  if (state.isVercel && !hasUploadedSingle && !hasBrowserAssets) {
    const msg = 'On the hosted Vercel deployment, browse and scan your local A+ graphics folder in Settings (or Slide manager) before publishing.';
    showToast(msg, 'error');
    appendLog(msg, 'error');
    return false;
  }

  if (hasUploadedSingle || hasBrowserAssets || state.isVercel) {
    return await runClientBulkPublish(targetAsins, {
      includeClientSlides: hasUploadedSingle,
      tier,
      premiumType,
      includeHeadline,
      activeCreds,
      baseDir
    });
  }

  const payloadObj = {
    asins: asins?.length ? asins : undefined,
    credentials: activeCreds.clientId ? activeCreds : undefined,
    tier,
    premiumType,
    includeHeadline,
    baseDir
  };
  const payloadStr = JSON.stringify(payloadObj);

  startButton.disabled = true;
  stopButton.disabled = true;
  document.getElementById('terminalLog').replaceChildren();
  document.getElementById('queueProgressBar').style.width = '0%';
  document.getElementById('queueProgressText').textContent = 'Starting publication job…';
  document.getElementById('queueEstimatedTime').textContent = '—';
  ['qProcessed', 'qSuccess', 'qFailed'].forEach(id => { document.getElementById(id).textContent = '0'; });

  try {
    const res = await fetch('/api/start-bulk-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payloadStr
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || data.error || `Request failed (${res.status})`);

    state.activeBatchJobId = data.jobId;
    state.lastJobLogCount = 0;
    appendLog(`Job ${data.jobId} started with ${data.totalQueued} listing${data.totalQueued === 1 ? '' : 's'}.`, 'info');
    stopButton.disabled = false;
    if (state.batchPollInterval) clearInterval(state.batchPollInterval);
    state.batchPollInterval = setInterval(pollBatchStatus, 1000);
    await pollBatchStatus();
    return true;
  } catch (err) {
    startButton.disabled = false;
    stopButton.disabled = true;
    showToast(`Could not start publication: ${err.message}`, 'error');
    return false;
  }
}

async function pollBatchStatus() {
  if (state.clientBatchRunning) return;
  try {
    const res = await fetch('/api/batch-status');
    if (!res.ok) throw new Error(`Status request failed (${res.status})`);
    const job = await res.json();
    if (!job || job.status === 'IDLE') return;
    if (job.status === 'RUNNING') {
      document.getElementById('startBulkAllBtn').disabled = true;
      document.getElementById('stopQueueBtn').disabled = Boolean(job.cancelRequested);
      if (!state.batchPollInterval) state.batchPollInterval = setInterval(pollBatchStatus, 1000);
    }

    const percent = job.total ? Math.round((job.processed / job.total) * 100) : 0;
    document.getElementById('queueProgressBar').style.width = `${percent}%`;
    document.getElementById('queueProgressText').textContent = `${job.processed} / ${job.total} completed (${percent}%)`;
    document.getElementById('qProcessed').textContent = job.processed;
    document.getElementById('qSuccess').textContent = job.successful;
    document.getElementById('qFailed').textContent = job.failed;

    const remaining = Math.max(0, job.total - job.processed);
    const elapsedMs = Math.max(0, Date.now() - Date.parse(job.startTime || Date.now()));
    const averageMs = job.processed > 0 ? elapsedMs / job.processed : 0;
    const estimate = Math.ceil((averageMs * remaining) / 1000);
    const minutes = Math.floor(estimate / 60);
    const rest = estimate % 60;
    if (job.status === 'COMPLETED') {
      document.getElementById('queueEstimatedTime').textContent = 'Completed';
    } else if (job.status === 'CANCELLED') {
      document.getElementById('queueEstimatedTime').textContent = 'Cancelled';
    } else if (job.status === 'FAILED') {
      document.getElementById('queueEstimatedTime').textContent = 'Stopped';
    } else {
      document.getElementById('queueEstimatedTime').textContent = job.processed
        ? `Estimated time remaining: ${minutes}m ${rest}s`
        : 'Estimate available after the first listing';
    }

    if (Array.isArray(job.logs)) {
      const start = state.lastJobLogCount || 0;
      job.logs.slice(start).forEach(line => appendLog(line, /\bfailed\b|\berror\b/i.test(line) ? 'error' : 'info'));
      state.lastJobLogCount = job.logs.length;
    }

    if (['COMPLETED', 'CANCELLED', 'FAILED'].includes(job.status)) {
      clearInterval(state.batchPollInterval);
      state.batchPollInterval = null;
      document.getElementById('startBulkAllBtn').disabled = false;
      document.getElementById('stopQueueBtn').disabled = true;
      document.getElementById('queueProgressText').textContent = `${job.processed} / ${job.total} processed · ${job.successful} succeeded · ${job.failed} failed`;
      appendLog(job.status === 'COMPLETED' ? 'Job completed.' : job.status === 'CANCELLED' ? 'Job cancelled.' : 'Job stopped after an unexpected error.', job.failed || job.status === 'FAILED' ? 'error' : 'success');
      await fetchListings();
    }
  } catch (err) {
    console.error('Could not read publication progress:', err);
  }
}
function appendLog(msg, type = 'info') {
  const term = document.getElementById('terminalLog');
  term.querySelector('.queue-empty')?.remove();
  const div = document.createElement('div');
  div.className = `term-line ${type}`;
  div.textContent = msg;
  term.appendChild(div);
  term.scrollTop = term.scrollHeight;
}

// ==========================================================================
// 5. SP-API & OMS Database Settings & Interactive Table Selector
// ==========================================================================
async function fetchConfig() {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error(`Configuration request failed (${res.status})`);
    const data = await res.json();

    // Populate inputs from server .env if empty in DOM
    const marketplaceEl = document.getElementById('cfgMarketplace');
    if (marketplaceEl && (!marketplaceEl.value || marketplaceEl.value === 'A21TJRUUN4KGV') && data.marketplaceId) {
      marketplaceEl.value = data.marketplaceId;
    }
    const regionEl = document.getElementById('cfgAwsRegion');
    if (regionEl && !regionEl.value && data.awsRegion) {
      regionEl.value = data.awsRegion;
    }
    state.isSandbox = Boolean(data.isSandbox);
    state.isVercel = Boolean(data.isVercel);
    document.getElementById('cfgSandboxMode').checked = state.isSandbox;

    if (data.endpoint && document.getElementById('cfgEndpoint')) {
      document.getElementById('cfgEndpoint').value = data.endpoint;
    }
    if (data.clientIdMasked && data.clientIdMasked !== 'Not Set') {
      document.getElementById('cfgClientId').placeholder = `Configured: ${data.clientIdMasked}`;
    }
    if (data.sellerIdMasked && data.sellerIdMasked !== 'Not Set' && document.getElementById('cfgSellerId')) {
      document.getElementById('cfgSellerId').placeholder = `Configured: ${data.sellerIdMasked}`;
    }

    const isSandboxActive = Boolean(data.isSandbox);
    state.spApiConfigured = Boolean(data.configured);
    const modeBadge = document.getElementById('sandboxBadge');
    modeBadge.textContent = isSandboxActive ? 'Sandbox simulation' : data.configured ? 'Live SP-API' : 'Live mode · setup needed';
    modeBadge.className = isSandboxActive || !data.configured ? 'pill-badge pill-sandbox' : 'pill-badge pill-approved';
    const marketplaceBadge = document.getElementById('headerMarketplaceBadge');
    if (marketplaceBadge) marketplaceBadge.textContent = data.marketplaceName || 'Amazon SP-API';
    state.amazonHost = String(data.marketplaceName || '').match(/\((amazon\.[a-z.]+)\)/i)?.[1] || null;
    updateSelectedCounter();
    if (state.loadedItems) renderTable(state.loadedItems);

    if (data.configured) {
      if (!document.getElementById('cfgClientSecret').value) {
        document.getElementById('cfgClientSecret').placeholder = 'Configured on server';
      }
      if (!document.getElementById('cfgRefreshToken').value) {
        document.getElementById('cfgRefreshToken').placeholder = 'Configured on server';
      }
    }

    if (data.graphicsDir && !localStorage.getItem(STORAGE_KEYS.GRAPHICS_DIR)) {
      if (document.getElementById('cfgGraphicsDir')) document.getElementById('cfgGraphicsDir').value = data.graphicsDir;
      if (document.getElementById('slideManagerBaseDirInput')) document.getElementById('slideManagerBaseDirInput').value = data.graphicsDir;
    }

    if (state.isVercel && !state.browserFolder?.rootName) {
      const assetsBadge = document.getElementById('assetsDirStatusBadge');
      if (assetsBadge) {
        assetsBadge.textContent = 'Browse Local Folder';
        assetsBadge.className = 'pill-badge pill-draft';
      }
    }
  } catch (err) {
    console.error('Failed to load config:', err);
  }
}

async function fetchDbConfig() {
  try {
    const res = await fetch('/api/db-config');
    if (!res.ok) throw new Error(`Database configuration request failed (${res.status})`);
    const data = await res.json();

    // Auto-populate inputs from server .env config whenever the input is currently empty
    if (!document.getElementById('cfgDbHost').value && data.host) document.getElementById('cfgDbHost').value = data.host;
    if (!document.getElementById('cfgDbPort').value && data.port) document.getElementById('cfgDbPort').value = data.port;
    if (!document.getElementById('cfgDbUser').value && data.user) document.getElementById('cfgDbUser').value = data.user;
    if (!document.getElementById('cfgDbName').value && data.database) document.getElementById('cfgDbName').value = data.database;
    if (!document.getElementById('cfgDbAmazonTable').value && data.amazonTable) document.getElementById('cfgDbAmazonTable').value = data.amazonTable;
    if (!document.getElementById('cfgDbProductsTable').value && data.productsTable) document.getElementById('cfgDbProductsTable').value = data.productsTable;
    if (!document.getElementById('cfgDbMarketplaceCol').value && data.marketplaceCol) document.getElementById('cfgDbMarketplaceCol').value = data.marketplaceCol;
    if (!document.getElementById('cfgDbMarketplaceVal').value && data.marketplaceVal) document.getElementById('cfgDbMarketplaceVal').value = data.marketplaceVal;
    if (!document.getElementById('cfgDbCategoryCol').value && data.categoryCol) document.getElementById('cfgDbCategoryCol').value = data.categoryCol;
    if (!document.getElementById('cfgDbCategoryVal').value && data.categoryVal) document.getElementById('cfgDbCategoryVal').value = data.categoryVal;
    if (!document.getElementById('cfgDbAmzJoinKey').value && (data.amzJoinKey || data.joinKey)) document.getElementById('cfgDbAmzJoinKey').value = data.amzJoinKey || data.joinKey;
    if (!document.getElementById('cfgDbProdJoinKey').value && data.prodJoinKey) document.getElementById('cfgDbProdJoinKey').value = data.prodJoinKey;

    const curAmz = document.getElementById('cfgDbAmazonTable').value || data.amazonTable;
    const curProd = document.getElementById('cfgDbProductsTable').value || data.productsTable;
    if (curAmz) ensureOption('selDbAmazonTable', curAmz);
    if (curProd) ensureOption('selDbProductsTable', curProd);

    const badge = document.getElementById('dbStatusBadge');
    if (data.isConfigured) {
      badge.textContent = 'Settings saved';
      badge.className = 'pill-badge pill-sandbox';
    } else {
      badge.textContent = 'Not Configured';
      badge.className = 'pill-badge pill-draft';
    }
  } catch (err) {
    console.error('Failed to load DB config:', err);
  }
}

function ensureOption(selectId, value) {
  const sel = document.getElementById(selectId);
  if (!sel || !value) return;
  let exists = false;
  for (let i = 0; i < sel.options.length; i++) {
    if (sel.options[i].value === value) {
      sel.selectedIndex = i;
      exists = true;
      break;
    }
  }
  if (!exists) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = value;
    opt.selected = true;
    sel.appendChild(opt);
  }
}

let allDiscoveredTables = [];

function populateFilteredDropdown(selectEl, tables, currentVal, placeholder) {
  if (!selectEl) return;
  selectEl.replaceChildren();
  const placeholderOption = document.createElement('option');
  placeholderOption.value = '';
  placeholderOption.textContent = `-- ${placeholder} --`;
  selectEl.append(placeholderOption);
  tables.forEach(tableName => {
    const opt = document.createElement('option');
    opt.value = tableName;
    opt.textContent = tableName;
    if (tableName === currentVal) opt.selected = true;
    selectEl.appendChild(opt);
  });
}

function renderDiscoveredTables(tables) {
  const selAmazon = document.getElementById('selDbAmazonTable');
  const selProducts = document.getElementById('selDbProductsTable');
  const searchAmz = document.getElementById('searchDbAmazonTable');
  const searchProd = document.getElementById('searchDbProductsTable');
  const badge = document.getElementById('tableDiscoveryBadge');

  if (!tables || tables.length === 0) return;
  allDiscoveredTables = tables;

  if (badge) {
    badge.textContent = `${tables.length} tables found`;
    badge.className = 'pill-badge pill-approved';
  }

  const currentAmazon = document.getElementById('cfgDbAmazonTable').value.trim();
  const currentProducts = document.getElementById('cfgDbProductsTable').value.trim();

  // Populate Amazon table dropdown
  if (selAmazon) {
    populateFilteredDropdown(selAmazon, tables, currentAmazon, 'Select Listing / Amazon Table');
    selAmazon.onchange = (e) => {
      document.getElementById('cfgDbAmazonTable').value = e.target.value;
      if (e.target.value) showDbCallout(`Selected Amazon table: '${e.target.value}'`, 'info');
    };
  }

  // Populate Products table dropdown
  if (selProducts) {
    populateFilteredDropdown(selProducts, tables, currentProducts, 'Select Products Master Table');
    selProducts.onchange = (e) => {
      document.getElementById('cfgDbProductsTable').value = e.target.value;
      if (e.target.value) showDbCallout(`Selected Products table: '${e.target.value}'`, 'info');
    };
  }

  // Live search filtering for Amazon table dropdown
  if (searchAmz && selAmazon) {
    searchAmz.oninput = (e) => {
      const q = e.target.value.toLowerCase().trim();
      const filtered = q ? allDiscoveredTables.filter(t => t.toLowerCase().includes(q)) : allDiscoveredTables;
      const cur = document.getElementById('cfgDbAmazonTable').value.trim();
      populateFilteredDropdown(selAmazon, filtered, cur, `Showing ${filtered.length} matching tables`);
    };
  }

  // Live search filtering for Products table dropdown
  if (searchProd && selProducts) {
    searchProd.oninput = (e) => {
      const q = e.target.value.toLowerCase().trim();
      const filtered = q ? allDiscoveredTables.filter(t => t.toLowerCase().includes(q)) : allDiscoveredTables;
      const cur = document.getElementById('cfgDbProductsTable').value.trim();
      populateFilteredDropdown(selProducts, filtered, cur, `Showing ${filtered.length} matching tables`);
    };
  }
}

function initSettings() {
  // OMS DB Settings Form Submit (Saves to .env)
  document.getElementById('dbSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const host = document.getElementById('cfgDbHost').value.trim();
    const port = document.getElementById('cfgDbPort').value.trim();
    const user = document.getElementById('cfgDbUser').value.trim();
    const password = document.getElementById('cfgDbPassword').value;
    const database = document.getElementById('cfgDbName').value.trim();

    const selAmz = document.getElementById('selDbAmazonTable');
    const selProd = document.getElementById('selDbProductsTable');
    const amazonTable = (selAmz && selAmz.value) ? selAmz.value.trim() : document.getElementById('cfgDbAmazonTable').value.trim();
    const productsTable = (selProd && selProd.value) ? selProd.value.trim() : document.getElementById('cfgDbProductsTable').value.trim();

    const marketplaceCol = document.getElementById('cfgDbMarketplaceCol').value.trim();
    const marketplaceVal = document.getElementById('cfgDbMarketplaceVal').value.trim();
    const categoryCol = document.getElementById('cfgDbCategoryCol').value.trim();
    const categoryVal = document.getElementById('cfgDbCategoryVal').value.trim();
    const amzJoinKey = document.getElementById('cfgDbAmzJoinKey').value.trim();
    const prodJoinKey = document.getElementById('cfgDbProdJoinKey').value.trim();

    try {
      const res = await fetch('/api/db-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          host, port, user, password, database,
          amazonTable, marketplaceCol, marketplaceVal,
          productsTable, categoryCol, categoryVal,
          amzJoinKey, prodJoinKey
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || `Save failed (${res.status})`);
      showDbCallout('Database settings saved on the application server.', 'success');
      await fetchDbConfig();
    } catch (err) {
      showDbCallout('Failed to save DB config: ' + err.message, 'error');
    }
  });

  // Test DB Connection Button (Accepts form inputs directly - NO NEED TO SAVE FIRST!)
  document.getElementById('testDbConnectionBtn').addEventListener('click', async () => {
    const host = document.getElementById('cfgDbHost').value.trim();
    const port = document.getElementById('cfgDbPort').value.trim();
    const user = document.getElementById('cfgDbUser').value.trim();
    const password = document.getElementById('cfgDbPassword').value;
    const database = document.getElementById('cfgDbName').value.trim();

    if (!host || !user || !database) {
      showDbCallout('Please fill in DB Host, Database Name, and Username before testing.', 'error');
      return;
    }

    showDbCallout(`Connecting to MySQL database '${database}' on ${host}...`, 'info');
    try {
      const res = await fetch('/api/test-db', { 
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ host, port, user, password, database })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const tableList = data.tables || [];
        showDbCallout(`${data.message} (${tableList.length} tables available)`, 'success');
        document.getElementById('dbStatusBadge').textContent = 'Connected';
        document.getElementById('dbStatusBadge').className = 'pill-badge pill-approved';
        renderDiscoveredTables(tableList);
      } else {
        showDbCallout(`Connection failed: ${data.message}`, 'error');
        document.getElementById('dbStatusBadge').textContent = 'Connection error';
        document.getElementById('dbStatusBadge').className = 'pill-badge pill-danger';
      }
    } catch (err) {
      showDbCallout(`Error: ${err.message}`, 'error');
    }
  });

  // Fetch Real Listings from Database Button
  document.getElementById('syncOmsDbBtn').addEventListener('click', async () => {
    const syncBtn = document.getElementById('syncOmsDbBtn');
    const originalLabel = syncBtn.textContent;

    const host = document.getElementById('cfgDbHost').value.trim();
    const port = document.getElementById('cfgDbPort').value.trim();
    const user = document.getElementById('cfgDbUser').value.trim();
    const password = document.getElementById('cfgDbPassword').value;
    const database = document.getElementById('cfgDbName').value.trim();

    const selAmz = document.getElementById('selDbAmazonTable');
    const selProd = document.getElementById('selDbProductsTable');
    const amazonTable = (selAmz && selAmz.value) ? selAmz.value.trim() : document.getElementById('cfgDbAmazonTable').value.trim();
    const productsTable = (selProd && selProd.value) ? selProd.value.trim() : document.getElementById('cfgDbProductsTable').value.trim();

    if (!amazonTable || !productsTable) {
      showDbCallout('Please select both your Amazon listing table and Products master table before fetching.', 'error');
      return;
    }

    const marketplaceCol = document.getElementById('cfgDbMarketplaceCol').value.trim();
    const marketplaceVal = document.getElementById('cfgDbMarketplaceVal').value.trim();
    const categoryCol = document.getElementById('cfgDbCategoryCol').value.trim();
    const categoryVal = document.getElementById('cfgDbCategoryVal').value.trim();
    const amzJoinKey = document.getElementById('cfgDbAmzJoinKey').value.trim();
    const prodJoinKey = document.getElementById('cfgDbProdJoinKey').value.trim();

    syncBtn.textContent = 'Loading listings…';
    syncBtn.disabled = true;
    showDbCallout(`Connecting to database and running query on ${amazonTable}...`, 'info');

    try {
      const startTime = performance.now();
      const res = await fetch('/api/sync-db', { 
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          host, port, user, password, database,
          amazonTable, marketplaceCol, marketplaceVal,
          productsTable, categoryCol, categoryVal,
          amzJoinKey, prodJoinKey
        })
      });
      const data = await res.json();
      const elapsed = ((performance.now() - startTime) / 1000).toFixed(1);

      if (res.ok && data.success && Array.isArray(data.items)) {
        showDbCallout(`Loaded ${data.items.length} listings in ${elapsed}s.`, 'success');
        state.allListings = data.items;
        state.loadedItems = data.items;
        state.selectedAsins.clear();
        state.catalogStatus = 'ready';
        setCatalogStatus('ready', data.items.length ? 'Catalog loaded' : 'Catalog is empty');
        try { localStorage.setItem('aplus_cached_listings', JSON.stringify(data.items)); } catch (_) {}
        state.currentPage = 1;
        paginateAndRenderClientListings();
        switchTab('listings-tab');
      } else {
        showDbCallout(`Sync failed: ${data.message || `Request failed (${res.status})`}`, 'error');
      }
    } catch (err) {
      showDbCallout(`Error: ${err.message}`, 'error');
    } finally {
      syncBtn.textContent = originalLabel;
      syncBtn.disabled = false;
    }
  });

  // Auto-save credentials as user types to prevent any data loss on refresh
  ['cfgAwsRegion', 'cfgMarketplace'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', saveCredentialsToStorage);
  });
  ['cfgDbHost', 'cfgDbPort', 'cfgDbUser', 'cfgDbPassword', 'cfgDbName', 'cfgDbAmazonTable', 'cfgDbProductsTable', 'cfgDbMarketplaceCol', 'cfgDbMarketplaceVal', 'cfgDbCategoryCol', 'cfgDbCategoryVal', 'cfgDbAmzJoinKey', 'cfgDbProdJoinKey'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', saveCredentialsToStorage);
  });

  // Amazon SP-API Settings Form Submit
  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    saveCredentialsToStorage();
    const payload = getActiveSpapiCredentials();

    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || `Save failed (${res.status})`);
      showCallout('SP-API settings saved on the application server.', 'success');
      await fetchConfig();
    } catch (err) {
      showCallout('Failed to save settings: ' + err.message, 'error');
    }
  });

  // Instant Auto-Toggle for Sandbox Mode checkbox (No need to submit form!)
  const sandboxToggle = document.getElementById('cfgSandboxMode');
  if (sandboxToggle) {
    sandboxToggle.addEventListener('change', async (e) => {
      const previousMode = state.isSandbox;
      const isSandbox = e.target.checked;
      saveCredentialsToStorage();
      try {
        const res = await fetch('/api/toggle-sandbox', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isSandbox })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          state.isSandbox = Boolean(data.isSandbox);
          await fetchConfig();
          if (!isSandbox && !data.configured && !getActiveSpapiCredentials().clientId) {
            showCallout('Live mode is enabled, but SP-API credentials are not configured.', 'error');
          } else {
            showCallout(data.message, isSandbox ? 'info' : 'success');
          }
        } else throw new Error(data.message || `Mode update failed (${res.status})`);
      } catch (err) {
        state.isSandbox = previousMode;
        e.target.checked = Boolean(previousMode);
        showCallout(`Could not change API mode: ${err.message}`, 'error');
      }
    });
  }

  document.getElementById('syncLiveAmazonBtn').addEventListener('click', async () => {
    const box = document.getElementById('connectionStatusBox');
    box.style.display = 'block';
    box.className = 'status-callout';
    box.textContent = 'Syncing live A+ content and ASINs from Amazon SP-API...';

    saveCredentialsToStorage();
    const activeCreds = getActiveSpapiCredentials();

    try {
      const res = await fetch('/api/sync-live-amazon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credentials: (activeCreds && activeCreds.clientId) ? activeCreds : undefined })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showCallout(data.message, 'success');
        await fetchListings();
      } else {
        showCallout(`Sync failed: ${data.message || `Request failed (${res.status})`}`, 'error');
      }
    } catch (err) {
      showCallout(`Error: ${err.message}`, 'error');
    }
  });

  document.getElementById('testConnectionBtn').addEventListener('click', async () => {
    const box = document.getElementById('connectionStatusBox');
    box.style.display = 'block';
    box.className = 'status-callout';
      box.textContent = state.isSandbox ? 'Checking configured sandbox mode…' : 'Testing the Amazon LWA and SP-API connection…';

    saveCredentialsToStorage();
    const payload = getActiveSpapiCredentials();

    try {
      const res = await fetch('/api/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showCallout(`${data.message} (${data.mode.toUpperCase()} mode)`, data.mode === 'sandbox' ? 'info' : 'success');
        await fetchConfig();
      } else {
        showCallout(`Connection failed: ${data.message || `Request failed (${res.status})`}`, 'error');
      }
    } catch (err) {
      showCallout(`Error: ${err.message}`, 'error');
    }
  });

  // Diagnose SP-API Permissions Button
  const diagBtn = document.getElementById('diagnosePermissionsBtn');
  if (diagBtn) {
    diagBtn.addEventListener('click', async () => {
      const box = document.getElementById('connectionStatusBox');
      box.style.display = 'block';
      box.className = 'status-callout';
      box.textContent = 'Running SP-API diagnostics…';

      saveCredentialsToStorage();
      const payload = getActiveSpapiCredentials();

      try {
        const res = await fetch('/api/diagnose-permissions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || `Diagnostic request failed (${res.status})`);
        renderDiagnosticReport(data);
      } catch (err) {
        showCallout(`Diagnostic error: ${err.message}`, 'error');
      }
    });
  }

  // Two-way synchronization between cfgGraphicsDir and slideManagerBaseDirInput
  const cfgGraphicsDirEl = document.getElementById('cfgGraphicsDir');
  const slideMgrBaseDirEl = document.getElementById('slideManagerBaseDirInput');

  if (cfgGraphicsDirEl && slideMgrBaseDirEl) {
    cfgGraphicsDirEl.addEventListener('input', (e) => {
      slideMgrBaseDirEl.value = e.target.value;
      localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, e.target.value.trim());
    });
    slideMgrBaseDirEl.addEventListener('input', (e) => {
      cfgGraphicsDirEl.value = e.target.value;
      localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, e.target.value.trim());
    });
  }

  // Browser-side Local Folder Picker in Settings (works on Vercel and localhost)
  const settingsFolderInput = document.getElementById('settingsFolderInput');
  if (settingsFolderInput) {
    settingsFolderInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      const summary = indexBrowserFolderFiles(files);
      const activeAsin = document.getElementById('slideManagerAsinInput')?.value?.trim().toUpperCase();
      if (activeAsin && /^B0[A-Z0-9]{8}$/.test(activeAsin) && state.browserFolder.asins.has(activeAsin)) {
        await loadAsinSlidesFromBrowserFolder(activeAsin);
      }

      showToast(
        `Scanned '${summary.rootName}': ${summary.readyFolders} ASIN folders with slides (${summary.completeFolders} full sets).`,
        summary.readyFolders > 0 ? 'success' : 'info'
      );
      e.target.value = '';
    });
  }

  // Scan & Verify Graphics Directory Button (Host filesystem scan)
  const scanGraphicsBtn = document.getElementById('scanGraphicsDirBtn');
  if (scanGraphicsBtn) {
    scanGraphicsBtn.addEventListener('click', async () => {
      const dirPath = (cfgGraphicsDirEl?.value || slideMgrBaseDirEl?.value || '').trim();
      const callout = document.getElementById('assetsDirScanCallout');
      const badge = document.getElementById('assetsDirStatusBadge');

      if (!dirPath) {
        if (callout) {
          callout.style.display = 'block';
          callout.className = 'status-callout error';
          callout.textContent = 'Please enter a valid directory path to scan, or use "Browse & scan local folder".';
        }
        return;
      }

      const originalLabel = scanGraphicsBtn.textContent;
      scanGraphicsBtn.textContent = 'Scanning…';
      scanGraphicsBtn.disabled = true;
      if (callout) {
        callout.style.display = 'block';
        callout.className = 'status-callout';
        callout.textContent = `Scanning directory '${dirPath}' for ASIN subfolders and slide files...`;
      }

      try {
        const res = await fetch('/api/scan-assets-dir', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dirPath })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Directory scan failed (${res.status})`);

        if (data.success && data.exists) {
          try { localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, data.path); } catch (_) {}
          if (cfgGraphicsDirEl) cfgGraphicsDirEl.value = data.path;
          if (slideMgrBaseDirEl) slideMgrBaseDirEl.value = data.path;

          if (badge) {
            badge.textContent = `Active (${data.readyFolders || 0} ASINs Ready)`;
            badge.className = 'pill-badge pill-approved';
          }

          if (callout) {
            callout.style.display = 'block';
            callout.className = 'status-callout success';
            callout.textContent = data.message || 'Directory verified.';
          }
          showToast(`Graphics folder verified: ${data.totalFolders} folders, ${data.readyFolders} ready.`, 'success');
        } else {
          if (data.isVercel || state.isVercel) {
            state.isVercel = true;
            if (badge && !state.browserFolder?.rootName) {
              badge.textContent = 'Browse Local Folder';
              badge.className = 'pill-badge pill-draft';
            }
            if (callout) {
              callout.style.display = 'block';
              callout.className = 'status-callout warning';
              callout.replaceChildren();
              const msgSpan = document.createElement('span');
              msgSpan.textContent = `${data.message || `Cannot scan '${dirPath}' on Vercel.`} `;
              callout.append(msgSpan);
              if (settingsFolderInput) {
                const pickBtn = document.createElement('button');
                pickBtn.type = 'button';
                pickBtn.className = 'btn btn-primary btn-xs';
                pickBtn.style.marginLeft = '8px';
                pickBtn.textContent = 'Browse & scan local folder';
                pickBtn.addEventListener('click', () => settingsFolderInput.click());
                callout.append(pickBtn);
              }
            }
          } else {
            if (badge) {
              badge.textContent = data.exists ? 'No Slides' : 'Folder Not Created';
              badge.className = 'pill-badge pill-draft';
            }
            if (callout) {
              callout.style.display = 'block';
              callout.className = 'status-callout warning';
              callout.textContent = data.message || 'Directory could not be verified.';
            }
          }
        }
      } catch (err) {
        if (callout) {
          callout.style.display = 'block';
          callout.className = 'status-callout error';
          callout.textContent = `Scan error: ${err.message}`;
        }
      } finally {
        scanGraphicsBtn.textContent = originalLabel;
        scanGraphicsBtn.disabled = false;
      }
    });
  }
}

function renderDiagnosticReport(data) {
  const box = document.getElementById('connectionStatusBox');
  box.style.display = 'block';
  box.className = `status-callout ${data.mode === 'sandbox' ? 'warning' : data.allPassed ? 'success' : 'error'}`;
  box.replaceChildren();

  const heading = document.createElement('strong');
  heading.className = 'diagnostic-heading';
  heading.textContent = 'SP-API diagnostic results';
  const summary = document.createElement('p');
  summary.className = 'diagnostic-summary';
  summary.textContent = data.summary || 'Diagnostic completed.';
  const meta = document.createElement('p');
  meta.className = 'diagnostic-meta';
  meta.textContent = `Endpoint: ${data.endpoint || 'Unavailable'} · Marketplace: ${data.marketplaceId || 'Unavailable'} · Mode: ${(data.mode || 'unknown').toUpperCase()}`;
  box.append(heading, summary, meta);

  const steps = document.createElement('div');
  steps.className = 'diagnostic-steps';
  (Array.isArray(data.steps) ? data.steps : []).forEach(step => {
    const row = document.createElement('div');
    const status = String(step.status || 'UNKNOWN').toLowerCase();
    row.className = `diagnostic-step ${status}`;
    const name = document.createElement('strong');
    name.textContent = String(step.name || 'Diagnostic step');
    const badge = document.createElement('span');
    badge.className = 'diagnostic-step-status';
    badge.textContent = String(step.status || 'UNKNOWN');
    const message = document.createElement('p');
    message.textContent = String(step.message || 'No details returned.');
    row.append(name, badge, message);
    steps.append(row);
  });
  box.append(steps);

  if (Array.isArray(data.recommendations) && data.recommendations.length) {
    const recommendations = document.createElement('ul');
    recommendations.className = 'diagnostic-recommendations';
    data.recommendations.forEach(text => {
      const item = document.createElement('li');
      item.textContent = String(text);
      recommendations.append(item);
    });
    box.append(recommendations);
  }
}

function showDbCallout(msg, type) {
  const box = document.getElementById('dbStatusCallout');
  box.style.display = 'block';
  box.className = `status-callout ${type}`;
  box.textContent = msg;
}

function showCallout(msg, type) {
  const box = document.getElementById('connectionStatusBox');
  box.style.display = 'block';
  box.className = `status-callout ${type}`;
  box.textContent = msg;
}

// ==========================================================================
// 7. Modals
// ==========================================================================
function initModals() {
  document.getElementById('closeErrorModalBtn').addEventListener('click', () => closeModal('errorModal'));
  document.getElementById('closeModalActionBtn').addEventListener('click', () => closeModal('errorModal'));
  document.getElementById('resubmitAsinBtn').addEventListener('click', () => {
    if (!state.currentModalAsin) return;
    closeModal('errorModal');
    startBatch([state.currentModalAsin]);
  });

  // Catalog import
  let selectedSkuAsinFile = null;
  const skuModal = document.getElementById('skuAsinUploadModal');
  if (skuModal) {
    document.getElementById('closeSkuAsinModalBtn').addEventListener('click', () => closeModal('skuAsinUploadModal'));
    document.getElementById('cancelSkuAsinModalBtn').addEventListener('click', () => closeModal('skuAsinUploadModal'));

    const skuDrop = document.getElementById('skuAsinDropArea');
    const skuFileInput = document.getElementById('skuAsinFileInput');
    const skuInfo = document.getElementById('skuAsinFileInfo');
    const skuFileName = document.getElementById('skuAsinFileName');
    const submitBtn = document.getElementById('submitSkuAsinBtn');

    skuDrop.addEventListener('click', event => {
      if (event.target !== skuFileInput) skuFileInput.click();
    });
    skuDrop.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        skuFileInput.click();
      }
    });

    skuFileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        selectedSkuAsinFile = e.target.files[0];
        skuFileName.textContent = selectedSkuAsinFile.name;
        skuInfo.style.display = 'flex';
      }
    });

    skuDrop.addEventListener('dragover', (e) => { e.preventDefault(); skuDrop.classList.add('dragging'); });
    skuDrop.addEventListener('dragleave', () => { skuDrop.classList.remove('dragging'); });
    skuDrop.addEventListener('drop', (e) => {
      e.preventDefault();
      skuDrop.classList.remove('dragging');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        selectedSkuAsinFile = e.dataTransfer.files[0];
        skuFileName.textContent = selectedSkuAsinFile.name;
        skuInfo.style.display = 'flex';
      }
    });

    submitBtn.addEventListener('click', async () => {
      const pasteText = document.getElementById('skuAsinPasteText').value.trim();

      if (!selectedSkuAsinFile && !pasteText) {
        showToast('Choose a file or paste SKU and ASIN rows.', 'error');
        return;
      }

      submitBtn.textContent = 'Importing...';
      submitBtn.disabled = true;

      try {
        let res;
        if (selectedSkuAsinFile) {
          const formData = new FormData();
          formData.append('file', selectedSkuAsinFile);
          res = await fetch('/api/upload-sku-asin', {
            method: 'POST',
            body: formData
          });
        } else {
          res = await fetch('/api/upload-sku-asin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content: pasteText })
          });
        }

        const data = await res.json();
        if (res.ok && data.success) {
          closeModal('skuAsinUploadModal');
          selectedSkuAsinFile = null;
          skuInfo.style.display = 'none';
          skuFileInput.value = '';
          document.getElementById('skuAsinPasteText').value = '';
          const refreshed = await fetchListings();
          switchTab('listings-tab');
          showToast(refreshed ? `Imported ${data.count} catalog listing${data.count === 1 ? '' : 's'}.` : 'Import completed, but the catalog could not be refreshed.', refreshed ? 'success' : 'error');
        } else {
          throw new Error(data.message || `Import failed (${res.status})`);
        }
      } catch (err) {
        showToast(`Could not import listings: ${err.message}`, 'error');
      } finally {
        submitBtn.textContent = 'Import listings';
        submitBtn.disabled = false;
      }
    });
  }

  document.querySelectorAll('.modal-overlay').forEach(modal => {
    modal.addEventListener('click', event => {
      if (event.target === modal) closeModal(modal.id);
    });
  });
  document.addEventListener('keydown', event => {
    const activeModal = document.querySelector('.modal-overlay.active');
    if (!activeModal) return;
    if (event.key === 'Escape') {
      closeModal(activeModal.id);
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(activeModal.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]'))
      .filter(element => !element.hidden && element.getClientRects().length);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  state.modalTrigger = document.activeElement;
  modal.classList.add('active');
  modal.setAttribute('aria-hidden', 'false');
  modal.querySelector('button, input, textarea, select, [tabindex="0"]')?.focus();
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('active');
  modal.setAttribute('aria-hidden', 'true');
  if (state.modalTrigger instanceof HTMLElement && state.modalTrigger.isConnected) state.modalTrigger.focus();
  state.modalTrigger = null;
}

function openErrorModal(item, issueType = 'Moderation feedback') {
  state.currentModalAsin = item.asin;
  document.getElementById('modalAsinText').textContent = `${item.asin} (${item.sku})`;
  document.getElementById('modalIssueType').textContent = issueType;
  document.getElementById('modalInstruction').textContent = item.lastPublishError
    ? 'The publication service reported this error:'
    : 'Amazon moderation feedback reported for this listing:';
  const list = document.getElementById('modalErrorList');
  list.replaceChildren();

  const errors = item.lastPublishError ? [item.lastPublishError] : (item.moderationErrors || []);
  if (errors.length > 0) {
    errors.forEach(err => {
      const div = document.createElement('div');
      div.className = 'error-badge-item';
      div.textContent = String(err);
      list.appendChild(div);
    });
  } else {
    const message = document.createElement('p');
    message.textContent = 'No error details were returned.';
    list.append(message);
  }

  document.getElementById('resubmitAsinBtn').hidden = !item.lastPublishError;

  openModal('errorModal');
}
