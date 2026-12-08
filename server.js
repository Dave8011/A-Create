require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const axios = require('axios');
const { SpApiClient, INDIA_MARKETPLACE_ID } = require('./spapi_client');
const { omsDb } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Ensure data and uploads directory exist (supports Vercel /tmp)
const DATA_DIR = process.env.VERCEL ? path.join('/tmp', 'data') : path.join(__dirname, 'data');
const UPLOADS_DIR = process.env.VERCEL ? path.join('/tmp', 'uploads') : path.join(__dirname, 'uploads');
try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch (err) {
  console.warn('Could not initialize storage dirs:', err.message);
}

// Multer storage for CSV and image uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    cb(null, ['.csv', '.tsv', '.txt'].includes(extension));
  }
});

// Initialize SP-API client
const spapi = new SpApiClient({
  isSandbox: process.env.SP_API_SANDBOX === 'true' || (process.env.SP_API_SANDBOX !== 'false' && !(process.env.EU_REFRESH_TOKEN || process.env.SP_API_REFRESH_TOKEN)),
  marketplaceId: process.env.EU_MARKETPLACE_ID || process.env.SP_API_MARKETPLACE_ID || INDIA_MARKETPLACE_ID,
  clientId: process.env.EU_SELLING_PARTNER_APP_CLIENT_ID || process.env.SP_API_CLIENT_ID || '',
  clientSecret: process.env.EU_SELLING_PARTNER_APP_CLIENT_SECRET || process.env.SP_API_CLIENT_SECRET || '',
  refreshToken: process.env.EU_REFRESH_TOKEN || process.env.SP_API_REFRESH_TOKEN || '',
  sellerId: process.env.EU_SELLER_ID || process.env.SELLER_ID || '',
  awsRegion: process.env.EU_AWS_REGION || process.env.SP_API_AWS_REGION || 'eu-west-1'
});

// Load listings with in-memory fallback for serverless hosting
const LISTINGS_FILE = path.join(DATA_DIR, 'listings.json');
let inMemoryListings = [];
let listingsLoaded = false;

function getListings() {
  if (listingsLoaded) return inMemoryListings;
  
  if (fs.existsSync(LISTINGS_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(LISTINGS_FILE, 'utf-8'));
      if (Array.isArray(data)) {
        inMemoryListings = data;
        listingsLoaded = true;
        return data;
      }
    } catch (_) {}
  }

  // Fallback to repository data/listings.json (ensures Vercel & restarts always load all 774 listings)
  const bundledFile = path.join(__dirname, 'data', 'listings.json');
  if (bundledFile !== LISTINGS_FILE && fs.existsSync(bundledFile)) {
    try {
      const data = JSON.parse(fs.readFileSync(bundledFile, 'utf-8'));
      if (Array.isArray(data) && data.length > 0) {
        inMemoryListings = data;
        listingsLoaded = true;
        try { fs.writeFileSync(LISTINGS_FILE, JSON.stringify(data, null, 2)); } catch (_) {}
        return data;
      }
    } catch (_) {}
  }

  listingsLoaded = true;
  return inMemoryListings;
}

function saveListings(listings) {
  inMemoryListings = listings || [];
  listingsLoaded = true;
  try {
    fs.writeFileSync(LISTINGS_FILE, JSON.stringify(listings, null, 2));
  } catch (err) {
    console.warn('Could not write listings to disk, retained in memory:', err.message);
  }
}

// Active batch processing queue state
let currentBatchJob = null;

// ======================== API ROUTES ========================

// OMS Database Routes
app.get('/api/db-config', (req, res) => {
  res.json(omsDb.getConfigSummary());
});

app.post('/api/db-config', (req, res) => {
  const { 
    host, port, user, password, database,
    amazonTable, productsTable, marketplaceCol, marketplaceVal,
    categoryCol, categoryVal, statusCol, statusVal, enabledOnly,
    joinKey, amzJoinKey, prodJoinKey
  } = req.body;

  omsDb.updateConfig({ 
    host, port, user, password, database,
    amazonTable, productsTable, marketplaceCol, marketplaceVal,
    categoryCol, categoryVal, statusCol, statusVal, enabledOnly,
    joinKey, amzJoinKey, prodJoinKey
  });

  // Persist to local .env file
  try {
    const envPath = path.join(__dirname, '.env');
    let envContent = '';
    if (fs.existsSync(envPath)) envContent = fs.readFileSync(envPath, 'utf-8');

    const updateEnvVar = (key, val) => {
      if (val === undefined) return;
      const regex = new RegExp(`^${key}=.*$`, 'm');
      if (regex.test(envContent)) {
        envContent = envContent.replace(regex, `${key}="${val !== null && val !== undefined ? val : ''}"`);
      } else {
        envContent += `\n${key}="${val !== null && val !== undefined ? val : ''}"`;
      }
    };

    updateEnvVar('DB_HOST', host);
    updateEnvVar('DB_PORT', port || 3306);
    updateEnvVar('DB_USER', user);
    if (password) updateEnvVar('DB_PASSWORD', password);
    updateEnvVar('DB_NAME', database);

    // Table & filter customizations
    updateEnvVar('DB_TABLE_AMAZON', amazonTable);
    updateEnvVar('DB_TABLE_PRODUCTS', productsTable);
    updateEnvVar('DB_MARKETPLACE_COL', marketplaceCol);
    updateEnvVar('DB_MARKETPLACE_VAL', marketplaceVal);
    updateEnvVar('DB_CATEGORY_COL', categoryCol);
    updateEnvVar('DB_CATEGORY_VAL', categoryVal);
    updateEnvVar('DB_STATUS_COL', statusCol);
    updateEnvVar('DB_STATUS_VAL', statusVal);
    if (enabledOnly !== undefined) {
      updateEnvVar('DB_ENABLED_ONLY', (enabledOnly === true || enabledOnly === 'true' || enabledOnly === 1 || enabledOnly === '1') ? 'true' : 'false');
    }
    updateEnvVar('DB_JOIN_KEY', joinKey || amzJoinKey);
    updateEnvVar('DB_AMZ_JOIN_KEY', amzJoinKey || joinKey);
    updateEnvVar('DB_PROD_JOIN_KEY', prodJoinKey);

    fs.writeFileSync(envPath, envContent.trim() + '\n', { mode: 0o600 });
    try {
      fs.chmodSync(envPath, 0o600);
    } catch (_) {}
  } catch (err) {
    console.error('Failed to update .env:', err.message);
  }

  res.json({ success: true, config: omsDb.getConfigSummary() });
});

app.post('/api/test-db', async (req, res) => {
  const result = await omsDb.testConnection(req.body || {});
  res.json(result);
});

app.post('/api/db-columns', async (req, res) => {
  const { table, ...creds } = req.body || {};
  const tableName = table || req.query.table;
  const result = await omsDb.getColumnsForTable(tableName, creds);
  res.json(result);
});

app.post('/api/sync-db', async (req, res) => {
  try {
    const result = await omsDb.fetchPTFSListings(req.body || {});
    if (result.success) {
      const currentListings = getListings();
      const existingMap = new Map();
      currentListings.forEach(item => {
        if (item && item.asin) existingMap.set(item.asin.toUpperCase(), item);
      });

      // Merge to preserve approved and live statuses!
      const mergedItems = result.items.map(newItem => {
        const existing = existingMap.get((newItem.asin || '').toUpperCase());
        if (existing) {
          return {
            ...newItem,
            status: (existing.status && existing.status !== 'DRAFT') ? existing.status : (existing.liveOnAmazon ? 'APPROVED' : newItem.status),
            liveOnAmazon: Boolean(existing.liveOnAmazon || newItem.liveOnAmazon),
            auditTimestamp: existing.auditTimestamp || newItem.auditTimestamp,
            contentReferenceKey: existing.contentReferenceKey || newItem.contentReferenceKey,
            moderationErrors: (existing.moderationErrors && existing.moderationErrors.length > 0) ? existing.moderationErrors : newItem.moderationErrors,
            templateType: existing.templateType || newItem.templateType
          };
        }
        return newItem;
      });

      saveListings(mergedItems);
      const statusNote = result.queryInfo?.statusFilter && result.queryInfo.statusFilter !== 'None'
        ? ` (active filter: ${result.queryInfo.statusFilter})`
        : '';
      res.json({
        success: true,
        message: `Successfully loaded ${mergedItems.length} real listings from ${result.queryInfo.amazonTable} & ${result.queryInfo.productsTable}${statusNote}!`,
        count: mergedItems.length,
        items: mergedItems,
        queryInfo: result.queryInfo
      });
    } else {
      res.status(400).json({ success: false, message: 'Failed to fetch listings from OMS' });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/clear-listings', (req, res) => {
  saveListings([]);
  res.json({ success: true, message: 'All listings cleared' });
});

// 1. Config & Settings
app.get('/api/config', (req, res) => {
  const summary = spapi.getConfigSummary();
  summary.graphicsDir = process.env.APLUS_GRAPHICS_DIR || getDefaultGraphicsDir();
  summary.isVercel = Boolean(process.env.VERCEL);
  res.json(summary);
});

app.post('/api/config', (req, res) => {
  const { 
    clientId, 
    clientSecret, 
    refreshToken, 
    sellerId, 
    awsRegion, 
    marketplaceId, 
    isSandbox
  } = req.body;

  spapi.updateConfig({ 
    clientId, 
    clientSecret, 
    refreshToken, 
    sellerId, 
    awsRegion, 
    marketplaceId, 
    isSandbox 
  });

  // Save securely to local .env file on the user's computer
  try {
    const envPath = path.join(__dirname, '.env');
    let envContent = '';
    if (fs.existsSync(envPath)) envContent = fs.readFileSync(envPath, 'utf-8');

    const updateEnvVar = (key, val) => {
      if (val === undefined || val === null) return;
      // Protect existing credentials: do not overwrite with empty strings if not provided
      if (val === '' && (key.includes('SECRET') || key.includes('TOKEN') || key.includes('CLIENT_ID') || key.includes('SELLER_ID')) && (new RegExp(`^${key}=.+`, 'm')).test(envContent)) {
        return;
      }
      const regex = new RegExp(`^${key}=.*$`, 'm');
      if (regex.test(envContent)) {
        envContent = envContent.replace(regex, `${key}="${val !== undefined ? val : ''}"`);
      } else {
        envContent += `\n${key}="${val !== undefined ? val : ''}"`;
      }
    };

    // 1. Primary EU_* credentials
    if (clientId !== undefined && clientId !== '') updateEnvVar('EU_SELLING_PARTNER_APP_CLIENT_ID', clientId);
    if (clientSecret !== undefined && clientSecret !== '') updateEnvVar('EU_SELLING_PARTNER_APP_CLIENT_SECRET', clientSecret);
    if (refreshToken !== undefined && refreshToken !== '') updateEnvVar('EU_REFRESH_TOKEN', refreshToken);
    if (sellerId !== undefined && sellerId !== '') updateEnvVar('EU_SELLER_ID', sellerId);
    if (awsRegion !== undefined && awsRegion !== '') updateEnvVar('EU_AWS_REGION', awsRegion || 'eu-west-1');
    if (marketplaceId !== undefined && marketplaceId !== '') updateEnvVar('EU_MARKETPLACE_ID', marketplaceId || INDIA_MARKETPLACE_ID);

    // 2. Standard SP_API_* aliases for maximum compatibility
    if (clientId !== undefined && clientId !== '') updateEnvVar('SP_API_CLIENT_ID', clientId);
    if (clientSecret !== undefined && clientSecret !== '') updateEnvVar('SP_API_CLIENT_SECRET', clientSecret);
    if (refreshToken !== undefined && refreshToken !== '') updateEnvVar('SP_API_REFRESH_TOKEN', refreshToken);
    if (marketplaceId !== undefined && marketplaceId !== '') updateEnvVar('SP_API_MARKETPLACE_ID', marketplaceId || INDIA_MARKETPLACE_ID);
    if (isSandbox !== undefined) {
      const sandboxStr = isSandbox ? 'true' : 'false';
      updateEnvVar('SP_API_SANDBOX', sandboxStr);
      process.env.SP_API_SANDBOX = sandboxStr;
    }

    fs.writeFileSync(envPath, envContent.trim() + '\n', { mode: 0o600 });
    try {
      fs.chmodSync(envPath, 0o600);
    } catch (_) {}
  } catch (err) {
    console.error('Failed to write .env file:', err.message);
  }

  res.json({ success: true, config: spapi.getConfigSummary() });
});

// Instant Toggle for Sandbox Mode
app.post('/api/toggle-sandbox', (req, res) => {
  const { isSandbox } = req.body;
  const flag = Boolean(isSandbox);
  spapi.updateConfig({ isSandbox: flag });
  process.env.SP_API_SANDBOX = flag ? 'true' : 'false';

  try {
    const envPath = path.join(__dirname, '.env');
    let envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8') : '';
    const regex = new RegExp(`^SP_API_SANDBOX=.*$`, 'm');
    if (regex.test(envContent)) {
      envContent = envContent.replace(regex, `SP_API_SANDBOX=${flag}`);
    } else {
      envContent += `\nSP_API_SANDBOX=${flag}`;
    }
    fs.writeFileSync(envPath, envContent.trim() + '\n', { mode: 0o600 });
  } catch (_) {}

  const summary = spapi.getConfigSummary();
  res.json({
    success: true,
    isSandbox: flag,
    configured: summary.configured,
    message: flag ? 'Sandbox simulation mode enabled.' : 'Live Amazon SP-API mode enabled.'
  });
});

app.post('/api/test-connection', async (req, res) => {
  try {
    const customConfig = (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) ? req.body : null;
    const result = await spapi.testConnection(customConfig);
    res.json(result);
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/diagnose-permissions', async (req, res) => {
  try {
    const customConfig = (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) ? req.body : null;
    const result = await spapi.diagnosePermissions(customConfig);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

const ASIN_REGEX = /^(?:B[0-9A-Z]{9}|[0-9]{9}[0-9X])$/i;

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function runner() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, () => runner());
  await Promise.all(workers);
  return results;
}

const SYNC_STATUS_RANK = { APPROVED: 4, SUBMITTED: 3, REJECTED: 2, DRAFT: 1 };

async function collectSyncedRecordsFromDocs(docList, spapiClient, knownCatalogAsinSet = new Set()) {
  const perAsinBest = new Map();
  let relationsFound = 0;
  let failedDocsCount = 0;
  let unlinkedDocsCount = 0;
  let skippedNotFoundCount = 0;
  let skippedIneligibleCount = 0;
  const syncTs = new Date().toISOString();

  const recordCandidate = (asin, candidate) => {
    const prev = perAsinBest.get(asin);
    const nextLive = Boolean(prev?.liveOnAmazon || candidate.isLiveRelation);
    if (!prev) {
      perAsinBest.set(asin, { ...candidate, liveOnAmazon: nextLive });
      return;
    }

    const prevValid = prev.isCatalogValid !== false ? 1 : 0;
    const nextValid = candidate.isCatalogValid !== false ? 1 : 0;
    const prevRank = SYNC_STATUS_RANK[prev.status] || 0;
    const nextRank = SYNC_STATUS_RANK[candidate.status] || 0;
    const prevLinked = prev.isLinkedRelation ? 1 : 0;
    const nextLinked = candidate.isLinkedRelation ? 1 : 0;

    const shouldReplacePrimary =
      (nextValid > prevValid) ||
      (nextValid === prevValid && nextLinked > prevLinked) ||
      (nextValid === prevValid && nextLinked === prevLinked && candidate.updateMs > prev.updateMs) ||
      (nextValid === prevValid && nextLinked === prevLinked && candidate.updateMs === prev.updateMs && (
        (candidate.isLiveRelation && !prev.isLiveRelation) ||
        (candidate.isLiveRelation === prev.isLiveRelation && nextRank > prevRank)
      ));

    const chosen = shouldReplacePrimary ? { ...candidate } : { ...prev };
    chosen.liveOnAmazon = nextLive;
    chosen.isCatalogValid = Boolean(prev.isCatalogValid !== false || candidate.isCatalogValid !== false);
    if (!chosen.sku && (candidate.sku || prev.sku)) chosen.sku = candidate.sku || prev.sku;
    if (!chosen.title && (candidate.title || prev.title)) chosen.title = candidate.title || prev.title;
    perAsinBest.set(asin, chosen);
  };

  await runWithConcurrency(docList, 5, async (doc) => {
    const contentReferenceKey = doc?.contentReferenceKey;
    if (!contentReferenceKey) return;

    const meta = doc.contentMetadata || doc;
    const docName = meta.name || doc.name || '';
    const docStatus = String(meta.status || doc.status || 'UNKNOWN').toUpperCase();
    const docUpdateTime = meta.updateTime || doc.updateTime || '';
    const updateMs = docUpdateTime ? (Date.parse(docUpdateTime) || 0) : 0;
    const lastUpdated = docUpdateTime ? docUpdateTime.split('T')[0] : null;
    const docBadges = Array.isArray(meta.badgeSet) ? meta.badgeSet : (Array.isArray(doc.badgeSet) ? doc.badgeSet : []);
    const templateType = docBadges.includes('PREMIUM') ? 'PREMIUM_A_PLUS' : (docBadges.includes('STANDARD') ? '7_SLIDE_STACK' : null);

    let relations = [];
    try {
      relations = await spapiClient.listAllContentDocumentAsinRelations(contentReferenceKey, { includeMetadata: true });
    } catch (err) {
      failedDocsCount++;
      console.warn(`[Sync] Could not list ASIN relations for ${contentReferenceKey}: ${err.message}`);
    }

    if (relations.length === 0) {
      unlinkedDocsCount++;
      // Only annotate ASINs already in a known user catalog; never invent new listings from unlinked doc names
      if (knownCatalogAsinSet.size > 0) {
        const tokens = String(docName).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
        const matchedAsin = tokens.find(t => ASIN_REGEX.test(t) && knownCatalogAsinSet.has(t));
        if (matchedAsin) {
          recordCandidate(matchedAsin, {
            asin: matchedAsin,
            sku: null,
            title: null,
            contentReferenceKey,
            contentDocumentName: docName,
            status: docStatus,
            lastUpdated,
            updateMs,
            templateType,
            isLiveRelation: false,
            isLinkedRelation: false,
            isCatalogValid: false,
            auditTimestamp: syncTs,
            moderationWarnings: ['Document found in Amazon SP-API without ASIN relation link.']
          });
        }
      }
      return;
    }

    for (const relation of relations) {
      const asin = String(relation?.asin || '').trim().toUpperCase();
      if (!ASIN_REGEX.test(asin)) continue;
      relationsFound++;

      const asinBadges = Array.isArray(relation.badgeSet) ? relation.badgeSet : [];
      const isCatalogNotFound = asinBadges.includes('CATALOG_NOT_FOUND');
      const isBrandNotEligible = asinBadges.includes('BRAND_NOT_ELIGIBLE');
      const isCatalogValid = !isCatalogNotFound && !isBrandNotEligible;
      if (isCatalogNotFound) skippedNotFoundCount++;
      else if (isBrandNotEligible) skippedIneligibleCount++;

      const hasPublishedBadge = asinBadges.includes('CONTENT_PUBLISHED');
      const hasNotPublishedBadge = asinBadges.includes('CONTENT_NOT_PUBLISHED')
        || isBrandNotEligible
        || isCatalogNotFound;
      const isLiveRelation = isCatalogValid && (hasPublishedBadge || (docStatus === 'APPROVED' && !hasNotPublishedBadge));

      const warnings = [];
      if (isBrandNotEligible) warnings.push('BRAND_NOT_ELIGIBLE: ASIN is not enrolled under your Brand Registry.');
      if (isCatalogNotFound) warnings.push('CATALOG_NOT_FOUND: ASIN was not found in the Amazon catalog.');

      recordCandidate(asin, {
        asin,
        sku: relation.sku || null,
        title: relation.title || null,
        contentReferenceKey,
        contentDocumentName: docName,
        status: isLiveRelation && docStatus === 'UNKNOWN' ? 'APPROVED' : docStatus,
        lastUpdated,
        updateMs,
        templateType,
        isLiveRelation,
        isLinkedRelation: true,
        isCatalogValid,
        auditTimestamp: syncTs,
        moderationWarnings: warnings
      });
    }
  });

  return { perAsinBest, relationsFound, failedDocsCount, unlinkedDocsCount, skippedNotFoundCount, skippedIneligibleCount };
}

function buildSyncedListingItem(id, asin, update, existing = null) {
  return {
    id,
    asin,
    sku: update.sku || existing?.sku || '',
    title: (existing?.title && !existing.title.startsWith('Folder ASIN '))
      ? existing.title
      : (update.title || update.contentDocumentName || existing?.title || `Amazon ASIN ${asin}`),
    category: existing?.category || 'Amazon Sync',
    templateType: update.templateType || existing?.templateType || 'PREMIUM_A_PLUS',
    slideCount: existing?.slideCount || 7,
    status: (update.status && update.status !== 'UNKNOWN') ? update.status : (existing?.status || 'UNKNOWN'),
    liveOnAmazon: Boolean(update.liveOnAmazon),
    publicationMode: 'LIVE',
    listingStatus: update.listingStatus || existing?.listingStatus || undefined,
    moderationErrors: (update.liveOnAmazon || update.status === 'APPROVED') ? [] : (existing?.moderationErrors || []),
    moderationWarnings: Array.isArray(update.moderationWarnings) && update.moderationWarnings.length
      ? update.moderationWarnings
      : (update.liveOnAmazon ? [] : (existing?.moderationWarnings || [])),
    images: Array.isArray(existing?.images) && existing.images.length
      ? existing.images
      : (Array.isArray(update.images) ? update.images : []),
    contentReferenceKey: update.contentReferenceKey || existing?.contentReferenceKey || null,
    contentDocumentName: update.contentDocumentName || existing?.contentDocumentName || null,
    lastUpdated: update.lastUpdated || existing?.lastUpdated || new Date().toISOString().split('T')[0],
    auditTimestamp: update.auditTimestamp || new Date().toISOString()
  };
}

function mergeSyncedAsinsIntoListings(currentListings, perAsinBest, { statusOnly = false, replaceCatalog = false } = {}) {
  if (replaceCatalog) {
    const existingByAsin = new Map();
    for (const existing of currentListings) {
      const asin = String(existing?.asin || '').trim().toUpperCase();
      if (asin && !existingByAsin.has(asin)) existingByAsin.set(asin, existing);
    }
    const replaced = [];
    let nextId = 0;
    for (const [asin, update] of perAsinBest.entries()) {
      if (update.isCatalogValid === false) continue;
      nextId++;
      replaced.push(buildSyncedListingItem(nextId, asin, update, existingByAsin.get(asin) || null));
    }
    return replaced;
  }

  const syncedByAsin = new Map();
  let nextId = 0;

  for (const existing of currentListings) {
    nextId = Math.max(nextId, Number(existing?.id) || 0);
    const asin = String(existing?.asin || '').trim().toUpperCase();
    if (!asin) continue;
    const update = perAsinBest.get(asin);
    if (!update) {
      syncedByAsin.set(asin, existing);
      continue;
    }

    const updated = { ...existing };
    if (update.sku) updated.sku = update.sku;
    if (update.title && (!updated.title || updated.title.startsWith('Folder ASIN '))) updated.title = update.title;
    if (update.contentDocumentName) updated.contentDocumentName = update.contentDocumentName;
    if (update.contentReferenceKey) updated.contentReferenceKey = update.contentReferenceKey;
    if (update.status && update.status !== 'UNKNOWN') updated.status = update.status;
    if (update.lastUpdated) updated.lastUpdated = update.lastUpdated;
    if (update.templateType) updated.templateType = update.templateType;
    updated.liveOnAmazon = Boolean(update.liveOnAmazon);
    updated.publicationMode = 'LIVE';
    updated.auditTimestamp = update.auditTimestamp || new Date().toISOString();
    if (update.liveOnAmazon || updated.status === 'APPROVED') {
      updated.moderationErrors = [];
      updated.lastPublishError = null;
    }
    if (Array.isArray(update.moderationWarnings) && update.moderationWarnings.length) {
      updated.moderationWarnings = update.moderationWarnings;
    } else if (update.liveOnAmazon) {
      updated.moderationWarnings = [];
    }
    syncedByAsin.set(asin, updated);
  }

  // Add newly discovered valid ASINs from Amazon unless statusOnly mode is active
  const newItems = [];
  if (!statusOnly) {
    for (const [asin, update] of perAsinBest.entries()) {
      if (syncedByAsin.has(asin)) continue;
      if (update.isCatalogValid === false) continue;
      nextId++;
      newItems.push(buildSyncedListingItem(nextId, asin, update, null));
    }
  }

  // Preserve existing rows while updating matched ASIN statuses
  const updatedExistingList = currentListings.map(existing => {
    const asin = String(existing?.asin || '').trim().toUpperCase();
    const update = perAsinBest.get(asin);
    if (!update) return existing;
    const synced = syncedByAsin.get(asin);
    return {
      ...existing,
      title: (existing.title && !existing.title.startsWith('Folder ASIN ')) ? existing.title : (synced?.title || existing.title),
      contentDocumentName: synced?.contentDocumentName ?? existing.contentDocumentName,
      contentReferenceKey: synced?.contentReferenceKey ?? existing.contentReferenceKey,
      status: synced?.status ?? existing.status,
      liveOnAmazon: synced?.liveOnAmazon ?? existing.liveOnAmazon,
      publicationMode: synced?.publicationMode ?? existing.publicationMode,
      templateType: synced?.templateType ?? existing.templateType,
      lastUpdated: synced?.lastUpdated ?? existing.lastUpdated,
      auditTimestamp: synced?.auditTimestamp ?? existing.auditTimestamp,
      moderationErrors: synced?.moderationErrors ?? existing.moderationErrors,
      moderationWarnings: synced?.moderationWarnings ?? existing.moderationWarnings,
      lastPublishError: synced?.lastPublishError ?? existing.lastPublishError
    };
  });

  return [...updatedExistingList, ...newItems];
}

// Live Amazon Catalog Sync (Pull real Seller Central listings & A+ documents from Amazon SP-API)
app.post('/api/sync-live-amazon', async (req, res) => {
  try {
    if (req.body && req.body.credentials && typeof req.body.credentials === 'object') {
      spapi.updateConfig(req.body.credentials);
    }
    if (spapi.isSandbox) {
      return res.status(409).json({ success: false, message: 'Live catalog sync is unavailable in Sandbox mode.' });
    }

    const phase = String(req.body?.phase || '').toLowerCase();

    // Phase: Listings Items API chunked discovery (requires sellerId + Product Listing role)
    if (phase === 'listings') {
      if (!spapi.sellerId) {
        return res.json({
          success: true,
          phase: 'listings',
          unsupported: true,
          reason: 'Seller ID is not configured.',
          items: [],
          nextPageToken: null
        });
      }

      const maxSubPages = Math.min(8, Math.max(1, Number(req.body?.maxSubPages) || 5));
      let nextToken = req.body?.pageToken || null;
      const seenTokens = new Set();
      const collected = [];
      let numberOfResults = null;

      try {
        for (let p = 0; p < maxSubPages; p++) {
          const data = await spapi.searchListingsItems(nextToken, 20);
          if (numberOfResults === null && data?.numberOfResults !== undefined) {
            numberOfResults = Number(data.numberOfResults);
          }
          const rawItems = Array.isArray(data?.items) ? data.items : [];
          for (const raw of rawItems) {
            const summaries = Array.isArray(raw?.summaries) ? raw.summaries : [];
            const summary = summaries.find(s => s.marketplaceId === spapi.marketplaceId) || summaries[0];
            const asin = String(summary?.asin || '').trim().toUpperCase();
            if (!ASIN_REGEX.test(asin)) continue;
            const statusArr = Array.isArray(summary?.status) ? summary.status.map(s => String(s).toUpperCase()) : [];
            collected.push({
              asin,
              sku: String(raw?.sku || '').trim(),
              title: String(summary?.itemName || '').trim(),
              listingStatus: statusArr.length ? statusArr.join(', ') : 'INACTIVE',
              isActiveListing: statusArr.includes('BUYABLE') || statusArr.includes('DISCOVERABLE'),
              images: summary?.mainImage?.link ? [summary.mainImage.link] : []
            });
          }

          const tokenOut = data?.pagination?.nextToken || null;
          if (!tokenOut || seenTokens.has(tokenOut)) {
            nextToken = null;
            break;
          }
          seenTokens.add(tokenOut);
          nextToken = tokenOut;
          if (p < maxSubPages - 1) await spapi.sleep(220);
        }

        return res.json({
          success: true,
          phase: 'listings',
          unsupported: false,
          numberOfResults,
          items: collected,
          nextPageToken: nextToken,
          marketplaceId: spapi.marketplaceId
        });
      } catch (err) {
        const code = err.statusCode;
        if (!req.body?.pageToken && [400, 403, 404].includes(code)) {
          return res.json({
            success: true,
            phase: 'listings',
            unsupported: true,
            reason: err.message,
            items: [],
            nextPageToken: null
          });
        }
        throw err;
      }
    }

    // Phase: Reports API start (GET_MERCHANT_LISTINGS_ALL_DATA)
    if (phase === 'report_start') {
      try {
        const created = await spapi.createListingsReport('GET_MERCHANT_LISTINGS_ALL_DATA');
        return res.json({
          success: true,
          phase: 'report_start',
          unsupported: !created?.reportId,
          reportId: created?.reportId || null
        });
      } catch (err) {
        const code = err.statusCode;
        if ([400, 403, 404].includes(code)) {
          return res.json({
            success: true,
            phase: 'report_start',
            unsupported: true,
            reason: err.message,
            reportId: null
          });
        }
        throw err;
      }
    }

    // Phase: Reports API poll & parse TSV
    if (phase === 'report_poll') {
      const reportId = String(req.body?.reportId || '').trim();
      if (!reportId) {
        return res.status(400).json({ success: false, message: 'Missing reportId.' });
      }
      const statusRes = await spapi.getReportStatus(reportId);
      const procStatus = String(statusRes?.processingStatus || '').toUpperCase();
      if (procStatus === 'DONE' && statusRes?.reportDocumentId) {
        const items = await spapi.downloadReportListings(statusRes.reportDocumentId);
        return res.json({
          success: true,
          phase: 'report_poll',
          processingStatus: 'DONE',
          items
        });
      }
      if (['CANCELLED', 'FATAL'].includes(procStatus)) {
        return res.json({
          success: true,
          phase: 'report_poll',
          processingStatus: procStatus,
          unsupported: true,
          items: []
        });
      }
      return res.json({
        success: true,
        phase: 'report_poll',
        processingStatus: procStatus,
        items: []
      });
    }

    // Phase: Commit client-reconciled catalog back to server state (deduplicated by ASIN)
    if (phase === 'commit') {
      const incoming = Array.isArray(req.body?.items) ? req.body.items : [];
      const seenAsins = new Set();
      const deduped = [];
      for (const entry of incoming) {
        const asin = String(entry?.asin || '').trim().toUpperCase();
        if (!ASIN_REGEX.test(asin) || seenAsins.has(asin)) continue;
        seenAsins.add(asin);
        deduped.push({
          ...entry,
          id: deduped.length + 1,
          asin
        });
      }
      saveListings(deduped);
      return res.json({
        success: true,
        phase: 'commit',
        count: deduped.length,
        marketplaceId: spapi.marketplaceId
      });
    }

    const currentListings = getListings();
    const statusOnly = Boolean(req.body?.statusOnly);
    const replaceCatalog = Boolean(req.body?.replaceCatalog);
    const skipServerMerge = Boolean(req.body?.skipServerMerge);
    const knownCatalogAsinSet = replaceCatalog
      ? new Set()
      : new Set(currentListings.map(item => String(item?.asin || '').trim().toUpperCase()).filter(a => ASIN_REGEX.test(a)));

    if (req.body?.chunked || phase === 'aplus') {
      const pageRes = await spapi.searchContentDocuments(req.body.pageToken || null);
      const docList = Array.isArray(pageRes?.contentMetadataRecords)
        ? pageRes.contentMetadataRecords
        : (Array.isArray(pageRes?.contentDocumentMetadataRecordList) ? pageRes.contentDocumentMetadataRecordList : []);
      const nextPageToken = pageRes?.nextPageToken || null;

      if (docList.length === 0) {
        return res.json({
          success: true,
          chunked: true,
          docsInPage: 0,
          relationsFound: 0,
          failedDocsCount: 0,
          unlinkedDocsCount: 0,
          skippedNotFoundCount: 0,
          skippedIneligibleCount: 0,
          nextPageToken: null,
          marketplaceId: spapi.marketplaceId,
          updates: []
        });
      }

      const {
        perAsinBest,
        relationsFound,
        failedDocsCount,
        unlinkedDocsCount,
        skippedNotFoundCount,
        skippedIneligibleCount
      } = await collectSyncedRecordsFromDocs(docList, spapi, knownCatalogAsinSet);

      if (!skipServerMerge) {
        const mergedItems = mergeSyncedAsinsIntoListings(currentListings, perAsinBest, { statusOnly, replaceCatalog });
        saveListings(mergedItems);
      }

      return res.json({
        success: true,
        chunked: true,
        docsInPage: docList.length,
        relationsFound,
        failedDocsCount,
        unlinkedDocsCount,
        skippedNotFoundCount,
        skippedIneligibleCount,
        nextPageToken,
        marketplaceId: spapi.marketplaceId,
        updates: Array.from(perAsinBest.values())
      });
    }

    const docList = await spapi.searchAllContentDocuments();

    if (docList.length === 0) {
      return res.json({
        success: true,
        message: 'No A+ documents were returned for the selected marketplace.',
        count: 0,
        docsCount: 0,
        items: currentListings
      });
    }

    const {
      perAsinBest,
      relationsFound,
      failedDocsCount,
      unlinkedDocsCount,
      skippedNotFoundCount,
      skippedIneligibleCount
    } = await collectSyncedRecordsFromDocs(docList, spapi, knownCatalogAsinSet);
    const syncedItems = mergeSyncedAsinsIntoListings(currentListings, perAsinBest, { statusOnly, replaceCatalog });
    saveListings(syncedItems);

    const liveCount = Array.from(perAsinBest.values()).filter(u => u.liveOnAmazon && u.isCatalogValid !== false).length;
    const warnNote = failedDocsCount ? ` (${failedDocsCount} document${failedDocsCount === 1 ? '' : 's'} could not be read)` : '';
    const unlinkedNote = unlinkedDocsCount ? ` (${unlinkedDocsCount} unlinked document${unlinkedDocsCount === 1 ? '' : 's'})` : '';
    const skippedTotal = skippedNotFoundCount + skippedIneligibleCount;
    const skippedNote = skippedTotal ? ` (${skippedTotal} deleted/ineligible ASIN relation${skippedTotal === 1 ? '' : 's'} excluded)` : '';

    res.json({
      success: true,
      message: `Synchronized ${syncedItems.length} listing${syncedItems.length === 1 ? '' : 's'} (${liveCount} live) across ${docList.length} A+ document${docList.length === 1 ? '' : 's'} from ${spapi.marketplaceId}${warnNote}${unlinkedNote}${skippedNote}.`,
      count: relationsFound,
      uniqueAsins: syncedItems.length,
      docsCount: docList.length,
      failedDocsCount,
      unlinkedDocsCount,
      skippedNotFoundCount,
      skippedIneligibleCount,
      marketplaceId: spapi.marketplaceId,
      updates: Array.from(perAsinBest.values()),
      items: syncedItems
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Sync failed: ' + err.message });
  }
});

// 2. Fetch all listings with pagination, filters, and metrics
app.get('/api/listings', (req, res) => {
  const { search, status, page = 1, limit = 50, all } = req.query;
  let list = getListings();

  // Metrics across the ENTIRE catalog
  const approvedCount = list.filter(l => l.status === 'APPROVED' || l.liveOnAmazon).length;
  const submittedCount = list.filter(l => l.status === 'SUBMITTED').length;
  const rejectedCount = list.filter(l => l.status === 'REJECTED').length;
  const draftCount = list.filter(l => (l.status === 'DRAFT' || !l.status) && !l.liveOnAmazon).length;
  const liveCount = list.filter(l => l.liveOnAmazon).length;

  const metrics = {
    total: list.length,
    approved: approvedCount,
    submitted: submittedCount,
    rejected: rejectedCount,
    draft: draftCount,
    liveOnAmazon: liveCount
  };

  // If client requests all items (for client-side search, filtering, and instant pagination)
  if (all === 'true' || parseInt(limit, 10) >= 5000) {
    return res.json({
      isVercel: Boolean(process.env.VERCEL),
      metrics,
      totalCount: list.length,
      page: 1,
      limit: list.length,
      totalPages: 1,
      items: list
    });
  }

  // Filter by status
  if (status && status !== 'ALL') {
    if (status === 'APPROVED') {
      list = list.filter(item => item.status === 'APPROVED' || item.liveOnAmazon);
    } else if (status === 'DRAFT') {
      list = list.filter(item => (item.status === 'DRAFT' || !item.status) && !item.liveOnAmazon);
    } else {
      list = list.filter(item => item.status === status);
    }
  }

  // Search by ASIN, SKU, or Title
  if (search) {
    const q = search.toLowerCase();
    list = list.filter(item => 
      (item.asin || '').toLowerCase().includes(q) ||
      (item.sku || '').toLowerCase().includes(q) ||
      (item.title || '').toLowerCase().includes(q)
    );
  }

  const p = parseInt(page, 10) || 1;
  const lim = parseInt(limit, 10) || 50;
  const startIndex = (p - 1) * lim;
  const paginatedItems = list.slice(startIndex, startIndex + lim);

  res.json({
    isVercel: Boolean(process.env.VERCEL),
    metrics,
    totalCount: list.length,
    page: p,
    limit: lim,
    totalPages: Math.max(1, Math.ceil(list.length / lim)),
    items: paginatedItems
  });
});

// 3. Downloadable 2-Column Template (SKU & ASIN only)
app.get('/api/download-sku-asin-template', (req, res) => {
  const csvContent = 'sku,asin\n';
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="sku_asin_import_template.csv"');
  res.send(csvContent);
});

// 3b. Export all loaded catalog listings as CSV
app.get('/api/export-listings', (req, res) => {
  const list = getListings();
  const csvEscape = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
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
    'last_updated',
    'audit_timestamp',
    'warnings_or_errors'
  ];
  const lines = [headers.join(',')];
  for (const item of list) {
    const issueParts = [];
    if (item.lastPublishError) issueParts.push(item.lastPublishError);
    if (Array.isArray(item.moderationErrors) && item.moderationErrors.length) issueParts.push(...item.moderationErrors);
    if (Array.isArray(item.moderationWarnings) && item.moderationWarnings.length) issueParts.push(...item.moderationWarnings);

    lines.push([
      csvEscape(item.asin),
      csvEscape(item.sku),
      csvEscape(item.title),
      csvEscape(item.category),
      csvEscape(item.status || 'DRAFT'),
      item.liveOnAmazon ? 'YES' : 'NO',
      csvEscape(item.listingStatus || ''),
      csvEscape(item.templateType || ''),
      csvEscape(item.contentReferenceKey || ''),
      csvEscape(item.lastUpdated || ''),
      csvEscape(item.auditTimestamp || ''),
      csvEscape(issueParts.join(' | '))
    ].join(','));
  }

  const stamp = new Date().toISOString().split('T')[0];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="all_aplus_listings_${stamp}.csv"`);
  res.send(lines.join('\n'));
});

// 4. Upload SKU & ASIN File (Direct 2-column upload without needing images initially)
app.post('/api/upload-sku-asin', upload.single('file'), (req, res) => {
  try {
    let rawContent = '';
    if (req.file) {
      rawContent = fs.readFileSync(req.file.path, 'utf-8');
    } else if (req.body && req.body.content) {
      rawContent = req.body.content;
    } else {
      return res.status(400).json({ success: false, message: 'Please upload a CSV or TXT file with SKU and ASIN.' });
    }

    const lines = rawContent.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length === 0) {
      return res.status(400).json({ success: false, message: 'The uploaded file is empty.' });
    }

    // Detect delimiter: comma, tab, semicolon, pipe
    const sampleLine = lines[0];
    let delimiter = ',';
    if (sampleLine.includes('\t')) delimiter = '\t';
    else if (sampleLine.includes(';') && !sampleLine.includes(',')) delimiter = ';';
    else if (sampleLine.includes('|')) delimiter = '|';

    const parseLine = (line) => line.split(delimiter).map(c => c.trim().replace(/^["']|["']$/g, ''));

    const firstRowCols = parseLine(lines[0]);
    let hasHeader = false;
    let asinColIdx = -1;
    let skuColIdx = -1;

    // Check if first row is an explicit header row
    const isExplicitHeader = (str) => {
      const s = (str || '').toLowerCase().trim();
      return ['sku', 'asin', 'sellersku', 'seller_sku', 'item_sku', 'product_sku', 'asin_code', 'asin_number'].includes(s);
    };

    if (isExplicitHeader(firstRowCols[0]) || isExplicitHeader(firstRowCols[1])) {
      hasHeader = true;
      if ((firstRowCols[0] || '').toLowerCase().includes('asin')) {
        asinColIdx = 0;
        skuColIdx = 1;
      } else {
        skuColIdx = 0;
        asinColIdx = 1;
      }
    } else {
      hasHeader = false;
      const val0 = firstRowCols[0] || '';
      const val1 = firstRowCols[1] || '';
      if (ASIN_REGEX.test(val0)) {
        asinColIdx = 0;
        skuColIdx = 1;
      } else {
        skuColIdx = 0;
        asinColIdx = 1;
      }
    }

    const startIndex = hasHeader ? 1 : 0;
    const parsedItems = [];
    const seenAsins = new Set();
    const invalidRows = [];

    for (let i = startIndex; i < lines.length; i++) {
      const cols = parseLine(lines[i]);
      if (cols.length === 0 || (cols.length === 1 && !cols[0])) continue;

      let asin = (cols[asinColIdx] || '').trim();
      let sku = (cols[skuColIdx] || '').trim();

      asin = asin.toUpperCase();
      if (!ASIN_REGEX.test(asin) || !sku) {
        invalidRows.push(i + 1);
        continue;
      }

      if (!seenAsins.has(asin)) {
        seenAsins.add(asin);
        parsedItems.push({ asin, sku });
      }
    }

    if (invalidRows.length) {
      return res.status(400).json({ success: false, message: `Each row needs a valid ASIN and seller SKU. Check row${invalidRows.length === 1 ? '' : 's'} ${invalidRows.slice(0, 8).join(', ')}${invalidRows.length > 8 ? ' and others' : ''}.` });
    }
    if (parsedItems.length === 0) {
      return res.status(400).json({ success: false, message: 'Could not extract valid SKU and ASIN records from file.' });
    }

    const listings = getListings();
    const listingByAsin = new Map(listings.map(item => [String(item.asin || '').toUpperCase(), item]));
    const nextId = listings.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    const imported = parsedItems.map((row, index) => {
      const existing = listingByAsin.get(row.asin);
      if (existing) {
        existing.sku = row.sku;
        return existing;
      }
      const item = { id: nextId + index + 1, ...row, status: 'DRAFT', liveOnAmazon: false, slideCount: 0 };
      listingByAsin.set(row.asin, item);
      listings.push(item);
      return item;
    });

    saveListings(listings);

    res.json({
      success: true,
      count: imported.length,
      message: `Imported ${imported.length} catalog identifier${imported.length === 1 ? '' : 's'}.`,
      items: imported.slice(0, 50),
      importedItems: imported
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'File processing error: ' + err.message });
  } finally {
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
  }
});

/** Returns candidate local graphics root directories, supporting both 'A+ Premium' and 'A+Premium'. */
function getDefaultGraphicsRoots() {
  const homeDir = process.env.HOME || '/home/dave';
  const homeDesktop = path.resolve(homeDir, 'Desktop');
  const folderNames = ['A+ Premium', 'A+Premium'];
  const baseParents = [
    homeDir,
    homeDesktop,
    path.join(homeDir, 'Documents'),
    path.join(homeDir, 'Downloads')
  ];
  const roots = [];
  for (const parent of baseParents) {
    for (const name of folderNames) {
      roots.push(path.join(parent, name));
    }
  }
  roots.push(homeDesktop);
  return roots;
}

/** Returns the first existing default graphics directory, or '~/A+ Premium' as fallback. */
function getDefaultGraphicsDir() {
  const roots = getDefaultGraphicsRoots();
  for (const root of roots) {
    try {
      if (fs.existsSync(root) && fs.statSync(root).isDirectory() && path.basename(root) !== 'Desktop') {
        return root;
      }
    } catch (_) {}
  }
  return roots[0];
}

function getImageDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return { width: 0, height: 0 };
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20)
    };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      while (offset < buffer.length && buffer[offset] === 0xff) offset++;
      if (offset >= buffer.length) break;
      const marker = buffer[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buffer.length) break;
      const segLen = buffer.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buffer.length) break;
      const isSof = (marker >= 0xc0 && marker <= 0xc3)
        || (marker >= 0xc5 && marker <= 0xc7)
        || (marker >= 0xc9 && marker <= 0xcb)
        || (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segLen >= 7) {
        return {
          height: buffer.readUInt16BE(offset + 3),
          width: buffer.readUInt16BE(offset + 5)
        };
      }
      offset += segLen;
    }
  }
  return { width: 0, height: 0 };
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
  if (!/mobile/i.test(fileName)) return null;
  for (let slideNum = 1; slideNum <= 7; slideNum++) {
    const patterns = [
      new RegExp('^Mobile\\s*A\\s*\\+\\s*0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^Mobile[-_ ]?A\\+?[-_ ]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^Mobile[-_ ]?(?:Slide|Banner|Img|Image|Module|PT)[-_ ]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^Mobile[-_ ]?0?' + slideNum + '\\.(jpe?g|png)$', 'i'),
      new RegExp('^.*mobile.*[-_+ ]0?' + slideNum + '\\.(jpe?g|png)$', 'i')
    ];
    for (let priority = 0; priority < patterns.length; priority++) {
      if (patterns[priority].test(fileName)) {
        return { slideNum, priority };
      }
    }
  }
  return null;
}

function extractSlidesFromDir(targetDir, matcherFn = getSlideMatchPriority) {
  try {
    const files = fs.readdirSync(targetDir);
    if (!files || files.length === 0) return [];
    const bestBySlide = new Map();

    for (const fileName of files) {
      if (!/\.(jpe?g|png)$/i.test(fileName)) continue;
      const match = matcherFn(fileName);
      if (!match) continue;
      const existing = bestBySlide.get(match.slideNum);
      if (!existing || match.priority < existing.priority) {
        bestBySlide.set(match.slideNum, { fileName, priority: match.priority });
      }
    }

    const slides = [];
    for (let i = 1; i <= 7; i++) {
      const chosen = bestBySlide.get(i);
      if (!chosen) continue;
      const fullPath = path.join(targetDir, chosen.fileName);
      const stats = fs.statSync(fullPath);
      if (!stats.isFile()) continue;
      slides.push({
        slideIndex: i,
        fileName: chosen.fileName,
        fullPath,
        size: stats.size,
        dir: targetDir
      });
    }
    return slides;
  } catch (err) {
    console.warn(`Could not read A+ directory ${targetDir}:`, err.message);
    return [];
  }
}

function extractSlideSetFromDir(targetDir) {
  const desktopSlides = extractSlidesFromDir(targetDir, getSlideMatchPriority);
  let mobileSlides = extractSlidesFromDir(targetDir, getMobileSlideMatchPriority);

  if (mobileSlides.length === 0) {
    for (const subName of ['mobile', 'Mobile', 'MOBILE']) {
      const subDir = path.join(targetDir, subName);
      try {
        if (fs.existsSync(subDir) && fs.statSync(subDir).isDirectory()) {
          const nestedMobile = extractSlidesFromDir(subDir, getMobileSlideMatchPriority);
          if (nestedMobile.length > 0) {
            mobileSlides = nestedMobile;
            break;
          }
        }
      } catch (_) {}
    }
  }

  return { desktopSlides, mobileSlides };
}

function computeMissingIndices(slides) {
  const presentSet = new Set(slides.map(s => s.slideIndex));
  const missing = [];
  for (let i = 1; i <= 7; i++) {
    if (!presentSet.has(i)) missing.push(i);
  }
  return missing;
}

function scanDirectoryForAsins(rootPath, maxDepth = 2) {
  const asinMap = new Map();
  let totalFolders = 0;

  function walk(dir, depth) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      totalFolders++;
      const subPath = path.join(dir, entry.name);
      const upperName = entry.name.trim().toUpperCase();

      if (ASIN_REGEX.test(upperName)) {
        const { desktopSlides, mobileSlides } = extractSlideSetFromDir(subPath);
        const existing = asinMap.get(upperName);
        const existingTotal = existing ? (existing.slides.length + existing.mobileSlides.length) : -1;
        const candidateTotal = desktopSlides.length + mobileSlides.length;

        if (!existing || desktopSlides.length > existing.slides.length || (desktopSlides.length === existing.slides.length && candidateTotal > existingTotal)) {
          asinMap.set(upperName, {
            asin: upperName,
            dir: subPath,
            slides: desktopSlides,
            slideCount: desktopSlides.length,
            missingSlides: computeMissingIndices(desktopSlides),
            mobileSlides,
            mobileSlideCount: mobileSlides.length,
            missingMobileSlides: computeMissingIndices(mobileSlides)
          });
        }
        continue;
      }

      if (depth < maxDepth) {
        walk(subPath, depth + 1);
      }
    }
  }

  walk(rootPath, 0);
  return { totalFolders, asinMap };
}

// Helper: Discover local desktop (A+1..7) and mobile (MobileA+1..7) slide assets for a given ASIN
function getAplusAssetsForAsin(asin, customBaseDir = null) {
  const cleanAsin = String(asin || '').trim();
  if (!cleanAsin || !ASIN_REGEX.test(cleanAsin)) {
    return { dir: null, desktopSlides: [], mobileSlides: [] };
  }

  const explicitDir = customBaseDir ? String(customBaseDir).trim() : '';
  const configuredDir = explicitDir || process.env.APLUS_GRAPHICS_DIR;

  const candidateRoots = (explicitDir
    ? [explicitDir]
    : [configuredDir, ...getDefaultGraphicsRoots()]
  ).filter(Boolean).map(d => path.resolve(String(d).trim()));

  const asinCandidateDirs = [];
  for (const root of candidateRoots) {
    asinCandidateDirs.push(path.join(root, cleanAsin));
    asinCandidateDirs.push(path.join(root, cleanAsin.toUpperCase()));
    asinCandidateDirs.push(path.join(root, cleanAsin.toLowerCase()));
    if (path.basename(root).toUpperCase() === cleanAsin.toUpperCase()) {
      asinCandidateDirs.push(root);
    }
  }
  asinCandidateDirs.push(path.join(UPLOADS_DIR, cleanAsin));

  const candidateDirs = Array.from(new Set(asinCandidateDirs.filter(Boolean)));

  for (const d of candidateDirs) {
    try {
      if (fs.existsSync(d) && fs.statSync(d).isDirectory()) {
        const set = extractSlideSetFromDir(d);
        if (set.desktopSlides.length > 0 || set.mobileSlides.length > 0) {
          return { dir: d, ...set };
        }
      }
    } catch (_) {}
  }

  // Fallback: check one nested category directory level under candidate roots
  for (const root of candidateRoots) {
    try {
      if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) continue;
      const children = fs.readdirSync(root, { withFileTypes: true });
      for (const child of children) {
        if (!child.isDirectory() || child.name.startsWith('.')) continue;
        const nested = path.join(root, child.name, cleanAsin.toUpperCase());
        if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) {
          const set = extractSlideSetFromDir(nested);
          if (set.desktopSlides.length > 0 || set.mobileSlides.length > 0) {
            return { dir: nested, ...set };
          }
        }
      }
    } catch (_) {}
  }

  return { dir: null, desktopSlides: [], mobileSlides: [] };
}

function getAplusSlideFilesForAsin(asin, customBaseDir = null) {
  return getAplusAssetsForAsin(asin, customBaseDir).desktopSlides;
}

// Route: Get metadata and URLs of local A+ desktop & mobile slides for an ASIN
app.get('/api/asin-slides/:asin', (req, res) => {
  const { asin } = req.params;
  const { baseDir } = req.query;
  if (!ASIN_REGEX.test(String(asin || '').trim())) return res.status(400).json({ success: false, message: 'Provide a valid ASIN.' });
  const { dir, desktopSlides, mobileSlides } = getAplusAssetsForAsin(asin, baseDir);
  const baseQuery = baseDir ? `baseDir=${encodeURIComponent(baseDir)}` : '';

  res.json({
    asin,
    hasLocalSlides: desktopSlides.length > 0,
    slideCount: desktopSlides.length,
    hasMobileSlides: mobileSlides.length > 0,
    mobileSlideCount: mobileSlides.length,
    folder: dir || desktopSlides[0]?.dir || mobileSlides[0]?.dir || null,
    slides: desktopSlides.map(s => ({
      slideIndex: s.slideIndex,
      fileName: s.fileName,
      size: s.size,
      url: `/api/asin-slide-image/${encodeURIComponent(asin)}/${s.slideIndex}${baseQuery ? `?${baseQuery}` : ''}`
    })),
    mobileSlides: mobileSlides.map(s => ({
      slideIndex: s.slideIndex,
      fileName: s.fileName,
      size: s.size,
      url: `/api/asin-slide-image/${encodeURIComponent(asin)}/${s.slideIndex}?variant=mobile${baseQuery ? `&${baseQuery}` : ''}`
    }))
  });
});

// Route: Stream local A+ slide image (desktop or mobile)
app.get('/api/asin-slide-image/:asin/:slideNum', (req, res) => {
  const { asin, slideNum } = req.params;
  const { baseDir, variant } = req.query;
  if (!ASIN_REGEX.test(String(asin || '').trim()) || !/^[1-7]$/.test(slideNum)) {
    return res.status(400).send('Provide a valid ASIN and slide number.');
  }
  const assets = getAplusAssetsForAsin(asin, baseDir);
  const list = String(variant || '').toLowerCase() === 'mobile' ? assets.mobileSlides : assets.desktopSlides;
  const target = list.find(s => s.slideIndex === parseInt(slideNum, 10));
  if (target && fs.existsSync(target.fullPath)) {
    return res.sendFile(target.fullPath);
  }
  res.status(404).send('A+ slide image not found');
});

function persistGraphicsDirEnv(targetPath) {
  try {
    const envPath = path.join(__dirname, '.env');
    let envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8') : '';
    const regex = new RegExp(`^APLUS_GRAPHICS_DIR=.*$`, 'm');
    if (regex.test(envContent)) {
      envContent = envContent.replace(regex, `APLUS_GRAPHICS_DIR="${targetPath}"`);
    } else {
      envContent += `\nAPLUS_GRAPHICS_DIR="${targetPath}"`;
    }
    fs.writeFileSync(envPath, envContent.trim() + '\n', { mode: 0o600 });
    process.env.APLUS_GRAPHICS_DIR = targetPath;
  } catch (_) {}
}

// Route: Scan & Verify A+ Graphics Root Directory
app.post('/api/scan-assets-dir', (req, res) => {
  const { dirPath } = req.body;
  const requestedPath = String(dirPath || process.env.APLUS_GRAPHICS_DIR || '').trim();
  if (!requestedPath) return res.status(400).json({ success: false, message: 'Provide a directory path to scan.' });
  const targetPath = path.resolve(requestedPath);

  if (!fs.existsSync(targetPath)) {
    const isVercel = Boolean(process.env.VERCEL);
    const message = isVercel
      ? `Cannot scan local folder '${targetPath}' from the hosted Vercel server. Click "Select A+ Folder" to choose '${path.basename(targetPath) || 'your folder'}' directly from your computer in the browser.`
      : `Folder '${targetPath}' does not exist on your computer yet. Choose your folder using "Select A+ Folder" or check the path.`;

    return res.json({
      success: false,
      exists: false,
      isVercel,
      path: targetPath,
      message
    });
  }

  try {
    const stats = fs.statSync(targetPath);
    if (!stats.isDirectory()) {
      return res.json({
        success: false,
        exists: true,
        path: targetPath,
        message: `'${targetPath}' is a file, not a directory.`
      });
    }

    persistGraphicsDirEnv(targetPath);
    const { totalFolders, asinMap } = scanDirectoryForAsins(targetPath);
    let readyCount = 0;
    let completeCount = 0;
    let mobileReadyCount = 0;
    let mobileCompleteCount = 0;
    for (const info of asinMap.values()) {
      if (info.slideCount > 0) readyCount++;
      if (info.slideCount === 7) completeCount++;
      if (info.mobileSlideCount > 0) mobileReadyCount++;
      if (info.mobileSlideCount === 7) mobileCompleteCount++;
    }

    res.json({
      success: true,
      exists: true,
      path: targetPath,
      totalFolders,
      readyFolders: readyCount,
      completeFolders: completeCount,
      mobileReadyFolders: mobileReadyCount,
      mobileCompleteFolders: mobileCompleteCount,
      message: `Verified: '${targetPath}' contains ${asinMap.size} ASIN folders (${completeCount} with all 7 desktop slides, ${mobileCompleteCount} with all 7 mobile slides).`
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Route: Sync & Check Host Graphics Folder Against Loaded Catalog
app.post('/api/check-folder-status', (req, res) => {
  const { dirPath } = req.body || {};
  const requestedPath = String(dirPath || process.env.APLUS_GRAPHICS_DIR || '').trim();
  const isVercel = Boolean(process.env.VERCEL);

  if (!requestedPath) {
    return res.status(400).json({
      success: false,
      isVercel,
      message: 'Select a local folder with "Select A+ Folder" or enter a host directory path first.'
    });
  }

  const targetPath = path.resolve(requestedPath);
  if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isDirectory()) {
    return res.json({
      success: false,
      exists: false,
      isVercel,
      path: targetPath,
      message: isVercel
        ? `Hosted server cannot read '${targetPath}'. Click "Select A+ Folder" to scan the folder directly from your computer.`
        : `Folder '${targetPath}' was not found on this machine. Use "Select A+ Folder" to browse directly from your computer.`
    });
  }

  try {
    persistGraphicsDirEnv(targetPath);
    const { totalFolders, asinMap } = scanDirectoryForAsins(targetPath);
    const listings = getListings();
    const catalogAsinSet = new Set();

    const readyAsins = [];
    const mobileReadyAsins = [];
    const incompleteAsins = [];
    const missingInFolderAsins = [];
    const byAsin = {};
    const seenInSummary = new Set();

    for (const item of listings) {
      const asin = String(item.asin || '').trim().toUpperCase();
      if (!asin) continue;
      catalogAsinSet.add(asin);

      const folderInfo = asinMap.get(asin);
      const desktopCount = folderInfo?.slideCount || 0;
      const missingDesktop = folderInfo?.missingSlides || [1, 2, 3, 4, 5, 6, 7];
      const mobileCount = folderInfo?.mobileSlideCount || 0;
      const missingMobile = folderInfo?.missingMobileSlides || [1, 2, 3, 4, 5, 6, 7];
      const hasMobileReady = mobileCount === 7;

      if (!folderInfo || desktopCount === 0) {
        byAsin[asin] = {
          status: 'MISSING',
          slideCount: 0,
          missingSlides: [1, 2, 3, 4, 5, 6, 7],
          mobileSlideCount: mobileCount,
          missingMobileSlides: missingMobile,
          hasMobileReady
        };
        if (!seenInSummary.has(asin)) {
          seenInSummary.add(asin);
          missingInFolderAsins.push({
            asin,
            sku: item.sku || '',
            title: item.title || '',
            mobileSlideCount: mobileCount,
            missingMobileSlides: missingMobile
          });
        }
      } else if (desktopCount === 7) {
        byAsin[asin] = {
          status: 'READY',
          slideCount: 7,
          missingSlides: [],
          mobileSlideCount: mobileCount,
          missingMobileSlides: missingMobile,
          hasMobileReady
        };
        if (!seenInSummary.has(asin)) {
          seenInSummary.add(asin);
          readyAsins.push(asin);
          if (hasMobileReady) mobileReadyAsins.push(asin);
        }
      } else {
        byAsin[asin] = {
          status: 'INCOMPLETE',
          slideCount: desktopCount,
          missingSlides: missingDesktop,
          mobileSlideCount: mobileCount,
          missingMobileSlides: missingMobile,
          hasMobileReady
        };
        if (!seenInSummary.has(asin)) {
          seenInSummary.add(asin);
          incompleteAsins.push({
            asin,
            sku: item.sku || '',
            title: item.title || '',
            slideCount: desktopCount,
            missingSlides: missingDesktop,
            mobileSlideCount: mobileCount,
            missingMobileSlides: missingMobile
          });
        }
      }
    }

    const extraFolderAsins = [];
    for (const [asin, info] of asinMap.entries()) {
      if (!catalogAsinSet.has(asin) && (info.slideCount > 0 || info.mobileSlideCount > 0)) {
        extraFolderAsins.push({
          asin,
          slideCount: info.slideCount,
          missingSlides: info.missingSlides,
          mobileSlideCount: info.mobileSlideCount,
          missingMobileSlides: info.missingMobileSlides
        });
      }
    }

    res.json({
      success: true,
      exists: true,
      path: targetPath,
      rootName: path.basename(targetPath),
      totalFolders,
      folderAsinCount: asinMap.size,
      readyCount: readyAsins.length,
      mobileReadyCount: mobileReadyAsins.length,
      incompleteCount: incompleteAsins.length,
      missingCount: missingInFolderAsins.length,
      extraCount: extraFolderAsins.length,
      readyAsins,
      mobileReadyAsins,
      incompleteAsins,
      missingInFolderAsins,
      extraFolderAsins,
      byAsin,
      checkedAt: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Route: Import extra ASIN folders discovered in local folder into the dashboard catalog
app.post('/api/import-folder-asins', (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'Provide ASIN entries to add to the catalog.' });
  }

  const listings = getListings();
  const existingSet = new Set(listings.map(l => String(l.asin || '').trim().toUpperCase()));
  let nextId = listings.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
  const added = [];

  for (const entry of items) {
    const asin = String(entry?.asin || entry || '').trim().toUpperCase();
    if (!ASIN_REGEX.test(asin) || existingSet.has(asin)) continue;
    existingSet.add(asin);
    nextId++;
    const newItem = {
      id: nextId,
      asin,
      sku: String(entry?.sku || asin),
      title: String(entry?.title || `Folder ASIN ${asin}`),
      category: 'Folder Import',
      templateType: '7_SLIDE_STACK',
      slideCount: Number(entry?.slideCount) || 7,
      status: 'DRAFT',
      liveOnAmazon: false,
      moderationErrors: [],
      moderationWarnings: [],
      images: [],
      contentReferenceKey: null,
      lastUpdated: new Date().toISOString().split('T')[0],
      auditTimestamp: null
    };
    listings.push(newItem);
    added.push(newItem);
  }

  saveListings(listings);
  res.json({
    success: true,
    addedCount: added.length,
    message: `Added ${added.length} ASIN${added.length === 1 ? '' : 's'} from folder to dashboard catalog.`,
    items: added
  });
});

function validatePublishOptions(tier, premiumType) {
  const activeTier = String(tier || 'PREMIUM').toUpperCase();
  const selectedPremiumType = String(premiumType || 'PREMIUM_FULL_BACKGROUND_IMAGE').toUpperCase();
  const isSandboxMode = Boolean(spapi.isSandbox);

  if (!['PREMIUM', 'STANDARD'].includes(activeTier)) {
    return { error: 'Choose Premium or Standard A+ content.' };
  }
  if (!isSandboxMode && (!spapi.clientId || !spapi.clientSecret || !spapi.refreshToken)) {
    return { error: 'Live SP-API credentials are missing. Configure Client ID, Client Secret, and Refresh Token in Settings.' };
  }
  if (activeTier === 'PREMIUM' && selectedPremiumType !== 'PREMIUM_FULL_BACKGROUND_IMAGE') {
    return { error: 'Select the image banner module. Text based modules need authored slide copy, which is not available in this workflow.' };
  }

  return { activeTier, selectedPremiumType, isSandboxMode };
}

function syncUpdatedAsinFields(serverListings, cleanAsin, sourceItem) {
  for (const entry of serverListings) {
    if (String(entry.asin || '').trim().toUpperCase() !== cleanAsin) continue;
    if (entry === sourceItem) continue;
    entry.status = sourceItem.status;
    entry.templateType = sourceItem.templateType;
    entry.publicationMode = sourceItem.publicationMode;
    entry.lastPublishError = sourceItem.lastPublishError;
    entry.lastPublishAction = sourceItem.lastPublishAction;
    entry.lastPublishNote = sourceItem.lastPublishNote;
    entry.lastUpdated = sourceItem.lastUpdated;
    entry.contentReferenceKey = sourceItem.contentReferenceKey;
    entry.mobilePublished = Boolean(sourceItem.mobilePublished);
    entry.mobileSlideCount = Number(sourceItem.mobileSlideCount) || 0;
  }
}

function readAndValidateSlideAsset({ uploaded, local, slideNum, label, required = true, fallbackMessage = '' }) {
  let imageBuffer;
  let contentType;
  let fileName;

  if (uploaded?.dataBase64) {
    const match = String(uploaded.dataBase64).match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) throw new Error(`${label} ${slideNum} upload is not a valid JPEG or PNG image.`);
    contentType = match[1].toLowerCase();
    imageBuffer = Buffer.from(match[2], 'base64');
    fileName = uploaded.name || `${label} ${slideNum}`;
  } else if (local && fs.existsSync(local.fullPath)) {
    imageBuffer = fs.readFileSync(local.fullPath);
    contentType = /\.png$/i.test(local.fileName) ? 'image/png' : 'image/jpeg';
    fileName = local.fileName;
  } else {
    if (!required) return null;
    throw new Error(fallbackMessage || `${label} ${slideNum} is missing.`);
  }

  const isJpeg = imageBuffer.length > 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
  const isPng = imageBuffer.length >= 8 && imageBuffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!(contentType === 'image/jpeg' && isJpeg) && !(contentType === 'image/png' && isPng)) {
    throw new Error(`${label} ${slideNum} is not a readable JPEG or PNG image.`);
  }
  if (imageBuffer.length > 2 * 1024 * 1024) {
    throw new Error(`${label} ${slideNum} exceeds the 2 MB file limit.`);
  }

  const dims = getImageDimensions(imageBuffer);
  return {
    slideNum,
    imageBuffer,
    contentType,
    fileName,
    width: Number(uploaded?.width) || dims.width || 0,
    height: Number(uploaded?.height) || dims.height || 0
  };
}

async function publishSingleListing({
  item,
  activeTier,
  selectedPremiumType,
  includeHeadline,
  publishMode = 'UPDATE',
  existingContentReferenceKey = null,
  existingChecked = false,
  preSyncedIndex = null,
  baseDir,
  clientSlides,
  mobileClientSlides,
  isSandboxMode,
  logs
}) {
  try {
    const localAssets = getAplusAssetsForAsin(item.asin, baseDir);
    const uploadedByIndex = new Map((Array.isArray(clientSlides) ? clientSlides : []).map(slide => [Number(slide.slideIndex), slide]));
    const uploadedMobileByIndex = new Map((Array.isArray(mobileClientSlides) ? mobileClientSlides : []).map(slide => [Number(slide.slideIndex), slide]));
    const slideAssets = [];
    const supportsMobileImages = activeTier === 'PREMIUM' && ['PREMIUM_FULL_BACKGROUND_IMAGE', 'PREMIUM_FULL_BACKGROUND_TEXT'].includes(selectedPremiumType);

    for (let slideNum = 1; slideNum <= 7; slideNum++) {
      const desktop = readAndValidateSlideAsset({
        uploaded: uploadedByIndex.get(slideNum),
        local: localAssets.desktopSlides.find(slide => slide.slideIndex === slideNum),
        slideNum,
        label: 'Slide',
        required: true,
        fallbackMessage: `Slide ${slideNum} is missing for ${item.asin}. Add all seven actual slide images before publishing.`
      });

      let mobile = null;
      if (supportsMobileImages) {
        mobile = readAndValidateSlideAsset({
          uploaded: uploadedMobileByIndex.get(slideNum),
          local: localAssets.mobileSlides.find(slide => slide.slideIndex === slideNum),
          slideNum,
          label: 'Mobile slide',
          required: false
        });
      }

      slideAssets.push({ slideNum, desktop, mobile });
    }

    const slides = [];
    let mobileUploadedCount = 0;
    for (const asset of slideAssets) {
      const desk = asset.desktop;
      const dest = await spapi.createUploadDestination(desk.imageBuffer, desk.contentType);
      if (!dest?.uploadDestinationId) throw new Error(`Could not create the upload destination for slide ${asset.slideNum}.`);

      let mobileDestId = null;
      let mobileWidth = 0;
      let mobileHeight = 0;
      if (asset.mobile) {
        const mob = asset.mobile;
        const mobDest = await spapi.createUploadDestination(mob.imageBuffer, mob.contentType);
        if (!mobDest?.uploadDestinationId) throw new Error(`Could not create the mobile upload destination for slide ${asset.slideNum}.`);
        mobileDestId = mobDest.uploadDestinationId;
        mobileWidth = mob.width || 600;
        mobileHeight = mob.height || 450;
        mobileUploadedCount++;
        logs.push(`${item.asin}: uploaded desktop ${desk.fileName} (${(desk.imageBuffer.length / 1024).toFixed(0)} KB) + mobile ${mob.fileName} (${(mob.imageBuffer.length / 1024).toFixed(0)} KB).`);
      } else {
        logs.push(`${item.asin}: uploaded ${desk.fileName} (${(desk.imageBuffer.length / 1024).toFixed(0)} KB).`);
      }

      slides.push({
        uploadDestinationId: dest.uploadDestinationId,
        width: desk.width || (activeTier === 'PREMIUM' ? 1464 : 970),
        height: desk.height || 600,
        mobileUploadDestinationId: mobileDestId,
        mobileWidth,
        mobileHeight,
        title: item.title || item.asin,
        altText: item.title ? `${item.title}, slide ${asset.slideNum}` : `${item.asin}, slide ${asset.slideNum}`
      });
    }

    const cleanAsin = String(item.asin || '').trim().toUpperCase();
    const docPayload = spapi.build7SlideContentDocument(item.title || cleanAsin, cleanAsin, slides, {
      tier: activeTier,
      premiumType: selectedPremiumType,
      includeHeadline: Boolean(includeHeadline),
      sku: item.sku
    });

    try {
      const valRes = await spapi.validateContentDocumentAsinRelations([cleanAsin], docPayload);
      if (valRes?.errors?.length) {
        const warningText = valRes.errors.map(error => error.message || error.code).join('; ');
        logs.push(`${cleanAsin}: Amazon preflight returned ${warningText}`);
      }
    } catch (error) {
      logs.push(`${cleanAsin}: Amazon preflight could not complete: ${error.message}`);
    }

    const mode = normalizePublishMode(publishMode);
    let finalRefKey = null;
    let previousRefKey = null;
    let action = 'CREATED_NEW_FORCED';
    let actionReason = 'Created new A+ document (Create New mode selected).';

    if (mode === 'UPDATE') {
      const existing = await resolveExistingContentForAsin(cleanAsin, {
        explicitRefKey: existingContentReferenceKey,
        itemRefKey: item.contentReferenceKey,
        isSandboxMode,
        existingChecked,
        preSyncedIndex
      });

      if (existing.contentReferenceKey && !existing.isShared) {
        previousRefKey = existing.contentReferenceKey;
        try {
          const updateRes = await spapi.updateContentDocument(existing.contentReferenceKey, docPayload);
          finalRefKey = updateRes?.contentReferenceKey || existing.contentReferenceKey;
          if (!isSandboxMode && !existing.hasSelfLink) {
            await spapi.postContentDocumentAsinRelations(finalRefKey, [cleanAsin]);
          }
          await spapi.postContentDocumentApprovalSubmission(finalRefKey);
          action = 'UPDATED_EXISTING';
          actionReason = `Updated existing Amazon A+ (${finalRefKey}) in place.`;
        } catch (updateErr) {
          const isMissingDoc = updateErr.statusCode === 404 || /does not exist|not found/i.test(updateErr.message || '');
          if (!isMissingDoc) throw updateErr;
          // Old reference no longer exists on Amazon -> create new instead
          const docRes = await spapi.createContentDocument(docPayload);
          finalRefKey = docRes.contentReferenceKey;
          await spapi.postContentDocumentAsinRelations(finalRefKey, [cleanAsin]);
          await spapi.postContentDocumentApprovalSubmission(finalRefKey);
          action = 'CREATED_NEW_MISSING';
          actionReason = `Previous A+ (${existing.contentReferenceKey}) was not found on Amazon — created new (${finalRefKey}).`;
        }
      } else if (existing.isShared) {
        previousRefKey = existing.contentReferenceKey;
        const docRes = await spapi.createContentDocument(docPayload);
        finalRefKey = docRes.contentReferenceKey;
        await spapi.postContentDocumentAsinRelations(finalRefKey, [cleanAsin]);
        await spapi.postContentDocumentApprovalSubmission(finalRefKey);
        action = 'CREATED_FROM_SHARED';
        actionReason = `Existing A+ (${existing.contentReferenceKey}) is shared with ${existing.otherAsins.length} other ASIN(s) — created dedicated A+ (${finalRefKey}) for ${cleanAsin}.`;
      } else {
        const docRes = await spapi.createContentDocument(docPayload);
        finalRefKey = docRes.contentReferenceKey;
        await spapi.postContentDocumentAsinRelations(finalRefKey, [cleanAsin]);
        await spapi.postContentDocumentApprovalSubmission(finalRefKey);
        action = 'CREATED_NEW_MISSING';
        actionReason = existing.staleRemovedKey
          ? `Previous A+ (${existing.staleRemovedKey}) was missing on Amazon — created new (${finalRefKey}).`
          : `No existing A+ on Amazon — created new (${finalRefKey}).`;
      }
    } else {
      const docRes = await spapi.createContentDocument(docPayload);
      finalRefKey = docRes.contentReferenceKey;
      await spapi.postContentDocumentAsinRelations(finalRefKey, [cleanAsin]);
      await spapi.postContentDocumentApprovalSubmission(finalRefKey);
      action = 'CREATED_NEW_FORCED';
      actionReason = `Created brand-new A+ (${finalRefKey}) as requested.`;
    }

    item.status = isSandboxMode ? 'SIMULATED' : 'SUBMITTED';
    item.templateType = activeTier === 'PREMIUM' ? 'PREMIUM_A_PLUS' : '7_SLIDE_STACK';
    item.publicationMode = isSandboxMode ? 'SANDBOX' : 'LIVE';
    item.lastPublishError = null;
    item.lastUpdated = new Date().toISOString().split('T')[0];
    item.contentReferenceKey = finalRefKey;
    item.lastPublishAction = action;
    item.lastPublishNote = actionReason;
    item.mobilePublished = mobileUploadedCount === 7;
    item.mobileSlideCount = mobileUploadedCount;
    const mobileSummary = supportsMobileImages
      ? (mobileUploadedCount === 7 ? ' · desktop + mobile' : (mobileUploadedCount > 0 ? ` · ${mobileUploadedCount}/7 mobile` : ' · desktop only'))
      : '';
    const actionPrefix = action === 'UPDATED_EXISTING'
      ? (isSandboxMode ? 'sandbox updated existing' : 'updated existing A+')
      : (action === 'CREATED_NEW_MISSING'
        ? (isSandboxMode ? 'sandbox created new (not on Amazon)' : 'not on Amazon -> created new A+')
        : (action === 'CREATED_FROM_SHARED'
          ? 'shared doc preserved -> created dedicated A+'
          : (isSandboxMode ? 'sandbox created new' : 'created brand-new A+')));
    logs.push(`${cleanAsin}: ${actionPrefix}${mobileSummary} (${finalRefKey}).`);
    return {
      ok: true,
      contentReferenceKey: finalRefKey,
      previousContentReferenceKey: previousRefKey,
      action,
      actionReason,
      mobilePublished: item.mobilePublished,
      mobileSlideCount: item.mobileSlideCount
    };
  } catch (err) {
    item.status = 'FAILED';
    item.lastPublishError = err.message;
    item.lastPublishAction = 'FAILED';
    item.lastPublishNote = err.message;
    logs.push(`${item.asin} failed: ${err.message}`);
    return { ok: false, action: 'FAILED', actionReason: err.message, error: err.message };
  }
}

function normalizePublishMode(rawMode) {
  return String(rawMode || 'UPDATE').trim().toUpperCase() === 'CREATE_NEW' ? 'CREATE_NEW' : 'UPDATE';
}

function isValidRealContentRefKey(refKey) {
  const s = String(refKey || '').trim();
  return Boolean(s && !s.startsWith('aplus_ref_') && s !== 'sandbox-simulation');
}

async function resolveExistingContentForAsin(cleanAsin, {
  explicitRefKey = null,
  itemRefKey = null,
  isSandboxMode = false,
  existingChecked = false,
  preSyncedIndex = null
} = {}) {
  const cachedKey = explicitRefKey || itemRefKey || null;
  if (isSandboxMode) {
    return {
      contentReferenceKey: cachedKey || null,
      isShared: false,
      otherAsins: [],
      hasSelfLink: Boolean(cachedKey),
      source: cachedKey ? 'sandbox-cache' : 'sandbox-none'
    };
  }

  let candidateKey = null;
  let source = 'none';

  // 1. Check live published A+ records directly for this ASIN (fastest O(1) truth check)
  try {
    const pub = await spapi.searchContentPublishRecords(cleanAsin);
    const liveRec = Array.isArray(pub?.publishRecordList) ? pub.publishRecordList[0] : null;
    if (isValidRealContentRefKey(liveRec?.contentReferenceKey)) {
      candidateKey = liveRec.contentReferenceKey;
      source = 'publish-records';
    }
  } catch (_) {}

  // 2. Check upfront batch index or saved contentReferenceKey (catches SUBMITTED / DRAFT / REJECTED docs)
  if (!candidateKey && preSyncedIndex && preSyncedIndex.has(cleanAsin)) {
    const entry = preSyncedIndex.get(cleanAsin);
    if (isValidRealContentRefKey(entry?.contentReferenceKey)) {
      candidateKey = entry.contentReferenceKey;
      source = 'batch-index';
    }
  }
  if (!candidateKey && isValidRealContentRefKey(cachedKey)) {
    candidateKey = String(cachedKey).trim();
    source = 'catalog-key';
  }

  // 3. Single-ASIN fallback: scan seller content documents if never checked yet
  if (!candidateKey && !existingChecked) {
    try {
      const allDocs = await spapi.searchAllContentDocuments(200);
      if (allDocs.length > 0) {
        const { perAsinBest } = await collectSyncedRecordsFromDocs(allDocs, spapi, new Set([cleanAsin]));
        const matched = perAsinBest.get(cleanAsin);
        if (isValidRealContentRefKey(matched?.contentReferenceKey)) {
          candidateKey = matched.contentReferenceKey;
          source = 'full-doc-scan';
        }
      }
    } catch (err) {
      console.warn(`[Publish] Fallback doc scan failed for ${cleanAsin}:`, err.message);
    }
  }

  if (!candidateKey) {
    return { contentReferenceKey: null, isShared: false, otherAsins: [], hasSelfLink: false, source: 'none' };
  }

  // Verify candidate exists & check whether other ASINs share this document
  try {
    const relations = await spapi.listAllContentDocumentAsinRelations(candidateKey, { includeMetadata: false });
    const linkedAsins = relations.map(r => String(r?.asin || '').trim().toUpperCase()).filter(Boolean);
    const otherAsins = linkedAsins.filter(a => a !== cleanAsin);
    return {
      contentReferenceKey: candidateKey,
      isShared: otherAsins.length > 0,
      otherAsins,
      hasSelfLink: linkedAsins.includes(cleanAsin),
      source
    };
  } catch (err) {
    const status = err.response?.status;
    if (status === 404 || /does not exist|not found/i.test(err.message || '')) {
      return { contentReferenceKey: null, staleRemovedKey: candidateKey, isShared: false, otherAsins: [], hasSelfLink: false, source: 'deleted-on-amazon' };
    }
    // If relation lookup fails transiently (e.g. timeout), rely cautiously on candidate key when catalog-known
    return {
      contentReferenceKey: candidateKey,
      isShared: false,
      otherAsins: [],
      hasSelfLink: true,
      source
    };
  }
}

// 6. Publish a single ASIN synchronously (supports browser-selected folders and Vercel serverless requests)
app.post('/api/publish-asin', async (req, res) => {
  const {
    asin,
    tier = 'PREMIUM',
    premiumType = 'PREMIUM_FULL_BACKGROUND_IMAGE',
    includeHeadline = false,
    publishMode = 'UPDATE',
    existingContentReferenceKey = null,
    existingChecked = false,
    baseDir = null,
    credentials,
    clientSlides,
    mobileClientSlides,
    listing
  } = req.body || {};

  const cleanAsin = String(asin || '').trim().toUpperCase();
  if (!ASIN_REGEX.test(cleanAsin)) {
    return res.status(400).json({ success: false, message: 'Provide a valid ASIN.' });
  }

  if (credentials && typeof credentials === 'object') {
    spapi.updateConfig(credentials);
  }

  const options = validatePublishOptions(tier, premiumType);
  if (options.error) {
    return res.status(400).json({ success: false, message: options.error });
  }

  const serverListings = getListings();
  let item = serverListings.find(l => l.asin && l.asin.toUpperCase() === cleanAsin);
  if (!item) {
    if (listing && String(listing.asin || '').trim().toUpperCase() === cleanAsin) {
      item = {
        id: serverListings.reduce((max, entry) => Math.max(max, Number(entry.id) || 0), 0) + 1,
        asin: cleanAsin,
        sku: String(listing.sku || ''),
        title: String(listing.title || cleanAsin),
        status: listing.status || 'DRAFT',
        liveOnAmazon: Boolean(listing.liveOnAmazon),
        contentReferenceKey: listing.contentReferenceKey || null,
        slideCount: Number(listing.slideCount) || 0
      };
      serverListings.push(item);
    } else {
      return res.status(404).json({ success: false, message: `Add ${cleanAsin} to the catalog before publishing.` });
    }
  }

  const logs = [`[${new Date().toLocaleTimeString()}] Processing ${item.asin} (${item.sku || 'SKU unavailable'}).`];
  const result = await publishSingleListing({
    item,
    activeTier: options.activeTier,
    selectedPremiumType: options.selectedPremiumType,
    includeHeadline,
    publishMode,
    existingContentReferenceKey,
    existingChecked,
    baseDir,
    clientSlides,
    mobileClientSlides,
    isSandboxMode: options.isSandboxMode,
    logs
  });

  syncUpdatedAsinFields(serverListings, cleanAsin, item);
  saveListings(serverListings);

  res.json({
    success: result.ok,
    item,
    logs,
    action: result.action,
    actionReason: result.actionReason,
    previousContentReferenceKey: result.previousContentReferenceKey || null,
    contentReferenceKey: result.contentReferenceKey || null,
    error: result.error || null
  });
});

// 6b. Start Bulk Update Processing Job
app.post('/api/start-bulk-batch', async (req, res) => {
  if (currentBatchJob?.status === 'RUNNING') {
    return res.status(409).json({ success: false, message: 'A publication queue is already running.' });
  }

  const { 
    asins, 
    tier = 'PREMIUM', 
    premiumType = 'PREMIUM_FULL_BACKGROUND_IMAGE',
    includeHeadline = false,
    publishMode = 'UPDATE',
    baseDir = null,
    skipMissingFolders = false,
    requireMobile = false,
    credentials, 
    clientSlides,
    mobileClientSlides
  } = req.body;

  if (credentials && typeof credentials === 'object') {
    spapi.updateConfig(credentials);
  }

  const activePublishMode = normalizePublishMode(publishMode);
  const serverListings = getListings();

  if (asins !== undefined && !Array.isArray(asins)) {
    return res.status(400).json({ success: false, message: 'ASINs must be provided as a list.' });
  }

  let candidateItems;
  if (asins && Array.isArray(asins) && asins.length > 0) {
    // Deduplicate ASINs cleanly (handles multiple SKUs mapped to the same ASIN)
    const uniqueAsins = Array.from(new Set(asins.map(a => String(a).trim().toUpperCase()).filter(Boolean)));
    const invalidExplicit = uniqueAsins.filter(asin => !ASIN_REGEX.test(asin));
    if (invalidExplicit.length) {
      return res.status(400).json({ success: false, message: `Invalid ASIN format: ${invalidExplicit.slice(0, 5).join(', ')}` });
    }
    const listingByAsin = new Map();
    for (const l of serverListings) {
      const a = String(l.asin || '').trim().toUpperCase();
      if (a && !listingByAsin.has(a)) listingByAsin.set(a, l);
    }
    candidateItems = uniqueAsins.map(a => listingByAsin.get(a)).filter(Boolean);
    const missingAsins = uniqueAsins.filter(asin => !listingByAsin.has(asin));
    if (missingAsins.length) {
      return res.status(404).json({ success: false, message: `Add these ASINs to the catalog before publishing: ${missingAsins.join(', ')}` });
    }
  } else {
    // Deduplicate catalog by ASIN so each ASIN is published once and synced across duplicate SKU rows
    const seen = new Set();
    candidateItems = [];
    for (const l of serverListings) {
      const a = String(l.asin || '').trim().toUpperCase();
      if (!a || !ASIN_REGEX.test(a) || seen.has(a)) continue;
      seen.add(a);
      candidateItems.push(l);
    }
  }

  let skippedMissingCount = 0;
  let targetItems = candidateItems;
  if (skipMissingFolders && !clientSlides) {
    targetItems = [];
    for (const item of candidateItems) {
      const assets = getAplusAssetsForAsin(item.asin, baseDir);
      const desktopOk = assets.desktopSlides.length === 7;
      const mobileOk = !requireMobile || assets.mobileSlides.length === 7;
      if (desktopOk && mobileOk) {
        targetItems.push(item);
      } else {
        skippedMissingCount++;
      }
    }
  }

  if (!targetItems.length) {
    return res.status(400).json({
      success: false,
      message: skippedMissingCount > 0
        ? `None of the ${candidateItems.length} catalog ASINs had a complete 7-slide${requireMobile ? ' desktop + mobile' : ''} folder in the selected directory.`
        : 'No catalog listings are available to publish.'
    });
  }

  if (clientSlides && targetItems.length !== 1) {
    return res.status(400).json({ success: false, message: 'Uploaded slide assets can be applied to one ASIN at a time.' });
  }

  const options = validatePublishOptions(tier, premiumType);
  if (options.error) {
    return res.status(400).json({ success: false, message: options.error });
  }
  const { activeTier, selectedPremiumType, isSandboxMode } = options;

  const jobId = 'job_' + Date.now();
  const modeLabel = activePublishMode === 'CREATE_NEW' ? 'Create New Document' : 'Update Existing (Create if Missing)';
  const initialLogs = [
    `[${new Date().toLocaleTimeString()}] Queue started for ${targetItems.length} unique ASIN${targetItems.length === 1 ? '' : 's'} · Mode: ${modeLabel}.`,
    isSandboxMode
      ? `[${new Date().toLocaleTimeString()}] Sandbox simulation. No Amazon listing will be changed.`
      : `[${new Date().toLocaleTimeString()}] Live SP-API submission enabled for marketplace ${spapi.marketplaceId}.`
  ];
  if (skippedMissingCount > 0) {
    initialLogs.push(`[${new Date().toLocaleTimeString()}] Skipped ${skippedMissingCount} flagged ASIN(s) missing complete 7-slide folders.`);
  }

  const job = {
    jobId,
    startTime: new Date().toISOString(),
    status: 'RUNNING',
    publishMode: activePublishMode,
    cancelRequested: false,
    total: targetItems.length,
    processed: 0,
    successful: 0,
    failed: 0,
    updatedExisting: 0,
    createdNew: 0,
    skippedMissing: skippedMissingCount,
    results: [],
    logOffset: 0,
    logs: initialLogs,
    currentItem: null
  };
  currentBatchJob = job;

  res.status(202).json({
    success: true,
    jobId,
    publishMode: activePublishMode,
    totalQueued: targetItems.length,
    skippedMissing: skippedMissingCount,
    message: `Job queued for ${targetItems.length} ASIN${targetItems.length === 1 ? '' : 's'} (${modeLabel}).`
  });

  // Run queue processing asynchronously
  (async () => {
    try {
      let preSyncedIndex = null;
      let existingChecked = false;
      if (activePublishMode === 'UPDATE' && !isSandboxMode) {
        const needsPreScan = targetItems.some(it => !isValidRealContentRefKey(it.contentReferenceKey));
        if (needsPreScan) {
          job.logs.push(`[${new Date().toLocaleTimeString()}] Checking Amazon SP-API for existing A+ documents across target ASINs...`);
          try {
            const targetAsinSet = new Set(targetItems.map(it => String(it.asin || '').trim().toUpperCase()));
            const allDocs = await spapi.searchAllContentDocuments(200);
            const { perAsinBest } = await collectSyncedRecordsFromDocs(allDocs, spapi, targetAsinSet);
            preSyncedIndex = perAsinBest;
            existingChecked = true;
            const matchedCount = targetItems.filter(it => isValidRealContentRefKey(perAsinBest.get(String(it.asin || '').trim().toUpperCase())?.contentReferenceKey || it.contentReferenceKey)).length;
            job.logs.push(`[${new Date().toLocaleTimeString()}] Amazon pre-check done: ${matchedCount} ASIN(s) matched existing A+ docs; ${Math.max(0, targetItems.length - matchedCount)} missing (will create new).`);
          } catch (scanErr) {
            job.logs.push(`[${new Date().toLocaleTimeString()}] Upfront catalog pre-check warning (${scanErr.message}); checking per ASIN.`);
          }
        } else {
          existingChecked = true;
        }
      }

      for (let i = 0; i < targetItems.length; i++) {
        if (job.cancelRequested) break;

        const item = targetItems[i];
        const cleanAsin = String(item.asin || '').trim().toUpperCase();
        job.currentItem = { asin: cleanAsin, sku: item.sku };
        job.logs.push(`[${new Date().toLocaleTimeString()}] Processing ${cleanAsin} (${item.sku || 'SKU unavailable'}).`);

        const result = await publishSingleListing({
          item,
          activeTier,
          selectedPremiumType,
          includeHeadline,
          publishMode: activePublishMode,
          existingContentReferenceKey: item.contentReferenceKey || null,
          existingChecked,
          preSyncedIndex,
          baseDir,
          clientSlides,
          mobileClientSlides,
          isSandboxMode,
          logs: job.logs
        });
        syncUpdatedAsinFields(serverListings, cleanAsin, item);

        if (result.ok) {
          job.successful++;
          if (result.action === 'UPDATED_EXISTING') job.updatedExisting++;
          else job.createdNew++;
        } else {
          job.failed++;
        }

        job.results.push({
          asin: cleanAsin,
          sku: item.sku || '',
          action: result.ok ? result.action : 'FAILED',
          actionReason: result.ok ? result.actionReason : (result.error || 'Publish failed'),
          contentReferenceKey: result.contentReferenceKey || null,
          previousContentReferenceKey: result.previousContentReferenceKey || null,
          mobilePublished: Boolean(result.mobilePublished)
        });

        job.processed++;
        job.currentItem = null;

        if (job.logs.length > 250) {
          const trimCount = job.logs.length - 200;
          job.logs = job.logs.slice(trimCount);
          job.logOffset += trimCount;
        }

        // Polite spacing between ASINs to respect SP-API burst limits
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    } catch (err) {
      job.logs.push(`Queue stopped unexpectedly: ${err.message}`);
      job.status = 'FAILED';
    } finally {
      if (job.status === 'RUNNING') job.status = job.cancelRequested ? 'CANCELLED' : 'COMPLETED';
      job.endTime = new Date().toISOString();
      saveListings(serverListings);
    }
  })();
});

// 7. Get Batch Job Status
app.get('/api/batch-status', (req, res) => {
  if (!currentBatchJob) {
    return res.json({ status: 'IDLE', total: 0, processed: 0, logOffset: 0, logs: [] });
  }
  res.json(currentBatchJob);
});

app.post('/api/cancel-batch', (req, res) => {
  if (!currentBatchJob || currentBatchJob.status !== 'RUNNING') {
    return res.status(409).json({ success: false, message: 'There is no running queue to cancel.' });
  }
  currentBatchJob.cancelRequested = true;
  currentBatchJob.logs.push(`[${new Date().toLocaleTimeString()}] Queue cancellation requested. The active listing will finish first.`);
  res.json({ success: true, message: 'Queue cancellation requested.' });
});

// 8. Live Status Check / Audit for a specific ASIN
app.post('/api/audit-asin', async (req, res) => {
  const { asin, credentials } = req.body;
  if (typeof asin !== 'string' || !ASIN_REGEX.test(asin.trim())) {
    return res.status(400).json({ success: false, error: 'Provide a valid ASIN.' });
  }

  if (credentials && typeof credentials === 'object') {
    spapi.updateConfig(credentials);
  }

  if (spapi.isSandbox) {
    return res.status(409).json({ success: false, error: 'Live status audits are unavailable in Sandbox mode.' });
  }

  const listings = getListings();
  const cleanAsin = asin.trim().toUpperCase();
  const matchingItems = listings.filter(l => (l.asin || '').toUpperCase() === cleanAsin);
  const item = matchingItems[0];

  try {
    const publishRecords = await spapi.searchContentPublishRecords(cleanAsin);
    const records = Array.isArray(publishRecords?.publishRecordList) ? publishRecords.publishRecordList : [];
    const isLive = records.length > 0;
    const firstRecord = records[0] || null;
    const auditTs = new Date().toISOString();

    if (matchingItems.length) {
      for (const entry of matchingItems) {
        entry.liveOnAmazon = isLive;
        if (isLive) {
          entry.status = 'APPROVED';
          entry.publicationMode = 'LIVE';
          entry.moderationErrors = [];
          if (firstRecord?.contentReferenceKey) entry.contentReferenceKey = firstRecord.contentReferenceKey;
          if (firstRecord?.contentSubType === 'PREMIUM') entry.templateType = 'PREMIUM_A_PLUS';
        }
        entry.auditTimestamp = auditTs;
      }
      saveListings(listings);
    }

    const marketplaceName = spapi.getConfigSummary().marketplaceName || '';
    const amazonDomain = marketplaceName.match(/\((amazon\.[a-z.]+)\)/i)?.[1];
    res.json({
      success: true,
      asin: cleanAsin,
      isLive,
      status: isLive ? 'APPROVED' : (item?.status || 'UNKNOWN'),
      marketplace: spapi.marketplaceId || 'A21TJRUUN4KGV',
      amazonUrl: amazonDomain ? `https://www.${amazonDomain}/dp/${cleanAsin}` : null,
      publishRecords: publishRecords.publishRecordList || [],
      auditTimestamp: auditTs
    });
  } catch (err) {
    console.warn(`[Audit] Could not query Amazon SP-API for ${cleanAsin}: ${err.message}`);
    res.status(502).json({ success: false, error: 'Amazon could not verify the live status. Try again later.' });
  }
});

// Start Server locally, or export app for Vercel Serverless
if (!process.env.VERCEL) {
  const host = process.env.HOST || '127.0.0.1';
  app.listen(PORT, host, () => {
    console.log(`====================================================`);
    console.log('A+ Content Operations server is running.');
    console.log(`Local URL: http://localhost:${PORT}`);
    console.log('Status: SP-API and database routes ready.');
    console.log(`====================================================`);
  });
}

module.exports = app;
