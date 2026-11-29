/**
 * Create an OAuth app for external integrations.
 *
 * Usage:
 *   npx tsx scripts/create-oauth-app.ts \
 *     --name "My App" \
 *     --redirect-uris "http://localhost:3000/callback,https://myapp.com/callback" \
 *     [--scopes "themes:read,profile:read"] \
 *     [--description "My cool app"]
 *     [--service]
 *
 * --service creates a SERVICE application (server-to-server): it authenticates with the client_credentials grant, has no
 * redirect URIs and no user, and may hold the `themes:read:all` scope (read the themes of every user). Example (TokiForge):
 *   npx tsx scripts/create-oauth-app.ts --name "TokiForge" --service
 */

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { oauthApp } from "../db/schema";
import { SERVICE_ONLY_SCOPES, generateSecureToken, hashSecret, validateScopes } from "../lib/oauth";
import { randomBytes } from "crypto";
import cuid from "cuid";
import { config } from "dotenv";

config({ path: ".env.local" });
config();

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed: Record<string, string> = {};

  for (let i = 0; i < args.length; i++) {
    const key = args[i].replace(/^--/, "");
    // Option sans valeur (ex. --service) : drapeau.
    if (key === "service" || args[i + 1] === undefined || args[i + 1].startsWith("--")) parsed[key] = "true";
    else parsed[key] = args[++i];
  }

  return parsed;
}

async function main() {
  const args = parseArgs();

  const isService = args.service === "true";
  if (!args.name || (!isService && !args["redirect-uris"])) {
    console.error(
      "Usage: npx tsx scripts/create-oauth-app.ts --name <name> --redirect-uris <uri1,uri2> [--scopes <scope1,scope2>] [--description <desc>]\n   or: npx tsx scripts/create-oauth-app.ts --name <name> --service [--scopes themes:read:all] [--description <desc>]"
    );
    process.exit(1);
  }

  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL not set. Make sure .env.local exists.");
    process.exit(1);
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const db = drizzle({ client: pool });

  const clientId = randomBytes(16).toString("hex");
  const clientSecret = generateSecureToken();
  const clientSecretHash = await hashSecret(clientSecret);

  const redirectUris = isService ? [] : args["redirect-uris"].split(",").map((u) => u.trim());
  const scopes = args.scopes
    ? args.scopes.split(",").map((s) => s.trim())
    : isService
      ? ["themes:read:all"]
      : ["themes:read", "profile:read"];
  // Une portée réservée aux services ne se donne pas à une application d'utilisateurs ; un service n'a pas de profil à lire.
  if (!isService && scopes.some((s) => SERVICE_ONLY_SCOPES.includes(s))) {
    console.error("Scope themes:read:all is reserved to service applications: use --service.");
    process.exit(1);
  }
  if (isService && scopes.includes("profile:read")) {
    console.error("A service application has no user: profile:read is not available.");
    process.exit(1);
  }

  if (!validateScopes(scopes)) {
    console.error("Unknown scope in --scopes.");
    process.exit(1);
  }
  const now = new Date();

  await db.insert(oauthApp).values({
    id: cuid(),
    name: args.name,
    description: args.description ?? null,
    clientId,
    clientSecretHash,
    redirectUris,
    scopes,
    isActive: true,
    isService,
    createdAt: now,
    updatedAt: now,
  });

  console.log("\nOAuth app created successfully!\n");
  console.log("  Name:          ", args.name);
  console.log("  Client ID:     ", clientId);
  console.log("  Client Secret: ", clientSecret);
  console.log("  Type:          ", isService ? "service (client_credentials)" : "user authorization");
  if (!isService) console.log("  Redirect URIs: ", redirectUris.join(", "));
  console.log("  Scopes:        ", scopes.join(", "));
  console.log("\n  ⚠️  Save the client secret now — it cannot be retrieved later.\n");
  await pool.end();
}

main().catch((err) => {
  console.error("Failed to create OAuth app:", err);
  process.exit(1);
});
