// PostgreSQL embarqué avec les vraies migrations du projet, commun aux tests
const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const DIR = path.join(__dirname, '..', 'supabase', 'migrations');

// `seed` reçoit la base telle qu'elle est avant la dernière migration
module.exports = async function createDb(seed) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method', coalesce(nullif(current_setting('test.amr', true), ''), 'otp')))) $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('test.role', true) $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects (id serial, bucket_id text, name text);
    CREATE FUNCTION storage.foldername(n text) RETURNS text[] LANGUAGE sql AS $$ SELECT (string_to_array(n, '/'))[1:array_length(string_to_array(n, '/'), 1) - 1] $$;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT ALL ON storage.objects TO anon, authenticated;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA storage TO anon, authenticated;
    CREATE POLICY "ancienne regle ouverte" ON storage.objects FOR ALL USING (true) WITH CHECK (true);
    INSERT INTO storage.buckets VALUES ('kyc-documents', 'kyc-documents', true);
  `);
  const files = fs.readdirSync(DIR).sort();
  for (const f of files.slice(0, -1)) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  await seed(db);
  await db.exec(fs.readFileSync(path.join(DIR, files.at(-1)), 'utf8'));
  return db;
};
