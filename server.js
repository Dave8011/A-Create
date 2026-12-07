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

// Live Amazon Catalog Sync (Pull real A+ documents & ASINs directly from Amazon SP-API)
app.post('/api/sync-live-amazon', async (req, res) => {
  try {
    if (req.body && req.body.credentials) {
      spapi.updateConfig(req.body.credentials);
    }
    if (spapi.isSandbox) {
      return res.status(409).json({ success: false, message: 'Live catalog sync is unavailable in Sandbox mode.' });
    }

    const docList = await spapi.searchAllContentDocuments();

    if (docList.length === 0) {
      return res.json({
        success: true,
        message: 'No A+ documents were returned for the selected marketplace.',
        count: 0
      });
    }

    const syncedByAsin = new Map();
    const currentListings = getListings();
    currentListings.forEach(item => syncedByAsin.set(String(item.asin || '').toUpperCase(), item));
    let relationsFound = 0;

    for (const doc of docList) {
      const relationResponse = await spapi.listContentDocumentAsinRelations(doc.contentReferenceKey);
      const relations = Array.isArray(relationResponse.asinMetadataSet) ? relationResponse.asinMetadataSet : [];
      for (const relation of relations) {
        const asin = String(relation.asin || '').trim().toUpperCase();
        if (!ASIN_REGEX.test(asin)) continue;
        relationsFound++;
        const item = syncedByAsin.get(asin) || { asin, liveOnAmazon: false, status: 'UNKNOWN' };
        if (relation.sku) item.sku = relation.sku;
        if (relation.title) item.title = relation.title;
        if (doc.name) item.contentDocumentName = doc.name;
        if (doc.contentReferenceKey) item.contentReferenceKey = doc.contentReferenceKey;
        if (doc.status) item.status = String(doc.status).toUpperCase();
        if (doc.updateTime) item.lastUpdated = doc.updateTime.split('T')[0];
        syncedByAsin.set(asin, item);
      }
    }

    const syncedItems = Array.from(syncedByAsin.values());
    saveListings(syncedItems);
    res.json({
      success: true,
      message: `Synchronized ${relationsFound} ASIN relation${relationsFound === 1 ? '' : 's'} across ${docList.length} A+ document${docList.length === 1 ? '' : 's'} from the selected marketplace.`,
      count: relationsFound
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
      items: imported.slice(0, 50)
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

function getSlideMatchPriority(fileName) {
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

function extractSlidesFromDir(targetDir) {
  try {
    const files = fs.readdirSync(targetDir);
    if (!files || files.length === 0) return [];
    const bestBySlide = new Map();

    for (const fileName of files) {
      if (!/\.(jpe?g|png)$/i.test(fileName)) continue;
      const match = getSlideMatchPriority(fileName);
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
        const slides = extractSlidesFromDir(subPath);
        const existing = asinMap.get(upperName);
        if (!existing || slides.length > existing.slides.length) {
          const presentSet = new Set(slides.map(s => s.slideIndex));
          const missingSlides = [];
          for (let i = 1; i <= 7; i++) {
            if (!presentSet.has(i)) missingSlides.push(i);
          }
          asinMap.set(upperName, {
            asin: upperName,
            dir: subPath,
            slides,
            slideCount: slides.length,
            missingSlides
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

// Helper: Discover local A+ banner files (A+1.jpg to A+7.jpg) for a given ASIN
function getAplusSlideFilesForAsin(asin, customBaseDir = null) {
  const cleanAsin = String(asin || '').trim();
  if (!cleanAsin || !ASIN_REGEX.test(cleanAsin)) return [];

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
        const slides = extractSlidesFromDir(d);
        if (slides.length > 0) return slides;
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
          const slides = extractSlidesFromDir(nested);
          if (slides.length > 0) return slides;
        }
      }
    } catch (_) {}
  }

  return [];
}

// Route: Get metadata and URLs of local A+ slides for an ASIN
app.get('/api/asin-slides/:asin', (req, res) => {
  const { asin } = req.params;
  const { baseDir } = req.query;
  if (!ASIN_REGEX.test(String(asin || '').trim())) return res.status(400).json({ success: false, message: 'Provide a valid ASIN.' });
  const slides = getAplusSlideFilesForAsin(asin, baseDir);

  res.json({
    asin,
    hasLocalSlides: slides.length > 0,
    slideCount: slides.length,
    folder: slides[0] ? slides[0].dir : null,
    slides: slides.map(s => ({
      slideIndex: s.slideIndex,
      fileName: s.fileName,
      size: s.size,
      url: `/api/asin-slide-image/${encodeURIComponent(asin)}/${s.slideIndex}${baseDir ? '?baseDir=' + encodeURIComponent(baseDir) : ''}`
    }))
  });
});

// Route: Stream local A+ slide image
app.get('/api/asin-slide-image/:asin/:slideNum', (req, res) => {
  const { asin, slideNum } = req.params;
  const { baseDir } = req.query;
  if (!ASIN_REGEX.test(String(asin || '').trim()) || !/^[1-7]$/.test(slideNum)) {
    return res.status(400).send('Provide a valid ASIN and slide number.');
  }
  const slides = getAplusSlideFilesForAsin(asin, baseDir);
  const target = slides.find(s => s.slideIndex === parseInt(slideNum, 10));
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
    for (const info of asinMap.values()) {
      if (info.slideCount > 0) readyCount++;
      if (info.slideCount === 7) completeCount++;
    }

    res.json({
      success: true,
      exists: true,
      path: targetPath,
      totalFolders,
      readyFolders: readyCount,
      completeFolders: completeCount,
      message: `Verified: '${targetPath}' contains ${asinMap.size} ASIN folders (${completeCount} with all 7 slides, ${readyCount} with at least 1 slide).`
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
    const incompleteAsins = [];
    const missingInFolderAsins = [];
    const byAsin = {};
    const seenInSummary = new Set();

    for (const item of listings) {
      const asin = String(item.asin || '').trim().toUpperCase();
      if (!asin) continue;
      catalogAsinSet.add(asin);

      const folderInfo = asinMap.get(asin);
      if (!folderInfo || folderInfo.slideCount === 0) {
        byAsin[asin] = { status: 'MISSING', slideCount: 0, missingSlides: [1, 2, 3, 4, 5, 6, 7] };
        if (!seenInSummary.has(asin)) {
          seenInSummary.add(asin);
          missingInFolderAsins.push({ asin, sku: item.sku || '', title: item.title || '' });
        }
      } else if (folderInfo.slideCount === 7) {
        byAsin[asin] = { status: 'READY', slideCount: 7, missingSlides: [] };
        if (!seenInSummary.has(asin)) {
          seenInSummary.add(asin);
          readyAsins.push(asin);
        }
      } else {
        byAsin[asin] = { status: 'INCOMPLETE', slideCount: folderInfo.slideCount, missingSlides: folderInfo.missingSlides };
        if (!seenInSummary.has(asin)) {
          seenInSummary.add(asin);
          incompleteAsins.push({
            asin,
            sku: item.sku || '',
            title: item.title || '',
            slideCount: folderInfo.slideCount,
            missingSlides: folderInfo.missingSlides
          });
        }
      }
    }

    const extraFolderAsins = [];
    for (const [asin, info] of asinMap.entries()) {
      if (!catalogAsinSet.has(asin) && info.slideCount > 0) {
        extraFolderAsins.push({
          asin,
          slideCount: info.slideCount,
          missingSlides: info.missingSlides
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
      incompleteCount: incompleteAsins.length,
      missingCount: missingInFolderAsins.length,
      extraCount: extraFolderAsins.length,
      readyAsins,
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
    entry.lastUpdated = sourceItem.lastUpdated;
    entry.contentReferenceKey = sourceItem.contentReferenceKey;
  }
}

async function publishSingleListing({
  item,
  activeTier,
  selectedPremiumType,
  includeHeadline,
  baseDir,
  clientSlides,
  isSandboxMode,
  logs
}) {
  try {
    const localSlides = getAplusSlideFilesForAsin(item.asin, baseDir);
    const uploadedByIndex = new Map((Array.isArray(clientSlides) ? clientSlides : []).map(slide => [Number(slide.slideIndex), slide]));
    const slideAssets = [];

    for (let slideNum = 1; slideNum <= 7; slideNum++) {
      const uploaded = uploadedByIndex.get(slideNum);
      const local = localSlides.find(slide => slide.slideIndex === slideNum);
      let imageBuffer;
      let contentType;
      let fileName;

      if (uploaded?.dataBase64) {
        const match = String(uploaded.dataBase64).match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/i);
        if (!match) throw new Error(`Slide ${slideNum} upload is not a valid JPEG or PNG image.`);
        contentType = match[1].toLowerCase();
        imageBuffer = Buffer.from(match[2], 'base64');
        fileName = uploaded.name || `Slide ${slideNum}`;
      } else if (local && fs.existsSync(local.fullPath)) {
        imageBuffer = fs.readFileSync(local.fullPath);
        contentType = /\.png$/i.test(local.fileName) ? 'image/png' : 'image/jpeg';
        fileName = local.fileName;
      } else {
        throw new Error(`Slide ${slideNum} is missing for ${item.asin}. Add all seven actual slide images before publishing.`);
      }

      const isJpeg = imageBuffer.length > 3 && imageBuffer[0] === 0xff && imageBuffer[1] === 0xd8 && imageBuffer[2] === 0xff;
      const isPng = imageBuffer.length >= 8 && imageBuffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      if (!(contentType === 'image/jpeg' && isJpeg) && !(contentType === 'image/png' && isPng)) {
        throw new Error(`Slide ${slideNum} is not a readable JPEG or PNG image.`);
      }
      if (imageBuffer.length > 2 * 1024 * 1024) {
        throw new Error(`Slide ${slideNum} exceeds the 2 MB file limit.`);
      }
      slideAssets.push({ slideNum, imageBuffer, contentType, fileName });
    }

    const slides = [];
    for (const asset of slideAssets) {
      const dest = await spapi.createUploadDestination(asset.imageBuffer, asset.contentType);
      if (!dest?.uploadDestinationId) throw new Error(`Could not create the upload destination for slide ${asset.slideNum}.`);
      slides.push({
        uploadDestinationId: dest.uploadDestinationId,
        title: item.title || item.asin,
        altText: item.title ? `${item.title}, slide ${asset.slideNum}` : `${item.asin}, slide ${asset.slideNum}`
      });
      logs.push(`${item.asin}: uploaded ${asset.fileName} (${(asset.imageBuffer.length / 1024).toFixed(0)} KB).`);
    }

    const docPayload = spapi.build7SlideContentDocument(item.title || item.asin, item.asin, slides, {
      tier: activeTier,
      premiumType: selectedPremiumType,
      includeHeadline: Boolean(includeHeadline),
      sku: item.sku
    });

    try {
      const valRes = await spapi.validateContentDocumentAsinRelations([item.asin], docPayload);
      if (valRes?.errors?.length) {
        const warningText = valRes.errors.map(error => error.message || error.code).join('; ');
        logs.push(`${item.asin}: Amazon preflight returned ${warningText}`);
      }
    } catch (error) {
      logs.push(`${item.asin}: Amazon preflight could not complete: ${error.message}`);
    }

    const docRes = await spapi.createContentDocument(docPayload);
    await spapi.postContentDocumentAsinRelations(docRes.contentReferenceKey, [item.asin]);
    await spapi.postContentDocumentApprovalSubmission(docRes.contentReferenceKey);

    item.status = isSandboxMode ? 'SIMULATED' : 'SUBMITTED';
    item.templateType = activeTier === 'PREMIUM' ? 'PREMIUM_A_PLUS' : '7_SLIDE_STACK';
    item.publicationMode = isSandboxMode ? 'SANDBOX' : 'LIVE';
    item.lastPublishError = null;
    item.lastUpdated = new Date().toISOString().split('T')[0];
    item.contentReferenceKey = docRes.contentReferenceKey;
    logs.push(`${item.asin}: ${isSandboxMode ? 'sandbox simulation completed' : 'submitted for Amazon review'} (${docRes.contentReferenceKey}).`);
    return { ok: true, contentReferenceKey: docRes.contentReferenceKey };
  } catch (err) {
    item.status = 'FAILED';
    item.lastPublishError = err.message;
    logs.push(`${item.asin} failed: ${err.message}`);
    return { ok: false, error: err.message };
  }
}

// 6. Publish a single ASIN synchronously (supports browser-selected folders and Vercel serverless requests)
app.post('/api/publish-asin', async (req, res) => {
  const {
    asin,
    tier = 'PREMIUM',
    premiumType = 'PREMIUM_FULL_BACKGROUND_IMAGE',
    includeHeadline = false,
    baseDir = null,
    credentials,
    clientSlides,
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
    baseDir,
    clientSlides,
    isSandboxMode: options.isSandboxMode,
    logs
  });

  syncUpdatedAsinFields(serverListings, cleanAsin, item);
  saveListings(serverListings);

  res.json({
    success: result.ok,
    item,
    logs,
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
    baseDir = null,
    skipMissingFolders = false,
    credentials, 
    clientSlides 
  } = req.body;

  if (credentials && typeof credentials === 'object') {
    spapi.updateConfig(credentials);
  }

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
      const slides = getAplusSlideFilesForAsin(item.asin, baseDir);
      if (slides.length === 7) {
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
        ? `None of the ${candidateItems.length} catalog ASINs had a complete 7-slide folder in the selected directory.`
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
  const initialLogs = [
    `[${new Date().toLocaleTimeString()}] Queue started for ${targetItems.length} unique ASIN${targetItems.length === 1 ? '' : 's'}.`,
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
    cancelRequested: false,
    total: targetItems.length,
    processed: 0,
    successful: 0,
    failed: 0,
    skippedMissing: skippedMissingCount,
    logOffset: 0,
    logs: initialLogs,
    currentItem: null
  };
  currentBatchJob = job;

  res.status(202).json({
    success: true,
    jobId,
    totalQueued: targetItems.length,
    skippedMissing: skippedMissingCount,
    message: `Publication queued for ${targetItems.length} ASIN${targetItems.length === 1 ? '' : 's'}${skippedMissingCount ? ` (${skippedMissingCount} flagged missing skipped)` : ''}.`
  });

  // Run queue processing asynchronously
  (async () => {
    try {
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
          baseDir,
          clientSlides,
          isSandboxMode,
          logs: job.logs
        });
        syncUpdatedAsinFields(serverListings, cleanAsin, item);

        if (result.ok) job.successful++;
        else job.failed++;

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

    const isLive = Boolean(publishRecords.publishRecordList && publishRecords.publishRecordList.length > 0);
    const auditTs = new Date().toISOString();

    if (matchingItems.length) {
      for (const entry of matchingItems) {
        entry.liveOnAmazon = isLive;
        if (isLive) {
          entry.status = 'APPROVED';
          entry.publicationMode = 'LIVE';
          entry.moderationErrors = [];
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
