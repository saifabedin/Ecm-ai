const pool = require("./client.cjs");

async function logInfo({
  jobId,
  engine,
  status,
  tenant_id,
  input = null,
  output = null,
  error = null,
}) {
  if (!pool) {
    console.log("⚠️ Log skipped (DB disabled)");
    return;
  }

  if (tenant_id === undefined || tenant_id === null || tenant_id === '' ||
      ['global', 'default'].includes(String(tenant_id).toLowerCase())) {
    console.warn('[Logs] Skipping tenant log without a verified tenant identifier');
    return;
  }

  try {
    await pool.query(
      `INSERT INTO logs (job_id, engine, status, tenant_id, input, output, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [jobId, engine, status, tenant_id,
       input !== null && input !== undefined ? JSON.stringify(input) : null,
       output !== null && output !== undefined ? JSON.stringify(output) : null,
       error]
    );
  } catch (err) {
    console.error("❌ Log Error:", err.message);
  }
}

async function logJob({ job_id, job_type, status, tenant_id, input = null, output = null, error = null }) {
  return logInfo({
    jobId: job_id,
    engine: job_type,
    status,
    tenant_id,
    input,
    output,
    error,
  });
}

module.exports = {
  logInfo,
  logJob,
};