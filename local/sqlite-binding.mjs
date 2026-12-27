// Local evaluation adapter only. Production uses the Cloudflare D1 binding;
// workerd integration tests verify actual D1 independently.
import {DatabaseSync} from 'node:sqlite';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
export async function openLocalDatabase(file,migrations){
 const db=new DatabaseSync(file);
 try{
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS local_applied_migrations(name TEXT PRIMARY KEY);');
  for(const name of (await readdir(migrations)).filter(n=>n.endsWith('.sql')).sort()){
   const sql=await readFile(join(migrations,name),'utf8');
   db.exec('BEGIN IMMEDIATE');
   try{
    if(!db.prepare('SELECT 1 FROM local_applied_migrations WHERE name=?').get(name)){
     db.exec(sql);db.prepare('INSERT INTO local_applied_migrations(name) VALUES (?)').run(name);
    }
    db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');throw error}
  }
  const binding={
   prepare(sql){return {bind(...args){return {
    run:()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}}),
    first:async()=>db.prepare(sql).get(...args)||null,
    all:async()=>({results:db.prepare(sql).all(...args)}),
    batchResult:()=>/^\s*SELECT\b/i.test(sql)?{results:db.prepare(sql).all(...args)}:{meta:{changes:Number(db.prepare(sql).run(...args).changes)}}
   }}}},
   async batch(stmts){
    db.exec('BEGIN IMMEDIATE');
    try{const result=stmts.map(s=>s.batchResult());db.exec('COMMIT');return result}
    catch(error){db.exec('ROLLBACK');throw error}
   }
  };
  return {binding,close:()=>db.close()};
 }catch(error){db.close();throw error}
}
