import {DatabaseSync} from 'node:sqlite';
import {readFile,readdir} from 'node:fs/promises';
export async function normalizedTestDb(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 for(const f of (await readdir(new URL('../drizzle/',import.meta.url))).filter(n=>n.endsWith('.sql')).sort())db.exec(await readFile(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const adapter={
  prepare(sql){return {bind(...args){
   const stmt=db.prepare(sql);
   return {run:()=>({meta:{changes:Number(stmt.run(...args).changes)}}),first:async()=>stmt.get(...args)||null,all:async()=>({results:stmt.all(...args)}),
    _batch:()=>/^\s*SELECT\b/i.test(sql)?{results:stmt.all(...args)}:{meta:{changes:Number(stmt.run(...args).changes)}}};
  }}},
  async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const r=stmts.map(s=>s._batch());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 };
 return {db,adapter};
}
