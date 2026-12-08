/**
 * A+ Content Studio · Client-side Controller & UI State Engine
 */

const ASIN_REGEX = /^(?:B[0-9A-Z]{9}|[0-9]{9}[0-9X])$/i;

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
  lastJobLogCount: 0,
  currentModalAsin: null,
  modalTrigger: null,
  confirmResolver: null,
  isSandbox: null,
  isVercel: false,
  spApiConfigured: false,
  amazonHost: null,
  allListings: [],
  loadedItems: [],
  uploadedSlides: {},
  uploadedMobileSlides: {},
  localSlides: {},
  localMobileSlides: {},
  uploadedSlidesAsin: null,
  localSlidesAsin: null,
  assetTargetAsin: null,
  catalogStatus: 'loading',
  browserFolder: {
    rootName: '',
    totalFolders: 0,
    readyFolders: 0,
    completeFolders: 0,
    mobileReadyFolders: 0,
    mobileCompleteFolders: 0,
    asins: new Map(),
    mobileAsins: new Map()
  },
  folderSync: {
    synced: false,
    source: null,
    folderName: '',
    checkedAt: null,
    byAsin: new Map(),
    readyAsins: [],
    mobileReadyAsins: [],
    mobileMissingAsins: [],
    incompleteAsins: [],
    missingInFolderAsins: [],
    extraFolderAsins: []
  },
  publishMode: 'UPDATE',
  hasSyncedAmazonThisSession: false,
  queueReport: [],
  queueReportFilter: 'ALL',
  clientBatchRunning: false,
  clientBatchCancelRequested: false
};

// LocalStorage Persistence Keys
const STORAGE_KEYS = {
  SPAPI: 'aplus_spapi_credentials',
  DB: 'aplus_db_credentials',
  GRAPHICS_DIR: 'aplus_graphics_dir',
  CATALOG_CLEARED: 'aplus_catalog_cleared',
  CATALOG_SOURCE: 'aplus_catalog_source',
  CATALOG_CACHE_VERSION: 'aplus_catalog_cache_version'
};
const CATALOG_CACHE_VERSION = '2';

function getCatalogSource() {
  try { return localStorage.getItem(STORAGE_KEYS.CATALOG_SOURCE) || 'default'; } catch (_) { return 'default'; }
}

function setCatalogSource(source) {
  try {
    if (source) localStorage.setItem(STORAGE_KEYS.CATALOG_SOURCE, source);
    localStorage.setItem(STORAGE_KEYS.CATALOG_CACHE_VERSION, CATALOG_CACHE_VERSION);
  } catch (_) {}
}

function saveCatalogCache(items, source = null) {
  try {
    localStorage.setItem('aplus_cached_listings', JSON.stringify(Array.isArray(items) ? items : []));
    localStorage.setItem(STORAGE_KEYS.CATALOG_CACHE_VERSION, CATALOG_CACHE_VERSION);
    if (source) localStorage.setItem(STORAGE_KEYS.CATALOG_SOURCE, source);
  } catch (_) {}
}

function dedupeListingsByAsin(items = []) {
  const seen = new Set();
  const deduped = [];
  for (const item of items) {
    const asin = String(item?.asin || '').trim().toUpperCase();
    if (!asin || seen.has(asin)) continue;
    seen.add(asin);
    deduped.push({ ...item, id: deduped.length + 1, asin });
  }
  return deduped;
}

// Floating Toast Notification
function showToast(message, type = 'info', duration = 3200) {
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

// Custom Confirmation Modal (replaces native confirm)
function showConfirmDialog({ title = 'Confirm action', message = '', meta = [], confirmLabel = 'Confirm', showPublishMode = false }) {
  const modal = document.getElementById('confirmActionModal');
  if (!modal) return Promise.resolve(true);

  if (state.confirmResolver) {
    const prev = state.confirmResolver;
    state.confirmResolver = null;
    prev(false);
  }

  document.getElementById('confirmModalTitle').textContent = title;
  document.getElementById('confirmModalMessage').textContent = message;
  document.getElementById('acceptConfirmBtn').textContent = confirmLabel;

  const modeBox = document.getElementById('confirmPublishModeBox');
  const modeSel = document.getElementById('confirmPublishModeSelect');
  state._confirmShowsPublishMode = Boolean(showPublishMode);
  if (modeBox && modeSel) {
    modeBox.hidden = !showPublishMode;
    if (showPublishMode) {
      modeSel.value = state.publishMode || 'UPDATE';
    }
  }

  const metaGrid = document.getElementById('confirmModalMeta');
  metaGrid.replaceChildren();
  if (Array.isArray(meta) && meta.length) {
    metaGrid.hidden = false;
    meta.forEach(({ label, value }) => {
      const box = document.createElement('div');
      box.className = 'confirm-meta-item';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('strong');
      val.textContent = value;
      box.append(lbl, val);
      metaGrid.append(box);
    });
  } else {
    metaGrid.hidden = true;
  }

  openModal('confirmActionModal');
  return new Promise(resolve => {
    state.confirmResolver = resolve;
  });
}

function resolveConfirmDialog(accepted) {
  if (accepted && state._confirmShowsPublishMode) {
    const modeSel = document.getElementById('confirmPublishModeSelect');
    if (modeSel) {
      const chosen = String(modeSel.value || 'UPDATE').toUpperCase() === 'CREATE_NEW' ? 'CREATE_NEW' : 'UPDATE';
      state.publishMode = chosen;
      const qEl = document.getElementById('queuePublishMode');
      const sEl = document.getElementById('slidePublishMode');
      if (qEl) qEl.value = chosen;
      if (sEl) sEl.value = chosen;
    }
  }
  state._confirmShowsPublishMode = false;
  const resolver = state.confirmResolver;
  state.confirmResolver = null;
  closeModal('confirmActionModal');
  if (resolver) resolver(Boolean(accepted));
}

function syncStatusFilterInputsState() {
  const toggleEl = document.getElementById('cfgDbEnabledOnly');
  const colEl = document.getElementById('cfgDbStatusCol');
  const valEl = document.getElementById('cfgDbStatusVal');
  if (!toggleEl || !colEl || !valEl) return;

  const active = toggleEl.checked;
  if (active) {
    if (!colEl.value.trim()) colEl.value = 'disabled';
    if (valEl.value.trim() === '') valEl.value = '0';
  }
  colEl.disabled = !active;
  valEl.disabled = !active;
}

function saveCredentialsToStorage() {
  try {
    localStorage.removeItem(STORAGE_KEYS.SPAPI);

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
    const statusColEl = document.getElementById('cfgDbStatusCol');
    const statusValEl = document.getElementById('cfgDbStatusVal');
    const enabledOnlyEl = document.getElementById('cfgDbEnabledOnly');
    const statusCol = statusColEl ? statusColEl.value.trim() : prevDb.statusCol;
    const statusVal = statusValEl ? statusValEl.value.trim() : prevDb.statusVal;
    const enabledOnly = enabledOnlyEl ? enabledOnlyEl.checked : (prevDb.enabledOnly !== false);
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
      statusCol: statusCol !== undefined ? statusCol : (prevDb.statusCol ?? 'disabled'),
      statusVal: statusVal !== undefined ? statusVal : (prevDb.statusVal ?? '0'),
      enabledOnly: Boolean(enabledOnly),
      amzJoinKey: (amzJoinKey !== undefined && amzJoinKey !== '') ? amzJoinKey : (prevDb.amzJoinKey || ''),
      prodJoinKey: (prodJoinKey !== undefined && prodJoinKey !== '') ? prodJoinKey : (prevDb.prodJoinKey || '')
    };
    localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(dbData));

    const gDir = document.getElementById('cfgGraphicsDir')?.value?.trim()
      || document.getElementById('slideManagerBaseDirInput')?.value?.trim()
      || document.getElementById('catalogHostPathInput')?.value?.trim();
    if (gDir && (gDir.includes('/') || gDir.includes('\\'))) {
      localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, gDir);
    }
  } catch (err) {
    console.warn('Failed saving credentials to storage:', err);
  }
}

function restoreCredentialsFromStorage() {
  try {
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
      if (Object.hasOwn(db, 'statusCol') && document.getElementById('cfgDbStatusCol')) document.getElementById('cfgDbStatusCol').value = db.statusCol || '';
      if (Object.hasOwn(db, 'statusVal') && document.getElementById('cfgDbStatusVal')) document.getElementById('cfgDbStatusVal').value = db.statusVal ?? '';
      if (Object.hasOwn(db, 'enabledOnly') && document.getElementById('cfgDbEnabledOnly')) document.getElementById('cfgDbEnabledOnly').checked = Boolean(db.enabledOnly);
      if (db.amzJoinKey && document.getElementById('cfgDbAmzJoinKey')) document.getElementById('cfgDbAmzJoinKey').value = db.amzJoinKey;
      if (db.prodJoinKey && document.getElementById('cfgDbProdJoinKey')) document.getElementById('cfgDbProdJoinKey').value = db.prodJoinKey;
    }
    syncStatusFilterInputsState();

    const savedGraphicsDir = localStorage.getItem(STORAGE_KEYS.GRAPHICS_DIR) || '';
    syncFolderPathInputs(savedGraphicsDir);
  } catch (err) {
    console.warn('Failed restoring credentials from storage:', err);
  }
}

function syncFolderPathInputs(value, { skipElementId = null } = {}) {
  ['cfgGraphicsDir', 'slideManagerBaseDirInput', 'catalogHostPathInput'].forEach(id => {
    if (id === skipElementId) return;
    const el = document.getElementById(id);
    if (el && value !== undefined) el.value = value;
  });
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

function getEffectiveSpapiPayload() {
  const active = getActiveSpapiCredentials();
  const payload = {};
  if (active.clientId) payload.clientId = active.clientId;
  if (active.clientSecret) payload.clientSecret = active.clientSecret;
  if (active.refreshToken) payload.refreshToken = active.refreshToken;
  if (active.sellerId) payload.sellerId = active.sellerId;
  if (state.isSandbox !== null) {
    payload.marketplaceId = active.marketplaceId;
    payload.awsRegion = active.awsRegion;
    payload.isSandbox = active.isSandbox;
  }
  return Object.keys(payload).length > 0 ? payload : undefined;
}

// DOM Ready initialization
document.addEventListener('DOMContentLoaded', () => {
  restoreCredentialsFromStorage();

  try {
    if (localStorage.getItem(STORAGE_KEYS.CATALOG_CACHE_VERSION) !== CATALOG_CACHE_VERSION) {
      localStorage.removeItem('aplus_cached_listings');
      localStorage.removeItem(STORAGE_KEYS.CATALOG_SOURCE);
      localStorage.setItem(STORAGE_KEYS.CATALOG_CACHE_VERSION, CATALOG_CACHE_VERSION);
    }
    const cached = localStorage.getItem('aplus_cached_listings');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleanCached = dedupeListingsByAsin(parsed);
        state.allListings = cleanCached;
        state.loadedItems = cleanCached;
        state.catalogStatus = 'stale';
        setCatalogStatus('stale', 'Saved catalog · checking server');
        populateAsinDatalist();
        paginateAndRenderClientListings();
      }
    }
  } catch (e) {
    console.warn('Could not read cached listings:', e);
  }

  initNavigation();
  initFolderSyncControls();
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

  document.getElementById('openBulkUploadBtn')?.addEventListener('click', () => {
    switchTab('queue-tab');
  });

  const scrollTopBtn = document.getElementById('scrollTopBtn');
  if (scrollTopBtn) {
    const syncScrollBtn = () => {
      scrollTopBtn.classList.toggle('visible', window.scrollY > 360);
    };
    window.addEventListener('scroll', syncScrollBtn, { passive: true });
    scrollTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
}

function switchTab(tabId) {
  state.activeTab = tabId;
  document.querySelector('.app-workspace')?.setAttribute('data-active-tab', tabId);

  const pageCopy = {
    'listings-tab': ['Catalog', 'Sync your A+ folder against your catalog, flag missing ASINs, and publish in one click.'],
    'slides-tab': ['Slide manager', 'Inspect, upload, and validate the seven A+ slides for any ASIN.'],
    'queue-tab': ['Publication queue', 'Monitor bulk and single ASIN publication progress in real time.'],
    'settings-tab': ['Settings', 'Configure Amazon SP-API credentials, OMS database sync, folders, and CSV imports.']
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

  updateSelectedCounter();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// ==========================================================================
// 2. Folder Sync Engine & Missing ASIN Flagging
// ==========================================================================
function initFolderSyncControls() {
  const catalogFolderInput = document.getElementById('catalogFolderInput');
  const catalogHostPathInput = document.getElementById('catalogHostPathInput');
  const syncCheckBtn = document.getElementById('syncCheckFolderBtn');
  const publishAllReadyBtn = document.getElementById('publishAllReadyBtn');
  const exportFlaggedBtn = document.getElementById('exportFlaggedBtn');
  const bannerExportFlaggedBtn = document.getElementById('bannerExportFlaggedBtn');
  const viewFlaggedOnlyBtn = document.getElementById('viewFlaggedOnlyBtn');

  if (catalogFolderInput) {
    catalogFolderInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      setScannerLoading(true);
      try {
        const summary = indexBrowserFolderFiles(files);
        const activeAsin = document.getElementById('slideManagerAsinInput')?.value?.trim().toUpperCase();
        if (activeAsin && ASIN_REGEX.test(activeAsin) && (state.browserFolder.asins.has(activeAsin) || state.browserFolder.mobileAsins.has(activeAsin))) {
          await loadAsinSlidesFromBrowserFolder(activeAsin);
        }
        showToast(
          `Synced '${summary.rootName}': ${state.folderSync.readyAsins.length} ready (${state.folderSync.mobileReadyAsins.length} mobile), ${state.folderSync.missingInFolderAsins.length} flagged missing.`,
          state.folderSync.readyAsins.length > 0 ? 'success' : 'info'
        );
      } finally {
        setScannerLoading(false);
        e.target.value = '';
      }
    });
  }

  const catalogSyncAmazonBtn = document.getElementById('catalogSyncAmazonBtn');
  if (catalogSyncAmazonBtn) {
    catalogSyncAmazonBtn.addEventListener('click', () => syncLiveAmazonCatalog({ source: 'catalog' }));
  }

  if (catalogHostPathInput) {
    catalogHostPathInput.addEventListener('input', (e) => {
      const val = e.target.value;
      syncFolderPathInputs(val, { skipElementId: 'catalogHostPathInput' });
      if (val.trim() && (val.includes('/') || val.includes('\\'))) {
        try { localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, val.trim()); } catch (_) {}
      }
    });
  }

  if (syncCheckBtn) {
    syncCheckBtn.addEventListener('click', async () => {
      await handleSyncAndCheckFolder();
    });
  }

  if (publishAllReadyBtn) {
    publishAllReadyBtn.addEventListener('click', async () => {
      await handlePublishAllReady();
    });
  }

  exportFlaggedBtn?.addEventListener('click', exportFlaggedCsv);
  bannerExportFlaggedBtn?.addEventListener('click', exportFlaggedCsv);

  viewFlaggedOnlyBtn?.addEventListener('click', () => {
    applyStatusFilter('FOLDER_MISSING');
  });

  document.getElementById('tileFilterReady')?.addEventListener('click', () => applyStatusFilter('FOLDER_READY'));
  document.getElementById('tileFilterIncomplete')?.addEventListener('click', () => applyStatusFilter('FOLDER_INCOMPLETE'));
  document.getElementById('tileFilterMissing')?.addEventListener('click', () => applyStatusFilter('FOLDER_MISSING'));
  document.getElementById('tileViewExtra')?.addEventListener('click', () => openExtraFoldersModal());
}

function setScannerLoading(loading) {
  const scanner = document.getElementById('folderSyncScanner');
  if (scanner) scanner.hidden = !loading;
  const syncBtn = document.getElementById('syncCheckFolderBtn');
  if (syncBtn) {
    syncBtn.disabled = loading;
    const icon = syncBtn.querySelector('.sync-icon');
    if (icon) icon.classList.toggle('spinning', loading);
  }
}

async function handleSyncAndCheckFolder() {
  const pathVal = document.getElementById('catalogHostPathInput')?.value?.trim() || '';
  const hasBrowserFolder = Boolean(state.browserFolder?.asins?.size || state.browserFolder?.mobileAsins?.size);
  const looksLikeExplicitHostPath = Boolean(pathVal && (pathVal.includes('/') || pathVal.includes('\\')) && (!hasBrowserFolder || pathVal !== state.browserFolder.rootName));

  // If browser folder is loaded and user didn't overwrite with a different local path, re-check browser folder directly
  if (hasBrowserFolder && !looksLikeExplicitHostPath) {
    setScannerLoading(true);
    try {
      recomputeBrowserFolderSync();
      updateFolderSyncUi();
      paginateAndRenderClientListings();
      showToast(
        `Folder '${state.folderSync.folderName}' checked: ${state.folderSync.readyAsins.length} ready (${state.folderSync.mobileReadyAsins.length} mobile), ${state.folderSync.missingInFolderAsins.length} flagged missing.`,
        state.folderSync.readyAsins.length > 0 ? 'success' : 'info'
      );
    } finally {
      setScannerLoading(false);
    }
    return true;
  }

  // Try checking host path on server (localhost)
  if (pathVal && !state.isVercel) {
    setScannerLoading(true);
    try {
      const res = await fetch('/api/check-folder-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dirPath: pathVal })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const byAsin = new Map(Object.entries(data.byAsin || {}));
        const readyAsins = data.readyAsins || [];
        const mobileReadyAsins = Array.isArray(data.mobileReadyAsins)
          ? data.mobileReadyAsins
          : readyAsins.filter(a => byAsin.get(a)?.hasMobileReady);
        const mobileReadySet = new Set(mobileReadyAsins);
        const mobileMissingAsins = readyAsins.filter(a => !mobileReadySet.has(a));

        state.folderSync = {
          synced: true,
          source: 'host',
          folderName: data.rootName || pathVal,
          checkedAt: data.checkedAt || new Date().toISOString(),
          byAsin,
          readyAsins,
          mobileReadyAsins,
          mobileMissingAsins,
          incompleteAsins: data.incompleteAsins || [],
          missingInFolderAsins: data.missingInFolderAsins || [],
          extraFolderAsins: data.extraFolderAsins || []
        };
        updateFolderSyncUi();
        paginateAndRenderClientListings();
        showToast(
          `Synced host folder '${data.rootName}': ${data.readyCount} ready (${mobileReadyAsins.length} mobile), ${data.missingCount} flagged missing.`,
          data.readyCount > 0 ? 'success' : 'info'
        );
        return true;
      }

      if (data.exists === false) {
        showToast(data.message || 'Folder not found on host. Click "Select A+ Folder" to choose a folder from your computer.', 'error', 6000);
        return false;
      }
      throw new Error(data.message || 'Folder check failed');
    } catch (err) {
      showToast(`Could not check folder: ${err.message}`, 'error');
      return false;
    } finally {
      setScannerLoading(false);
    }
  }

  // Neither browser folder nor local host path available -> prompt user cleanly to pick folder
  showToast('Choose your A+ folder using "Select A+ Folder" to check against the dashboard.', 'info', 5000);
  document.getElementById('catalogFolderInput')?.click();
  return false;
}

function getMissingSlideIndices(fileMap) {
  const missing = [];
  for (let i = 1; i <= 7; i++) {
    if (!fileMap?.has(i)) missing.push(i);
  }
  return missing;
}

function recomputeBrowserFolderSync() {
  const asinsMap = state.browserFolder?.asins || new Map();
  const mobileAsinsMap = state.browserFolder?.mobileAsins || new Map();
  const listings = state.allListings || [];
  const catalogAsinSet = new Set();

  const byAsin = new Map();
  const readyAsins = [];
  const mobileReadyAsins = [];
  const mobileMissingAsins = [];
  const incompleteAsins = [];
  const missingInFolderAsins = [];
  const seen = new Set();

  for (const item of listings) {
    const asin = String(item.asin || '').trim().toUpperCase();
    if (!asin) continue;
    catalogAsinSet.add(asin);

    const fileMap = asinsMap.get(asin);
    const mobileFileMap = mobileAsinsMap.get(asin);
    const desktopCount = fileMap ? fileMap.size : 0;
    const mobileSlideCount = mobileFileMap ? mobileFileMap.size : 0;
    const missingMobileSlides = getMissingSlideIndices(mobileFileMap);
    const hasMobileReady = mobileSlideCount === 7;

    if (desktopCount === 0) {
      byAsin.set(asin, {
        status: 'MISSING',
        slideCount: 0,
        missingSlides: [1, 2, 3, 4, 5, 6, 7],
        mobileSlideCount,
        missingMobileSlides,
        hasMobileReady
      });
      if (!seen.has(asin)) {
        seen.add(asin);
        missingInFolderAsins.push({
          asin,
          sku: item.sku || '',
          title: item.title || '',
          mobileSlideCount,
          missingMobileSlides
        });
      }
    } else if (desktopCount === 7) {
      byAsin.set(asin, {
        status: 'READY',
        slideCount: 7,
        missingSlides: [],
        mobileSlideCount,
        missingMobileSlides,
        hasMobileReady
      });
      if (!seen.has(asin)) {
        seen.add(asin);
        readyAsins.push(asin);
        if (hasMobileReady) mobileReadyAsins.push(asin);
        else mobileMissingAsins.push(asin);
      }
    } else {
      const missingSlides = getMissingSlideIndices(fileMap);
      byAsin.set(asin, {
        status: 'INCOMPLETE',
        slideCount: desktopCount,
        missingSlides,
        mobileSlideCount,
        missingMobileSlides,
        hasMobileReady
      });
      if (!seen.has(asin)) {
        seen.add(asin);
        incompleteAsins.push({
          asin,
          sku: item.sku || '',
          title: item.title || '',
          slideCount: desktopCount,
          missingSlides,
          mobileSlideCount,
          missingMobileSlides
        });
      }
    }
  }

  const extraFolderAsins = [];
  const allFolderKeys = new Set([...asinsMap.keys(), ...mobileAsinsMap.keys()]);
  for (const asin of allFolderKeys) {
    const deskMap = asinsMap.get(asin);
    const mobMap = mobileAsinsMap.get(asin);
    const slideCount = deskMap?.size || 0;
    const mobileSlideCount = mobMap?.size || 0;
    if (!catalogAsinSet.has(asin) && (slideCount > 0 || mobileSlideCount > 0) && ASIN_REGEX.test(asin)) {
      extraFolderAsins.push({
        asin,
        slideCount,
        missingSlides: getMissingSlideIndices(deskMap),
        mobileSlideCount,
        missingMobileSlides: getMissingSlideIndices(mobMap)
      });
    }
  }

  state.folderSync = {
    synced: true,
    source: 'browser',
    folderName: state.browserFolder.rootName || 'Selected folder',
    checkedAt: new Date().toISOString(),
    byAsin,
    readyAsins,
    mobileReadyAsins,
    mobileMissingAsins,
    incompleteAsins,
    missingInFolderAsins,
    extraFolderAsins
  };
}

function updateFolderSyncUi() {
  const sync = state.folderSync;
  const stateBadge = document.getElementById('folderSyncStateBadge');
  const resultsBox = document.getElementById('folderSyncResults');
  const flaggedBanner = document.getElementById('flaggedWarningBanner');
  const exportBtn = document.getElementById('exportFlaggedBtn');

  const readyCount = sync.readyAsins.length;
  const mobileReadyCount = (sync.mobileReadyAsins || []).length;
  const mobileMissingCount = (sync.mobileMissingAsins || []).length;
  const incompleteCount = sync.incompleteAsins.length;
  const missingCount = sync.missingInFolderAsins.length;
  const extraCount = sync.extraFolderAsins.length;

  const readyCountEl = document.getElementById('publishAllReadyCount');
  if (readyCountEl) readyCountEl.textContent = readyCount;
  const queueReadyEl = document.getElementById('queueReadyCount');
  if (queueReadyEl) queueReadyEl.textContent = readyCount;

  const sbReady = document.getElementById('sidebarReadyCount');
  if (sbReady) sbReady.textContent = sync.synced ? String(readyCount) : '—';
  const sbMissing = document.getElementById('sidebarMissingCount');
  if (sbMissing) sbMissing.textContent = sync.synced ? String(missingCount) : '—';

  const pillReady = document.getElementById('pillFolderReady');
  const pillMobileReady = document.getElementById('pillFolderMobileReady');
  const pillMobileMissing = document.getElementById('pillFolderMobileMissing');
  const pillMissing = document.getElementById('pillFolderMissing');
  const pillIncomplete = document.getElementById('pillFolderIncomplete');
  if (pillReady) {
    pillReady.hidden = !sync.synced;
    document.getElementById('pillFolderReadyCount').textContent = readyCount;
  }
  if (pillMobileReady) {
    pillMobileReady.hidden = !sync.synced || (readyCount === 0 && mobileReadyCount === 0);
    document.getElementById('pillFolderMobileReadyCount').textContent = mobileReadyCount;
  }
  if (pillMobileMissing) {
    pillMobileMissing.hidden = !sync.synced || mobileMissingCount === 0;
    document.getElementById('pillFolderMobileMissingCount').textContent = mobileMissingCount;
  }
  if (pillMissing) {
    pillMissing.hidden = !sync.synced;
    document.getElementById('pillFolderMissingCount').textContent = missingCount;
  }
  if (pillIncomplete) {
    pillIncomplete.hidden = !sync.synced || incompleteCount === 0;
    document.getElementById('pillFolderIncompleteCount').textContent = incompleteCount;
  }

  if (!sync.synced) {
    if (stateBadge) {
      stateBadge.textContent = 'No folder synced';
      stateBadge.className = 'pill-badge pill-hero-status';
    }
    if (resultsBox) resultsBox.hidden = true;
    if (flaggedBanner) flaggedBanner.hidden = true;
    if (exportBtn) exportBtn.hidden = true;
    updateSlideAsinContext();
    return;
  }

  if (stateBadge) {
    const mobBadgeTag = mobileReadyCount > 0 ? ` · ${mobileReadyCount} mobile` : '';
    stateBadge.textContent = `Synced: ${sync.folderName} · ${readyCount} ready${mobBadgeTag}`;
    stateBadge.className = readyCount > 0 ? 'pill-badge pill-approved' : 'pill-badge pill-submitted';
  }

  if (resultsBox) resultsBox.hidden = false;
  document.getElementById('syncReadyCount').textContent = readyCount;
  const syncReadySub = document.getElementById('syncReadySub');
  if (syncReadySub) {
    syncReadySub.textContent = mobileReadyCount > 0
      ? `${mobileReadyCount} also have 7/7 Mobile A+`
      : 'Desktop 7/7 ready (click to filter)';
  }
  document.getElementById('syncIncompleteCount').textContent = incompleteCount;
  document.getElementById('syncMissingCount').textContent = missingCount;
  document.getElementById('syncExtraCount').textContent = extraCount;

  const flaggedTotal = missingCount + incompleteCount;
  if (exportBtn) exportBtn.hidden = flaggedTotal === 0;

  if (flaggedBanner) {
    if (flaggedTotal > 0) {
      flaggedBanner.hidden = false;
      document.getElementById('flaggedWarningTitle').textContent = `${missingCount} ASIN${missingCount === 1 ? '' : 's'} not found in '${sync.folderName}'${incompleteCount ? ` (+${incompleteCount} incomplete)` : ''}`;
      document.getElementById('flaggedWarningMessage').textContent = readyCount > 0
        ? `Flagged listings without all 7 desktop slides will be skipped automatically when you click "Update All Ready (${readyCount})".`
        : 'Add ASIN subfolders with A+1.jpg–A+7.jpg (and optional MobileA+1.jpg–mobileA+7.jpg) to publish.';
    } else {
      flaggedBanner.hidden = true;
    }
  }

  updateSlideAsinContext();
}

async function handlePublishAllReady() {
  if (!state.allListings?.length) {
    showToast('Load catalog listings first before publishing.', 'error');
    return;
  }

  if (!state.folderSync.synced) {
    const pathVal = document.getElementById('catalogHostPathInput')?.value?.trim();
    if (pathVal && !state.isVercel) {
      const ok = await handleSyncAndCheckFolder();
      if (!ok) return;
    } else {
      showToast('Select your A+ folder first so we can verify matching ASINs and flag missing ones.', 'info', 5000);
      document.getElementById('catalogFolderInput')?.click();
      return;
    }
  }

  const readyAsins = state.folderSync.readyAsins || [];
  if (readyAsins.length === 0) {
    showToast('No catalog ASINs have all 7 slides ready in the selected folder.', 'error');
    return;
  }

  const mobileReadyCount = (state.folderSync.mobileReadyAsins || []).length;
  const desktopFallbackCount = Math.max(0, readyAsins.length - mobileReadyCount);
  const skippedCount = (state.folderSync.missingInFolderAsins?.length || 0) + (state.folderSync.incompleteAsins?.length || 0);
  const tier = document.getElementById('queueAplusTier')?.value || 'PREMIUM';
  const modeLabel = state.isSandbox ? 'Sandbox Simulation' : 'Live Amazon SP-API';

  const confirmed = await showConfirmDialog({
    title: `Update ${readyAsins.length} Ready ASIN${readyAsins.length === 1 ? '' : 's'}`,
    message: skippedCount > 0
      ? `Checks Amazon first and updates existing A+ documents in place for the ${readyAsins.length} ready ASINs (creating new only if an ASIN has no A+ on Amazon, shown in the report). ${skippedCount} flagged ASINs missing or incomplete in '${state.folderSync.folderName}' will be skipped.`
      : `Checks Amazon first and updates existing A+ documents in place for all ${readyAsins.length} matched ASINs in '${state.folderSync.folderName}' (creating new only where missing).`,
    confirmLabel: `Update ${readyAsins.length} ASIN${readyAsins.length === 1 ? '' : 's'}`,
    showPublishMode: true,
    meta: [
      { label: 'Ready to Update', value: `${readyAsins.length} ASINs` },
      { label: 'Mobile Assets (7/7)', value: tier === 'PREMIUM' ? `${mobileReadyCount} ASINs (${desktopFallbackCount} desktop fallback)` : 'N/A (Standard A+)' },
      { label: 'Flagged & Skipped', value: `${skippedCount} ASINs` },
      { label: 'A+ Tier', value: tier === 'PREMIUM' ? 'Premium A+' : 'Standard A+' },
      { label: 'Mode', value: modeLabel }
    ]
  });

  if (confirmed) {
    await startBatch(readyAsins, false, { skipMissingFolders: true });
  }
}

function exportFlaggedCsv() {
  const missing = state.folderSync.missingInFolderAsins || [];
  const incomplete = state.folderSync.incompleteAsins || [];
  if (missing.length === 0 && incomplete.length === 0) {
    showToast('No flagged or incomplete ASINs to export.', 'info');
    return;
  }

  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['asin', 'sku', 'title', 'folder_status', 'slides_found', 'missing_slides', 'mobile_slides_found', 'mobile_missing_slides'].join(',')];

  missing.forEach(item => {
    rows.push([
      csvEscape(item.asin),
      csvEscape(item.sku),
      csvEscape(item.title),
      csvEscape('FLAGGED_MISSING_IN_FOLDER'),
      0,
      csvEscape('1, 2, 3, 4, 5, 6, 7'),
      item.mobileSlideCount || 0,
      csvEscape((item.missingMobileSlides || [1, 2, 3, 4, 5, 6, 7]).join(', '))
    ].join(','));
  });

  incomplete.forEach(item => {
    rows.push([
      csvEscape(item.asin),
      csvEscape(item.sku),
      csvEscape(item.title),
      csvEscape('INCOMPLETE_SLIDES'),
      item.slideCount || 0,
      csvEscape((item.missingSlides || []).join(', ')),
      item.mobileSlideCount || 0,
      csvEscape((item.missingMobileSlides || [1, 2, 3, 4, 5, 6, 7]).join(', '))
    ].join(','));
  });

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().split('T')[0];
  a.href = url;
  a.download = `flagged_aplus_asins_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`Exported ${missing.length + incomplete.length} flagged ASIN rows.`, 'success');
}

function openExtraFoldersModal() {
  const extras = state.folderSync.extraFolderAsins || [];
  const listEl = document.getElementById('extraAsinsList');
  const descEl = document.getElementById('extraFoldersDesc');
  const importBtn = document.getElementById('importExtraFoldersBtn');
  if (!listEl) return;

  listEl.replaceChildren();
  if (extras.length === 0) {
    descEl.textContent = 'Every ASIN folder found in the selected directory is already present on your dashboard catalog.';
    if (importBtn) importBtn.hidden = true;
  } else {
    descEl.textContent = `Found ${extras.length} ASIN folder${extras.length === 1 ? '' : 's'} inside '${state.folderSync.folderName}' not currently listed in your dashboard catalog.`;
    if (importBtn) importBtn.hidden = false;
    extras.slice(0, 200).forEach(entry => {
      const row = document.createElement('div');
      row.className = 'extra-asin-row';
      const code = document.createElement('span');
      code.className = 'asin-code';
      code.textContent = entry.asin;
      const badge = document.createElement('span');
      badge.className = `pill-badge ${entry.slideCount === 7 ? 'pill-approved' : 'pill-submitted'}`;
      const mobNote = entry.mobileSlideCount > 0 ? ` · ${entry.mobileSlideCount}/7 mobile` : '';
      badge.textContent = `${entry.slideCount}/7 desktop${mobNote}`;
      row.append(code, badge);
      listEl.append(row);
    });
  }

  openModal('extraFoldersModal');
}

function applyStatusFilter(filterValue) {
  state.currentFilter = filterValue;
  state.currentPage = 1;
  state.selectedAsins.clear();
  document.querySelectorAll('.pill-btn').forEach(b => {
    b.classList.toggle('active', b.getAttribute('data-filter') === filterValue);
  });
  paginateAndRenderClientListings();
  updateSelectedCounter();
}

// ==========================================================================
// 3. Fetch Listings & Render Catalog Grid
// ==========================================================================
function mergeCachedVercelStatuses(serverItems) {
  const cleanServer = dedupeListingsByAsin(serverItems);
  let cachedList = [];
  try {
    const raw = localStorage.getItem('aplus_cached_listings');
    if (raw) cachedList = JSON.parse(raw);
  } catch (_) {
    return cleanServer;
  }
  if (!Array.isArray(cachedList) || cachedList.length === 0) return cleanServer;

  const cleanCached = dedupeListingsByAsin(cachedList);
  const source = getCatalogSource();

  // When the user explicitly synced from OMS DB, Amazon SP-API, or CSV import,
  // treat that catalog as authoritative instead of re-injecting bundled default listings.json rows.
  if (['db', 'amazon', 'import'].includes(source)) {
    const serverByAsin = new Map(cleanServer.map(item => [item.asin, item]));
    return cleanCached.map(cached => {
      const srv = serverByAsin.get(cached.asin);
      if (!srv) return cached;
      const srvRich = Boolean(srv.liveOnAmazon) || (srv.status && srv.status !== 'DRAFT') || Boolean(srv.contentReferenceKey);
      const cachedUntouched = (!cached.status || cached.status === 'DRAFT') && !cached.liveOnAmazon && !cached.contentReferenceKey;
      if (srvRich && cachedUntouched) {
        return {
          ...cached,
          status: srv.status || cached.status,
          liveOnAmazon: Boolean(srv.liveOnAmazon),
          contentReferenceKey: srv.contentReferenceKey || cached.contentReferenceKey,
          contentDocumentName: srv.contentDocumentName || cached.contentDocumentName,
          templateType: srv.templateType || cached.templateType,
          lastUpdated: srv.lastUpdated || cached.lastUpdated,
          auditTimestamp: srv.auditTimestamp || cached.auditTimestamp,
          moderationErrors: srv.liveOnAmazon ? [] : (srv.moderationErrors || cached.moderationErrors),
          moderationWarnings: srv.moderationWarnings || cached.moderationWarnings,
          mobilePublished: srv.mobilePublished ?? cached.mobilePublished,
          mobileSlideCount: srv.mobileSlideCount ?? cached.mobileSlideCount
        };
      }
      return cached;
    });
  }

  const cachedByAsin = new Map();
  for (const c of cleanCached) {
    const key = String(c?.asin || '').trim().toUpperCase();
    if (!key) continue;
    const isRich = Boolean(c.liveOnAmazon) || (c.status && c.status !== 'DRAFT') || Boolean(c.contentReferenceKey) || Boolean(c.auditTimestamp);
    if (!isRich) continue;
    const prev = cachedByAsin.get(key);
    if (!prev || (c.liveOnAmazon && !prev.liveOnAmazon)) {
      cachedByAsin.set(key, c);
    }
  }

  return cleanServer.map(item => {
    const key = String(item?.asin || '').trim().toUpperCase();
    const cached = cachedByAsin.get(key);
    if (!cached) return item;

    const serverIsUntouched = (!item.status || item.status === 'DRAFT') && !item.liveOnAmazon && !item.contentReferenceKey;
    if (!serverIsUntouched) return item;

    return {
      ...item,
      status: cached.status || item.status,
      liveOnAmazon: Boolean(cached.liveOnAmazon),
      contentReferenceKey: cached.contentReferenceKey || item.contentReferenceKey,
      contentDocumentName: cached.contentDocumentName || item.contentDocumentName,
      templateType: cached.templateType || item.templateType,
      lastUpdated: cached.lastUpdated || item.lastUpdated,
      auditTimestamp: cached.auditTimestamp || item.auditTimestamp,
      moderationErrors: cached.liveOnAmazon ? [] : (cached.moderationErrors || item.moderationErrors),
      moderationWarnings: cached.moderationWarnings || item.moderationWarnings,
      mobilePublished: cached.mobilePublished ?? item.mobilePublished,
      mobileSlideCount: cached.mobileSlideCount ?? item.mobileSlideCount
    };
  });
}

async function fetchListings() {
  state.catalogStatus = state.allListings?.length ? 'stale' : 'loading';
  setCatalogStatus(state.catalogStatus, state.allListings?.length ? 'Saved catalog · refreshing' : 'Loading catalog…');

  try {
    const res = await fetch('/api/listings?all=true');
    if (!res.ok) throw new Error(`Catalog request failed (${res.status})`);
    const data = await res.json();
    if (!data || !Array.isArray(data.items)) throw new Error('Catalog response was invalid');

    if (data.isVercel) state.isVercel = true;

    let items = dedupeListingsByAsin(data.items);
    if (state.isVercel) {
      let cleared = false;
      try { cleared = localStorage.getItem(STORAGE_KEYS.CATALOG_CLEARED) === '1'; } catch (_) {}
      items = (cleared || getCatalogSource() === 'cleared') ? [] : mergeCachedVercelStatuses(data.items);
    }

    state.allListings = items;
    state.catalogStatus = 'ready';
    state.selectedAsins.clear();
    saveCatalogCache(state.allListings);
    setCatalogStatus('ready', state.allListings.length ? 'Catalog loaded' : 'Catalog is empty');
    populateAsinDatalist();

    if (state.browserFolder?.asins?.size > 0 || state.browserFolder?.mobileAsins?.size > 0) {
      recomputeBrowserFolderSync();
      updateFolderSyncUi();
    }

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

function populateAsinDatalist() {
  const list = document.getElementById('catalogAsinDatalist');
  if (!list) return;
  list.replaceChildren();
  const seen = new Set();
  for (const item of state.allListings || []) {
    const asin = String(item.asin || '').trim().toUpperCase();
    if (!asin || seen.has(asin)) continue;
    seen.add(asin);
    const opt = document.createElement('option');
    opt.value = asin;
    opt.label = `${item.sku ? `${item.sku} · ` : ''}${String(item.title || '').slice(0, 55)}`;
    list.append(opt);
  }
}

function setCatalogStatus(status, message) {
  const badge = document.getElementById('catalogLoadStatus');
  if (!badge) return;
  badge.dataset.state = status;
  badge.textContent = message;
}

function getFolderInfoForAsin(asin) {
  const clean = String(asin || '').trim().toUpperCase();
  if (state.folderSync.synced) {
    return state.folderSync.byAsin.get(clean) || {
      status: 'MISSING',
      slideCount: 0,
      missingSlides: [1, 2, 3, 4, 5, 6, 7],
      mobileSlideCount: 0,
      missingMobileSlides: [1, 2, 3, 4, 5, 6, 7],
      hasMobileReady: false
    };
  }
  const browserSlides = state.browserFolder?.asins?.get(clean);
  const browserMobile = state.browserFolder?.mobileAsins?.get(clean);
  if ((browserSlides && browserSlides.size > 0) || (browserMobile && browserMobile.size > 0)) {
    const deskCount = browserSlides?.size || 0;
    const mobCount = browserMobile?.size || 0;
    return {
      status: deskCount === 7 ? 'READY' : (deskCount > 0 ? 'INCOMPLETE' : 'MISSING'),
      slideCount: deskCount,
      missingSlides: [],
      mobileSlideCount: mobCount,
      missingMobileSlides: [],
      hasMobileReady: mobCount === 7
    };
  }
  return null;
}

function paginateAndRenderClientListings() {
  let list = state.allListings || [];

  // Filter by status or folder sync state
  if (state.currentFilter && state.currentFilter !== 'ALL') {
    if (state.currentFilter === 'FOLDER_READY') {
      list = list.filter(item => getFolderInfoForAsin(item.asin)?.status === 'READY');
    } else if (state.currentFilter === 'FOLDER_MOBILE_READY') {
      list = list.filter(item => {
        const f = getFolderInfoForAsin(item.asin);
        return Boolean(f?.status === 'READY' && f?.hasMobileReady);
      });
    } else if (state.currentFilter === 'FOLDER_MOBILE_MISSING') {
      list = list.filter(item => {
        const f = getFolderInfoForAsin(item.asin);
        return Boolean(f?.status === 'READY' && !f?.hasMobileReady);
      });
    } else if (state.currentFilter === 'FOLDER_MISSING') {
      list = list.filter(item => getFolderInfoForAsin(item.asin)?.status === 'MISSING');
    } else if (state.currentFilter === 'FOLDER_INCOMPLETE') {
      list = list.filter(item => getFolderInfoForAsin(item.asin)?.status === 'INCOMPLETE');
    } else if (state.currentFilter === 'APPROVED') {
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
  const failedCount = all.filter(l => l.status === 'FAILED').length;
  const draftCount = all.filter(l => (l.status === 'DRAFT' || !l.status) && !l.liveOnAmazon).length;

  const metrics = {
    total: all.length,
    approved: approvedCount,
    submitted: submittedCount,
    rejected: rejectedCount,
    failed: failedCount,
    draft: draftCount,
    liveOnAmazon: liveCount
  };
  updateKpis(metrics);

  const retryBtn = document.getElementById('retryFailedBtn');
  if (retryBtn) {
    retryBtn.hidden = failedCount === 0;
    const badge = document.getElementById('failedCountBadge');
    if (badge) badge.textContent = failedCount;
  }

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
  document.getElementById('kpiDraft').textContent = metrics.draft;

  const missingFlagCount = state.folderSync.synced ? (state.folderSync.missingInFolderAsins?.length || 0) : 0;
  const errTotal = (metrics.rejected || 0) + (metrics.failed || 0);
  document.getElementById('kpiErrors').textContent = state.folderSync.synced && missingFlagCount > 0
    ? `${errTotal} / ${missingFlagCount}`
    : errTotal;

  const errFoot = document.getElementById('kpiErrorsFoot');
  if (errFoot) {
    errFoot.textContent = state.folderSync.synced && missingFlagCount > 0
      ? `${errTotal} errors · ${missingFlagCount} flagged missing`
      : 'Rejected or failed listings';
  }

  const pillAll = document.getElementById('pillAllCount');
  if (pillAll) pillAll.textContent = metrics.total;
  const navCount = document.getElementById('navCatalogCount');
  if (navCount) navCount.textContent = metrics.total;

  const dlCount = document.getElementById('downloadAllCount');
  if (dlCount) dlCount.textContent = metrics.total;
  const dlBtn = document.getElementById('downloadAllListingsBtn');
  if (dlBtn) dlBtn.disabled = metrics.total === 0;
  const dlSettingsBtn = document.getElementById('downloadAllSettingsBtn');
  if (dlSettingsBtn) dlSettingsBtn.disabled = metrics.total === 0;

  const livePct = metrics.total > 0 ? (((metrics.liveOnAmazon ?? 0) / metrics.total) * 100).toFixed(1) : 0;
  document.getElementById('kpiLivePercent').textContent = `${livePct}% verified live`;
}

function exportAllListingsCsv() {
  const listings = Array.isArray(state.allListings) ? state.allListings : [];
  if (listings.length === 0) {
    showToast('No catalog listings available to download.', 'info');
    return;
  }

  const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'asin',
    'sku',
    'title',
    'category',
    'status',
    'live_on_amazon',
    'listing_status',
    'template_type',
    'content_reference_key',
    'folder_status',
    'desktop_slides',
    'mobile_slides',
    'last_updated',
    'audit_timestamp',
    'warnings_or_errors'
  ];
  const rows = [headers.join(',')];

  for (const item of listings) {
    const asin = String(item.asin || '').trim().toUpperCase();
    const folderInfo = getFolderInfoForAsin(asin);
    const folderStatus = folderInfo ? folderInfo.status : 'NOT_CHECKED';
    const desktopSlides = folderInfo ? (folderInfo.slideCount ?? 0) : (Number(item.slideCount) || 0);
    const mobileSlides = folderInfo ? (folderInfo.mobileSlideCount ?? 0) : (Number(item.mobileSlideCount) || 0);

    const issues = [];
    if (item.lastPublishError) issues.push(item.lastPublishError);
    if (Array.isArray(item.moderationErrors) && item.moderationErrors.length) issues.push(...item.moderationErrors);
    if (Array.isArray(item.moderationWarnings) && item.moderationWarnings.length) issues.push(...item.moderationWarnings);

    rows.push([
      csvEscape(asin),
      csvEscape(item.sku || ''),
      csvEscape(item.title || ''),
      csvEscape(item.category || ''),
      csvEscape(item.status || 'DRAFT'),
      item.liveOnAmazon ? 'YES' : 'NO',
      csvEscape(item.listingStatus || ''),
      csvEscape(item.templateType || ''),
      csvEscape(item.contentReferenceKey || ''),
      csvEscape(folderStatus),
      desktopSlides,
      mobileSlides,
      csvEscape(item.lastUpdated || ''),
      csvEscape(item.auditTimestamp || ''),
      csvEscape(issues.join(' | '))
    ].join(','));
  }

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().split('T')[0];
  a.href = url;
  a.download = `all_aplus_listings_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`Downloaded ${listings.length} listing${listings.length === 1 ? '' : 's'} to CSV.`, 'success');
}

function renderTable(items) {
  const tbody = document.getElementById('listingsTableBody');
  tbody.replaceChildren();
  const rows = Array.isArray(items) ? items : [];
  const catalog = state.allListings || [];

  const renderEmptyState = (title, description, actionLabel, action) => {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 10;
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
      const title = state.searchQuery ? 'No matching listings' : 'No listings in this filter';
      const description = state.searchQuery
        ? 'Try a different ASIN, SKU, or product title.'
        : 'Change the status filter to see listings in other states.';
      renderEmptyState(title, description, 'Show all listings', () => {
        state.searchQuery = '';
        document.getElementById('searchInput').value = '';
        applyStatusFilter('ALL');
      });
    }
    const selectAll = document.getElementById('selectAllCheckbox');
    selectAll.checked = false;
    selectAll.indeterminate = false;
    updateSelectedCounter();
    return;
  }

  rows.forEach(item => {
    const asin = String(item.asin || '').trim();
    const upperAsin = asin.toUpperCase();
    const sku = String(item.sku || '—');
    const title = String(item.title || 'Untitled listing');
    const folderInfo = getFolderInfoForAsin(upperAsin);

    const row = document.createElement('tr');
    if (folderInfo?.status === 'MISSING') row.classList.add('row-flagged');
    else if (folderInfo?.status === 'READY') row.classList.add('row-ready');

    // 1. Checkbox
    const selectCell = document.createElement('td');
    selectCell.className = 'cell-check';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'row-checkbox';
    checkbox.dataset.asin = upperAsin;
    checkbox.checked = state.selectedAsins.has(upperAsin);
    checkbox.setAttribute('aria-label', `Select ${asin || 'listing'}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) state.selectedAsins.add(upperAsin);
      else state.selectedAsins.delete(upperAsin);
      updateSelectedCounter();
    });
    selectCell.append(checkbox);
    row.append(selectCell);

    // 2. ASIN
    const asinCell = document.createElement('td');
    asinCell.className = 'cell-asin';
    asinCell.dataset.label = 'ASIN';
    if (ASIN_REGEX.test(upperAsin) && state.amazonHost) {
      const link = document.createElement('a');
      link.className = 'asin-code';
      link.href = `https://www.${state.amazonHost}/dp/${encodeURIComponent(upperAsin)}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = 'View product page on Amazon';
      link.textContent = `${upperAsin} ↗`;
      asinCell.append(link);
    } else {
      const span = document.createElement('span');
      span.className = 'asin-code';
      span.textContent = upperAsin || '—';
      asinCell.append(span);
    }
    row.append(asinCell);

    // 3. SKU
    const skuCell = document.createElement('td');
    skuCell.className = 'cell-sku';
    skuCell.dataset.label = 'SKU';
    const skuLabel = document.createElement('span');
    skuLabel.className = 'sku-code';
    skuLabel.textContent = sku;
    skuLabel.title = sku;
    skuCell.append(skuLabel);
    row.append(skuCell);

    // 4. Title
    const titleCell = document.createElement('td');
    titleCell.className = 'cell-title';
    titleCell.dataset.label = 'Product Title';
    const titleLabel = document.createElement('div');
    titleLabel.className = 'product-cell';
    titleLabel.title = title;
    titleLabel.textContent = title;
    titleCell.append(titleLabel);
    row.append(titleCell);

    // 5. Folder Assets Status
    const folderCell = document.createElement('td');
    folderCell.className = 'cell-folder';
    folderCell.dataset.label = 'Folder Assets';
    const folderBadge = document.createElement('span');
    folderBadge.className = 'pill-badge';
    const mobileCount = Number(folderInfo?.mobileSlideCount || 0);
    const hasMobileReady = Boolean(folderInfo?.hasMobileReady || mobileCount === 7);

    if (folderInfo?.status === 'READY') {
      folderBadge.classList.add('pill-approved');
      folderBadge.textContent = hasMobileReady
        ? '✓ 7/7 + Mobile'
        : (mobileCount > 0 ? `✓ 7/7 (+${mobileCount}M)` : '✓ Ready (7/7)');
      folderBadge.title = hasMobileReady
        ? 'All 7 desktop + 7 mobile slide files matched in selected folder'
        : (mobileCount > 0
          ? `7 desktop slides + ${mobileCount}/7 mobile slides matched (missing mobile: ${(folderInfo.missingMobileSlides || []).join(', ')})`
          : 'All 7 desktop slide files matched in selected folder');
    } else if (folderInfo?.status === 'INCOMPLETE') {
      folderBadge.classList.add('pill-submitted');
      const mobNote = mobileCount > 0 ? ` · ${mobileCount}M` : '';
      folderBadge.textContent = `⚠ ${folderInfo.slideCount}/7${mobNote}`;
      const missingParts = [];
      if (folderInfo.missingSlides?.length) missingParts.push(`Desktop missing: ${folderInfo.missingSlides.join(', ')}`);
      if (mobileCount > 0 && folderInfo.missingMobileSlides?.length) missingParts.push(`Mobile missing: ${folderInfo.missingMobileSlides.join(', ')}`);
      folderBadge.title = missingParts.length ? missingParts.join(' | ') : 'Incomplete slide folder';
    } else if (folderInfo?.status === 'MISSING') {
      folderBadge.classList.add('pill-danger');
      folderBadge.textContent = mobileCount > 0 ? `⚑ No desktop (${mobileCount}M)` : '⚑ Missing in folder';
      folderBadge.title = mobileCount > 0
        ? `Desktop slides missing; ${mobileCount}/7 mobile slides found`
        : 'Flagged: ASIN folder not found in selected A+ directory';
    } else {
      folderBadge.classList.add('pill-draft');
      folderBadge.textContent = 'Not checked';
      folderBadge.title = 'Click "Select A+ Folder" or "Sync & Check All" to verify';
    }
    folderCell.append(folderBadge);
    row.append(folderCell);

    // 6. Layout
    const layoutCell = document.createElement('td');
    layoutCell.className = 'cell-layout';
    layoutCell.dataset.label = 'Layout';
    const browserSlides = state.browserFolder?.asins?.get(upperAsin);
    const browserMobileSlides = state.browserFolder?.mobileAsins?.get(upperAsin);
    const deskCount = folderInfo?.slideCount || browserSlides?.size || 0;
    const mobLayoutCount = folderInfo ? mobileCount : (browserMobileSlides?.size || 0);
    if (deskCount > 0 || mobLayoutCount > 0) {
      layoutCell.textContent = mobLayoutCount > 0 ? `${deskCount}D + ${mobLayoutCount}M` : `${deskCount} slides`;
    } else if (Number(item.slideCount) > 0) {
      const mobPub = Number(item.mobileSlideCount) > 0 ? ` + ${item.mobileSlideCount}M` : '';
      layoutCell.textContent = `${item.slideCount} modules${mobPub}`;
    } else {
      layoutCell.textContent = '—';
    }
    row.append(layoutCell);

    // 7. Amazon Status
    const normalizedStatus = String(item.status || '').toUpperCase();
    const statusCell = document.createElement('td');
    statusCell.className = 'cell-status';
    statusCell.dataset.label = 'Status';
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

    // 8. Live Status
    const liveCell = document.createElement('td');
    liveCell.className = 'cell-live';
    liveCell.dataset.label = 'Live Status';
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

    // 9. Moderation / Errors
    const moderationCell = document.createElement('td');
    moderationCell.className = 'cell-errors';
    moderationCell.dataset.label = 'Moderation';
    const errors = Array.isArray(item.moderationErrors) ? item.moderationErrors : [];
    const warnings = Array.isArray(item.moderationWarnings) ? item.moderationWarnings : [];
    const publishError = item.lastPublishError ? [String(item.lastPublishError)] : [];
    const issueDetails = publishError.length ? publishError : errors;
    if (issueDetails.length) {
      const errorsButton = document.createElement('button');
      errorsButton.type = 'button';
      errorsButton.className = 'btn btn-xs btn-danger view-errors-btn';
      errorsButton.textContent = publishError.length ? 'View error' : `Errors (${errors.length})`;
      errorsButton.addEventListener('click', () => openErrorModal(item, publishError.length ? 'Publication failed' : 'Moderation feedback'));
      moderationCell.append(errorsButton);
    } else if (warnings.length) {
      moderationCell.textContent = `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`;
      moderationCell.classList.add('moderation-warning');
    } else {
      moderationCell.textContent = normalizedStatus === 'REJECTED' ? 'Details unavailable' : '—';
    }
    row.append(moderationCell);

    // 10. Row Actions
    const actionsCell = document.createElement('td');
    actionsCell.className = 'cell-actions';
    actionsCell.dataset.label = 'Actions';
    const actions = document.createElement('div');
    actions.className = 'row-actions';

    const slidesButton = document.createElement('button');
    slidesButton.type = 'button';
    slidesButton.className = 'btn btn-xs btn-outline';
    slidesButton.textContent = 'Slides';
    slidesButton.title = `Open Slide manager for ${upperAsin}`;
    slidesButton.addEventListener('click', () => openAsinInSlideManager(upperAsin));

    const auditButton = document.createElement('button');
    auditButton.type = 'button';
    auditButton.className = 'btn btn-xs btn-secondary audit-asin-btn';
    auditButton.dataset.asin = upperAsin;
    auditButton.textContent = 'Audit';
    auditButton.title = 'Check live status';
    auditButton.disabled = state.isSandbox !== false || !state.spApiConfigured;
    if (state.isSandbox !== false) auditButton.title = state.isSandbox ? 'Live status audits are unavailable in Sandbox mode' : 'Checking API mode';
    else if (!state.spApiConfigured) auditButton.title = 'Configure SP-API credentials before auditing';
    auditButton.addEventListener('click', () => auditListing(upperAsin, auditButton));

    const publishButton = document.createElement('button');
    publishButton.type = 'button';
    publishButton.className = 'btn btn-xs btn-primary update-single-btn';
    publishButton.dataset.asin = upperAsin;
    publishButton.textContent = 'Update';
    publishButton.title = isValidRealRefKey(item.contentReferenceKey)
      ? `Update existing Amazon A+ (${item.contentReferenceKey}) in place`
      : 'Check Amazon & update existing A+ (or create new if missing)';
    publishButton.addEventListener('click', async () => {
      const hasKnown = isValidRealRefKey(item.contentReferenceKey) || Boolean(item.liveOnAmazon);
      const confirmed = await showConfirmDialog({
        title: `Update ${upperAsin}`,
        message: hasKnown
          ? `Update the existing A+ content for ${upperAsin} (${sku}) on Amazon without creating a duplicate project.`
          : `Check Amazon for existing A+ content on ${upperAsin} (${sku}): updates in place if found, or creates a new one if missing.`,
        confirmLabel: `Update ${upperAsin}`,
        showPublishMode: true,
        meta: [
          { label: 'Target ASIN', value: upperAsin },
          { label: 'Current Ref Key', value: item.contentReferenceKey || 'Will check Amazon' },
          { label: 'Mode', value: state.isSandbox ? 'Sandbox Simulation' : 'Live Amazon SP-API' }
        ]
      });
      if (confirmed) {
        await startBatch([upperAsin]);
      }
    });

    actions.append(slidesButton, auditButton, publishButton);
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

async function openAsinInSlideManager(asin) {
  const cleanAsin = String(asin || '').trim().toUpperCase();
  const asinInput = document.getElementById('slideManagerAsinInput');
  if (asinInput) {
    asinInput.value = cleanAsin;
    state.assetTargetAsin = cleanAsin;
    clearSlideSlotPreviews();
  }
  updateSlideAsinContext();
  switchTab('slides-tab');

  if (ASIN_REGEX.test(cleanAsin)) {
    if (state.browserFolder?.asins?.has(cleanAsin) || state.browserFolder?.mobileAsins?.has(cleanAsin)) {
      await loadAsinSlidesFromBrowserFolder(cleanAsin);
    } else if (!state.isVercel) {
      document.getElementById('loadLocalSlidesBtn')?.click();
    }
  }
}

function updateSlideAsinContext() {
  const bar = document.getElementById('slideAsinContextBar');
  const asin = document.getElementById('slideManagerAsinInput')?.value?.trim().toUpperCase() || '';
  if (!bar) return;

  if (!asin) {
    bar.hidden = true;
    return;
  }

  const item = (state.allListings || []).find(l => String(l.asin || '').trim().toUpperCase() === asin);
  const folderInfo = getFolderInfoForAsin(asin);
  const mobCount = folderInfo?.mobileSlideCount || 0;
  const mobTag = folderInfo?.hasMobileReady
    ? ' + 7/7 Mobile'
    : (mobCount > 0 ? ` + ${mobCount}/7 Mobile` : '');

  bar.hidden = false;
  document.getElementById('slideContextTitle').textContent = item?.title || `ASIN ${asin}`;
  document.getElementById('slideContextMeta').textContent = item ? `${asin} · SKU: ${item.sku || '—'} · Status: ${item.status || 'DRAFT'}` : `${asin} · Not in loaded catalog`;

  const badge = document.getElementById('slideContextFolderBadge');
  if (folderInfo?.status === 'READY') {
    badge.className = 'pill-badge pill-approved';
    badge.textContent = `✓ Desktop 7/7${mobTag}`;
  } else if (folderInfo?.status === 'INCOMPLETE') {
    badge.className = 'pill-badge pill-submitted';
    badge.textContent = `⚠ Incomplete (${folderInfo.slideCount}/7${mobTag})`;
  } else if (folderInfo?.status === 'MISSING') {
    badge.className = 'pill-badge pill-danger';
    badge.textContent = mobCount > 0 ? `⚑ Desktop missing (${mobCount}/7 Mobile)` : '⚑ Missing in folder';
  } else {
    badge.className = 'pill-badge pill-draft';
    badge.textContent = 'Folder not synced';
  }
}

async function auditListing(asin, button) {
  const originalLabel = button.textContent;
  button.textContent = 'Checking…';
  button.disabled = true;
  try {
    const activeCreds = getEffectiveSpapiPayload();
    const res = await fetch('/api/audit-asin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        asin,
        credentials: activeCreds
      })
    });
    const result = await res.json();
    if (!res.ok || !result.success) throw new Error(result.error || result.message || 'Audit request failed');

    const auditTs = result.auditTimestamp || new Date().toISOString();
    (state.allListings || []).forEach(entry => {
      if ((entry.asin || '').toUpperCase() !== asin.toUpperCase()) return;
      entry.liveOnAmazon = Boolean(result.isLive);
      if (result.isLive) {
        entry.status = 'APPROVED';
        entry.moderationErrors = [];
      }
      entry.auditTimestamp = auditTs;
    });
    try { localStorage.setItem('aplus_cached_listings', JSON.stringify(state.allListings)); } catch (_) {}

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
  if (batchBtn) batchBtn.disabled = count === 0 || state.clientBatchRunning;
  const auditBtn = document.getElementById('auditSelectedBtn');
  if (auditBtn) auditBtn.disabled = count === 0 || state.isSandbox !== false || !state.spApiConfigured;

  const floatingBar = document.getElementById('floatingBulkBar');
  if (floatingBar) {
    floatingBar.hidden = count === 0 || state.activeTab !== 'listings-tab';
    const fCount = document.getElementById('floatingSelectedCount');
    if (fCount) fCount.textContent = count;
    const fPush = document.getElementById('floatingPushBtn');
    if (fPush) fPush.disabled = count === 0 || state.clientBatchRunning;
    const fAudit = document.getElementById('floatingAuditBtn');
    if (fAudit) fAudit.disabled = count === 0 || state.isSandbox !== false || !state.spApiConfigured;
  }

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
  let searchTimeout = null;
  document.getElementById('searchInput').addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      state.searchQuery = e.target.value.trim();
      state.currentPage = 1;
      state.selectedAsins.clear();
      paginateAndRenderClientListings();
      updateSelectedCounter();
    }, 260);
  });

  document.getElementById('pageSizeSelect')?.addEventListener('change', (e) => {
    const nextSize = parseInt(e.target.value, 10) || 50;
    state.limit = nextSize;
    state.currentPage = 1;
    state.selectedAsins.clear();
    paginateAndRenderClientListings();
    updateSelectedCounter();
  });

  document.getElementById('floatingPushBtn')?.addEventListener('click', () => {
    document.getElementById('batchSelectedBtn')?.click();
  });
  document.getElementById('floatingAuditBtn')?.addEventListener('click', () => {
    document.getElementById('auditSelectedBtn')?.click();
  });
  document.getElementById('floatingClearSelBtn')?.addEventListener('click', () => {
    state.selectedAsins.clear();
    document.querySelectorAll('#listingsTableBody .row-checkbox').forEach(cb => { cb.checked = false; });
    updateSelectedCounter();
  });

  document.querySelectorAll('.pill-btn[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      applyStatusFilter(btn.getAttribute('data-filter'));
    });
  });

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

  document.getElementById('prevPageBtn').addEventListener('click', () => {
    if (state.currentPage > 1) {
      state.currentPage--;
      state.selectedAsins.clear();
      paginateAndRenderClientListings();
      updateSelectedCounter();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('nextPageBtn').addEventListener('click', () => {
    if (state.currentPage < state.totalPages) {
      state.currentPage++;
      state.selectedAsins.clear();
      paginateAndRenderClientListings();
      updateSelectedCounter();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  document.getElementById('batchSelectedBtn').addEventListener('click', async () => {
    const asins = Array.from(state.selectedAsins);
    if (asins.length === 0) {
      showToast('Select at least one catalog listing first.', 'error');
      return;
    }
    const confirmed = await showConfirmDialog({
      title: `Update ${asins.length} Selected ASIN${asins.length === 1 ? '' : 's'}`,
      message: `Check Amazon for each selected ASIN: existing A+ documents will be updated in place without creating duplicates, and any ASIN missing from Amazon will have a new A+ created & flagged in the report.`,
      confirmLabel: `Update ${asins.length} Selected`,
      showPublishMode: true,
      meta: [
        { label: 'Selected ASINs', value: String(asins.length) },
        { label: 'Mode', value: state.isSandbox ? 'Sandbox Simulation' : 'Live Amazon SP-API' }
      ]
    });
    if (confirmed) {
      await startBatch(asins);
    }
  });

  document.getElementById('retryFailedBtn')?.addEventListener('click', async () => {
    const failedAsins = Array.from(new Set(
      (state.allListings || [])
        .filter(l => String(l.status || '').toUpperCase() === 'FAILED' && ASIN_REGEX.test(String(l.asin || '').trim()))
        .map(l => String(l.asin).trim().toUpperCase())
    ));
    if (!failedAsins.length) return showToast('No failed ASINs found to retry.', 'info');
    const confirmed = await showConfirmDialog({
      title: `Retry ${failedAsins.length} Failed ASIN${failedAsins.length === 1 ? '' : 's'}`,
      message: `Re-queue all ${failedAsins.length} failed listings (updates existing A+ on Amazon or creates new where missing).`,
      confirmLabel: `Retry ${failedAsins.length} ASINs`,
      showPublishMode: true,
      meta: [
        { label: 'Failed ASINs', value: String(failedAsins.length) },
        { label: 'Mode', value: state.isSandbox ? 'Sandbox Simulation' : 'Live Amazon SP-API' }
      ]
    });
    if (confirmed) {
      await startBatch(failedAsins);
    }
  });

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
      const activeCreds = getEffectiveSpapiPayload();
      for (let i = 0; i < asins.length; i++) {
        const asin = asins[i];
        auditSelectedBtn.textContent = `Checking ${i + 1}/${asins.length}`;

        try {
          const res = await fetch('/api/audit-asin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              asin,
              credentials: activeCreds
            })
          });
          const result = await res.json();
          if (res.ok && result && result.success) {
            auditedCount++;
            if (result.isLive) liveCount++;
            const auditTs = result.auditTimestamp || new Date().toISOString();
            (state.allListings || []).forEach(it => {
              if ((it.asin || '').toUpperCase() !== asin.toUpperCase()) return;
              it.liveOnAmazon = Boolean(result.isLive);
              if (result.isLive) {
                it.status = 'APPROVED';
                it.moderationErrors = [];
              }
              it.auditTimestamp = auditTs;
            });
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

  document.getElementById('openSkuAsinUploadBtn')?.addEventListener('click', () => {
    openModal('skuAsinUploadModal');
  });

  document.getElementById('downloadAllListingsBtn')?.addEventListener('click', exportAllListingsCsv);
  document.getElementById('downloadAllSettingsBtn')?.addEventListener('click', exportAllListingsCsv);

  document.getElementById('downloadCsvBtn')?.addEventListener('click', () => {
    window.location.href = '/api/download-sku-asin-template';
  });

  const clearBtn = document.getElementById('clearListingsBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      const confirmed = await showConfirmDialog({
        title: 'Clear catalog listings',
        message: 'Clear every listing from this application catalog? You can reload from the OMS database or import a CSV file later.',
        confirmLabel: 'Clear catalog',
        meta: [
          { label: 'Current Listings', value: String(state.allListings?.length || 0) }
        ]
      });
      if (!confirmed) return;

      clearBtn.disabled = true;
      try {
        const res = await fetch('/api/clear-listings', { method: 'POST' });
        const result = await res.json();
        if (!res.ok || !result.success) throw new Error(result.message || 'The server could not clear the catalog.');
        state.allListings = [];
        state.loadedItems = [];
        state.selectedAsins.clear();
        state.catalogStatus = 'ready';
        try {
          localStorage.setItem(STORAGE_KEYS.CATALOG_CLEARED, '1');
        } catch (_) {}
        saveCatalogCache([], 'cleared');
        setCatalogStatus('ready', 'Catalog is empty');
        populateAsinDatalist();
        if (state.browserFolder?.asins?.size > 0 || state.browserFolder?.mobileAsins?.size > 0) recomputeBrowserFolderSync();
        else state.folderSync.synced = false;
        updateFolderSyncUi();
        renderTable([]);
        renderPagination(0, 1, 0);
        updateKpis({ total: 0, approved: 0, submitted: 0, rejected: 0, failed: 0, draft: 0, liveOnAmazon: 0 });
        updateSelectedCounter();
        showToast('Catalog cleared.', 'success');
      } catch (err) {
        showToast(`Could not clear the catalog: ${err.message}`, 'error');
      } finally {
        clearBtn.disabled = false;
      }
    });
  }
}

// ==========================================================================
// 4. 7-Slide Manager & Dropzones
// ==========================================================================
function clearSlideSlotPreviews(nextAsin = null) {
  state.uploadedSlides = {};
  state.localSlides = {};
  state.uploadedSlidesAsin = nextAsin || null;
  state.localSlidesAsin = null;
  state.uploadedMobileSlides = {};
  state.localMobileSlides = {};
  state.uploadedMobileSlidesAsin = nextAsin || null;
  state.localMobileSlidesAsin = null;
  for (let index = 1; index <= 7; index++) {
    const preview = document.getElementById(`preview${index}`);
    if (preview) renderSlidePreview(preview, '', 'No image selected', 'Choose a file or drop it here');
    const mobilePreview = document.getElementById(`mobilePreview${index}`);
    if (mobilePreview) renderSlidePreview(mobilePreview, '', 'No mobile image', 'Optional · desktop fallback');
  }
}

function stepSlideManagerAsin(delta) {
  const uniqueAsins = Array.from(new Set(
    (state.allListings || [])
      .map(l => String(l.asin || '').trim().toUpperCase())
      .filter(a => ASIN_REGEX.test(a))
  ));
  if (!uniqueAsins.length) return;
  const current = document.getElementById('slideManagerAsinInput')?.value?.trim().toUpperCase() || '';
  const idx = uniqueAsins.indexOf(current);
  const nextIdx = idx === -1 ? 0 : (idx + delta + uniqueAsins.length) % uniqueAsins.length;
  openAsinInSlideManager(uniqueAsins[nextIdx]);
}

function initSlideManager() {
  document.getElementById('prevSlideAsinBtn')?.addEventListener('click', () => stepSlideManagerAsin(-1));
  document.getElementById('nextSlideAsinBtn')?.addEventListener('click', () => stepSlideManagerAsin(1));

  const asinInput = document.getElementById('slideManagerAsinInput');
  if (asinInput) {
    state.assetTargetAsin = asinInput.value.trim().toUpperCase() || null;
    asinInput.addEventListener('input', () => {
      const nextAsin = asinInput.value.trim().toUpperCase() || null;
      updateSlideAsinContext();
      if (nextAsin === state.assetTargetAsin) return;
      state.assetTargetAsin = nextAsin;
      clearSlideSlotPreviews();
    });
  }

  const cards = document.querySelectorAll('.slide-card');
  cards.forEach(card => {
    const slideNum = card.getAttribute('data-slide');
    card.querySelectorAll('.slide-dropzone').forEach(dropzone => {
      const fileInput = dropzone.querySelector('.file-input');
      const variant = dropzone.getAttribute('data-variant') || 'desktop';
      if (!fileInput) return;

      const isDisabled = () => dropzone.getAttribute('aria-disabled') === 'true' || fileInput.disabled;

      dropzone.addEventListener('click', event => {
        if (isDisabled()) return;
        if (event.target !== fileInput) fileInput.click();
      });
      dropzone.addEventListener('keydown', event => {
        if (isDisabled()) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          fileInput.click();
        }
      });

      fileInput.addEventListener('change', (e) => {
        if (!isDisabled() && e.target.files && e.target.files[0]) {
          handleFileSelect(slideNum, e.target.files[0], variant);
        }
        e.target.value = '';
      });

      dropzone.addEventListener('dragover', (e) => {
        if (isDisabled()) return;
        e.preventDefault();
        dropzone.classList.add('dragging');
      });

      dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragging');
      });

      dropzone.addEventListener('drop', (e) => {
        if (isDisabled()) return;
        e.preventDefault();
        dropzone.classList.remove('dragging');
        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleFileSelect(slideNum, e.dataTransfer.files[0], variant);
        }
      });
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
      const asinInputEl = document.getElementById('slideManagerAsinInput');
      const baseDirInput = document.getElementById('slideManagerBaseDirInput');
      const statusSpan = document.getElementById('loadLocalSlidesStatus');
      const asin = asinInputEl ? asinInputEl.value.trim().toUpperCase() : '';
      const baseDir = baseDirInput ? baseDirInput.value.trim() : '';
      if (!ASIN_REGEX.test(asin)) {
        if (statusSpan) statusSpan.textContent = 'Enter a valid ASIN first.';
        return;
      }

      loadLocalBtn.textContent = 'Loading…';
      loadLocalBtn.disabled = true;
      try {
        if (state.browserFolder?.asins?.has(asin) || state.browserFolder?.mobileAsins?.has(asin)) {
          const loadedCount = await loadAsinSlidesFromBrowserFolder(asin);
          showToast(`${loadedCount} slide file${loadedCount === 1 ? '' : 's'} loaded for ${asin} from '${state.browserFolder.rootName}'.`, loadedCount ? 'success' : 'info');
          return;
        }

        if (state.isVercel && !state.browserFolder?.rootName) {
          const msg = 'Use "Browse folder" (or "Select A+ Folder" on Catalog) to choose your local A+ folder in the browser.';
          if (statusSpan) statusSpan.textContent = msg;
          showToast(msg, 'info');
          return;
        }

        const query = baseDir ? `?baseDir=${encodeURIComponent(baseDir)}` : '';
        const res = await fetch(`/api/asin-slides/${encodeURIComponent(asin)}${query}`);
        if (!res.ok) throw new Error(`Asset request failed (${res.status})`);
        const data = await res.json();

        clearSlideSlotPreviews();
        state.localSlidesAsin = asin;
        state.localMobileSlidesAsin = asin;

        const populateLocalVariant = (list, targetKey, previewPrefix) => {
          (Array.isArray(list) ? list : []).forEach(s => {
            if (s.slideIndex < 1 || s.slideIndex > 7 || !String(s.url || '').startsWith('/api/asin-slide-image/')) return;
            state[targetKey][s.slideIndex] = s;
            const preview = document.getElementById(`${previewPrefix}${s.slideIndex}`);
            if (preview) {
              renderSlidePreview(preview, s.url, s.fileName, `${(s.size / 1024).toFixed(0)} KB on application host`);
            }
          });
        };

        populateLocalVariant(data?.slides, 'localSlides', 'preview');
        populateLocalVariant(data?.mobileSlides, 'localMobileSlides', 'mobilePreview');

        const desktopCount = Object.keys(state.localSlides).length;
        const mobileCount = Object.keys(state.localMobileSlides).length;
        if (desktopCount > 0 || mobileCount > 0) {
          const msg = `${desktopCount} desktop${mobileCount ? ` + ${mobileCount} mobile` : ''} slide files found for ${asin}.`;
          statusSpan.textContent = msg;
          showToast(msg, 'success');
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
      if (!ASIN_REGEX.test(asin)) {
        const msg = `Indexed '${summary.rootName}' (${summary.readyFolders} desktop, ${summary.mobileReadyFolders} mobile ASIN folders). Enter a Target ASIN and click Load ASIN assets.`;
        if (statusSpan) statusSpan.textContent = msg;
        showToast(msg, summary.readyFolders ? 'success' : 'info');
        e.target.value = '';
        return;
      }

      if (!state.browserFolder.asins.has(asin) && !state.browserFolder.mobileAsins.has(asin)) {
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
    const asinInputEl = document.getElementById('slideManagerAsinInput');
    const asin = asinInputEl ? asinInputEl.value.trim().toUpperCase() : '';
    if (!ASIN_REGEX.test(asin)) return showToast('Enter a valid target ASIN.', 'error');
    const item = (state.allListings || []).find(listing => String(listing.asin).toUpperCase() === asin);
    if (!item) return showToast('Load this listing into the catalog before publishing.', 'error');
    const validation = await validateSlideAssets();
    if (validation.validCount !== 7) {
      showToast('Resolve all seven slide checks before publishing.', 'error');
      return;
    }
    const hasExisting = isValidRealRefKey(item.contentReferenceKey) || Boolean(item.liveOnAmazon);
    const confirmed = await showConfirmDialog({
      title: `Update ${asin}`,
      message: hasExisting
        ? `Update the existing Amazon A+ document for ${asin} (${item.contentReferenceKey || 'Live on Amazon'}) in place.`
        : `Check Amazon for an existing A+ document on ${asin}: updates it in place if found, or creates a new one if missing.`,
      confirmLabel: `Update ${asin}`,
      showPublishMode: true,
      meta: [
        { label: 'Target ASIN', value: asin },
        { label: 'Current Ref Key', value: item.contentReferenceKey || 'Will check Amazon' }
      ]
    });
    if (confirmed) startBatch([asin], true);
  });
}

function getSlideMatchPriority(fileName) {
  if (/mobile/i.test(fileName)) return null;
  for (let slideNum = 1; slideNum <= 7; slideNum++) {
    const patterns = [
      new RegExp('^A\\s*\\+\\s*0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^A[-_]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^Slide[-_ ]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^(?:Banner|Img|Image|Module|PT)[-_ ]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^0?' + slideNum + '[-_ ].*\\.(jpe?g|png)$', 'i'),
      new RegExp('^0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^.*[-_ ]0?' + slideNum + '\\.(jpe?g|png)$', 'i')
    ];
    for (let priority = 0; priority < patterns.length; priority++) {
      if (patterns[priority].test(fileName)) {
        return { slideNum, priority };
      }
    }
  }
  return null;
}

function getMobileSlideMatchPriority(fileName) {
  for (let slideNum = 1; slideNum <= 7; slideNum++) {
    const patterns = [
      new RegExp('^mobile[-_ ]?A\\s*\\+\\s*0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^mobile[-_ ]?A[-_]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^mobile[-_ ]?(?:Slide|Banner|Img|Image|Module|PT)[-_ ]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^mobile[-_ ]?0?' + slideNum + '(?:[-_ ].*)?\\.(jpe?g|png)$', 'i'),
      new RegExp('^m[-_ ]?A\\s*\\+\\s*0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^A\\s*\\+\\s*0?' + slideNum + '[-_ ]?mobile\\.(jpe?g|png)$', 'i')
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
  const asinCandidates = new Map();
  const mobileCandidates = new Map();
  const allFolders = new Set();
  let rootName = '';

  const upsertCandidate = (map, key, match, file, depth) => {
    if (!map.has(key)) map.set(key, new Map());
    const slideMap = map.get(key);
    const existing = slideMap.get(match.slideNum);
    if (!existing || depth < existing.depth || (depth === existing.depth && match.priority < existing.priority)) {
      slideMap.set(match.slideNum, { file, depth, priority: match.priority });
    }
  };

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

    const parentParts = parts.slice(0, -1);
    const isMobileSubdir = parentParts.some(p => /^mobile$/i.test(p));
    const mobMatch = getMobileSlideMatchPriority(file.name) || (isMobileSubdir ? getSlideMatchPriority(file.name) : null);
    const deskMatch = (!mobMatch && !isMobileSubdir) ? getSlideMatchPriority(file.name) : null;
    if (!mobMatch && !deskMatch) continue;

    let folderKey = '';
    let depth = 0;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (ASIN_REGEX.test(parts[i])) {
        folderKey = parts[i].toUpperCase();
        depth = (parts.length - 2) - i;
        break;
      }
    }
    if (!folderKey) {
      const nonMobileParent = parentParts.slice().reverse().find(p => !/^mobile$/i.test(p)) || '';
      folderKey = nonMobileParent.toUpperCase();
      depth = 0;
    }
    if (!folderKey) continue;

    allFolders.add(folderKey);
    if (deskMatch) upsertCandidate(asinCandidates, folderKey, deskMatch, file, depth);
    if (mobMatch) upsertCandidate(mobileCandidates, folderKey, mobMatch, file, depth);
  }

  const finalizeMap = (candidatesMap) => {
    const finalized = new Map();
    let readyCount = 0;
    let completeCount = 0;
    for (const [key, slideEntryMap] of candidatesMap.entries()) {
      const fileMap = new Map();
      for (const [slideNum, entry] of slideEntryMap.entries()) {
        fileMap.set(slideNum, entry.file);
      }
      if (fileMap.size > 0) {
        finalized.set(key, fileMap);
        readyCount++;
        if (fileMap.size === 7) completeCount++;
      }
    }
    return { finalized, readyCount, completeCount };
  };

  const deskSummary = finalizeMap(asinCandidates);
  const mobSummary = finalizeMap(mobileCandidates);
  const totalFolders = Math.max(allFolders.size, deskSummary.readyCount, mobSummary.readyCount);

  state.browserFolder = {
    rootName: rootName || 'Selected folder',
    totalFolders,
    readyFolders: deskSummary.readyCount,
    completeFolders: deskSummary.completeCount,
    mobileReadyFolders: mobSummary.readyCount,
    mobileCompleteFolders: mobSummary.completeCount,
    asins: deskSummary.finalized,
    mobileAsins: mobSummary.finalized
  };

  // Show selected folder name on dashboard path chip without overwriting full host paths in settings
  const catInput = document.getElementById('catalogHostPathInput');
  if (catInput && rootName) catInput.value = rootName;

  recomputeBrowserFolderSync();
  updateFolderSyncUi();

  const badge = document.getElementById('assetsDirStatusBadge');
  if (badge) {
    if (deskSummary.readyCount > 0) {
      const mobTag = mobSummary.completeCount > 0 ? ` · ${mobSummary.completeCount} mobile` : '';
      badge.textContent = `Browser Ready (${deskSummary.completeCount} full · ${deskSummary.readyCount} ASINs${mobTag})`;
      badge.className = 'pill-badge pill-approved';
    } else {
      badge.textContent = 'Browser Folder Empty';
      badge.className = 'pill-badge pill-draft';
    }
  }

  const callout = document.getElementById('assetsDirScanCallout');
  if (callout) {
    callout.style.display = 'block';
    callout.className = `status-callout ${deskSummary.readyCount > 0 ? 'success' : 'warning'}`;
    const catalogMatches = state.folderSync.readyAsins.length + state.folderSync.incompleteAsins.length;
    const matchText = state.allListings?.length ? `; ${catalogMatches} match loaded catalog listings` : '';
    callout.textContent = `Scanned local folder '${state.browserFolder.rootName}' in browser: ${totalFolders} folders found, ${deskSummary.completeCount} desktop 7/7 sets & ${mobSummary.completeCount} mobile 7/7 sets (${deskSummary.readyCount} ASINs with slides${matchText}).`;
  }

  if (state.allListings?.length) {
    paginateAndRenderClientListings();
  }

  return { ...state.browserFolder, catalogMatches: state.folderSync.readyAsins.length };
}

async function loadAsinSlidesFromBrowserFolder(asin) {
  const cleanAsin = String(asin || '').trim().toUpperCase();
  const statusSpan = document.getElementById('loadLocalSlidesStatus');
  const fileMap = state.browserFolder?.asins?.get(cleanAsin);
  const mobileFileMap = state.browserFolder?.mobileAsins?.get(cleanAsin);
  if ((!fileMap || fileMap.size === 0) && (!mobileFileMap || mobileFileMap.size === 0)) return 0;

  if (statusSpan) {
    statusSpan.textContent = `Loading slides for ${cleanAsin} from '${state.browserFolder.rootName}'…`;
    statusSpan.style.color = '';
  }

  clearSlideSlotPreviews(cleanAsin);

  let desktopCount = 0;
  let mobileCount = 0;
  for (let slideNum = 1; slideNum <= 7; slideNum++) {
    const file = fileMap?.get(slideNum);
    if (file) {
      await handleFileSelect(slideNum, file, 'desktop');
      desktopCount++;
    }
    const mobileFile = mobileFileMap?.get(slideNum);
    if (mobileFile) {
      await handleFileSelect(slideNum, mobileFile, 'mobile');
      mobileCount++;
    }
  }

  if (statusSpan) {
    const mobileNote = mobileCount > 0 ? ` + ${mobileCount} mobile` : ' (no mobile files · desktop fallback)';
    statusSpan.textContent = `Loaded ${desktopCount} desktop${mobileNote} slides for ${cleanAsin} from '${state.browserFolder.rootName}'. Run preflight before publishing.`;
  }
  return desktopCount + mobileCount;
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
  const minWidth = tier === 'PREMIUM' ? 1464 : 970;
  const minHeight = tier === 'PREMIUM' ? 600 : 300;
  const supportsMobile = tier === 'PREMIUM';
  const maxBytes = 2 * 1024 * 1024;

  let uploadedSlides = state.uploadedSlidesAsin === asin ? state.uploadedSlides : {};
  let localSlides = state.localSlidesAsin === asin ? state.localSlides : {};
  let uploadedMobile = state.uploadedMobileSlidesAsin === asin ? state.uploadedMobileSlides : {};
  let localMobile = state.localMobileSlidesAsin === asin ? state.localMobileSlides : {};

  const hasAnyLoaded = Object.keys(uploadedSlides).length > 0 || Object.keys(localSlides).length > 0
    || Object.keys(uploadedMobile).length > 0 || Object.keys(localMobile).length > 0;

  if (!hasAnyLoaded && ASIN_REGEX.test(asin)) {
    if (state.browserFolder?.asins?.has(asin) || state.browserFolder?.mobileAsins?.has(asin)) {
      await loadAsinSlidesFromBrowserFolder(asin);
      uploadedSlides = state.uploadedSlidesAsin === asin ? state.uploadedSlides : {};
      uploadedMobile = state.uploadedMobileSlidesAsin === asin ? state.uploadedMobileSlides : {};
    } else if (!state.isVercel) {
      const query = baseDir ? `?baseDir=${encodeURIComponent(baseDir)}` : '';
      const response = await fetch(`/api/asin-slides/${encodeURIComponent(asin)}${query}`);
      if (!response.ok) throw new Error(`Asset request failed (${response.status})`);
      const data = await response.json();
      localSlides = Object.fromEntries((data.slides || []).filter(slide => slide.slideIndex >= 1 && slide.slideIndex <= 7).map(slide => [slide.slideIndex, slide]));
      localMobile = Object.fromEntries((data.mobileSlides || []).filter(slide => slide.slideIndex >= 1 && slide.slideIndex <= 7).map(slide => [slide.slideIndex, slide]));
      state.localSlides = localSlides;
      state.localSlidesAsin = asin;
      state.localMobileSlides = localMobile;
      state.localMobileSlidesAsin = asin;
    }
  }

  const checkSingleAsset = async (uploaded, local, reqMinW, reqMinH) => {
    const fileName = uploaded?.name || local?.fileName || '';
    const size = uploaded?.size ?? local?.size ?? 0;
    let width = uploaded?.width || 0;
    let height = uploaded?.height || 0;
    const supported = uploaded ? Boolean(uploaded.dataBase64) : Boolean(local && /\.(jpe?g|png)$/i.test(fileName));

    if (local && !uploaded && local.url && (!width || !height)) {
      const dimensions = await readImageDimensions(local.url);
      width = dimensions.width;
      height = dimensions.height;
    }

    const issues = [];
    if (!uploaded && !local) {
      issues.push('Missing image');
    } else if (!supported) {
      issues.push('Unsupported or unreadable image');
    } else {
      if (!width || !height) issues.push('Dimensions unavailable');
      else if (width < reqMinW || height < reqMinH) issues.push(`Below ${reqMinW} × ${reqMinH}px minimum`);
      if (size > maxBytes) issues.push('Output exceeds 2 MB');
    }

    return { fileName, width, height, size, issues, present: Boolean(uploaded || local) };
  };

  const results = await Promise.all(Array.from({ length: 7 }, async (_, index) => {
    const slideIndex = index + 1;
    const desktopCheck = await checkSingleAsset(uploadedSlides[slideIndex], localSlides[slideIndex], minWidth, minHeight);
    const mobileCheck = supportsMobile
      ? await checkSingleAsset(uploadedMobile[slideIndex], localMobile[slideIndex], 600, 450)
      : { present: false, issues: [] };

    const allIssues = [...desktopCheck.issues];
    let mobileSummary = supportsMobile ? 'Mobile: desktop fallback' : 'Mobile: N/A (Standard)';
    if (supportsMobile && mobileCheck.present) {
      if (mobileCheck.issues.length > 0) {
        allIssues.push(`Mobile (${mobileCheck.fileName}): ${mobileCheck.issues.join(', ')}`);
        mobileSummary = `Mobile invalid (${mobileCheck.issues.join(', ')})`;
      } else {
        mobileSummary = `Mobile: ${mobileCheck.width} × ${mobileCheck.height}px · ${(mobileCheck.size / 1024).toFixed(0)} KB`;
      }
    }

    const desktopSummary = desktopCheck.issues.length === 0
      ? `Desktop: ${desktopCheck.width} × ${desktopCheck.height}px · ${(desktopCheck.size / 1024).toFixed(0)} KB`
      : `Desktop: ${desktopCheck.issues.join(' · ')}`;

    return {
      slideIndex,
      fileName: desktopCheck.fileName,
      mobileFileName: mobileCheck.fileName || '',
      hasMobile: Boolean(supportsMobile && mobileCheck.present && mobileCheck.issues.length === 0),
      width: desktopCheck.width,
      height: desktopCheck.height,
      size: desktopCheck.size,
      valid: allIssues.length === 0,
      message: `${desktopSummary} | ${mobileSummary}`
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
    const mobTag = result.mobileFileName ? ` + ${result.mobileFileName}` : '';
    title.textContent = `Slide ${result.slideIndex}${result.fileName ? ` · ${result.fileName}${mobTag}` : ''}`;
    const message = document.createElement('p');
    message.textContent = result.message;
    details.append(title, message);
    item.append(icon, details);
    checklist.append(item);
  });

  const validCount = results.filter(result => result.valid).length;
  const mobileValidCount = results.filter(result => result.hasMobile).length;
  const mobileSuffix = supportsMobile
    ? (mobileValidCount > 0 ? ` (${mobileValidCount}/7 mobile assets ready)` : ' (using desktop fallback on mobile)')
    : '';
  showToast(`${validCount} of 7 slides meet requirements${mobileSuffix}.`, validCount === 7 ? 'success' : 'info');
  return { results, validCount, mobileValidCount };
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
 * Downscale/compress images only when needed so already-optimized assets preserve exact crispness.
 */
function compressImageFile(file, maxWidth = 1464, maxHeight = 600, quality = 0.85, maxRawPassthroughBytes = 300 * 1024, minWidth = 0, minHeight = 0) {
  return new Promise((resolve) => {
    if (!isSupportedImageFile(file)) {
      return resolve({ dataBase64: null, size: 0, originalSize: file ? file.size : 0, width: 0, height: 0 });
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target.result;
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        const fitsTargetDims = width <= maxWidth && height <= maxHeight;
        const isValidDataPrefix = /^data:image\/(jpeg|png);base64,/i.test(String(dataUrl));
        if (fitsTargetDims && file.size <= maxRawPassthroughBytes && isValidDataPrefix && quality >= 0.8) {
          return resolve({
            dataBase64: dataUrl,
            width,
            height,
            size: file.size,
            originalSize: file.size
          });
        }

        if (width > maxWidth || height > maxHeight) {
          const rawRatio = Math.min(maxWidth / width, maxHeight / height);
          const floorRatio = (minWidth && minHeight && width >= minWidth && height >= minHeight)
            ? Math.max(minWidth / width, minHeight / height)
            : 0;
          const ratio = Math.min(1, Math.max(rawRatio, floorRatio));
          if (ratio < 1) {
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve({ dataBase64: null, size: 0, originalSize: file.size, width: 0, height: 0 });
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
      img.src = dataUrl;
    };
    reader.onerror = () => {
      resolve({ dataBase64: null, size: 0, originalSize: file ? file.size : 0, width: 0, height: 0 });
    };
    reader.readAsDataURL(file);
  });
}

async function handleFileSelect(slideNum, file, variant = 'desktop') {
  const isMobile = variant === 'mobile';
  const currentAsin = document.getElementById('slideManagerAsinInput')?.value?.trim().toUpperCase();
  if (!ASIN_REGEX.test(currentAsin || '')) {
    showToast('Enter a target ASIN before selecting slide assets.', 'error');
    return;
  }

  const tier = document.getElementById('aplusContentTier')?.value || 'PREMIUM';
  if (isMobile && tier === 'STANDARD') {
    showToast('Switch tier to Premium A+ to attach mobile-specific images.', 'info');
    return;
  }

  const stateKey = isMobile ? 'uploadedMobileSlides' : 'uploadedSlides';
  const asinKey = isMobile ? 'uploadedMobileSlidesAsin' : 'uploadedSlidesAsin';
  if (state[asinKey] !== currentAsin) state[stateKey] = {};
  state[asinKey] = currentAsin;
  if (!state[stateKey]) state[stateKey] = {};

  const preview = document.getElementById(isMobile ? `mobilePreview${slideNum}` : `preview${slideNum}`);
  if (!isSupportedImageFile(file)) {
    showToast('Choose a JPEG or PNG image.', 'error');
    return;
  }
  if (preview) renderSlidePreview(preview, '', file.name, 'Preparing image…');

  const maxWidth = isMobile ? 600 : (tier === 'PREMIUM' ? 1464 : 970);
  const maxHeight = isMobile ? 900 : 600;
  const minWidth = isMobile ? 600 : (tier === 'PREMIUM' ? 1464 : 970);
  const minHeight = isMobile ? 450 : (tier === 'PREMIUM' ? 600 : 300);

  const res = await compressImageFile(file, maxWidth, maxHeight, 0.85, 300 * 1024, minWidth, minHeight);
  if (!res.dataBase64) {
    delete state[stateKey][slideNum];
    if (preview) renderSlidePreview(preview, '', file.name, 'The image could not be read. Choose another file.');
    showToast(`Could not read ${file.name}. Choose another image.`, 'error');
    return;
  }

  state[stateKey][slideNum] = {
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
    const sizeLabel = res.size === res.originalSize
      ? `${compKb} KB · ${res.width} × ${res.height}px`
      : `${compKb} KB · optimized from ${origKb} KB · ${res.width} × ${res.height}px`;
    renderSlidePreview(preview, res.dataBase64, file.name, sizeLabel);
  }
}

// ==========================================================================
// 5. Publication Queue & Bulk Publishing
// ==========================================================================
function setQueueRunningUi(running, activeLabel = '') {
  ['startBulkAllBtn', 'startBulkReadyBtn', 'publishAllReadyBtn', 'retryFailedBtn'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = running;
  });
  const stopBtn = document.getElementById('stopQueueBtn');
  if (stopBtn) stopBtn.disabled = !running;
  const pulse = document.getElementById('navQueuePulse');
  if (pulse) pulse.hidden = !running;
  const bar = document.getElementById('queueProgressBar');
  if (bar) bar.classList.toggle('is-active', running);
  const badge = document.getElementById('queueStatusBadge');
  if (badge) {
    if (running) {
      badge.className = 'pill-badge pill-submitted';
      badge.textContent = activeLabel || 'Running';
    } else if (activeLabel === 'Completed') {
      badge.className = 'pill-badge pill-approved';
      badge.textContent = 'Completed';
    } else if (activeLabel === 'Cancelled') {
      badge.className = 'pill-badge pill-danger';
      badge.textContent = 'Cancelled';
    } else {
      badge.className = 'pill-badge pill-draft';
      badge.textContent = activeLabel || 'Idle';
    }
  }
  updateSelectedCounter();
}

function initBulkQueue() {
  document.getElementById('startBulkReadyBtn')?.addEventListener('click', handlePublishAllReady);

  document.getElementById('queueReportFilters')?.querySelectorAll('[data-report-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.queueReportFilter = btn.getAttribute('data-report-filter') || 'ALL';
      document.querySelectorAll('#queueReportFilters [data-report-filter]').forEach(b => {
        b.classList.toggle('active', b === btn);
      });
      renderQueueReport();
    });
  });

  document.getElementById('downloadQueueReportBtn')?.addEventListener('click', exportQueueReportCsv);

  document.getElementById('startBulkAllBtn').addEventListener('click', async () => {
    const uniqueAsins = Array.from(new Set(
      (state.allListings || [])
        .map(l => String(l.asin || '').trim().toUpperCase())
        .filter(a => ASIN_REGEX.test(a))
    ));
    if (!uniqueAsins.length) return showToast('Load a catalog before starting a bulk update.', 'error');

    const confirmed = await showConfirmDialog({
      title: `Update full catalog (${uniqueAsins.length} ASINs)`,
      message: `Check Amazon SP-API for each of the ${uniqueAsins.length} catalog ASINs: existing A+ documents will be updated in place, and missing ASINs will have a new A+ created (unless Create New mode is chosen).`,
      confirmLabel: 'Update catalog',
      showPublishMode: true,
      meta: [
        { label: 'Total Unique ASINs', value: String(uniqueAsins.length) },
        { label: 'Mode', value: state.isSandbox ? 'Sandbox Simulation' : 'Live Amazon SP-API' }
      ]
    });
    if (confirmed) startBatch(uniqueAsins);
  });

  document.getElementById('stopQueueBtn').addEventListener('click', async () => {
    const button = document.getElementById('stopQueueBtn');
    button.disabled = true;
    if (state.clientBatchRunning) {
      state.clientBatchCancelRequested = true;
      appendLog('Cancellation requested. The active listing will finish before the queue stops.', 'warning');
      return;
    }
    try {
      const res = await fetch('/api/cancel-batch', { method: 'POST' });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.message || 'The queue could not be cancelled.');
      appendLog('Cancellation requested. The active listing will finish before the queue stops.', 'warning');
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

  const slideModeEl = document.getElementById('slidePublishMode');
  const queueModeEl = document.getElementById('queuePublishMode');
  const syncPublishMode = val => {
    const norm = String(val || 'UPDATE').toUpperCase() === 'CREATE_NEW' ? 'CREATE_NEW' : 'UPDATE';
    state.publishMode = norm;
    if (slideModeEl) slideModeEl.value = norm;
    if (queueModeEl) queueModeEl.value = norm;
  };
  slideModeEl?.addEventListener('change', e => syncPublishMode(e.target.value));
  queueModeEl?.addEventListener('change', e => syncPublishMode(e.target.value));
  syncPublishMode(queueModeEl?.value || state.publishMode || 'UPDATE');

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
      const isStandard = value === 'STANDARD';
      document.querySelectorAll('.slide-variant-mobile').forEach(block => {
        block.classList.toggle('is-disabled', isStandard);
        const dz = block.querySelector('.slide-dropzone-mobile');
        const input = block.querySelector('.file-input');
        if (dz) dz.setAttribute('aria-disabled', String(isStandard));
        if (input) input.disabled = isStandard;
      });
    };
    slideTier.addEventListener('change', event => syncTier(event.target.value));
    queueTier.addEventListener('change', event => syncTier(event.target.value));
    syncTier(queueTier.value);
  }
  pollBatchStatus();
}

async function buildCompressedClientSlidesForAsin(asin, tier, { includeMobile = true } = {}) {
  const cleanAsin = String(asin || '').trim().toUpperCase();
  const fileMap = state.browserFolder?.asins?.get(cleanAsin);
  if (!fileMap || fileMap.size === 0) return null;

  const mobileFileMap = includeMobile && tier === 'PREMIUM'
    ? state.browserFolder?.mobileAsins?.get(cleanAsin)
    : null;
  const hasMobile = Boolean(mobileFileMap && mobileFileMap.size > 0);

  const maxWidth = tier === 'PREMIUM' ? 1464 : 970;
  const maxHeight = 600;
  const minWidth = tier === 'PREMIUM' ? 1464 : 970;
  const minHeight = tier === 'PREMIUM' ? 600 : 300;
  const qualities = [0.85, 0.72, 0.58, 0.45];
  const maxRawPassthroughBytes = hasMobile ? 140 * 1024 : 300 * 1024;

  for (let qIdx = 0; qIdx < qualities.length; qIdx++) {
    const quality = qualities[qIdx];
    const clientSlides = [];
    const mobileClientSlides = [];

    for (let slideNum = 1; slideNum <= 7; slideNum++) {
      const file = fileMap.get(slideNum);
      if (!file) {
        throw new Error(`Slide ${slideNum} is missing for ${cleanAsin} in '${state.browserFolder.rootName}'.`);
      }
      const compressed = await compressImageFile(file, maxWidth, maxHeight, quality, maxRawPassthroughBytes, minWidth, minHeight);
      if (!compressed.dataBase64) {
        throw new Error(`Slide ${slideNum} (${file.name}) is not a readable JPEG or PNG image.`);
      }
      clientSlides.push({
        slideIndex: slideNum,
        name: file.name,
        size: compressed.size,
        width: compressed.width,
        height: compressed.height,
        dataBase64: compressed.dataBase64
      });

      if (hasMobile) {
        const mobFile = mobileFileMap.get(slideNum);
        if (mobFile) {
          const mobCompressed = await compressImageFile(mobFile, 600, 900, quality, maxRawPassthroughBytes, 600, 450);
          if (!mobCompressed.dataBase64) {
            throw new Error(`Mobile slide ${slideNum} (${mobFile.name}) is not a readable JPEG or PNG image.`);
          }
          mobileClientSlides.push({
            slideIndex: slideNum,
            name: mobFile.name,
            size: mobCompressed.size,
            width: mobCompressed.width,
            height: mobCompressed.height,
            dataBase64: mobCompressed.dataBase64
          });
        }
      }
    }

    const approxPayloadBytes = JSON.stringify({ clientSlides, mobileClientSlides }).length;
    if (!state.isVercel || approxPayloadBytes <= 3.5 * 1024 * 1024 || qIdx === qualities.length - 1) {
      return { clientSlides, mobileClientSlides };
    }
  }
  return null;
}

function updateClientCatalogAsin(asin, updatedFields) {
  const clean = String(asin || '').trim().toUpperCase();
  (state.allListings || []).forEach(entry => {
    if (String(entry.asin || '').trim().toUpperCase() === clean) {
      Object.assign(entry, updatedFields);
    }
  });
}

function isValidRealRefKey(refKey) {
  const s = String(refKey || '').trim();
  return Boolean(s && !s.startsWith('aplus_ref_') && s !== 'sandbox-simulation');
}

function getPublishModeLabel(mode) {
  return String(mode || 'UPDATE').toUpperCase() === 'CREATE_NEW'
    ? 'Create New Document (explicit)'
    : 'Update Existing A+ (create if missing)';
}

function renderQueueReport() {
  const card = document.getElementById('queueReportCard');
  const tbody = document.getElementById('queueReportBody');
  if (!card || !tbody) return;

  const rows = Array.isArray(state.queueReport) ? state.queueReport : [];
  const updatedCount = rows.filter(r => r.action === 'UPDATED_EXISTING').length;
  const createdNewCount = rows.filter(r => ['CREATED_NEW_MISSING', 'CREATED_NEW_FORCED', 'CREATED_FROM_SHARED'].includes(r.action)).length;
  const missingCreatedCount = rows.filter(r => r.action === 'CREATED_NEW_MISSING').length;
  const failedCount = rows.filter(r => r.action === 'FAILED').length;

  const setTxt = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(v);
  };
  setTxt('repAllCount', rows.length);
  setTxt('repUpdatedCount', updatedCount);
  setTxt('repCreatedNewCount', createdNewCount);
  setTxt('repFailedCount', failedCount);

  if (rows.length === 0) {
    card.hidden = true;
    tbody.replaceChildren();
    return;
  }

  card.hidden = false;
  const sub = document.getElementById('queueReportSubtitle');
  if (sub) {
    sub.textContent = `${updatedCount} updated existing · ${createdNewCount} created new (${missingCreatedCount} had no A+ on Amazon) · ${failedCount} failed`;
  }

  const filter = state.queueReportFilter || 'ALL';
  const filtered = rows.filter(r => {
    if (filter === 'UPDATED_EXISTING') return r.action === 'UPDATED_EXISTING';
    if (filter === 'CREATED_NEW') return ['CREATED_NEW_MISSING', 'CREATED_NEW_FORCED', 'CREATED_FROM_SHARED'].includes(r.action);
    if (filter === 'FAILED') return r.action === 'FAILED';
    return true;
  });

  tbody.replaceChildren();
  filtered.forEach(entry => {
    const tr = document.createElement('tr');

    const tdAsin = document.createElement('td');
    tdAsin.dataset.label = 'ASIN';
    const asinSpan = document.createElement('span');
    asinSpan.className = 'asin-code';
    asinSpan.textContent = entry.asin || '—';
    tdAsin.append(asinSpan);

    const tdSku = document.createElement('td');
    tdSku.dataset.label = 'SKU';
    const skuSpan = document.createElement('span');
    skuSpan.className = 'sku-code';
    skuSpan.textContent = entry.sku || '—';
    tdSku.append(skuSpan);

    const tdAction = document.createElement('td');
    tdAction.dataset.label = 'Action';
    const badge = document.createElement('span');
    badge.className = 'pill-badge';
    if (entry.action === 'UPDATED_EXISTING') {
      badge.classList.add('pill-approved');
      badge.textContent = 'Updated Existing';
    } else if (entry.action === 'CREATED_NEW_MISSING') {
      badge.classList.add('pill-submitted');
      badge.textContent = 'Created New · Not on Amazon';
    } else if (entry.action === 'CREATED_FROM_SHARED') {
      badge.classList.add('pill-submitted');
      badge.textContent = 'Created Dedicated (Shared)';
    } else if (entry.action === 'CREATED_NEW_FORCED') {
      badge.classList.add('pill-sandbox');
      badge.textContent = 'Created New (Forced)';
    } else {
      badge.classList.add('pill-danger');
      badge.textContent = 'Failed';
    }
    tdAction.append(badge);

    const tdRef = document.createElement('td');
    tdRef.dataset.label = 'Ref Key';
    const refSpan = document.createElement('span');
    refSpan.className = 'sku-code';
    refSpan.textContent = entry.contentReferenceKey || '—';
    tdRef.append(refSpan);

    const tdReason = document.createElement('td');
    tdReason.dataset.label = 'Details';
    tdReason.className = 'queue-report-reason';
    const mobNote = entry.mobilePublished ? ' [Desktop + Mobile]' : '';
    tdReason.textContent = `${entry.actionReason || ''}${mobNote}`;

    tr.append(tdAsin, tdSku, tdAction, tdRef, tdReason);
    tbody.append(tr);
  });
}

function exportQueueReportCsv() {
  const rows = Array.isArray(state.queueReport) ? state.queueReport : [];
  if (rows.length === 0) {
    showToast('No execution report data available yet.', 'info');
    return;
  }
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['asin', 'sku', 'action', 'content_reference_key', 'previous_reference_key', 'mobile_published', 'details'].join(',')];
  rows.forEach(r => {
    lines.push([
      esc(r.asin),
      esc(r.sku),
      esc(r.action),
      esc(r.contentReferenceKey),
      esc(r.previousContentReferenceKey),
      r.mobilePublished ? 'YES' : 'NO',
      esc(r.actionReason)
    ].join(','));
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `aplus_run_report_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast(`Downloaded run report (${rows.length} rows).`, 'success');
}

async function runClientBulkPublish(targetAsins, { includeClientSlides, tier, premiumType, includeHeadline, publishMode = 'UPDATE', activeCreds, baseDir }) {
  const uniqueTargetAsins = Array.from(new Set(targetAsins.map(a => String(a || '').trim().toUpperCase()).filter(Boolean)));
  const catalogMap = new Map();
  (state.allListings || []).forEach(item => {
    const a = String(item.asin || '').trim().toUpperCase();
    if (a && !catalogMap.has(a)) catalogMap.set(a, item);
  });

  if (state.batchPollInterval) {
    clearInterval(state.batchPollInterval);
    state.batchPollInterval = null;
  }

  state.clientBatchRunning = true;
  state.clientBatchCancelRequested = false;
  state.queueReport = [];
  state.queueReportFilter = 'ALL';
  renderQueueReport();

  setQueueRunningUi(true, `Running 0/${uniqueTargetAsins.length}`);
  document.getElementById('terminalLog').replaceChildren();
  document.getElementById('queueProgressBar').style.width = '0%';
  document.getElementById('queueProgressText').textContent = `0 / ${uniqueTargetAsins.length} completed (0%)`;
  document.getElementById('queueEstimatedTime').textContent = 'Estimate available after the first listing';
  ['qProcessed', 'qSuccess', 'qUpdatedExisting', 'qCreatedNew', 'qFailed'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '0';
  });

  const startTime = Date.now();
  let processed = 0;
  let successful = 0;
  let updatedExistingCount = 0;
  let createdNewCount = 0;
  let failed = 0;

  appendLog(`Publication queue started for ${uniqueTargetAsins.length} unique ASIN${uniqueTargetAsins.length === 1 ? '' : 's'} · Mode: ${getPublishModeLabel(publishMode)}.`, 'info');
  if (state.browserFolder?.rootName) {
    appendLog(`Using selected folder '${state.browserFolder.rootName}' (${state.browserFolder.completeFolders} full 7-slide sets).`, 'info');
  }

  try {
    if (publishMode === 'UPDATE' && !state.isSandbox) {
      const missingKeys = uniqueTargetAsins.some(a => !isValidRealRefKey(catalogMap.get(a)?.contentReferenceKey));
      if (!state.hasSyncedAmazonThisSession && missingKeys) {
        appendLog('Checking Amazon SP-API for existing A+ documents before updating...', 'info');
        setQueueRunningUi(true, 'Checking Amazon A+…');
        const syncRes = await syncLiveAmazonCatalog({ source: 'queue', silentToast: true });
        (state.allListings || []).forEach(item => {
          const a = String(item.asin || '').trim().toUpperCase();
          if (a) catalogMap.set(a, item);
        });
        if (syncRes?.success) {
          const matchedTargetCount = uniqueTargetAsins.filter(a => isValidRealRefKey(catalogMap.get(a)?.contentReferenceKey)).length;
          appendLog(`Amazon pre-check complete: ${matchedTargetCount} target ASIN(s) matched existing A+; ${Math.max(0, uniqueTargetAsins.length - matchedTargetCount)} not found (will create new).`, 'info');
        } else {
          appendLog(`Amazon pre-check warning (${syncRes?.error || 'unavailable'}); verifying each ASIN individually.`, 'warning');
        }
      }
    }

    for (let i = 0; i < uniqueTargetAsins.length; i++) {
      if (state.clientBatchCancelRequested) break;

      const asin = uniqueTargetAsins[i];
      const listing = catalogMap.get(asin);
      setQueueRunningUi(true, `Processing ${asin} (${i + 1}/${uniqueTargetAsins.length})`);
      appendLog(`[${new Date().toLocaleTimeString()}] Processing ${asin} (${listing?.sku || 'SKU unavailable'}).`, 'info');

      try {
        let clientSlides;
        let mobileClientSlides;
        const canSendMobile = tier === 'PREMIUM' && ['PREMIUM_FULL_BACKGROUND_IMAGE', 'PREMIUM_FULL_BACKGROUND_TEXT'].includes(premiumType);

        if (includeClientSlides && uniqueTargetAsins.length === 1 && state.uploadedSlidesAsin === asin && Object.keys(state.uploadedSlides).length) {
          clientSlides = Object.values(state.uploadedSlides).map(slide => ({
            slideIndex: slide.slideIndex,
            name: slide.name,
            size: slide.size,
            width: slide.width,
            height: slide.height,
            dataBase64: slide.dataBase64
          }));
          if (canSendMobile && state.uploadedMobileSlidesAsin === asin && Object.keys(state.uploadedMobileSlides || {}).length) {
            mobileClientSlides = Object.values(state.uploadedMobileSlides).map(slide => ({
              slideIndex: slide.slideIndex,
              name: slide.name,
              size: slide.size,
              width: slide.width,
              height: slide.height,
              dataBase64: slide.dataBase64
            }));
          }
        } else if (state.browserFolder?.asins?.has(asin)) {
          const built = await buildCompressedClientSlidesForAsin(asin, tier, { includeMobile: canSendMobile });
          if (built) {
            clientSlides = built.clientSlides;
            mobileClientSlides = built.mobileClientSlides;
          }
        } else if (state.browserFolder?.asins?.size > 0) {
          throw new Error(`Flagged: ${asin} was not found in selected folder '${state.browserFolder.rootName}'.`);
        }

        const payloadObj = {
          asin,
          credentials: activeCreds,
          publishMode,
          existingContentReferenceKey: listing?.contentReferenceKey || null,
          existingChecked: Boolean(state.hasSyncedAmazonThisSession),
          clientSlides,
          mobileClientSlides: mobileClientSlides?.length ? mobileClientSlides : undefined,
          tier,
          premiumType,
          includeHeadline,
          baseDir,
          listing: listing ? { asin: listing.asin, sku: listing.sku, title: listing.title, status: listing.status, liveOnAmazon: listing.liveOnAmazon, contentReferenceKey: listing.contentReferenceKey, slideCount: listing.slideCount } : undefined
        };
        const payloadStr = JSON.stringify(payloadObj);
        if (state.isVercel && payloadStr.length > 4 * 1024 * 1024) {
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
          data.logs.slice(1).forEach(line => appendLog(line, /\bfailed\b|\berror\b/i.test(line) ? 'error' : (/not on Amazon -> created new/i.test(line) ? 'warning' : 'info')));
        }

        if (data.item) {
          try { localStorage.removeItem(STORAGE_KEYS.CATALOG_CLEARED); } catch (_) {}
          updateClientCatalogAsin(asin, data.item);
        }

        const action = data.success ? (data.action || 'UPDATED_EXISTING') : 'FAILED';
        const actionReason = data.actionReason || data.error || '';

        if (data.success) {
          successful++;
          if (action === 'UPDATED_EXISTING') updatedExistingCount++;
          else createdNewCount++;
        } else {
          failed++;
          if (!data.logs?.some(l => /failed/i.test(l))) {
            appendLog(`${asin} failed: ${data.error || 'Unknown publish error'}`, 'error');
          }
        }

        state.queueReport.push({
          asin,
          sku: listing?.sku || '',
          action,
          actionReason,
          contentReferenceKey: data.contentReferenceKey || data.item?.contentReferenceKey || null,
          previousContentReferenceKey: data.previousContentReferenceKey || null,
          mobilePublished: Boolean(data.item?.mobilePublished)
        });
      } catch (err) {
        failed++;
        updateClientCatalogAsin(asin, { status: 'FAILED', lastPublishError: err.message, lastPublishAction: 'FAILED', lastPublishNote: err.message });
        appendLog(`${asin} failed: ${err.message}`, 'error');
        state.queueReport.push({
          asin,
          sku: listing?.sku || '',
          action: 'FAILED',
          actionReason: err.message,
          contentReferenceKey: listing?.contentReferenceKey || null,
          previousContentReferenceKey: null,
          mobilePublished: false
        });
      }

      processed++;
      const percent = uniqueTargetAsins.length ? Math.round((processed / uniqueTargetAsins.length) * 100) : 0;
      document.getElementById('queueProgressBar').style.width = `${percent}%`;
      document.getElementById('queueProgressText').textContent = `${processed} / ${uniqueTargetAsins.length} completed (${percent}%)`;
      document.getElementById('qProcessed').textContent = processed;
      document.getElementById('qSuccess').textContent = successful;
      const uEl = document.getElementById('qUpdatedExisting');
      if (uEl) uEl.textContent = updatedExistingCount;
      const cEl = document.getElementById('qCreatedNew');
      if (cEl) cEl.textContent = createdNewCount;
      document.getElementById('qFailed').textContent = failed;
      renderQueueReport();

      const remaining = Math.max(0, uniqueTargetAsins.length - processed);
      if (remaining > 0 && !state.clientBatchCancelRequested) {
        const avgMs = (Date.now() - startTime) / processed;
        const estSec = Math.ceil((avgMs * remaining) / 1000);
        document.getElementById('queueEstimatedTime').textContent = `Estimated time remaining: ${Math.floor(estSec / 60)}m ${estSec % 60}s`;
      }
    }
  } finally {
    const cancelled = state.clientBatchCancelRequested;
    state.clientBatchRunning = false;
    state.clientBatchCancelRequested = false;

    setQueueRunningUi(false, cancelled ? 'Cancelled' : 'Completed');
    document.getElementById('queueProgressText').textContent = `${processed} / ${uniqueTargetAsins.length} processed · ${updatedExistingCount} updated existing · ${createdNewCount} created new · ${failed} failed`;
    document.getElementById('queueEstimatedTime').textContent = cancelled ? 'Cancelled' : 'Completed';
    appendLog(cancelled ? 'Job cancelled.' : 'Job completed.', failed ? 'error' : 'success');

    try { localStorage.setItem('aplus_cached_listings', JSON.stringify(state.allListings)); } catch (_) {}
    paginateAndRenderClientListings();
    showToast(
      cancelled
        ? `Job cancelled (${updatedExistingCount} updated, ${createdNewCount} created new, ${failed} failed).`
        : `Done: ${updatedExistingCount} updated existing, ${createdNewCount} created new${failed ? `, ${failed} failed` : ''}.`,
      failed ? 'error' : 'success',
      6000
    );
  }
  return true;
}

async function startBatch(asins = null, includeClientSlides = false, { skipMissingFolders = false, publishMode = null } = {}) {
  if (state.clientBatchRunning) {
    showToast('A publication queue is already running.', 'error');
    return false;
  }

  switchTab('queue-tab');
  const catalog = state.allListings || [];
  if (!asins?.length && !catalog.length) {
    showToast('Load a catalog before starting a publication job.', 'error');
    return false;
  }

  const uniqueInputAsins = asins?.length
    ? Array.from(new Set(asins.map(a => String(a || '').trim().toUpperCase()).filter(Boolean)))
    : null;

  if (uniqueInputAsins?.length) {
    const listingMap = new Map(catalog.map(item => [String(item.asin || '').toUpperCase(), item]));
    const missing = uniqueInputAsins.filter(asin => !listingMap.has(asin));
    if (missing.length) {
      showToast(`Add ${missing.join(', ')} to the catalog before publishing.`, 'error');
      return false;
    }
  }

  const targetAsins = uniqueInputAsins?.length
    ? uniqueInputAsins
    : Array.from(new Set(catalog.map(l => String(l.asin || '').trim().toUpperCase()).filter(a => ASIN_REGEX.test(a))));

  const activeCreds = getEffectiveSpapiPayload();
  const tier = document.getElementById('queueAplusTier')?.value || 'PREMIUM';
  const premiumType = document.getElementById('queuePremiumTypeSelect')?.value || 'PREMIUM_FULL_BACKGROUND_IMAGE';
  const includeHeadline = Boolean(document.getElementById('queueIncludeBannerHeadline')?.checked);
  const activePublishMode = String(
    publishMode || state.publishMode || document.getElementById('queuePublishMode')?.value || document.getElementById('slidePublishMode')?.value || 'UPDATE'
  ).toUpperCase() === 'CREATE_NEW' ? 'CREATE_NEW' : 'UPDATE';
  state.publishMode = activePublishMode;

  const rawBaseDir = document.getElementById('slideManagerBaseDirInput')?.value?.trim()
    || document.getElementById('cfgGraphicsDir')?.value?.trim()
    || localStorage.getItem(STORAGE_KEYS.GRAPHICS_DIR)
    || undefined;
  const baseDir = rawBaseDir && (rawBaseDir.includes('/') || rawBaseDir.includes('\\')) ? rawBaseDir : undefined;

  const hasUploadedSingle = includeClientSlides && targetAsins.length === 1 && state.uploadedSlidesAsin === targetAsins[0] && Object.keys(state.uploadedSlides).length > 0;
  const hasBrowserAssets = Boolean(state.browserFolder?.asins?.size || state.browserFolder?.mobileAsins?.size);

  if (state.isVercel && !hasUploadedSingle && !hasBrowserAssets) {
    const msg = 'On the hosted Vercel deployment, click "Select A+ Folder" on Catalog (or "Browse folder" in Slide manager) before publishing.';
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
      publishMode: activePublishMode,
      activeCreds,
      baseDir
    });
  }

  const payloadObj = {
    asins: uniqueInputAsins?.length ? uniqueInputAsins : undefined,
    credentials: activeCreds,
    publishMode: activePublishMode,
    tier,
    premiumType,
    includeHeadline,
    baseDir,
    skipMissingFolders
  };

  state.queueReport = [];
  state.queueReportFilter = 'ALL';
  renderQueueReport();

  setQueueRunningUi(true, 'Starting…');
  document.getElementById('terminalLog').replaceChildren();
  document.getElementById('queueProgressBar').style.width = '0%';
  document.getElementById('queueProgressText').textContent = 'Starting publication job…';
  document.getElementById('queueEstimatedTime').textContent = '—';
  ['qProcessed', 'qSuccess', 'qUpdatedExisting', 'qCreatedNew', 'qFailed'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '0';
  });

  try {
    const res = await fetch('/api/start-bulk-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadObj)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || data.error || `Request failed (${res.status})`);

    state.activeBatchJobId = data.jobId;
    state.lastJobLogCount = 0;
    appendLog(`Job ${data.jobId} started with ${data.totalQueued} unique ASIN${data.totalQueued === 1 ? '' : 's'} · Mode: ${getPublishModeLabel(activePublishMode)}.`, 'info');
    if (state.batchPollInterval) clearInterval(state.batchPollInterval);
    state.batchPollInterval = setInterval(pollBatchStatus, 1000);
    await pollBatchStatus();
    return true;
  } catch (err) {
    setQueueRunningUi(false, 'Idle');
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
      const currentAsin = job.currentItem?.asin ? `Updating ${job.currentItem.asin}` : 'Running';
      setQueueRunningUi(true, currentAsin);
      if (job.cancelRequested) document.getElementById('stopQueueBtn').disabled = true;
      if (!state.batchPollInterval) state.batchPollInterval = setInterval(pollBatchStatus, 1000);
    }

    const percent = job.total ? Math.round((job.processed / job.total) * 100) : 0;
    document.getElementById('queueProgressBar').style.width = `${percent}%`;
    document.getElementById('queueProgressText').textContent = `${job.processed} / ${job.total} completed (${percent}%)`;
    document.getElementById('qProcessed').textContent = job.processed;
    document.getElementById('qSuccess').textContent = job.successful;
    const uEl = document.getElementById('qUpdatedExisting');
    if (uEl) uEl.textContent = job.updatedExisting ?? 0;
    const cEl = document.getElementById('qCreatedNew');
    if (cEl) cEl.textContent = job.createdNew ?? 0;
    document.getElementById('qFailed').textContent = job.failed;

    if (Array.isArray(job.results)) {
      state.queueReport = job.results;
      renderQueueReport();
    }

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
      const offset = Number(job.logOffset) || 0;
      const start = Math.max(0, (state.lastJobLogCount || 0) - offset);
      job.logs.slice(start).forEach(line => appendLog(line, /\bfailed\b|\berror\b/i.test(line) ? 'error' : (/not on Amazon -> created new/i.test(line) ? 'warning' : 'info')));
      state.lastJobLogCount = offset + job.logs.length;
    }

    if (['COMPLETED', 'CANCELLED', 'FAILED'].includes(job.status)) {
      clearInterval(state.batchPollInterval);
      state.batchPollInterval = null;
      const finalBadge = job.status === 'COMPLETED' ? 'Completed' : job.status === 'CANCELLED' ? 'Cancelled' : 'Stopped';
      setQueueRunningUi(false, finalBadge);
      document.getElementById('queueProgressText').textContent = `${job.processed} / ${job.total} processed · ${job.updatedExisting ?? 0} updated existing · ${job.createdNew ?? 0} created new · ${job.failed} failed`;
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
// 6. SP-API & OMS Database Settings & Interactive Table Selector
// ==========================================================================
async function syncLiveAmazonCatalog({ source = 'catalog', replaceCatalog = null, silentToast = false } = {}) {
  if (state.liveSyncRunning) {
    if (!silentToast) showToast('Amazon catalog sync is already running.', 'info');
    return { success: false, error: 'Already running' };
  }

  state.liveSyncRunning = true;
  const catalogBtn = document.getElementById('catalogSyncAmazonBtn');
  const settingsBtn = document.getElementById('syncLiveAmazonBtn');
  const origCatalogHtml = catalogBtn ? catalogBtn.innerHTML : '';
  const origSettingsText = settingsBtn ? settingsBtn.textContent : '';
  const box = document.getElementById('connectionStatusBox');

  const currentSource = getCatalogSource();
  const shouldReplaceCatalog = replaceCatalog !== null
    ? Boolean(replaceCatalog)
    : (source === 'settings' || (source === 'catalog' && !['db', 'import'].includes(currentSource)) || !(state.allListings && state.allListings.length));
  const statusOnly = !shouldReplaceCatalog;

  const setProgress = (btnText, statusText = null) => {
    if (catalogBtn) catalogBtn.textContent = btnText;
    if (settingsBtn) settingsBtn.textContent = btnText;
    if (box && source === 'settings' && statusText) {
      box.style.display = 'block';
      box.className = 'status-callout';
      box.textContent = statusText;
    }
  };

  if (catalogBtn) catalogBtn.disabled = true;
  if (settingsBtn) settingsBtn.disabled = true;
  setProgress('Syncing Amazon…', 'Syncing live listings and A+ content from Amazon SP-API...');

  saveCredentialsToStorage();
  const payloadCreds = getEffectiveSpapiPayload();

  try {
    const accountListingsMap = new Map();
    let hasAccountInventory = false;
    let inventorySourceLabel = '';

    const upsertAccountItem = (raw) => {
      const asin = String(raw?.asin || '').trim().toUpperCase();
      if (!ASIN_REGEX.test(asin)) return;
      const isActive = typeof raw.isActiveListing === 'boolean'
        ? raw.isActiveListing
        : /^active$/i.test(String(raw.listingStatus || ''));
      const prev = accountListingsMap.get(asin);
      if (!prev || (isActive && !prev.isActiveListing) || (!prev.sku && raw.sku)) {
        accountListingsMap.set(asin, {
          asin,
          sku: raw.sku || prev?.sku || '',
          title: raw.title || prev?.title || '',
          listingStatus: raw.listingStatus || prev?.listingStatus || '',
          isActiveListing: isActive || Boolean(prev?.isActiveListing),
          images: (Array.isArray(raw.images) && raw.images.length) ? raw.images : (prev?.images || [])
        });
      }
    };

    if (shouldReplaceCatalog) {
      // Step 1: Try SP-API Listings Items API (uses Product Listing role when Seller ID is configured)
      let listingsToken = null;
      let listingsChunk = 0;
      const seenListingTokens = new Set();

      do {
        listingsChunk++;
        const lRes = await fetch('/api/sync-live-amazon', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phase: 'listings',
            pageToken: listingsToken,
            maxSubPages: 5,
            credentials: payloadCreds
          })
        });
        const lData = await lRes.json();
        if (!lRes.ok || !lData.success) {
          throw new Error(lData.message || lData.error || `Listings sync failed (${lRes.status})`);
        }
        if (lData.unsupported) {
          break;
        }
        (Array.isArray(lData.items) ? lData.items : []).forEach(upsertAccountItem);
        const totalHint = lData.numberOfResults ? `/${lData.numberOfResults}` : '';
        setProgress(
          `Fetching listings (${accountListingsMap.size}${totalHint})…`,
          `Fetching seller account listings from Amazon SP-API (${accountListingsMap.size}${totalHint} ASINs)...`
        );

        const nextTok = lData.nextPageToken || null;
        if (!nextTok || seenListingTokens.has(nextTok)) {
          listingsToken = null;
        } else {
          seenListingTokens.add(nextTok);
          listingsToken = nextTok;
        }
      } while (listingsToken && listingsChunk < 80);

      if (accountListingsMap.size > 0) {
        hasAccountInventory = true;
        inventorySourceLabel = 'Seller Listings API';
      } else {
        // Step 2: Try Merchant Listings Report (GET_MERCHANT_LISTINGS_ALL_DATA) when Seller ID is absent or Listings API unavailable
        try {
          const rStartRes = await fetch('/api/sync-live-amazon', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phase: 'report_start',
              credentials: payloadCreds
            })
          });
          const rStart = await rStartRes.json();
          if (rStartRes.ok && rStart.success && !rStart.unsupported && rStart.reportId) {
            for (let poll = 1; poll <= 12; poll++) {
              setProgress(
                `Reading account report (${poll}/12)…`,
                `Waiting for Amazon Seller Central listings report (${poll}/12)...`
              );
              await new Promise(resolve => setTimeout(resolve, 2000));
              const rPollRes = await fetch('/api/sync-live-amazon', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  phase: 'report_poll',
                  reportId: rStart.reportId,
                  credentials: payloadCreds
                })
              });
              const rPoll = await rPollRes.json();
              if (!rPollRes.ok || !rPoll.success || rPoll.unsupported) break;
              if (rPoll.processingStatus === 'DONE') {
                (Array.isArray(rPoll.items) ? rPoll.items : []).forEach(upsertAccountItem);
                if (accountListingsMap.size > 0) {
                  hasAccountInventory = true;
                  inventorySourceLabel = 'Merchant Listings Report';
                }
                break;
              }
            }
          }
        } catch (_) {}
      }
    }

    // Step 3: Fetch A+ Content Documents & ASIN Relations
    let pageToken = null;
    let pageNum = 0;
    let totalDocs = 0;
    let totalFailed = 0;
    let totalUnlinked = 0;
    let totalSkippedNotFound = 0;
    let totalSkippedIneligible = 0;
    const mergedUpdatesMap = new Map();
    const seenTokens = new Set();

    do {
      pageNum++;
      const progressText = `Syncing A+ p${pageNum} (${mergedUpdatesMap.size} ASINs)…`;
      setProgress(
        progressText,
        `Syncing live Amazon A+ status (page ${pageNum}, ${mergedUpdatesMap.size} ASINs matched so far)...`
      );

      const res = await fetch('/api/sync-live-amazon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phase: 'aplus',
          chunked: true,
          pageToken,
          statusOnly,
          replaceCatalog: shouldReplaceCatalog,
          skipServerMerge: shouldReplaceCatalog,
          credentials: payloadCreds
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || `Sync failed (${res.status})`);
      }

      totalDocs += Number(data.docsInPage || 0);
      totalFailed += Number(data.failedDocsCount || 0);
      totalUnlinked += Number(data.unlinkedDocsCount || 0);
      totalSkippedNotFound += Number(data.skippedNotFoundCount || 0);
      totalSkippedIneligible += Number(data.skippedIneligibleCount || 0);

      (Array.isArray(data.updates) ? data.updates : []).forEach(u => {
        const asinKey = String(u.asin || '').trim().toUpperCase();
        if (!asinKey) return;
        const prev = mergedUpdatesMap.get(asinKey);
        if (!prev) {
          mergedUpdatesMap.set(asinKey, u);
          return;
        }
        const prevValid = prev.isCatalogValid !== false ? 1 : 0;
        const nextValid = u.isCatalogValid !== false ? 1 : 0;
        const uTime = u.lastUpdated ? new Date(u.lastUpdated).getTime() : 0;
        const prevTime = prev?.lastUpdated ? new Date(prev.lastUpdated).getTime() : 0;
        const shouldReplace =
          (nextValid > prevValid) ||
          (nextValid === prevValid && u.liveOnAmazon && !prev.liveOnAmazon) ||
          (nextValid === prevValid && Boolean(u.liveOnAmazon) === Boolean(prev.liveOnAmazon) && uTime > prevTime);
        const chosen = shouldReplace ? { ...u } : { ...prev };
        chosen.liveOnAmazon = Boolean(prev.liveOnAmazon || u.liveOnAmazon);
        chosen.isCatalogValid = Boolean(prev.isCatalogValid !== false || u.isCatalogValid !== false);
        mergedUpdatesMap.set(asinKey, chosen);
      });

      const nextToken = data.nextPageToken || null;
      if (nextToken && seenTokens.has(nextToken)) break;
      if (nextToken) seenTokens.add(nextToken);
      pageToken = nextToken;
    } while (pageToken && pageNum < 200);

    if (!hasAccountInventory && totalDocs === 0 && mergedUpdatesMap.size === 0) {
      const emptyMsg = 'No A+ documents or listings were returned for the selected marketplace.';
      if (source === 'settings') showCallout(emptyMsg, 'info');
      showToast(emptyMsg, 'info');
      return { success: true, totalDocs: 0, pageCount: pageNum, matchedCount: 0 };
    }

    const prevList = Array.isArray(state.allListings) ? state.allListings : [];
    const prevByAsin = new Map();
    prevList.forEach(item => {
      const k = String(item?.asin || '').trim().toUpperCase();
      if (k && !prevByAsin.has(k)) prevByAsin.set(k, item);
    });

    let nextList = [];
    let liveCount = 0;
    let updatedExistingRows = 0;
    let excludedNonAccountAplus = 0;

    if (statusOnly) {
      // Keep user's DB/CSV catalog intact and update A+ statuses for matching ASINs only
      nextList = prevList.map(entry => {
        const key = String(entry?.asin || '').trim().toUpperCase();
        const u = mergedUpdatesMap.get(key);
        if (!u) return entry;
        updatedExistingRows++;
        if (u.liveOnAmazon) liveCount++;
        return {
          ...entry,
          status: (u.status && u.status !== 'UNKNOWN') ? u.status : entry.status,
          liveOnAmazon: Boolean(u.liveOnAmazon),
          publicationMode: 'LIVE',
          contentReferenceKey: u.contentReferenceKey || entry.contentReferenceKey,
          contentDocumentName: u.contentDocumentName || entry.contentDocumentName,
          templateType: u.templateType || entry.templateType,
          lastUpdated: u.lastUpdated || entry.lastUpdated,
          auditTimestamp: u.auditTimestamp || entry.auditTimestamp,
          moderationWarnings: Array.isArray(u.moderationWarnings) ? u.moderationWarnings : entry.moderationWarnings,
          moderationErrors: u.liveOnAmazon ? [] : entry.moderationErrors
        };
      });
    } else if (hasAccountInventory) {
      // Authoritative reconciliation against actual Seller Central account listings
      let nextId = 0;
      for (const [asinKey, acc] of accountListingsMap.entries()) {
        const u = mergedUpdatesMap.get(asinKey);
        const prev = prevByAsin.get(asinKey);
        const isLive = Boolean(u?.liveOnAmazon);
        if (isLive) liveCount++;
        nextId++;
        nextList.push({
          id: nextId,
          asin: asinKey,
          sku: acc.sku || u?.sku || prev?.sku || '',
          title: acc.title || u?.title || prev?.title || `Amazon Product (${asinKey})`,
          category: prev?.category || 'Amazon Account',
          templateType: u?.templateType || prev?.templateType || 'PREMIUM_A_PLUS',
          slideCount: prev?.slideCount || 7,
          status: (u?.status && u.status !== 'UNKNOWN') ? u.status : 'DRAFT',
          liveOnAmazon: isLive,
          publicationMode: u ? 'LIVE' : undefined,
          listingStatus: acc.listingStatus || undefined,
          moderationErrors: isLive ? [] : (prev?.moderationErrors || []),
          moderationWarnings: Array.isArray(u?.moderationWarnings) ? u.moderationWarnings : [],
          images: (Array.isArray(prev?.images) && prev.images.length) ? prev.images : (acc.images || []),
          contentReferenceKey: u?.contentReferenceKey || null,
          contentDocumentName: u?.contentDocumentName || null,
          lastUpdated: u?.lastUpdated || new Date().toISOString().split('T')[0],
          auditTimestamp: u?.auditTimestamp || new Date().toISOString()
        });
      }
      for (const [asinKey, u] of mergedUpdatesMap.entries()) {
        if (u.isCatalogValid !== false && u.isLinkedRelation !== false && !accountListingsMap.has(asinKey)) {
          excludedNonAccountAplus++;
        }
      }
    } else {
      // Replace stale default catalog with valid, linked, deduplicated A+ catalog ASINs
      let nextId = 0;
      for (const [asinKey, u] of mergedUpdatesMap.entries()) {
        if (u.isCatalogValid === false || u.isLinkedRelation === false) continue;
        const prev = prevByAsin.get(asinKey);
        if (u.liveOnAmazon) liveCount++;
        nextId++;
        nextList.push({
          id: nextId,
          asin: asinKey,
          sku: u.sku || prev?.sku || 'AMZ-SYNCED',
          title: u.title || (prev?.title && !prev.title.startsWith('Folder ASIN ') ? prev.title : '') || u.contentDocumentName || `Amazon Product (${asinKey})`,
          category: prev?.category || 'Amazon Sync',
          templateType: u.templateType || prev?.templateType || 'PREMIUM_A_PLUS',
          slideCount: prev?.slideCount || 7,
          status: (u.status && u.status !== 'UNKNOWN') ? u.status : 'DRAFT',
          liveOnAmazon: Boolean(u.liveOnAmazon),
          publicationMode: 'LIVE',
          moderationErrors: u.liveOnAmazon ? [] : (prev?.moderationErrors || []),
          moderationWarnings: Array.isArray(u.moderationWarnings) ? u.moderationWarnings : [],
          images: Array.isArray(prev?.images) ? prev.images : [],
          contentReferenceKey: u.contentReferenceKey || null,
          contentDocumentName: u.contentDocumentName || null,
          lastUpdated: u.lastUpdated || new Date().toISOString().split('T')[0],
          auditTimestamp: u.auditTimestamp || new Date().toISOString()
        });
      }
    }

    if (shouldReplaceCatalog) {
      const commitBody = JSON.stringify({ phase: 'commit', items: nextList, credentials: payloadCreds });
      if (!state.isVercel || commitBody.length <= 3.5 * 1024 * 1024) {
        try {
          await fetch('/api/sync-live-amazon', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: commitBody
          });
        } catch (_) {}
      }
    }

    try { localStorage.removeItem(STORAGE_KEYS.CATALOG_CLEARED); } catch (_) {}
    state.hasSyncedAmazonThisSession = true;
    state.allListings = nextList;
    state.loadedItems = nextList;
    state.catalogStatus = 'ready';
    setCatalogStatus('ready', nextList.length ? 'Amazon status synced' : 'Catalog is empty');
    saveCatalogCache(nextList, shouldReplaceCatalog ? 'amazon' : currentSource);

    populateAsinDatalist();
    if (state.browserFolder?.asins?.size > 0 || state.browserFolder?.mobileAsins?.size > 0) {
      recomputeBrowserFolderSync();
      updateFolderSyncUi();
    }
    state.currentPage = 1;
    paginateAndRenderClientListings();
    updateSelectedCounter();

    const notes = [];
    const excludedInvalid = totalSkippedNotFound + totalSkippedIneligible;
    if (excludedInvalid > 0) notes.push(`${excludedInvalid} deleted/ineligible ASIN(s) excluded`);
    if (excludedNonAccountAplus > 0) notes.push(`${excludedNonAccountAplus} non-inventory A+ ASIN(s) excluded`);
    if (totalFailed > 0) notes.push(`${totalFailed} doc(s) failed relation lookup`);
    if (totalUnlinked > 0) notes.push(`${totalUnlinked} unlinked doc(s)`);
    const noteText = notes.length ? ` (${notes.join(', ')})` : '';

    let summaryMsg;
    if (statusOnly) {
      summaryMsg = `Updated A+ status for ${updatedExistingRows} of ${nextList.length} catalog listings (${liveCount} verified live across ${totalDocs} A+ docs)${noteText}.`;
    } else if (hasAccountInventory) {
      summaryMsg = `Synced ${nextList.length} listings from ${inventorySourceLabel} (${liveCount} live A+ across ${totalDocs} A+ docs)${noteText}.`;
    } else {
      const nonLiveCount = Math.max(0, nextList.length - liveCount);
      summaryMsg = `Synced ${nextList.length} valid ASINs across ${totalDocs} A+ docs (${liveCount} Approved/Live, ${nonLiveCount} Draft/In-Review)${noteText}.`;
    }

    if (source === 'settings') showCallout(summaryMsg, 'success');
    if (!silentToast) showToast(summaryMsg, nextList.length > 0 ? 'success' : 'info', 6500);
    return { success: true, totalDocs, pageCount: pageNum, matchedCount: nextList.length };
  } catch (err) {
    if (source === 'settings') showCallout(`Sync error: ${err.message}`, 'error');
    if (!silentToast) showToast(`Amazon status sync failed: ${err.message}`, 'error', 6000);
    return { success: false, error: err.message };
  } finally {
    state.liveSyncRunning = false;
    if (catalogBtn) {
      catalogBtn.disabled = false;
      catalogBtn.innerHTML = origCatalogHtml;
    }
    if (settingsBtn) {
      settingsBtn.disabled = false;
      settingsBtn.textContent = origSettingsText;
    }
  }
}

async function fetchConfig() {
  try {
    const res = await fetch('/api/config');
    if (!res.ok) throw new Error(`Configuration request failed (${res.status})`);
    const data = await res.json();

    const marketplaceEl = document.getElementById('cfgMarketplace');
    if (marketplaceEl && data.marketplaceId) {
      marketplaceEl.value = data.marketplaceId;
    }
    const regionEl = document.getElementById('cfgAwsRegion');
    if (regionEl && data.awsRegion) {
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
      syncFolderPathInputs(data.graphicsDir);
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
    const statusColEl = document.getElementById('cfgDbStatusCol');
    const statusValEl = document.getElementById('cfgDbStatusVal');
    const enabledOnlyEl = document.getElementById('cfgDbEnabledOnly');
    if (statusColEl && !statusColEl.value && data.statusCol !== undefined) statusColEl.value = data.statusCol;
    if (statusValEl && statusValEl.value === '' && data.statusVal !== undefined) statusValEl.value = data.statusVal;
    let storedDb = {};
    try { storedDb = JSON.parse(localStorage.getItem(STORAGE_KEYS.DB) || '{}'); } catch (_) {}
    if (enabledOnlyEl && !Object.hasOwn(storedDb, 'enabledOnly') && data.enabledOnly !== undefined) {
      enabledOnlyEl.checked = Boolean(data.enabledOnly);
    }
    syncStatusFilterInputsState();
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

  if (selAmazon) {
    populateFilteredDropdown(selAmazon, tables, currentAmazon, 'Select Listing / Amazon Table');
    selAmazon.onchange = (e) => {
      document.getElementById('cfgDbAmazonTable').value = e.target.value;
      if (e.target.value) showDbCallout(`Selected Amazon table: '${e.target.value}'`, 'info');
    };
  }

  if (selProducts) {
    populateFilteredDropdown(selProducts, tables, currentProducts, 'Select Products Master Table');
    selProducts.onchange = (e) => {
      document.getElementById('cfgDbProductsTable').value = e.target.value;
      if (e.target.value) showDbCallout(`Selected Products table: '${e.target.value}'`, 'info');
    };
  }

  if (searchAmz && selAmazon) {
    searchAmz.oninput = (e) => {
      const q = e.target.value.toLowerCase().trim();
      const filtered = q ? allDiscoveredTables.filter(t => t.toLowerCase().includes(q)) : allDiscoveredTables;
      const cur = document.getElementById('cfgDbAmazonTable').value.trim();
      populateFilteredDropdown(selAmazon, filtered, cur, `Showing ${filtered.length} matching tables`);
    };
  }

  if (searchProd && selProducts) {
    searchProd.oninput = (e) => {
      const q = e.target.value.toLowerCase().trim();
      const filtered = q ? allDiscoveredTables.filter(t => t.toLowerCase().includes(q)) : allDiscoveredTables;
      const cur = document.getElementById('cfgDbProductsTable').value.trim();
      populateFilteredDropdown(selProducts, filtered, cur, `Showing ${filtered.length} matching tables`);
    };
  }
}

function readDbFormPayload() {
  const selAmz = document.getElementById('selDbAmazonTable');
  const selProd = document.getElementById('selDbProductsTable');
  const amazonTable = (selAmz && selAmz.value) ? selAmz.value.trim() : document.getElementById('cfgDbAmazonTable').value.trim();
  const productsTable = (selProd && selProd.value) ? selProd.value.trim() : document.getElementById('cfgDbProductsTable').value.trim();

  return {
    host: document.getElementById('cfgDbHost').value.trim(),
    port: document.getElementById('cfgDbPort').value.trim(),
    user: document.getElementById('cfgDbUser').value.trim(),
    password: document.getElementById('cfgDbPassword').value,
    database: document.getElementById('cfgDbName').value.trim(),
    amazonTable,
    marketplaceCol: document.getElementById('cfgDbMarketplaceCol').value.trim(),
    marketplaceVal: document.getElementById('cfgDbMarketplaceVal').value.trim(),
    productsTable,
    categoryCol: document.getElementById('cfgDbCategoryCol').value.trim(),
    categoryVal: document.getElementById('cfgDbCategoryVal').value.trim(),
    statusCol: document.getElementById('cfgDbStatusCol')?.value?.trim() || '',
    statusVal: document.getElementById('cfgDbStatusVal')?.value?.trim() || '',
    enabledOnly: document.getElementById('cfgDbEnabledOnly')?.checked !== false,
    amzJoinKey: document.getElementById('cfgDbAmzJoinKey').value.trim(),
    prodJoinKey: document.getElementById('cfgDbProdJoinKey').value.trim()
  };
}

function initSettings() {
  document.getElementById('dbSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    saveCredentialsToStorage();
    const dbPayload = readDbFormPayload();

    try {
      const res = await fetch('/api/db-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dbPayload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || `Save failed (${res.status})`);
      showDbCallout('Database settings saved on the application server.', 'success');
      await fetchDbConfig();
    } catch (err) {
      showDbCallout('Failed to save DB config: ' + err.message, 'error');
    }
  });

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

  document.getElementById('syncOmsDbBtn').addEventListener('click', async () => {
    const syncBtn = document.getElementById('syncOmsDbBtn');
    const originalLabel = syncBtn.textContent;
    const dbPayload = readDbFormPayload();

    if (!dbPayload.amazonTable || !dbPayload.productsTable) {
      showDbCallout('Please select both your Amazon listing table and Products master table before fetching.', 'error');
      return;
    }

    syncBtn.textContent = 'Loading listings…';
    syncBtn.disabled = true;
    showDbCallout(`Connecting to database and running query on ${dbPayload.amazonTable}...`, 'info');

    try {
      const startTime = performance.now();
      const res = await fetch('/api/sync-db', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dbPayload)
      });
      const data = await res.json();
      const elapsed = ((performance.now() - startTime) / 1000).toFixed(1);

      if (res.ok && data.success && Array.isArray(data.items)) {
        const cleanItems = dedupeListingsByAsin(data.items);
        const activeFilter = data.queryInfo?.statusFilter && data.queryInfo.statusFilter !== 'None'
          ? ` (${data.queryInfo.statusFilter})`
          : '';
        showDbCallout(`Loaded ${cleanItems.length} listings${activeFilter} in ${elapsed}s.`, 'success');
        try { localStorage.removeItem(STORAGE_KEYS.CATALOG_CLEARED); } catch (_) {}
        state.allListings = cleanItems;
        state.loadedItems = cleanItems;
        state.selectedAsins.clear();
        state.catalogStatus = 'ready';
        setCatalogStatus('ready', cleanItems.length ? 'Catalog loaded' : 'Catalog is empty');
        saveCatalogCache(cleanItems, 'db');
        populateAsinDatalist();
        if (state.browserFolder?.asins?.size > 0) {
          recomputeBrowserFolderSync();
          updateFolderSyncUi();
        }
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

  ['cfgAwsRegion', 'cfgMarketplace'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', saveCredentialsToStorage);
  });
  ['cfgDbHost', 'cfgDbPort', 'cfgDbUser', 'cfgDbPassword', 'cfgDbName', 'cfgDbAmazonTable', 'cfgDbProductsTable', 'cfgDbMarketplaceCol', 'cfgDbMarketplaceVal', 'cfgDbCategoryCol', 'cfgDbCategoryVal', 'cfgDbStatusCol', 'cfgDbStatusVal', 'cfgDbAmzJoinKey', 'cfgDbProdJoinKey'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', saveCredentialsToStorage);
  });
  const enabledOnlyToggle = document.getElementById('cfgDbEnabledOnly');
  if (enabledOnlyToggle) {
    enabledOnlyToggle.addEventListener('change', () => {
      syncStatusFilterInputsState();
      saveCredentialsToStorage();
    });
  }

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

  document.getElementById('syncLiveAmazonBtn')?.addEventListener('click', () => {
    syncLiveAmazonCatalog({ source: 'settings' });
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

  const cfgGraphicsDirEl = document.getElementById('cfgGraphicsDir');
  const slideMgrBaseDirEl = document.getElementById('slideManagerBaseDirInput');

  if (cfgGraphicsDirEl) {
    cfgGraphicsDirEl.addEventListener('input', (e) => {
      syncFolderPathInputs(e.target.value, { skipElementId: 'cfgGraphicsDir' });
      try { localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, e.target.value.trim()); } catch (_) {}
    });
  }
  if (slideMgrBaseDirEl) {
    slideMgrBaseDirEl.addEventListener('input', (e) => {
      syncFolderPathInputs(e.target.value, { skipElementId: 'slideManagerBaseDirInput' });
      try { localStorage.setItem(STORAGE_KEYS.GRAPHICS_DIR, e.target.value.trim()); } catch (_) {}
    });
  }

  const settingsFolderInput = document.getElementById('settingsFolderInput');
  if (settingsFolderInput) {
    settingsFolderInput.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      const summary = indexBrowserFolderFiles(files);
      const activeAsin = document.getElementById('slideManagerAsinInput')?.value?.trim().toUpperCase();
      if (activeAsin && ASIN_REGEX.test(activeAsin) && (state.browserFolder.asins.has(activeAsin) || state.browserFolder.mobileAsins.has(activeAsin))) {
        await loadAsinSlidesFromBrowserFolder(activeAsin);
      }

      showToast(
        `Scanned '${summary.rootName}': ${summary.readyFolders} ASIN folders (${summary.completeFolders} desktop 7/7, ${summary.mobileCompleteFolders} mobile 7/7).`,
        summary.readyFolders > 0 ? 'success' : 'info'
      );
      e.target.value = '';
    });
  }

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
          syncFolderPathInputs(data.path);

          if (badge) {
            const mobileTag = data.mobileCompleteFolders ? ` · ${data.mobileCompleteFolders} mobile` : '';
            badge.textContent = `Active (${data.completeFolders || data.readyFolders || 0} ASINs Ready${mobileTag})`;
            badge.className = 'pill-badge pill-approved';
          }

          if (callout) {
            callout.style.display = 'block';
            callout.className = 'status-callout success';
            callout.textContent = data.message || 'Directory verified.';
          }
          showToast(
            `Graphics folder verified: ${data.totalFolders} folders, ${data.readyFolders} ready${data.mobileCompleteFolders ? ` (${data.mobileCompleteFolders} mobile 7/7)` : ''}.`,
            'success'
          );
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

  document.getElementById('closeConfirmModalBtn')?.addEventListener('click', () => resolveConfirmDialog(false));
  document.getElementById('cancelConfirmBtn')?.addEventListener('click', () => resolveConfirmDialog(false));
  document.getElementById('acceptConfirmBtn')?.addEventListener('click', () => resolveConfirmDialog(true));

  document.getElementById('closeExtraFoldersBtn')?.addEventListener('click', () => closeModal('extraFoldersModal'));
  document.getElementById('dismissExtraFoldersBtn')?.addEventListener('click', () => closeModal('extraFoldersModal'));
  document.getElementById('importExtraFoldersBtn')?.addEventListener('click', async () => {
    const extras = state.folderSync.extraFolderAsins || [];
    if (!extras.length) return closeModal('extraFoldersModal');
    const btn = document.getElementById('importExtraFoldersBtn');
    const original = btn.textContent;
    btn.textContent = 'Adding…';
    btn.disabled = true;
    try {
      const res = await fetch('/api/import-folder-asins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: extras })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Could not add folder ASINs');
      try { localStorage.removeItem(STORAGE_KEYS.CATALOG_CLEARED); } catch (_) {}
      if (Array.isArray(data.items) && data.items.length) {
        const merged = dedupeListingsByAsin([...(state.allListings || []), ...data.items]);
        state.allListings = merged;
        saveCatalogCache(merged, 'import');
      }
      closeModal('extraFoldersModal');
      await fetchListings();
      if (state.folderSync.source === 'host') {
        await handleSyncAndCheckFolder();
      }
      showToast(data.message || `Added ${data.addedCount} ASINs to dashboard.`, 'success');
    } catch (err) {
      showToast(`Failed adding ASINs: ${err.message}`, 'error');
    } finally {
      btn.textContent = original;
      btn.disabled = false;
    }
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
          try { localStorage.removeItem(STORAGE_KEYS.CATALOG_CLEARED); } catch (_) {}
          const importedList = Array.isArray(data.importedItems) ? data.importedItems : (Array.isArray(data.items) ? data.items : []);
          if (importedList.length) {
            const byAsin = new Map((state.allListings || []).map(item => [String(item.asin || '').trim().toUpperCase(), item]));
            for (const row of importedList) {
              const asin = String(row.asin || '').trim().toUpperCase();
              if (!asin) continue;
              const prev = byAsin.get(asin);
              byAsin.set(asin, prev ? { ...prev, sku: row.sku || prev.sku } : row);
            }
            const merged = dedupeListingsByAsin(Array.from(byAsin.values()));
            state.allListings = merged;
            saveCatalogCache(merged, 'import');
          }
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
      if (event.target === modal) {
        if (modal.id === 'confirmActionModal') resolveConfirmDialog(false);
        else closeModal(modal.id);
      }
    });
  });

  document.addEventListener('keydown', event => {
    const activeModal = document.querySelector('.modal-overlay.active');
    if (!activeModal) return;
    if (event.key === 'Escape') {
      if (activeModal.id === 'confirmActionModal') resolveConfirmDialog(false);
      else closeModal(activeModal.id);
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
