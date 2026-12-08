/**
 * Amazon Selling Partner API (SP-API) Client
 * Handles A+ Content Management API (v2020-11-01), LWA Authentication,
 * S3 Upload Destinations, and Status Verification for amazon.in (Marketplace: "").
 */

const axios = require('axios');
const fs = require('fs');
const path = require('path');

// Default Amazon SP-API regional endpoints
const REGIONS = {
  eu: 'https://sellingpartnerapi-eu.amazon.com', // Covers Europe & India (amazon.in)
  na: 'https://sellingpartnerapi-na.amazon.com', // North America
  fe: 'https://sellingpartnerapi-fe.amazon.com'  // Far East
};

const REGION_BY_AWS_REGION = {
  'eu-west-1': REGIONS.eu,
  'eu': REGIONS.eu,
  'us-east-1': REGIONS.na,
  'na': REGIONS.na,
  'us-west-2': REGIONS.fe,
  'fe': REGIONS.fe
};

const KNOWN_MARKETPLACES = {
  'A21TJRUUN4KGV': 'Amazon India (amazon.in)',
  'A1F83G8C2ARO7P': 'Amazon UK (amazon.co.uk)',
  'A1PA6795UKMFR9': 'Amazon Germany (amazon.de)',
  'A13V1IB3VIYZZH': 'Amazon France (amazon.fr)',
  'APJ6JRA9NG5V4': 'Amazon Italy (amazon.it)',
  'A1RKKUPIHCS9HS': 'Amazon Spain (amazon.es)',
  'A1805IZSGTT6HS': 'Amazon Netherlands (amazon.nl)',
  'A2NODRKZP88ZB9': 'Amazon Sweden (amazon.se)',
  'A1C3SOZRARQ6R3': 'Amazon Poland (amazon.pl)',
  'ATVPDKIKX0DER': 'Amazon US (amazon.com)',
  'A2EUQ1WTGCTBG2': 'Amazon Canada (amazon.ca)',
  'A1AM78C64UM0Y8': 'Amazon Mexico (amazon.com.mx)',
  'A1VC38T7YXB528': 'Amazon Japan (amazon.co.jp)',
  'A39IBJ37TRP1C6': 'Amazon Australia (amazon.com.au)'
};

// Official Selling Partner API endpoint by Marketplace ID
const MARKETPLACE_TO_ENDPOINT = {
  // Europe & India (https://sellingpartnerapi-eu.amazon.com)
  'A21TJRUUN4KGV': REGIONS.eu, // India (amazon.in)
  'A1F83G8C2ARO7P': REGIONS.eu, // UK (amazon.co.uk)
  'A1PA6795UKMFR9': REGIONS.eu, // Germany (amazon.de)
  'A13V1IB3VIYZZH': REGIONS.eu, // France (amazon.fr)
  'APJ6JRA9NG5V4': REGIONS.eu, // Italy (amazon.it)
  'A1RKKUPIHCS9HS': REGIONS.eu, // Spain (amazon.es)
  'A1805IZSGTT6HS': REGIONS.eu, // Netherlands (amazon.nl)
  'A2NODRKZP88ZB9': REGIONS.eu, // Sweden (amazon.se)
  'A1C3SOZRARQ6R3': REGIONS.eu, // Poland (amazon.pl)
  'A2VIGQ35RCS4UG': REGIONS.eu, // UAE (amazon.ae)
  'A17E79C6D8DWNP': REGIONS.eu, // Saudi Arabia (amazon.sa)
  'ARBP9OOSHTCHU': REGIONS.eu, // Egypt (amazon.eg)
  'A33AVAJ2PDY3EV': REGIONS.eu, // Turkey (amazon.com.tr)
  'AMPE7NPUBHTYO': REGIONS.eu, // South Africa (amazon.co.za)

  // North America (https://sellingpartnerapi-na.amazon.com)
  'ATVPDKIKX0DER': REGIONS.na, // US (amazon.com)
  'A2EUQ1WTGCTBG2': REGIONS.na, // Canada (amazon.ca)
  'A1AM78C64UM0Y8': REGIONS.na, // Mexico (amazon.com.mx)
  'A2Q3Y263D00KWC': REGIONS.na, // Brazil (amazon.com.br)

  // Far East (https://sellingpartnerapi-fe.amazon.com)
  'A1VC38T7YXB528': REGIONS.fe, // Japan (amazon.co.jp)
  'A39IBJ37TRP1C6': REGIONS.fe, // Australia (amazon.com.au)
  'A19VAU5U5O7RUS': REGIONS.fe  // Singapore (amazon.sg)
};

const INDIA_MARKETPLACE_ID = 'A21TJRUUN4KGV';

function cleanValue(val) {
  if (!val || typeof val !== 'string') return '';
  let str = val.trim();
  if ((str.startsWith("'") && str.endsWith("'")) || (str.startsWith('"') && str.endsWith('"'))) {
    str = str.slice(1, -1).trim();
  }
  return str;
}

/**
 * Construct RFC 7578 multipart/form-data Buffer without external dependencies
 */
function buildMultipartBuffer(fields, fileBuffer, fileName = 'image.jpg', contentType = 'image/jpeg', fileFieldName = 'file') {
  const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2) + Date.now().toString(36);
  const chunks = [];

  for (const [key, value] of fields) {
    chunks.push(Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${key}"\r\n\r\n` +
      `${value}\r\n`
    ));
  }

  // File must be the last field in S3 POST uploads
  chunks.push(Buffer.from(
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${fileFieldName}"; filename="${fileName}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`
  ));
  chunks.push(fileBuffer);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));

  const body = Buffer.concat(chunks);
  return {
    body,
    contentType: `multipart/form-data; boundary=${boundary}`,
    contentLength: body.length
  };
}

class SpApiClient {
  constructor(config = {}) {
    // Support EU_* environment variables first, falling back to standard SP_API_* names
    this.clientId = cleanValue(config.clientId || process.env.EU_SELLING_PARTNER_APP_CLIENT_ID || process.env.SP_API_CLIENT_ID);
    this.clientSecret = cleanValue(config.clientSecret || process.env.EU_SELLING_PARTNER_APP_CLIENT_SECRET || process.env.SP_API_CLIENT_SECRET);
    this.refreshToken = cleanValue(config.refreshToken || process.env.EU_REFRESH_TOKEN || process.env.SP_API_REFRESH_TOKEN);
    this.sellerId = cleanValue(config.sellerId || process.env.EU_SELLER_ID || process.env.SELLER_ID);
    this.marketplaceId = cleanValue(config.marketplaceId || process.env.EU_MARKETPLACE_ID || process.env.SP_API_MARKETPLACE_ID || INDIA_MARKETPLACE_ID);

    // Explicit SP-API region: NEVER use process.env.AWS_REGION (which Vercel / AWS Lambda hosting sets to us-east-1!)
    this.awsRegion = cleanValue(config.awsRegion || process.env.EU_AWS_REGION || process.env.SP_API_AWS_REGION || 'eu-west-1');
    
    // Automatically bind the correct endpoint based on target Amazon Marketplace ID
    this.endpoint = config.endpoint || MARKETPLACE_TO_ENDPOINT[this.marketplaceId] || REGION_BY_AWS_REGION[this.awsRegion.toLowerCase()] || REGIONS.eu;
    this.isSandbox = config.isSandbox !== undefined ? config.isSandbox : (process.env.SP_API_SANDBOX === 'true' || (process.env.SP_API_SANDBOX !== 'false' && !this.clientId));

    this.cachedToken = null;
    this.tokenExpiresAt = 0;
  }

  updateConfig(config = {}) {
    let authChanged = false;
    if (config.clientId !== undefined && config.clientId !== '') {
      const next = cleanValue(config.clientId);
      if (next !== this.clientId) authChanged = true;
      this.clientId = next;
    }
    if (config.clientSecret !== undefined && config.clientSecret !== '') {
      const next = cleanValue(config.clientSecret);
      if (next !== this.clientSecret) authChanged = true;
      this.clientSecret = next;
    }
    if (config.refreshToken !== undefined && config.refreshToken !== '') {
      const next = cleanValue(config.refreshToken);
      if (next !== this.refreshToken) authChanged = true;
      this.refreshToken = next;
    }
    if (config.sellerId !== undefined && config.sellerId !== '') this.sellerId = cleanValue(config.sellerId);
    if (config.marketplaceId !== undefined && config.marketplaceId !== '') {
      this.marketplaceId = cleanValue(config.marketplaceId);
      if (!config.endpoint) {
        this.endpoint = MARKETPLACE_TO_ENDPOINT[this.marketplaceId] || this.endpoint;
      }
    }
    if (config.awsRegion !== undefined && config.awsRegion !== '') {
      this.awsRegion = cleanValue(config.awsRegion);
      if (!config.endpoint && !MARKETPLACE_TO_ENDPOINT[this.marketplaceId]) {
        this.endpoint = REGION_BY_AWS_REGION[this.awsRegion.toLowerCase()] || REGIONS.eu;
      }
    }
    if (config.endpoint !== undefined && config.endpoint !== '') this.endpoint = config.endpoint;
    if (config.isSandbox !== undefined) {
      const nextSandbox = Boolean(config.isSandbox);
      if (nextSandbox !== this.isSandbox) authChanged = true;
      this.isSandbox = nextSandbox;
    }
    if (authChanged) {
      this.cachedToken = null;
      this.tokenExpiresAt = 0;
    }
  }

  getConfigSummary() {
    return {
      configured: Boolean(this.clientId && this.clientSecret && this.refreshToken),
      clientIdMasked: this.clientId ? `${this.clientId.slice(0, 8)}...${this.clientId.slice(-4)}` : 'Not Set',
      sellerIdMasked: this.sellerId ? `${this.sellerId.slice(0, 4)}...${this.sellerId.slice(-3)}` : 'Not Set',
      awsRegion: this.awsRegion || 'eu-west-1',
      marketplaceId: this.marketplaceId || INDIA_MARKETPLACE_ID,
      marketplaceName: KNOWN_MARKETPLACES[this.marketplaceId] || (this.marketplaceId === INDIA_MARKETPLACE_ID ? 'Amazon India (amazon.in)' : this.marketplaceId),
      endpoint: this.endpoint,
      isSandbox: this.isSandbox
    };
  }

  /**
   * Fetch LWA (Login with Amazon) Access Token with caching and multi-endpoint fallback
   */
  async getAccessToken() {
    if (this.isSandbox && !this.clientId) {
      return 'sandbox-simulation-token';
    }

    if (this.cachedToken && Date.now() < this.tokenExpiresAt - 60000) {
      return this.cachedToken;
    }

    if (!this.clientId || !this.clientSecret || !this.refreshToken) {
      throw new Error('SP-API credentials missing. Please configure Client ID (EU_SELLING_PARTNER_APP_CLIENT_ID), Client Secret, and Refresh Token (EU_REFRESH_TOKEN) in Settings.');
    }

    // Candidate Amazon LWA token endpoints (Primary global and regional EU fallback)
    const lwaEndpoints = [
      'https://api.amazon.com/auth/o2/token',
      'https://api.amazon.co.uk/auth/o2/token'
    ];

    let lastError = null;

    for (const lwaEndpoint of lwaEndpoints) {
      try {
        const response = await axios.post(
          lwaEndpoint,
          new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: this.clientId,
            client_secret: this.clientSecret,
            refresh_token: this.refreshToken
          }).toString(),
          {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            timeout: 10000
          }
        );

        this.cachedToken = response.data.access_token;
        this.tokenExpiresAt = Date.now() + (response.data.expires_in || 3600) * 1000;
        return this.cachedToken;
      } catch (err) {
        lastError = err;
        // If Amazon LWA explicitly returns 400, 401, or 403 with an OAuth error, it reached the server;
        // don't mask the error by trying another endpoint unless it was a 404 or network error
        if (err.response && [400, 401, 403].includes(err.response.status)) {
          break;
        }
      }
    }

    // Security: never echo or log err.config (which contains client_secret and refresh_token in request body)
    const errorDesc = lastError?.response?.data?.error_description;
    const errCode = lastError?.response?.data?.error;
    let msg = errorDesc ? `${errorDesc} (${errCode || 'OAuth Error'})` : (errCode || lastError?.message || 'Authentication failed');
    if (lastError?.response?.status) {
      msg = `HTTP ${lastError.response.status}: ${msg}`;
    }
    throw new Error(`Amazon LWA Authentication failed: ${msg}`);
  }

  /**
   * Test connection to Amazon SP-API
   * Supports testing ad-hoc config without overwriting active credentials unless valid
   */
  async testConnection(customConfig = null) {
    let clientToTest = this;
    if (customConfig && typeof customConfig === 'object') {
      const mergedConfig = {
        clientId: cleanValue(customConfig.clientId) || this.clientId,
        clientSecret: cleanValue(customConfig.clientSecret) || this.clientSecret,
        refreshToken: cleanValue(customConfig.refreshToken) || this.refreshToken,
        sellerId: cleanValue(customConfig.sellerId) || this.sellerId,
        awsRegion: cleanValue(customConfig.awsRegion) || this.awsRegion,
        marketplaceId: cleanValue(customConfig.marketplaceId) || this.marketplaceId,
        isSandbox: customConfig.isSandbox !== undefined ? customConfig.isSandbox : this.isSandbox
      };
      clientToTest = new SpApiClient(mergedConfig);
    }

    if (clientToTest.isSandbox && !clientToTest.clientId) {
      return {
        success: true,
        mode: 'sandbox',
        message: 'Sandbox simulation is active. No live Amazon connection was attempted.'
      };
    }

    await clientToTest.getAccessToken();

    // If ad-hoc config was passed and successfully authenticated, sync active client
    if (customConfig && clientToTest !== this) {
      this.updateConfig(customConfig);
    }

    return {
      success: true,
      mode: 'live',
      message: 'Successfully authenticated with Amazon LWA! SP-API credentials are valid and active.'
    };
  }

  /**
   * Run thorough pre-flight diagnostic across all SP-API layers:
   * 1. LWA OAuth Token
   * 2. Seller Marketplace Participations
   * 3. Upload Destinations API (aplus resource)
   * 4. A+ Content Management API
   */
  async diagnosePermissions(customConfig = null) {
    let clientToTest = this;
    if (customConfig && typeof customConfig === 'object') {
      const mergedConfig = {
        clientId: cleanValue(customConfig.clientId) || this.clientId,
        clientSecret: cleanValue(customConfig.clientSecret) || this.clientSecret,
        refreshToken: cleanValue(customConfig.refreshToken) || this.refreshToken,
        sellerId: cleanValue(customConfig.sellerId) || this.sellerId,
        awsRegion: cleanValue(customConfig.awsRegion) || this.awsRegion,
        marketplaceId: cleanValue(customConfig.marketplaceId) || this.marketplaceId,
        isSandbox: customConfig.isSandbox !== undefined ? customConfig.isSandbox : this.isSandbox
      };
      clientToTest = new SpApiClient(mergedConfig);
    }

    if (clientToTest.isSandbox && !clientToTest.clientId) {
      return {
        mode: 'sandbox',
        allPassed: false,
        summary: 'No live permission checks were performed in Sandbox mode.',
        steps: [
          { name: '1. LWA OAuth Authentication', status: 'SKIP', message: 'Not checked in Sandbox mode.' },
          { name: '2. Seller Marketplace Participations', status: 'SKIP', message: 'Not checked in Sandbox mode.' },
          { name: '3. Upload Destinations API', status: 'SKIP', message: 'Not checked in Sandbox mode.' },
          { name: '4. A+ Content Management API', status: 'SKIP', message: 'Not checked in Sandbox mode.' }
        ],
        recommendations: []
      };
    }

    const steps = [];
    const recommendations = [];

    // Step 1: LWA Access Token
    let token = null;
    try {
      token = await clientToTest.getAccessToken();
      steps.push({
        name: '1. LWA OAuth Authentication',
        status: 'PASS',
        message: 'Valid Client ID, Client Secret, and Refresh Token. Access token received.'
      });
    } catch (err) {
      steps.push({
        name: '1. LWA OAuth Authentication',
        status: 'FAIL',
        message: err.message
      });
      recommendations.push("Verify your LWA Client ID, Client Secret, and Refresh Token in Settings. Ensure there are no leading or trailing whitespace characters.");
      return {
        mode: 'live',
        endpoint: clientToTest.endpoint,
        marketplaceId: clientToTest.marketplaceId,
        summary: 'Failed at Step 1 (OAuth Authentication)',
        steps,
        recommendations
      };
    }

    // Step 2: Sellers API (marketplace participations)
    try {
      const partRes = await axios.get(`${clientToTest.endpoint}/sellers/v1/marketplaceParticipations`, {
        headers: {
          'x-amz-access-token': token,
          'User-Agent': 'AmazonAplusManager/2.0 (Language=Node.js; Platform=Linux)',
          'Accept': 'application/json'
        }
      });
      const parts = partRes.data?.payload || [];
      const hasTarget = parts.some(p => p.marketplace?.id === clientToTest.marketplaceId);
      steps.push({
        name: '2. Seller Marketplace Participations',
        status: 'PASS',
        message: `Connected. Seller participates in ${parts.length} marketplace(s). Target '${clientToTest.marketplaceId}' active: ${hasTarget ? 'yes' : 'not found'}.`
      });
    } catch (err) {
      const code = err.response?.status;
      const detail = err.response?.data?.errors?.[0]?.message || err.message;
      steps.push({
        name: '2. Seller Marketplace Participations',
        status: 'FAIL',
        message: `HTTP ${code}: ${detail}`
      });
      if (code === 403) {
        recommendations.push("Your SP-API App or Seller account lacks base seller permissions for endpoint " + clientToTest.endpoint);
      }
    }

    steps.push({
      name: '3. Upload Destinations API',
      status: 'SKIP',
      message: 'Not checked. Upload destination validation requires a real slide asset.'
    });

    // Step 4: A+ Content Management API
    try {
      const docs = await clientToTest.searchContentDocuments();
      const records = Array.isArray(docs?.contentMetadataRecords)
        ? docs.contentMetadataRecords
        : (Array.isArray(docs?.contentDocumentMetadataRecordList) ? docs.contentDocumentMetadataRecordList : []);
      const count = records.length;
      steps.push({
        name: '4. A+ Content Management API',
        status: 'PASS',
        message: `A+ Content API active and verified! (Found ${count}${docs?.nextPageToken ? '+' : ''} existing document(s) in seller account)`
      });
    } catch (err) {
      steps.push({
        name: '4. A+ Content Management API',
        status: 'FAIL',
        message: err.message
      });
      if (err.message.includes('403') || err.message.includes('denied') || err.message.includes('Unauthorized')) {
        recommendations.push("Brand Registry & Listing Permission: Ensure this Seller Central account has Brand Registry approval for amazon.in, and the developer app has the 'Product Listing' role authorized.");
      }
    }

    const allPassed = steps.every(s => s.status === 'PASS');
    return {
      mode: 'live',
      endpoint: clientToTest.endpoint,
      marketplaceId: clientToTest.marketplaceId,
      allPassed,
      summary: allPassed ? 'All SP-API diagnostic tests passed! Ready for live publishing.' : 'Some SP-API checks failed. Review details below.',
      steps,
      recommendations: Array.from(new Set(recommendations))
    };
  }

  async sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Execute an SP-API or S3 HTTP request with exponential backoff on 429 rate limits and transient 5xx/network errors.
   */
  async retryRequest(fn, { maxRetries = 4, baseDelayMs = 800, label = 'SP-API request' } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        const status = err?.response?.status;
        const errCode = err?.code || '';
        const errMsg = String(err?.message || '');
        const isRateLimit = status === 429 || /QuotaExceeded|TooManyRequests/i.test(JSON.stringify(err?.response?.data || errMsg));
        const isTransientHttp = [500, 502, 503, 504].includes(status);
        const isTransientNet = ['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN', 'EPIPE'].includes(errCode) || /timeout|socket hang up/i.test(errMsg);

        if (attempt >= maxRetries || (!isRateLimit && !isTransientHttp && !isTransientNet)) {
          throw err;
        }

        const retryAfterHeader = Number(err?.response?.headers?.['retry-after'] || 0);
        const jitter = Math.floor(Math.random() * 350);
        const delayMs = retryAfterHeader > 0
          ? retryAfterHeader * 1000 + jitter
          : Math.min(12000, baseDelayMs * Math.pow(2, attempt)) + jitter;

        if (isRateLimit) {
          // Force token refresh check isn't needed for 429, just polite wait
          console.warn(`[SP-API] ${label} hit rate limit (attempt ${attempt + 1}/${maxRetries + 1}); retrying in ${delayMs}ms.`);
        } else {
          console.warn(`[SP-API] ${label} transient error (${status || errCode || errMsg}); retrying in ${delayMs}ms.`);
        }
        await this.sleep(delayMs);
      }
    }
    throw lastError;
  }

  /**
   * Request an image upload destination
   * Follows official SP-API Uploads API (v2020-11-01) for resource 'aplus/2020-11-01/contentDocuments'
   * Calculates contentMD5, calls uploadDestinations, and uploads binary to pre-signed S3 URL
   */
  async createUploadDestination(imageBuffer = null, imageContentType = 'image/jpeg') {
    if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
      throw new Error('A real JPEG or PNG slide image is required for upload.');
    }

    if (this.isSandbox) {
      return {
        uploadDestinationId: 'sandbox-simulation',
        headers: { 'Content-Type': imageContentType }
      };
    }

    const token = await this.getAccessToken();
    const crypto = require('crypto');
    const buf = imageBuffer;
    const md5 = crypto.createHash('md5').update(buf).digest('base64');

    const params = new URLSearchParams();
    params.set('marketplaceIds', this.marketplaceId);
    params.set('contentMD5', md5);
    if (imageContentType) {
      params.set('contentType', imageContentType);
    }

    // Try standard greedy path parameter first (/aplus/2020-11-01/contentDocuments), then URL-encoded fallback
    const candidateUrls = [
      `${this.endpoint}/uploads/2020-11-01/uploadDestinations/aplus/2020-11-01/contentDocuments?${params.toString()}`,
      `${this.endpoint}/uploads/2020-11-01/uploadDestinations/${encodeURIComponent('aplus/2020-11-01/contentDocuments')}?${params.toString()}`
    ];

    let lastError = null;
    let payload = null;

    for (const url of candidateUrls) {
      try {
        const response = await this.retryRequest(
          () => axios({
            method: 'post',
            url,
            data: {},
            headers: {
              'x-amz-access-token': token,
              'User-Agent': 'AmazonAplusManager/2.0 (Language=Node.js; Platform=Linux)',
              'Accept': 'application/json',
              'Content-Type': 'application/json'
            },
            timeout: 20000
          }),
          { label: 'createUploadDestination' }
        );

        payload = response.data?.payload || response.data;
        if (payload && payload.uploadDestinationId) {
          break;
        }
      } catch (err) {
        lastError = err;
        // Do NOT break on 403 or 400! Try all candidates in candidateUrls
        continue;
      }
    }

    if (!payload && lastError) {
      let errorMsg = lastError.message;
      const status = lastError.response?.status;
      if (lastError.response?.data) {
        if (lastError.response.data.errors && Array.isArray(lastError.response.data.errors)) {
          errorMsg = lastError.response.data.errors.map(e => `${e.code || ''}: ${e.message || ''} ${e.details || ''}`.trim()).join('; ');
        } else if (lastError.response.data.message) {
          errorMsg = lastError.response.data.message;
        } else {
          try { errorMsg = JSON.stringify(lastError.response.data); } catch (_) {}
        }
      }
      if (status === 403 || errorMsg.includes('Access to requested resource is denied') || errorMsg.includes('Unauthorized')) {
        errorMsg += " (Unauthorized: Your Amazon Developer App in Seller Central is missing the 'Product Listing' role, or your Refresh Token needs re-authorization under Develop Apps > Authorize).";
      }
      throw new Error(`Amazon Upload Destination creation failed: ${errorMsg}`);
    }

    if (payload.url) {
      await this.retryRequest(
        () => this.uploadImageBinary(payload.url, buf, payload.headers || { 'Content-Type': imageContentType }),
        { maxRetries: 2, baseDelayMs: 600, label: 'uploadImageBinary' }
      );
    }

    return payload;
  }

  /**
   * Upload binary image to Amazon's pre-signed S3 destination
   * Follows Amazon SP-API Step 3c documentation:
   * S3 multipart form POST using URL query parameters as form fields and binary as the last field.
   * Supports form-data package, native zero-dependency Buffer multipart fallback, and S3 pre-signed PUT.
   */
  async uploadImageBinary(uploadUrl, imageBuffer, headers = {}) {
    if (this.isSandbox) {
      await new Promise(r => setTimeout(r, 120));
      return { success: true };
    }

    let parsedUrl = null;
    try {
      parsedUrl = new URL(uploadUrl);
    } catch (_) {}

    const hasFormPolicy = parsedUrl && (
      parsedUrl.searchParams.has('policy') ||
      parsedUrl.searchParams.has('Policy') ||
      parsedUrl.searchParams.has('x-amz-signature') ||
      parsedUrl.searchParams.has('X-Amz-Signature')
    );

    const contentType = (headers && (headers['Content-Type'] || headers['content-type'])) || 'image/jpeg';

    // Step 3c: S3 multipart POST if URL includes policy / signature query parameters
    if (hasFormPolicy) {
      const baseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;
      const searchEntries = Array.from(parsedUrl.searchParams.entries());

      // Attempt 1: Using form-data package if available
      try {
        let FormDataPackage = null;
        try {
          FormDataPackage = require('form-data');
        } catch (_) {}

        if (FormDataPackage) {
          const form = new FormDataPackage();
          for (const [key, value] of searchEntries) {
            form.append(key, value);
          }
          form.append('file', imageBuffer, {
            filename: 'image.jpg',
            contentType
          });

          await axios.post(baseUrl, form, {
            headers: {
              ...form.getHeaders()
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 30000
          });
          return { success: true };
        }
      } catch (postErr) {
        console.warn('form-data package POST upload failed, trying native Buffer multipart:', postErr.message);
      }

      // Attempt 2: Zero-dependency pure Buffer multipart POST (tries 'file', then 'File')
      for (const fieldName of ['file', 'File']) {
        try {
          const mp = buildMultipartBuffer(searchEntries, imageBuffer, 'image.jpg', contentType, fieldName);
          await axios.post(baseUrl, mp.body, {
            headers: {
              'Content-Type': mp.contentType,
              'Content-Length': mp.contentLength
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 30000
          });
          return { success: true };
        } catch (mpErr) {
          console.warn(`Buffer multipart POST (fieldName: ${fieldName}) failed:`, mpErr.message);
        }
      }
    }

    // Attempt 3: Fallback to S3 pre-signed PUT upload
    let putHeaders = {};
    if (headers && typeof headers === 'object') {
      if (Array.isArray(headers)) {
        headers.forEach(h => {
          if (h && h.name) putHeaders[h.name] = h.value;
        });
      } else {
        Object.assign(putHeaders, headers);
      }
    }
    putHeaders['Content-Length'] = imageBuffer.length;
    if (!putHeaders['Content-Type']) {
      putHeaders['Content-Type'] = contentType;
    }
    // S3 pre-signed URLs must not carry SP-API auth tokens
    delete putHeaders['x-amz-access-token'];
    delete putHeaders['Authorization'];

    try {
      await axios.put(uploadUrl, imageBuffer, {
        headers: putHeaders,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        timeout: 30000
      });
      return { success: true };
    } catch (err) {
      const s3Msg = err.response?.data ? String(err.response.data) : err.message;
      throw new Error(`Amazon S3 image upload failed: ${s3Msg}`);
    }
  }

  /**
   * Create A+ Content Document in Amazon SP-API
   * Operation: createContentDocument
   */
  async createContentDocument(contentDocumentPayload) {
    if (this.isSandbox) {
      await new Promise(r => setTimeout(r, 180));
      const refKey = 'aplus_ref_' + Math.random().toString(36).substring(2, 10);
      return {
        contentReferenceKey: refKey,
        status: 'SUBMITTED',
        message: 'A+ Content document created successfully in Amazon SP-API sandbox.'
      };
    }

    const token = await this.getAccessToken();
    try {
      const response = await this.retryRequest(
        () => axios.post(
          `${this.endpoint}/aplus/2020-11-01/contentDocuments?marketplaceId=${this.marketplaceId}`,
          contentDocumentPayload,
          {
            headers: {
              'x-amz-access-token': token,
              'Content-Type': 'application/json'
            },
            timeout: 20000
          }
        ),
        { label: 'createContentDocument' }
      );
      return response.data;
    } catch (err) {
      const msg = err.response?.data?.errors?.[0]?.message || err.response?.data?.message || err.message;
      throw new Error(`Amazon createContentDocument failed: ${msg}`);
    }
  }

  /**
   * Update ASIN relations for A+ Content Document
   * Operation: postContentDocumentAsinRelations
   * Note: This replaces all previous ASIN associations for this document.
   */
  async postContentDocumentAsinRelations(contentReferenceKey, asinSet = []) {
    if (this.isSandbox) {
      await new Promise(r => setTimeout(r, 150));
      return {
        contentReferenceKey,
        asinSet,
        status: 'LINKED',
        marketplaceId: this.marketplaceId
      };
    }

    const token = await this.getAccessToken();
    try {
      const response = await this.retryRequest(
        () => axios.post(
          `${this.endpoint}/aplus/2020-11-01/contentDocuments/${contentReferenceKey}/asins?marketplaceId=${this.marketplaceId}`,
          { asinSet },
          {
            headers: {
              'x-amz-access-token': token,
              'Content-Type': 'application/json'
            },
            timeout: 20000
          }
        ),
        { label: 'postContentDocumentAsinRelations' }
      );
      return response.data;
    } catch (err) {
      const msg = err.response?.data?.errors?.[0]?.message || err.response?.data?.message || err.message;
      throw new Error(`Amazon postContentDocumentAsinRelations failed: ${msg}`);
    }
  }

  /**
   * Get Content Document status & moderation errors
   * Operation: getContentDocument
   */
  async getContentDocument(contentReferenceKey) {
    if (this.isSandbox) {
      throw new Error('Content document lookup is unavailable in Sandbox mode.');
    }

    const token = await this.getAccessToken();
    const response = await this.retryRequest(
      () => axios.get(
        `${this.endpoint}/aplus/2020-11-01/contentDocuments/${contentReferenceKey}?marketplaceId=${this.marketplaceId}&includedDataSet=CONTENTS,METADATA`,
        {
          headers: { 'x-amz-access-token': token },
          timeout: 20000
        }
      ),
      { label: 'getContentDocument' }
    );

    return response.data.contentRecord;
  }

  /**
   * Perform a GET against an A+ paginated endpoint, automatically handling whether SP-API
   * requires pageToken alone or paired with marketplaceId on subsequent pages.
   */
  async fetchPaginatedGet(basePath, initialParams = {}, pageToken = null, label = 'SP-API GET') {
    const token = await this.getAccessToken();
    const headers = {
      'x-amz-access-token': token,
      'User-Agent': 'AmazonAplusManager/2.0 (Language=Node.js; Platform=Linux)',
      'Accept': 'application/json'
    };

    const buildUrl = (withMarketplaceOnPageToken) => {
      const params = new URLSearchParams();
      if (!pageToken) {
        for (const [k, v] of Object.entries(initialParams)) {
          if (v !== undefined && v !== null && v !== '') params.set(k, v);
        }
      } else {
        if (withMarketplaceOnPageToken && initialParams.marketplaceId) {
          params.set('marketplaceId', initialParams.marketplaceId);
        }
        params.set('pageToken', pageToken);
      }
      return `${this.endpoint}${basePath}?${params.toString()}`;
    };

    const primaryWithMkt = Boolean(this._paginatedRequiresMarketplace);
    try {
      const response = await this.retryRequest(
        () => axios.get(buildUrl(primaryWithMkt), { headers, timeout: 20000 }),
        { label }
      );
      return response.data;
    } catch (err) {
      if (pageToken && err.response?.status === 400) {
        const alternateWithMkt = !primaryWithMkt;
        const response = await this.retryRequest(
          () => axios.get(buildUrl(alternateWithMkt), { headers, timeout: 20000 }),
          { label }
        );
        this._paginatedRequiresMarketplace = alternateWithMkt;
        return response.data;
      }
      throw err;
    }
  }

  /**
   * Search all A+ Content Documents in Seller account
   * Operation: searchContentDocuments
   */
  async searchContentDocuments(pageToken = null) {
    if (this.isSandbox) {
      return { contentMetadataRecords: [] };
    }

    try {
      return await this.fetchPaginatedGet(
        '/aplus/2020-11-01/contentDocuments',
        { marketplaceId: this.marketplaceId },
        pageToken,
        'searchContentDocuments'
      );
    } catch (err) {
      let msg = err.message;
      const status = err.response?.status;
      if (err.response?.data?.errors?.[0]?.message) {
        msg = err.response.data.errors[0].message;
      }
      if (status === 403 || msg.includes('Access to requested resource is denied') || msg.includes('Unauthorized')) {
        msg = "403 Forbidden: Access to requested resource is denied. (Resolution: In Amazon Seller Central > Partner Network > Develop Apps, ensure your app has the 'Product Listing' role checked, then click 'Authorize' to generate a fresh Refresh Token with this role).";
      }
      throw new Error(`Amazon searchContentDocuments failed: ${msg}`);
    }
  }

  /**
   * Fetch all paginated A+ Content Documents across pages (up to maxPages safety guard).
   */
  async searchAllContentDocuments(maxPages = 200) {
    if (this.isSandbox) {
      return [];
    }
    const allDocs = [];
    const seenTokens = new Set();
    let nextToken = null;
    for (let page = 0; page < maxPages; page++) {
      const res = await this.searchContentDocuments(nextToken);
      const list = Array.isArray(res?.contentMetadataRecords)
        ? res.contentMetadataRecords
        : (Array.isArray(res?.contentDocumentMetadataRecordList) ? res.contentDocumentMetadataRecordList : []);
      allDocs.push(...list);
      nextToken = res?.nextPageToken || null;
      if (!nextToken || seenTokens.has(nextToken)) break;
      seenTokens.add(nextToken);
    }
    return allDocs;
  }

  /**
   * List ASINs associated with content document
   * Operation: listContentDocumentAsinRelations
   */
  async listContentDocumentAsinRelations(contentReferenceKey, pageToken = null, includeMetadata = true) {
    if (this.isSandbox) {
      return { asinMetadataSet: [] };
    }

    const params = { marketplaceId: this.marketplaceId };
    if (includeMetadata) params.includedDataSet = 'METADATA';

    return await this.fetchPaginatedGet(
      `/aplus/2020-11-01/contentDocuments/${encodeURIComponent(contentReferenceKey)}/asins`,
      params,
      pageToken,
      'listContentDocumentAsinRelations'
    );
  }

  /**
   * Fetch all paginated ASIN relations (with metadata badges) for a content document.
   */
  async listAllContentDocumentAsinRelations(contentReferenceKey, { includeMetadata = true, maxPages = 50 } = {}) {
    if (this.isSandbox) {
      return [];
    }
    const allRelations = [];
    const seenTokens = new Set();
    let nextToken = null;
    for (let page = 0; page < maxPages; page++) {
      const res = await this.listContentDocumentAsinRelations(contentReferenceKey, nextToken, includeMetadata);
      const list = Array.isArray(res?.asinMetadataSet) ? res.asinMetadataSet : [];
      allRelations.push(...list);
      nextToken = res?.nextPageToken || null;
      if (!nextToken || seenTokens.has(nextToken)) break;
      seenTokens.add(nextToken);
    }
    return allRelations;
  }

  /**
   * Search publish records for an ASIN to verify if A+ is live
   * Operation: searchContentPublishRecords
   */
  async searchContentPublishRecords(asin) {
    const clean = String(asin || '').trim().toUpperCase();

    if (this.isSandbox) {
      return { publishRecordList: [] };
    }
    if (!this.clientId || !this.clientSecret || !this.refreshToken) {
      throw new Error('Live SP-API credentials are not configured.');
    }

    try {
      const token = await this.getAccessToken();
      const response = await this.retryRequest(
        () => axios.get(
          `${this.endpoint}/aplus/2020-11-01/contentPublishRecords?marketplaceId=${this.marketplaceId}&asin=${clean}`,
          {
            headers: { 'x-amz-access-token': token },
            timeout: 20000
          }
        ),
        { label: 'searchContentPublishRecords' }
      );

      return response.data || { publishRecordList: [] };
    } catch (err) {
      if (err.response && [404, 400].includes(err.response.status)) {
        return { publishRecordList: [] };
      }
      throw err;
    }
  }

  /**
   * Search seller account listings via SP-API Listings Items API (v2021-08-01).
   * Uses the Product Listing role and requires sellerId.
   */
  async searchListingsItems(pageToken = null, pageSize = 20) {
    if (this.isSandbox) {
      return { items: [], numberOfResults: 0, pagination: {} };
    }
    if (!this.sellerId) {
      const err = new Error('Seller ID (EU_SELLER_ID) is not configured.');
      err.statusCode = 400;
      throw err;
    }

    const token = await this.getAccessToken();
    const params = new URLSearchParams();
    params.set('marketplaceIds', this.marketplaceId);
    params.set('includedData', 'summaries');
    params.set('pageSize', String(Math.min(20, Math.max(1, Number(pageSize) || 20))));
    if (pageToken) params.set('pageToken', pageToken);

    try {
      const response = await this.retryRequest(
        () => axios.get(
          `${this.endpoint}/listings/2021-08-01/items/${encodeURIComponent(this.sellerId)}?${params.toString()}`,
          {
            headers: {
              'x-amz-access-token': token,
              'User-Agent': 'AmazonAplusManager/2.0 (Language=Node.js; Platform=Linux)',
              'Accept': 'application/json'
            },
            timeout: 20000
          }
        ),
        { label: 'searchListingsItems' }
      );
      return response.data || { items: [], pagination: {} };
    } catch (err) {
      const msg = err.response?.data?.errors?.[0]?.message || err.response?.data?.message || err.message;
      const wrapped = new Error(`Amazon searchListingsItems failed: ${msg}`);
      wrapped.statusCode = err.response?.status || null;
      throw wrapped;
    }
  }

  /**
   * Request a Seller Central Merchant Listings report (Reports API v2021-06-30).
   */
  async createListingsReport(reportType = 'GET_MERCHANT_LISTINGS_ALL_DATA') {
    if (this.isSandbox) {
      return { reportId: null };
    }
    const token = await this.getAccessToken();
    try {
      const response = await this.retryRequest(
        () => axios.post(
          `${this.endpoint}/reports/2021-06-30/reports`,
          {
            reportType,
            marketplaceIds: [this.marketplaceId]
          },
          {
            headers: {
              'x-amz-access-token': token,
              'Content-Type': 'application/json',
              'Accept': 'application/json'
            },
            timeout: 20000
          }
        ),
        { label: 'createListingsReport' }
      );
      return response.data;
    } catch (err) {
      const msg = err.response?.data?.errors?.[0]?.message || err.response?.data?.message || err.message;
      const wrapped = new Error(`Amazon createListingsReport failed: ${msg}`);
      wrapped.statusCode = err.response?.status || null;
      throw wrapped;
    }
  }

  /**
   * Poll report processing status (Reports API v2021-06-30).
   */
  async getReportStatus(reportId) {
    const token = await this.getAccessToken();
    try {
      const response = await this.retryRequest(
        () => axios.get(
          `${this.endpoint}/reports/2021-06-30/reports/${encodeURIComponent(reportId)}`,
          {
            headers: {
              'x-amz-access-token': token,
              'Accept': 'application/json'
            },
            timeout: 20000
          }
        ),
        { label: 'getReportStatus' }
      );
      return response.data;
    } catch (err) {
      const msg = err.response?.data?.errors?.[0]?.message || err.response?.data?.message || err.message;
      const wrapped = new Error(`Amazon getReportStatus failed: ${msg}`);
      wrapped.statusCode = err.response?.status || null;
      throw wrapped;
    }
  }

  /**
   * Download and parse a completed Seller Central Merchant Listings report TSV.
   */
  async downloadReportListings(reportDocumentId) {
    const zlib = require('zlib');
    const token = await this.getAccessToken();
    const docRes = await this.retryRequest(
      () => axios.get(
        `${this.endpoint}/reports/2021-06-30/documents/${encodeURIComponent(reportDocumentId)}`,
        {
          headers: {
            'x-amz-access-token': token,
            'Accept': 'application/json'
          },
          timeout: 20000
        }
      ),
      { label: 'getReportDocument' }
    );

    const docMeta = docRes.data || {};
    if (!docMeta.url) {
      throw new Error('Report document URL was missing.');
    }

    const fileRes = await axios.get(docMeta.url, {
      responseType: 'arraybuffer',
      timeout: 30000
    });

    let rawBuf = Buffer.from(fileRes.data);
    if (String(docMeta.compressionAlgorithm || '').toUpperCase() === 'GZIP') {
      rawBuf = zlib.gunzipSync(rawBuf);
    }

    let text = rawBuf.toString('utf8');
    if (text.includes('\uFFFD')) {
      text = rawBuf.toString('latin1');
    }

    const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length < 2) return [];

    const headers = lines[0].split('\t').map(h => h.trim().toLowerCase());
    const idxOf = (...names) => names.map(n => headers.indexOf(n)).find(i => i >= 0) ?? -1;

    const asinIdx = idxOf('asin1', 'asin');
    const productIdIdx = idxOf('product-id');
    const productIdTypeIdx = idxOf('product-id-type');
    const skuIdx = idxOf('seller-sku', 'sku');
    const titleIdx = idxOf('item-name', 'title');
    const statusIdx = idxOf('status');
    const imageIdx = idxOf('image-url');

    const parsed = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split('\t');
      let asin = asinIdx >= 0 ? String(cols[asinIdx] || '').trim().toUpperCase() : '';
      if (!asin && productIdIdx >= 0 && (productIdTypeIdx < 0 || String(cols[productIdTypeIdx] || '').trim() === '1')) {
        asin = String(cols[productIdIdx] || '').trim().toUpperCase();
      }
      if (!/^(?:B[0-9A-Z]{9}|[0-9]{9}[0-9X])$/i.test(asin)) continue;

      const sku = skuIdx >= 0 ? String(cols[skuIdx] || '').trim() : '';
      const title = titleIdx >= 0 ? String(cols[titleIdx] || '').trim() : '';
      const listingStatus = statusIdx >= 0 ? String(cols[statusIdx] || '').trim() : '';
      const imageUrl = imageIdx >= 0 ? String(cols[imageIdx] || '').trim() : '';

      if (/^incomplete$/i.test(listingStatus)) continue;

      parsed.push({
        asin,
        sku,
        title,
        listingStatus,
        images: imageUrl.startsWith('http') ? [imageUrl] : []
      });
    }
    return parsed;
  }

  /**
   * Submit A+ Content Document for Amazon review, moderation, and publishing
   * Operation: postContentDocumentApprovalSubmission
   */
  async postContentDocumentApprovalSubmission(contentReferenceKey) {
    if (this.isSandbox) {
      await new Promise(r => setTimeout(r, 120));
      return {
        warnings: [],
        status: 'SUBMITTED',
        message: 'A+ Content successfully submitted for Amazon review and publishing (Simulation mode).'
      };
    }

    const token = await this.getAccessToken();
    try {
      const response = await this.retryRequest(
        () => axios.post(
          `${this.endpoint}/aplus/2020-11-01/contentDocuments/${contentReferenceKey}/approvalSubmissions?marketplaceId=${this.marketplaceId}`,
          {},
          {
            headers: {
              'x-amz-access-token': token,
              'Content-Type': 'application/json'
            },
            timeout: 20000
          }
        ),
        { label: 'postContentDocumentApprovalSubmission' }
      );
      return response.data;
    } catch (err) {
      const msg = err.response?.data?.errors?.[0]?.message || err.response?.data?.message || err.message;
      throw new Error(`Amazon approval submission failed: ${msg}`);
    }
  }

  /**
   * Update an existing A+ Content document
   * Operation: updateContentDocument
   */
  async updateContentDocument(contentReferenceKey, contentDocumentPayload) {
    if (this.isSandbox) {
      await new Promise(r => setTimeout(r, 150));
      return {
        contentReferenceKey,
        status: 'SUBMITTED',
        message: 'A+ Content document updated successfully in Amazon SP-API sandbox.'
      };
    }

    const token = await this.getAccessToken();
    try {
      const response = await this.retryRequest(
        () => axios.post(
          `${this.endpoint}/aplus/2020-11-01/contentDocuments/${encodeURIComponent(contentReferenceKey)}?marketplaceId=${this.marketplaceId}`,
          contentDocumentPayload,
          {
            headers: {
              'x-amz-access-token': token,
              'Content-Type': 'application/json'
            },
            timeout: 20000
          }
        ),
        { label: 'updateContentDocument' }
      );

      return response.data;
    } catch (err) {
      const msg = err.response?.data?.errors?.[0]?.message || err.response?.data?.message || err.message;
      const wrapped = new Error(`Amazon updateContentDocument failed: ${msg}`);
      wrapped.statusCode = err.response?.status || null;
      throw wrapped;
    }
  }

  /**
   * Validate A+ Content document for use on a set of ASINs
   * Operation: validateContentDocumentAsinRelations
   */
  async validateContentDocumentAsinRelations(asinSet, contentDocumentPayload) {
    if (this.isSandbox) {
      return {
        warnings: [],
        errors: []
      };
    }

    const token = await this.getAccessToken();
    let url = `${this.endpoint}/aplus/2020-11-01/contentAsinValidations?marketplaceId=${this.marketplaceId}`;
    if (asinSet && asinSet.length > 0) {
      url += `&asinSet=${encodeURIComponent(asinSet.join(','))}`;
    }

    const response = await this.retryRequest(
      () => axios.post(
        url,
        contentDocumentPayload,
        {
          headers: {
            'x-amz-access-token': token,
            'Content-Type': 'application/json'
          },
          timeout: 20000
        }
      ),
      { label: 'validateContentDocumentAsinRelations' }
    );

    return response.data;
  }

  /**
   * Suspend visible A+ Content
   * Operation: postContentDocumentSuspendSubmission
   */
  async postContentDocumentSuspendSubmission(contentReferenceKey) {
    if (this.isSandbox) {
      return { warnings: [] };
    }

    const token = await this.getAccessToken();
    const response = await axios.post(
      `${this.endpoint}/aplus/2020-11-01/contentDocuments/${contentReferenceKey}/suspendSubmissions?marketplaceId=${this.marketplaceId}`,
      {},
      {
        headers: {
          'x-amz-access-token': token,
          'Content-Type': 'application/json'
        },
        timeout: 20000
      }
    );

    return response.data;
  }

  /**
   * Build A+ Content Document JSON for both Standard and Premium A+ tiers.
   * Complies with official SP-API A+ specs (v2020-11-01) and Premium modules documentation.
   *
   * @param {string} name - Document name
   * @param {string} asin - Associated ASIN
   * @param {Array} slides - Array of slide objects { uploadDestinationId, title, subheadline, bodyText, altText }
   * @param {Object} options - { tier: 'PREMIUM' | 'STANDARD', premiumType: 'PREMIUM_FULL_BACKGROUND_IMAGE' | 'PREMIUM_IMAGE_TEXT' | 'PREMIUM_FULL_BACKGROUND_TEXT' }
   */
  build7SlideContentDocument(name, asin, slides = [], options = {}) {
    const MARKETPLACE_LOCALES = {
      'A21TJRUUN4KGV': 'en-IN',
      'ATVPDKIKX0DER': 'en-US',
      'A1F83G8C2ARO7P': 'en-GB',
      'A1PA6795UKMFR9': 'de-DE',
      'A13V1IB3VIYZZH': 'fr-FR',
      'APJ6JRA9NG5V4': 'it-IT',
      'A1RKKUPIHCS9HS': 'es-ES',
      'A1805IZSGTT6HS': 'nl-NL',
      'A2NODRKZP88ZB9': 'sv-SE',
      'A1C3SOZRARQ6R3': 'pl-PL',
      'A2EUQ1WTGCTBG2': 'en-CA',
      'A1AM78C64UM0Y8': 'es-MX',
      'A1VC38T7YXB528': 'ja-JP',
      'A39IBJ37TRP1C6': 'en-AU'
    };

    const targetLocale = MARKETPLACE_LOCALES[this.marketplaceId] || 'en-IN';
    const tier = (options.tier || 'PREMIUM').toUpperCase();
    const premiumType = options.premiumType || 'PREMIUM_FULL_BACKGROUND_IMAGE';

    // Maximum 7 modules allowed per Amazon SP-API rules
    const cappedSlides = slides.slice(0, 7);

    let contentModuleList = [];

    const makeImageComponent = (uploadDestinationId, width, height, altText) => ({
      imageCropSpecification: {
        size: {
          width: { value: width, units: 'pixels' },
          height: { value: height, units: 'pixels' }
        },
        offset: { x: { value: 0, units: 'pixels' }, y: { value: 0, units: 'pixels' } }
      },
      uploadDestinationId,
      altText
    });

    if (tier === 'PREMIUM') {
      contentModuleList = cappedSlides.map((slide, index) => {
        const shouldIncludeHeadline = Boolean(options.includeHeadline);
        const productLabel = String(name || asin || '').trim();
        const headlineText = String(slide.title || productLabel).trim().slice(0, 80);
        const subheadlineText = String(slide.subheadline || '').trim().slice(0, 40);
        const altText = String(slide.altText || productLabel || 'Product slide').trim().slice(0, 100);
        const desktopWidth = Number(slide.width) || 1464;
        const desktopHeight = Number(slide.height) || 600;
        const hasDedicatedMobile = Boolean(slide.mobileUploadDestinationId);
        const mobileDestId = slide.mobileUploadDestinationId || slide.uploadDestinationId;
        const mobileWidth = hasDedicatedMobile ? (Number(slide.mobileWidth) || 600) : Math.min(600, desktopWidth);
        const mobileHeight = hasDedicatedMobile ? (Number(slide.mobileHeight) || 450) : Math.min(450, desktopHeight);

        if (premiumType === 'PREMIUM_FULL_BACKGROUND_IMAGE') {
          const modPayload = {
            contentModuleType: 'PREMIUM_FULL_BACKGROUND_IMAGE',
            premiumFullBackgroundImage: {
              desktopImage: makeImageComponent(slide.uploadDestinationId, desktopWidth, desktopHeight, altText),
              mobileImage: makeImageComponent(mobileDestId, mobileWidth, mobileHeight, altText)
            }
          };

          if (shouldIncludeHeadline && headlineText) {
            modPayload.premiumFullBackgroundImage.headline = {
              decoratorSet: [],
              value: headlineText
            };
          }

          return modPayload;
        } else if (premiumType === 'PREMIUM_FULL_BACKGROUND_TEXT') {
          return {
            contentModuleType: 'PREMIUM_FULL_BACKGROUND_TEXT',
            premiumFullBackgroundText: {
              positionType: (index % 2 === 0 ? 'LEFT' : 'RIGHT'),
              colorType: 'DARK',
              desktopImage: makeImageComponent(slide.uploadDestinationId, desktopWidth, desktopHeight, altText),
              mobileImage: makeImageComponent(mobileDestId, mobileWidth, mobileHeight, altText),
              subheadline: {
                decoratorSet: [],
                value: subheadlineText
              },
              headline: {
                decoratorSet: [],
                value: headlineText.slice(0, 60)
              },
              description: {
                textList: [{
                  decoratorSet: [],
                  value: String(slide.bodyText || '').trim().slice(0, 300)
                }]
              }
            }
          };
        } else {
          const bodyVal = String(slide.bodyText || '').trim().slice(0, 500);
          return {
            contentModuleType: 'PREMIUM_IMAGE_TEXT',
            premiumImageText: {
              subheadline: {
                decoratorSet: [],
                value: subheadlineText
              },
              bodyText: {
                textList: [{
                  decoratorSet: [],
                  value: bodyVal
                }]
              },
              positionType: (index % 2 === 0 ? 'LEFT' : 'RIGHT'),
              image: makeImageComponent(slide.uploadDestinationId, Number(slide.width) || 1440, Number(slide.height) || 1080, altText),
              headline: {
                decoratorSet: [],
                value: headlineText
              }
            }
          };
        }
      });
    } else {
      // Standard A+ Content (EBC Standard 970x600 px banner stack)
      contentModuleList = cappedSlides.map(slide => {
        const altText = String(slide.altText || name || asin || 'Product slide').trim().slice(0, 100);
        return {
          contentModuleType: 'STANDARD_HEADER_IMAGE_TEXT',
          standardHeaderImageText: {
            headline: {
              value: String(slide.title || name || asin || '').trim().slice(0, 80),
              decoratorSet: []
            },
            block: {
              image: makeImageComponent(slide.uploadDestinationId, Number(slide.width) || 970, Number(slide.height) || 600, altText)
            }
          }
        };
      });
    }

    const cleanSku = (options.sku || '').trim();
    const cleanAsin = (asin || '').trim();
    let docName = '';
    if (options.documentName) {
      docName = options.documentName;
    } else if (cleanSku && cleanAsin) {
      docName = `${cleanSku}-${cleanAsin}-EBC`;
    } else if (cleanAsin) {
      docName = `${cleanAsin}-EBC`;
    } else {
      docName = `${name || 'Listing'}-EBC`;
    }

    return {
      contentDocument: {
        name: docName.slice(0, 100),
        contentType: 'EBC',
        contentSubType: (tier === 'PREMIUM' ? null : 'STANDARD'),
        locale: targetLocale,
        contentModuleList
      }
    };
  }
}

module.exports = {
  SpApiClient,
  INDIA_MARKETPLACE_ID,
  REGIONS
};
