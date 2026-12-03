import { readFileSync, readdirSync } from "node:fs";

const disallowed = /^(?:CF_TOKEN|CF_API_KEY|CF_EMAIL|CLOUDFLARE_API_TOKEN|CLOUDFLARE_API_KEY|CLOUDFLARE_REMOTE_BINDINGS|DATABASE_URL|DATABASE_DRIVER|DATABASE_AUTH_TOKEN|MAILFLARE_DB_DIALECT|MAILFLARE_RUNTIME|GITHUB_UPDATE_.*|MAILFLARE_UPDATE_TOKEN|RESEND_API_KEY|AWS_.*|B2_.*|S3_.*|GROQ_API_KEY|AI_API_KEY|AI_BASE_URL)$/;
const names = new Set(Object.keys(process.env).filter((key) => disallowed.test(key) && process.env[key]?.trim()));
for (const file of readdirSync(".").filter((name) => /^(?:\.dev\.vars|\.env)(?:\..+)?$/.test(name) && !name.endsWith(".example"))) {
	const text = readFileSync(file, "utf8");
	for (const line of text.split(/\r?\n/)) {
		const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
		if (match && disallowed.test(match[1])) names.add(match[1]);
	}
}
if (names.size) {
	console.error("AiwaMail local-only preflight rejects configured provider/database/deployment settings: " + [...names].sort().join(", "));
	process.exitCode = 1;
}
