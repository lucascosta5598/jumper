import{defineConfig}from'drizzle-kit';export default defineConfig({schema:'./core/db/schema.ts',out:'./drizzle',dialect:'sqlite',dbCredentials:{url:'./work/jumper-dev.db'}});
