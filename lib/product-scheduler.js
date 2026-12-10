const fail = (message) => Object.assign(new Error(message), { status: 503 });
const literal = (value) => "'" + value.replace(/'/g,"''") + "'";

export async function installProductScheduler(pool, { partnerId, environment, secret, origin }) {
  if (!pool || !Number.isSafeInteger(partnerId) || partnerId <= 0 || !["live","test"].includes(environment) || typeof secret !== "string" || secret.length < 32) throw fail("Database atau kredensial worker belum siap.");
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.username || url.password || url.origin !== origin) throw fail("Origin worker harus berupa domain HTTPS aplikasi.");
  const name = `marketplace-product-boost-${partnerId}-${environment}`;
  // The scheduled SQL references Vault; the bearer credential is never embedded in cron.job.
  const command = `SELECT net.http_post(url := ${literal(origin + "/api/cron/product-boost")}, headers := jsonb_build_object('Content-Type','application/json','X-Product-Scheduler','supabase','Authorization','Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = ${literal(name)})), body := '{}'::jsonb, timeout_milliseconds := 50000);`;
  const adminSql = `SELECT cron.alter_job(job_id := cron.schedule(${literal(name)}, '* * * * *', ${literal(command)}), active := true);`;
  const client = await pool.connect();
  let stage = "membuka transaksi";
  let vaultPrepared = false;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL statement_timeout='12s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [name]);
    stage = "memasang ekstensi";
    const installed = new Set((await client.query("SELECT extname FROM pg_extension WHERE extname IN ('pg_cron','pg_net','supabase_vault')")).rows.map(row=>row.extname));
    if (!installed.has("pg_cron")) await client.query("CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog");
    if (!installed.has("pg_net")) await client.query("CREATE EXTENSION IF NOT EXISTS pg_net");
    if (!installed.has("supabase_vault")) await client.query("CREATE EXTENSION IF NOT EXISTS supabase_vault");
    stage = "mengakses Vault";
    const existing = (await client.query("SELECT id FROM vault.secrets WHERE name=$1", [name])).rows[0];
    if (existing) await client.query("SELECT vault.update_secret($1::uuid,$2,$3,$4)", [existing.id,secret,name,"Product boost worker credential"]);
    else await client.query("SELECT vault.create_secret($1,$2,$3)", [secret,name,"Product boost worker credential"]);
    await client.query("COMMIT");
    vaultPrepared = true;
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL statement_timeout='12s'");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [name]);
    stage = "mendaftarkan cron";
    const { jobid } = (await client.query("SELECT cron.schedule($1,$2,$3) AS jobid", [name,"* * * * *",command])).rows[0];
    await client.query("UPDATE cron.job SET active=true WHERE jobid=$1", [jobid]);
    await client.query("COMMIT");
    return { provider: "supabase", jobId: Number(jobid), schedule: "* * * * *", installedAt: Date.now() };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (vaultPrepared && stage === "mendaftarkan cron" && error.code === "42501") return { provider: "supabase", requiresAdmin: true, adminSql, schedule: "* * * * *", preparedAt: Date.now() };
    console.error("Jadwal produk Supabase:", stage, error.code || "installation_failed");
    throw fail(`Jadwal Supabase belum dapat dipasang saat ${stage}. Perlu izin admin database untuk tahap ini.` + (/^[A-Z0-9_]{2,50}$/.test(error.code || "") ? ` Kode: ${error.code}.` : ""));
  } finally { client.release(); }
}
