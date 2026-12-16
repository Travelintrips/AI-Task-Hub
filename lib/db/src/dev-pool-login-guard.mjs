// Only the existing CST-DEV application pool uses this guard. No timers,
// retry loop, new database client, or changes to connection/TLS options.
export function devPoolLoginOptions(Client, connectionString, env, now = () => performance.now()) {
  if (env.NODE_ENV !== "development" || env.APP_ENV !== "development") return {};
  let url;
  try { url = new URL(connectionString); } catch { return {}; }
  if (!["postgresql:", "postgres:"].includes(url.protocol) ||
      url.hostname !== "aws-1-ap-southeast-2.pooler.supabase.com" ||
      url.username !== "postgres.xssrfshdrtdfupgqwfdw" ||
      url.port !== "5432" || url.pathname !== "/postgres") return {};

  // The password is static until the process is recreated. Serialize login
  // handshakes only, leaving queries on established connections concurrent.
  let pending = Promise.resolve();
  let rejected = false;
  let blockedUntil = 0;
  class DevPoolClient extends Client {
    connect(callback) {
      const result = pending.then(async () => {
        if (rejected) {
          throw Object.assign(new Error("DEV_DB_LOGIN_REJECTED_RELOAD_REQUIRED"), { code: "28P01" });
        }
        if (now() < blockedUntil) {
          throw Object.assign(new Error("DEV_DB_POOLER_TEMPORARILY_BLOCKED"), { code: "EAGAIN" });
        }
        // pg-pool's connection deadline includes the wait in this queue.
        if (this.connection?.stream?.destroyed) {
          throw Object.assign(new Error("DEV_DB_LOGIN_WAIT_EXPIRED"), { code: "ETIMEDOUT" });
        }
        try {
          return await super.connect();
        } catch (error) {
          const message = String(error?.message ?? "");
          if (/too many authentication failures|temporarily blocked/i.test(message)) {
            // A server block can outlive the configuration that caused it.
            // Allow one new handshake on a later request after five minutes.
            blockedUntil = now() + 300_000;
          } else if (error?.code === "28P01" || error?.code === "28000" ||
                     /password authentication failed/i.test(message)) {
            rejected = true;
          }
          throw error;
        }
      });
      pending = result.then(() => undefined, () => undefined);
      if (typeof callback !== "function") return result;
      result.then(() => callback(null), (error) => callback(error));
    }
  }
  return { Client: DevPoolClient };
}
