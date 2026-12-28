// Ephemeral, local-only pairing backend shared by browser tests and the demo.
// Only fixed RPC names in methods are available to a caller.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const db = new PGlite({ extensions: { pgcrypto } });
const schema = fs.readFileSync('supabase/schema.sql','utf8');
const section = (a,b) => schema.slice(schema.indexOf(a),schema.indexOf(b, schema.indexOf(a)+1));
const migration = fs.readFileSync('supabase/migrations/202612170001_pair_status.sql','utf8');
const emptyMeetingMigration = fs.readFileSync('supabase/migrations/202612170002_sync_empty_next_meeting.sql','utf8');
const users = [crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
await db.exec(`create role authenticated; create role anon; create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql as
'select current_setting(''test.uid'',true)::uuid';
insert into auth.users values ${users.map(id => "('" + id + "')").join(',')};
` + schema.slice(0,schema.indexOf('create or replace function public.ours_push_record'))
  + section('create or replace function public.ours_list_records','-- ===== Activity')
  + section('drop function if exists public.ours_push_record','create or replace function public.ours_get_notification_preferences'));
await db.exec(migration);
await db.exec(migration);
const pushDefinition = () => db.query("select replace(prosrc,chr(13),'') as body from pg_proc where oid='public.ours_push_record(uuid,text,jsonb,integer,uuid,boolean)'::regprocedure");
const freshInstall = await pushDefinition();
await db.exec(emptyMeetingMigration);
await db.exec(emptyMeetingMigration);
assert.deepEqual((await pushDefinition()).rows, freshInstall.rows, 'upgrades and fresh installs must agree');
const authorMigration=fs.readFileSync('supabase/migrations/202612280001_daily_note_authors.sql','utf8');
assert.ok(schema.includes(authorMigration.trim()));
await db.exec(authorMigration);
await db.exec(authorMigration);
const methods = {
  ours_my_couple: [], ours_create_couple: ['p_name'], ours_create_invite:['p_couple_id'],
  ours_accept_invite: ['p_token'], ours_pair_status:['p_couple_id','p_synced'],
  ours_push_record:['p_couple_id','p_record_key','p_payload','p_base_version','p_mutation_id','p_notify'],
  ours_register_photo:['p_couple_id','p_photo_id','p_storage_path','p_content_type'],
  ours_list_photos:['p_couple_id'], ours_list_records:['p_couple_id']
};
async function call(id, name, args) {
  const params = methods[name].map(k => args[k]);
  return db.transaction(async tx => {
    await tx.query("select set_config('test.uid', $1, true)",[id]);
    await tx.exec('set local role authenticated');
    if (name === 'ours_push_record') {
      // Match PostgREST: a top-level JSON null becomes SQL NULL at the RPC boundary.
      const decoded = await tx.query('select p_payload::text as value from json_to_record($1::json) as incoming(p_payload jsonb)', [JSON.stringify(args)]);
      params[methods[name].indexOf('p_payload')] = decoded.rows[0].value;
    }
    const result = await tx.query('select * from public.'+name+'('+params.map((_,i)=>'$'+(i+1)).join(',')+')',params);
    return result.rows;
  });
}

export {db,users,methods,call};
