import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, sql } from './client';

await migrate(db, { migrationsFolder: `${import.meta.dirname}/migrations` });
await sql.end();
console.log('Migrations applied.');
