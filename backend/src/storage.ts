import crypto from 'node:crypto';
import fs from 'node:fs';

export type StorageProviderId = 'r2' | 's3' | 'supabase' | 'local';

export type ProviderStatus = {
  provider: StorageProviderId;
  configured: boolean;
  status: 'configured' | 'awaiting_provider' | 'local_disk_mvp';
  bucket: string | null;
  endpointConfigured: boolean;
};

export type MultiCloudStatus = {
  activeProvider: StorageProviderId;
  requestedProvider: string;
  cloudConfigured: boolean;
  providers: {
    r2: ProviderStatus;
    s3: ProviderStatus;
    supabase: ProviderStatus;
    local: ProviderStatus;
  };
};

function r2Bucket(): string {
  return (process.env.R2_BUCKET || process.env.R2_BUCKET_NAME || '').trim();
}

function s3Bucket(): string {
  return (process.env.S3_BUCKET || '').trim();
}

function supabaseBucket(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'nextube-media').trim();
}

export function getMultiCloudStatus(enablePaidServices: boolean): MultiCloudStatus {
  const r2Account = (process.env.R2_ACCOUNT_ID || '').trim();
  const r2Key = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const r2Secret = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const r2Bkt = r2Bucket();
  const r2Configured = Boolean(enablePaidServices && r2Account && r2Bkt && r2Key && r2Secret);

  const s3Endpoint = (process.env.S3_ENDPOINT || '').trim();
  const s3Key = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const s3Secret = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const s3Bkt = s3Bucket();
  const s3Configured = Boolean(enablePaidServices && s3Endpoint && s3Bkt && s3Key && s3Secret);

  const supaUrl = (process.env.SUPABASE_URL || '').trim();
  const supaKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const supaBkt = supabaseBucket();
  const supaConfigured = Boolean(enablePaidServices && supaUrl && supaKey && supaBkt);

  const requested = (process.env.STORAGE_PROVIDER || 'auto').trim().toLowerCase();

  let activeProvider: StorageProviderId = 'local';
  if (requested === 'r2' && r2Configured) activeProvider = 'r2';
  else if (requested === 's3' && s3Configured) activeProvider = 's3';
  else if (requested === 'supabase' && supaConfigured) activeProvider = 'supabase';
  else if (requested === 'auto' || !requested) {
    if (r2Configured) activeProvider = 'r2';
    else if (s3Configured) activeProvider = 's3';
    else if (supaConfigured) activeProvider = 'supabase';
  }

  return {
    activeProvider,
    requestedProvider: requested || 'auto',
    cloudConfigured: activeProvider !== 'local',
    providers: {
      r2: {
        provider: 'r2',
        configured: r2Configured,
        status: r2Configured ? 'configured' : 'awaiting_provider',
        bucket: r2Bkt || null,
        endpointConfigured: Boolean(r2Account),
      },
      s3: {
        provider: 's3',
        configured: s3Configured,
        status: s3Configured ? 'configured' : 'awaiting_provider',
        bucket: s3Bkt || null,
        endpointConfigured: Boolean(s3Endpoint),
      },
      supabase: {
        provider: 'supabase',
        configured: supaConfigured,
        status: supaConfigured ? 'configured' : 'awaiting_provider',
        bucket: supaBkt || null,
        endpointConfigured: Boolean(supaUrl),
      },
      local: {
        provider: 'local',
        configured: true,
        status: 'local_disk_mvp',
        bucket: null,
        endpointConfigured: true,
      },
    },
  };
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeS3Path(key: string): string {
  return key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

async function signedS3Request(opts: {
  method: 'PUT' | 'GET';
  endpoint: string;
  region: string;
  bucket: string;
  key: string;
  accessKeyId: string;
  secretAccessKey: string;
  body?: Buffer;
  contentType?: string;
}): Promise<Response> {
  const base = opts.endpoint.replace(/\/+$/, '');
  const cleanKey = opts.key.replace(/^\/+/, '');
  const urlStr = `${base}/${encodeURIComponent(opts.bucket)}/${encodeS3Path(cleanKey)}`;
  const u = new URL(urlStr);

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(opts.body || Buffer.alloc(0));

  const canonicalHeaders =
    `host:${u.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    opts.method,
    u.pathname,
    u.search ? u.search.slice(1) : '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${opts.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${opts.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, opts.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${opts.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (opts.contentType) headers['Content-Type'] = opts.contentType;

  return fetch(urlStr, {
    method: opts.method,
    headers,
    body: opts.method === 'PUT' && opts.body ? new Uint8Array(opts.body) : undefined,
  });
}

export async function uploadObjectToCloud(opts: {
  enablePaidServices: boolean;
  key: string;
  body: Buffer;
  contentType: string;
}): Promise<{ ok: boolean; provider: StorageProviderId; status: string; key: string; error?: string }> {
  const status = getMultiCloudStatus(opts.enablePaidServices);
  const provider = status.activeProvider;
  if (provider === 'local') {
    return { ok: false, provider: 'local', status: 'awaiting_provider', key: opts.key, error: 'No cloud storage provider configured.' };
  }

  try {
    if (provider === 'r2') {
      const account = (process.env.R2_ACCOUNT_ID || '').trim();
      const resp = await signedS3Request({
        method: 'PUT',
        endpoint: `https://${account}.r2.cloudflarestorage.com`,
        region: 'auto',
        bucket: r2Bucket(),
        key: opts.key,
        accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
        secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
        body: opts.body,
        contentType: opts.contentType,
      });
      if (!resp.ok) {
        return { ok: false, provider, status: 'failed', key: opts.key, error: `R2 upload HTTP ${resp.status}` };
      }
      return { ok: true, provider, status: 'uploaded', key: opts.key };
    }

    if (provider === 's3') {
      const resp = await signedS3Request({
        method: 'PUT',
        endpoint: (process.env.S3_ENDPOINT || '').trim(),
        region: (process.env.S3_REGION || 'us-east-1').trim(),
        bucket: s3Bucket(),
        key: opts.key,
        accessKeyId: (process.env.S3_ACCESS_KEY_ID || '').trim(),
        secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || '').trim(),
        body: opts.body,
        contentType: opts.contentType,
      });
      if (!resp.ok) {
        return { ok: false, provider, status: 'failed', key: opts.key, error: `S3 upload HTTP ${resp.status}` };
      }
      return { ok: true, provider, status: 'uploaded', key: opts.key };
    }

    // supabase storage
    const supaUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const supaKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    const bucket = supabaseBucket();
    const cleanKey = opts.key.replace(/^\/+/, '');
    const resp = await fetch(`${supaUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeS3Path(cleanKey)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${supaKey}`,
        apikey: supaKey,
        'Content-Type': opts.contentType,
        'x-upsert': 'true',
      },
      body: new Uint8Array(opts.body),
    });
    if (!resp.ok) {
      return { ok: false, provider: 'supabase', status: 'failed', key: opts.key, error: `Supabase upload HTTP ${resp.status}` };
    }
    return { ok: true, provider: 'supabase', status: 'uploaded', key: opts.key };
  } catch (err: any) {
    return { ok: false, provider, status: 'failed', key: opts.key, error: err?.message || 'Cloud upload error' };
  }
}

export async function downloadObjectFromCloud(opts: {
  enablePaidServices: boolean;
  key: string;
}): Promise<{ ok: boolean; provider: StorageProviderId; body?: Buffer; error?: string }> {
  const status = getMultiCloudStatus(opts.enablePaidServices);
  const provider = status.activeProvider;
  if (provider === 'local') {
    return { ok: false, provider: 'local', error: 'No cloud storage provider configured.' };
  }

  try {
    let resp: Response;
    if (provider === 'r2') {
      const account = (process.env.R2_ACCOUNT_ID || '').trim();
      resp = await signedS3Request({
        method: 'GET',
        endpoint: `https://${account}.r2.cloudflarestorage.com`,
        region: 'auto',
        bucket: r2Bucket(),
        key: opts.key,
        accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
        secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
      });
    } else if (provider === 's3') {
      resp = await signedS3Request({
        method: 'GET',
        endpoint: (process.env.S3_ENDPOINT || '').trim(),
        region: (process.env.S3_REGION || 'us-east-1').trim(),
        bucket: s3Bucket(),
        key: opts.key,
        accessKeyId: (process.env.S3_ACCESS_KEY_ID || '').trim(),
        secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || '').trim(),
      });
    } else {
      const supaUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
      const supaKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
      const bucket = supabaseBucket();
      const cleanKey = opts.key.replace(/^\/+/, '');
      resp = await fetch(`${supaUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeS3Path(cleanKey)}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${supaKey}`,
          apikey: supaKey,
        },
      });
    }

    if (!resp.ok) {
      return { ok: false, provider, error: `Download HTTP ${resp.status}` };
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    return { ok: true, provider, body: buf };
  } catch (err: any) {
    return { ok: false, provider, error: err?.message || 'Cloud download error' };
  }
}

export async function backupSqliteSnapshot(opts: {
  enablePaidServices: boolean;
  dbPath: string;
  key?: string;
}): Promise<{ ok: boolean; provider: StorageProviderId; status: string; key: string; bytes?: number; error?: string }> {
  const key = opts.key || 'backups/nextube-latest.sqlite';
  if (!fs.existsSync(opts.dbPath)) {
    return { ok: false, provider: 'local', status: 'missing_db', key, error: 'SQLite database file not found.' };
  }
  const buf = fs.readFileSync(opts.dbPath);
  const res = await uploadObjectToCloud({
    enablePaidServices: opts.enablePaidServices,
    key,
    body: buf,
    contentType: 'application/x-sqlite3',
  });
  return { ...res, bytes: buf.byteLength };
}
