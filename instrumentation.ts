// Runs once at server start and must finish before requests are served (Next.js instrumentation docs).
// Applies pending migrations in the production image, which has no drizzle-kit; dev uses `pnpm db:migrate`.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { db } = await import("@/lib/db");
  await migrate(db, { migrationsFolder: "drizzle" });
}
