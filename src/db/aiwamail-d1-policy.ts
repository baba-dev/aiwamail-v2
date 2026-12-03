/** AiwaMail supports the D1 binding only; never print credential-bearing values. */
type RuntimeSettings = object;

export function assertAiwaD1Runtime(env: RuntimeSettings, processSettings: RuntimeSettings = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}): void {
	for (const source of [env, processSettings]) {
		const settings = source as Record<string, unknown>;
		for (const key of ["DATABASE_URL", "DATABASE_AUTH_TOKEN", "HYPERDRIVE"]) {
			const value = settings[key];
			if (value !== undefined && value !== null && (typeof value !== "string" || value.trim())) {
				throw new Error(`AiwaMail D1-only policy rejects ${key}.`);
			}
		}
		for (const [key, allowed] of [["DATABASE_DRIVER", "d1"], ["MAILFLARE_DB_DIALECT", "sqlite"]] as const) {
			const value = settings[key];
			if (value !== undefined && value !== null && (typeof value !== "string" || (value.trim() && value.trim().toLowerCase() !== allowed))) {
				throw new Error(`AiwaMail D1-only policy rejects ${key}.`);
			}
		}
		if (settings.MAILFLARE_RUNTIME === "node") throw new Error("AiwaMail Worker runtime required.");
	}
	const db = (env as { DB?: { prepare?: unknown; createDrizzle?: unknown } }).DB;
	if (!db || typeof db.prepare !== "function" || typeof db.createDrizzle === "function") throw new Error("AiwaMail requires a D1 binding.");
}
