const args = parseArgs(process.argv.slice(2));
const environment = args.environment ?? "";
const confirmation = args.confirmation ?? "";

const expected =
  environment === "production"
    ? "DEPLOY WIREMAGIC PRODUCTION"
    : environment === "staging"
      ? "DEPLOY WIREMAGIC STAGING"
      : null;

if (expected === null) {
  throw new Error("Expected --environment staging or --environment production.");
}

if (confirmation !== expected) {
  throw new Error(`Deployment confirmation must be exactly: ${expected}`);
}

function parseArgs(rawArgs) {
  const parsed = {};
  for (let index = 0; index < rawArgs.length; index += 1) {
    const arg = rawArgs[index];
    if (!arg?.startsWith("--")) {
      throw new Error(`Unexpected argument: ${arg}`);
    }
    const key = arg.slice(2);
    const next = rawArgs[index + 1];
    if (next === undefined || next.startsWith("--")) {
      parsed[key] = "true";
      continue;
    }
    parsed[key] = next;
    index += 1;
  }
  return parsed;
}
