// Stable keyset pagination, using immutable creation time and unique workspace ID.
export const NETWORK_PAGE_MAX=50;
export function networkPageEncode(row){
 return btoa(JSON.stringify([row.createdAt,row.id])).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
export function networkPageDecode(cursor){
 if(!cursor)return null;
 if(typeof cursor!=='string'||cursor.length>180||!/^[A-Za-z0-9_-]+$/.test(cursor))throw Error('Invalid page cursor');
 try{
  const value=JSON.parse(atob(cursor.replace(/-/g,'+').replace(/_/g,'/')));
  if(!Array.isArray(value)||value.length!==2||typeof value[0]!=='string'||new Date(value[0]).toISOString()!==value[0]||typeof value[1]!=='string'||!/^[a-f0-9-]{36}$/i.test(value[1]))throw Error();
  return {createdAt:value[0],id:value[1]};
 }catch{throw Error('Invalid page cursor')}
}
export function networkPageResult(items,limit){
 const more=items.length>limit,rows=items.slice(0,limit);
 return {rows,nextCursor:more?networkPageEncode(rows[rows.length-1]):null};
}
