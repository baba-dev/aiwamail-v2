import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { transform } from "esbuild";

const source = readFileSync(new URL("../src/db/aiwamail-d1-policy.ts", import.meta.url), "utf8");
const { code } = await transform(source, { loader: "ts", format: "esm", target: "es2022" });
const { assertAiwaD1Runtime } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
const db = { prepare() {} };
test("only D1 is accepted and both binding and process overrides are rejected", () => {
	assert.doesNotThrow(() => assertAiwaD1Runtime({ DB: db }, {}));
	assert.doesNotThrow(() => assertAiwaD1Runtime({ DB: db, DATABASE_DRIVER: "d1" }, { MAILFLARE_DB_DIALECT: "sqlite" }));
	for (const override of [{ DATABASE_URL: "secret-url" }, { DATABASE_DRIVER: "postgres" }, { DATABASE_AUTH_TOKEN: "secret" }, { HYPERDRIVE: {} }, { MAILFLARE_DB_DIALECT: "mysql" }, { MAILFLARE_RUNTIME: "node" }]) {
		for (const args of [[{ DB: db, ...override }, {}], [{ DB: db }, override]]) {
			assert.throws(() => assertAiwaD1Runtime(...args), (err) => !err.message.includes("secret") && /AiwaMail/.test(err.message));
		}
	}
	assert.throws(() => assertAiwaD1Runtime({}, {}), /D1 binding/);
	assert.throws(() => assertAiwaD1Runtime({ DB: { ...db, createDrizzle() {} } }, {}), /D1 binding/);
});

test("standard remote and alternate-runtime commands fail closed", () => {
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	for (const name of ["deploy", "deploy:worker", "deploy:local", "upload", "db:migrate:remote", "migrate", "build:node", "start:node", "dev:node", "build:vercel"]) {
		assert.equal(pkg.scripts[name], "node scripts/aiwamail-release-block.mjs");
	}
	assert.equal(spawnSync(process.execPath, ["scripts/aiwamail-release-block.mjs"]).status, 1);
});

test("local-only preflight rejects remote credentials without printing values", () => {
	const result = spawnSync(process.execPath, ["scripts/aiwamail-local-preflight.mjs"], { env: { ...process.env, CF_TOKEN: "private-test-value" }, encoding: "utf8" });
	assert.equal(result.status, 1);
	assert.match(result.stderr, /CF_TOKEN/);
	assert.doesNotMatch(result.stderr, /private-test-value/);
});

test("local profile and fork CI stay isolated", () => {
	const config = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
	assert.match(config, /"workers_dev": false/);
	assert.match(config, /"preview_urls": false/);
	assert.doesNotMatch(config, /"remote": true/);
	assert.match(config, /"name": "aiwamail-v2-local"/);
	const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
	assert.match(vite, /remoteBindings: false/);
	const ci = readFileSync(new URL("../.github/workflows/checks.yml", import.meta.url), "utf8");
	assert.doesNotMatch(ci, /github\.repository ==/);
	assert.match(ci, /persist-credentials: false/);
	const updater = readFileSync(new URL("../.github/workflows/deploy-update.yml", import.meta.url), "utf8");
	assert.doesNotMatch(updater, /git push|git read-tree|secrets\./);
	assert.match(updater, /exit 1/);
});
