import crypto from "node:crypto";

const unavailable = (error) => {
  if (error) console.error("Database toko:", error.code || error.name || "connection_error");
  return Object.assign(new Error("Penyimpanan toko online tidak dapat diakses. Periksa koneksi dan izin database Supabase." + (/^[A-Z0-9_]{2,50}$/.test(error?.code ?? "") ? ` Kode: ${error.code}.` : "")), { status: 503 });
};
export function createTokenCipher(secret, namespace) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("Kunci enkripsi token minimal 32 karakter.");
  const key = crypto.createHash("sha256").update("marketplace-shopee-tokens-v1\0" + secret).digest();
  return {
    encrypt(shopId, value) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(`${namespace}:${shopId}`));
      const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
      return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
    },
    decrypt(shopId, blob) {
      try {
        const [version, iv, tag, ciphertext, extra] = blob.split(".");
        if (version !== "v1" || extra !== undefined) throw new Error("Invalid envelope");
        const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
        decipher.setAAD(Buffer.from(`${namespace}:${shopId}`));
        decipher.setAuthTag(Buffer.from(tag, "base64url"));
        return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8"));
      } catch { throw Object.assign(new Error("Token toko tidak dapat dibuka. Periksa kunci enkripsi atau hubungkan ulang toko."), { status: 503 }); }
    },
  };
}

const schemaInitializations = new WeakMap();

export function createPostgresShopStore({ pool, partnerId, environment, encryptionKey }) {
  const namespace = `${partnerId}:${environment}`;
  const cipher = createTokenCipher(encryptionKey, namespace);
  const scope = [String(partnerId), environment];
  let lastCleanup = 0;
  async function ensure() {
    if (!schemaInitializations.has(pool)) schemaInitializations.set(pool, (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_shopee_connections (
        partner_id BIGINT NOT NULL, environment TEXT NOT NULL, shop_id BIGINT NOT NULL,
        metadata JSONB NOT NULL, token_blob TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (partner_id, environment, shop_id)
      )`);
      await pool.query("ALTER TABLE marketplace_shopee_connections ENABLE ROW LEVEL SECURITY");
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_shopee_sales_cache (
        partner_id BIGINT NOT NULL, environment TEXT NOT NULL, shop_id BIGINT NOT NULL,
        day TEXT NOT NULL, data JSONB NOT NULL, PRIMARY KEY (partner_id, environment, shop_id, day)
      )`);
      await pool.query("ALTER TABLE marketplace_shopee_sales_cache ENABLE ROW LEVEL SECURITY");
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_api_cache (
        partner_id BIGINT NOT NULL, environment TEXT NOT NULL, shop_id BIGINT NOT NULL,
        cache_key TEXT NOT NULL, data JSONB NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (partner_id,environment,shop_id,cache_key))`);
      await pool.query("ALTER TABLE marketplace_api_cache ENABLE ROW LEVEL SECURITY");
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_api_health (
        partner_id BIGINT NOT NULL, environment TEXT NOT NULL, shop_id BIGINT NOT NULL,
        endpoint TEXT NOT NULL, state TEXT NOT NULL, code TEXT NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (partner_id,environment,shop_id,endpoint))`);
      await pool.query("ALTER TABLE marketplace_api_health ENABLE ROW LEVEL SECURITY");
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_workspaces (
        partner_id BIGINT NOT NULL, environment TEXT NOT NULL, name TEXT NOT NULL, data JSONB NOT NULL,
        PRIMARY KEY (partner_id,environment,name))`);
      await pool.query("ALTER TABLE marketplace_workspaces ENABLE ROW LEVEL SECURITY");
    })().catch((error) => { schemaInitializations.delete(pool); throw unavailable(error); }));
    await schemaInitializations.get(pool);
  }
  async function query(text, values) {
    await ensure();
    try { return await pool.query(text, values); } catch (error) { throw unavailable(error); }
  }
  return {
    async cached(shopId, key) {
      const result = await query("SELECT data FROM marketplace_api_cache WHERE partner_id=$1 AND environment=$2 AND shop_id=$3 AND cache_key=$4 AND expires_at>NOW()", [...scope, shopId, key]);
      return result.rows[0]?.data ?? null;
    },
    async cache(shopId, key, data, ttl) {
      if (Date.now() - lastCleanup > 3600000) {
        lastCleanup = Date.now();
        await query("DELETE FROM marketplace_api_cache WHERE partner_id=$1 AND environment=$2 AND expires_at<NOW()-INTERVAL '1 day'", scope);
      }
      const json = JSON.stringify(data);
      if (Buffer.byteLength(json) > 1000000) return;
      await query(`INSERT INTO marketplace_api_cache (partner_id,environment,shop_id,cache_key,data,expires_at)
        VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT(partner_id,environment,shop_id,cache_key)
        DO UPDATE SET data=EXCLUDED.data,expires_at=EXCLUDED.expires_at`, [...scope, shopId, key, json, new Date(Date.now() + ttl)]);
    },
    async invalidateApiCache(shopId) {
      await query("DELETE FROM marketplace_api_cache WHERE partner_id=$1 AND environment=$2 AND shop_id=$3", [...scope, shopId]);
    },
    async recordHealth(shopId, endpoint, state, code) {
      await query(`INSERT INTO marketplace_api_health(partner_id,environment,shop_id,endpoint,state,code)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(partner_id,environment,shop_id,endpoint)
        DO UPDATE SET state=EXCLUDED.state,code=EXCLUDED.code,checked_at=NOW()`, [...scope, shopId, endpoint, state, code]);
    },
    async health() {
      return (await query("SELECT shop_id,endpoint,state,code,checked_at FROM marketplace_api_health WHERE partner_id=$1 AND environment=$2", scope)).rows;
    },
    async workspace(name, initial, fn) {
      await ensure();
      let client;
      try { client = await pool.connect(); } catch (error) { throw unavailable(error); }
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout='5s'");
        await client.query("INSERT INTO marketplace_workspaces(partner_id,environment,name,data) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING", [...scope, name, JSON.stringify(initial)]);
        let data = (await client.query("SELECT data FROM marketplace_workspaces WHERE partner_id=$1 AND environment=$2 AND name=$3 FOR UPDATE", [...scope, name])).rows[0].data;
        let dirty = false;
        const result = await fn({ read: () => structuredClone(data), save: (value) => { data = structuredClone(value); dirty = true; } });
        if (dirty) {
          const json = JSON.stringify(data);
          if (Buffer.byteLength(json) > 20000000) throw Object.assign(new Error("Data ruang kerja melebihi batas 20 MB."), { status: 413 });
          await client.query("UPDATE marketplace_workspaces SET data=$4::jsonb WHERE partner_id=$1 AND environment=$2 AND name=$3", [...scope, name, json]);
        }
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        if (error.status) throw error;
        throw unavailable(error);
      } finally { client.release(); }
    },
    async connectMany(shops, tokens) {
      if (!shops.length) return;
      const records = shops.map((shop) => ({ shop_id: String(shop.shopId), metadata: shop, token_blob: cipher.encrypt(shop.shopId, tokens) }));
      await query(`INSERT INTO marketplace_shopee_connections (partner_id,environment,shop_id,metadata,token_blob)
        SELECT $1,$2,(entry->>'shop_id')::bigint,entry->'metadata',entry->>'token_blob'
        FROM jsonb_array_elements($3::jsonb) AS entry
        ON CONFLICT (partner_id,environment,shop_id) DO UPDATE
        SET metadata=EXCLUDED.metadata,token_blob=EXCLUDED.token_blob,updated_at=NOW()`, [...scope, JSON.stringify(records)]);
    },
    async list() {
      const result = await query("SELECT metadata FROM marketplace_shopee_connections WHERE partner_id=$1 AND environment=$2 ORDER BY shop_id", scope);
      return result.rows.map((row) => row.metadata);
    },
    async connect(shop, tokens) {
      const blob = cipher.encrypt(shop.shopId, tokens);
      await query(`INSERT INTO marketplace_shopee_connections (partner_id,environment,shop_id,metadata,token_blob)
        VALUES ($1,$2,$3,$4::jsonb,$5) ON CONFLICT (partner_id,environment,shop_id)
        DO UPDATE SET metadata=EXCLUDED.metadata,token_blob=EXCLUDED.token_blob,updated_at=NOW()`, [...scope, String(shop.shopId), JSON.stringify(shop), blob]);
      return shop;
    },
    async saveShop(shop) {
      const result = await query("UPDATE marketplace_shopee_connections SET metadata=$4::jsonb,updated_at=NOW() WHERE partner_id=$1 AND environment=$2 AND shop_id=$3 RETURNING metadata", [...scope, String(shop.shopId), JSON.stringify(shop)]);
      if (!result.rows.length) throw Object.assign(new Error("Toko tidak ditemukan. Hubungkan ulang toko."), { status: 404 });
      return result.rows[0].metadata;
    },
    async accessToken(shopId, refresh) {
      await ensure();
      let client;
      try { client = await pool.connect(); } catch (error) { throw unavailable(error); }
      let begun = false;
      try {
        await client.query("BEGIN"); begun = true;
        await client.query("SET LOCAL lock_timeout = '20s'");
        const result = await client.query("SELECT token_blob FROM marketplace_shopee_connections WHERE partner_id=$1 AND environment=$2 AND shop_id=$3 FOR UPDATE", [...scope, String(shopId)]);
        if (!result.rows.length) throw Object.assign(new Error("Token toko belum tersedia. Hubungkan ulang toko."), { status: 404 });
        let tokens = cipher.decrypt(shopId, result.rows[0].token_blob);
        if (Date.now() >= tokens.expiresAt - 5 * 60_000) {
          tokens = await refresh(tokens.refreshToken);
          await client.query("UPDATE marketplace_shopee_connections SET token_blob=$4,updated_at=NOW() WHERE partner_id=$1 AND environment=$2 AND shop_id=$3", [...scope, String(shopId), cipher.encrypt(shopId, tokens)]);
        }
        await client.query("COMMIT"); begun = false;
        return tokens.accessToken;
      } catch (error) {
        if (begun) await client.query("ROLLBACK").catch(() => {});
        if (error.status || error.code && !/^[0-9A-Z]{5}$/.test(error.code)) throw error;
        throw unavailable(error);
      } finally { client.release(); }
    },
    async loadSales(shopId) {
      const result = await query("SELECT day,data FROM marketplace_shopee_sales_cache WHERE partner_id=$1 AND environment=$2 AND shop_id=$3", [...scope, String(shopId)]);
      return { days: Object.fromEntries(result.rows.map((row) => [row.day, row.data])) };
    },
    async saveSalesDays(shopId, days) {
      if (!Object.keys(days).length) return;
      await query(`INSERT INTO marketplace_shopee_sales_cache (partner_id,environment,shop_id,day,data)
        SELECT $1,$2,$3,entry.key,entry.value FROM jsonb_each($4::jsonb) AS entry
        ON CONFLICT (partner_id,environment,shop_id,day) DO UPDATE SET data=EXCLUDED.data`, [...scope, String(shopId), JSON.stringify(days)]);
    },
    async invalidateSales(shopId, days) {
      await query("DELETE FROM marketplace_shopee_sales_cache WHERE partner_id=$1 AND environment=$2 AND shop_id=$3 AND day=ANY($4::text[])", [...scope, String(shopId), days]);
    },
  };
}
