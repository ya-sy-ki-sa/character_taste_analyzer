import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { unstable_readConfig as readConfig } from "wrangler";

const env = process.argv[2];
assert.ok(["staging", "production"].includes(env), "Specify staging or production");
const expected = readConfig({ config: "wrangler.jsonc", env });
const pointer = ".wrangler/deploy/config.json";
const { configPath } = JSON.parse(readFileSync(pointer, "utf8"));
const target = resolve(dirname(pointer), configPath);
assert.ok(target.startsWith(resolve("dist") + sep), "Expected Vite output in dist");
const built = JSON.parse(readFileSync(target, "utf8"));
assert.equal(built.name, expected.name);
assert.equal(built.compatibility_date, expected.compatibility_date);
assert.equal(built.vars.ENVIRONMENT, expected.vars.ENVIRONMENT);
assert.equal(built.vars.APP_ORIGIN, expected.vars.APP_ORIGIN);
for (const [group, key] of [
  ["d1_databases", "database_id"],
  ["r2_buckets", "bucket_name"],
  ["workflows", "name"],
]) {
  const bindings = (config) => config[group].map((entry) => [entry.binding, entry[key]]);
  assert.deepEqual(bindings(built), bindings(expected), group);
}
const directory = dirname(target);
assert.ok(existsSync(resolve(directory, built.main)), "Worker entrypoint missing");
assert.ok(existsSync(resolve(directory, built.assets.directory, "index.html")), "Client missing");
assert.ok(!existsSync(resolve(directory, ".dev.vars")), "Local secrets in Worker output");
console.log(`Validated ${env} build for ${built.name}`);
