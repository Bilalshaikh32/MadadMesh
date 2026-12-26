import {t,useLocale} from "./i18n/index";
import {useEffect,useState} from 'react';
import {recordPage,type HistoryRecord} from './api';
import {Button,Card,Banner,StatusBadge,formatDate} from './components/ui';
export default function HistoryPanel({workspaceId,resource,count}:{workspaceId:string;resource:string;count:number}){
  useLocale();
 const [opened,setOpened]=useState(false),[records,setRecords]=useState<HistoryRecord[]>([]),[cursor,setCursor]=useState<string|null>(null),[total,setTotal]=useState(count),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{setOpened(false);setRecords([]);setCursor(null);setError('');setTotal(count)},[workspaceId,resource]);
 async function load(next=false){
  setBusy(true);setError('');
  try{const page=await recordPage(workspaceId,resource,next?cursor:null);setRecords(old=>next?[...old,...page.records]:page.records);setCursor(page.nextCursor);setTotal(page.total);setOpened(true);}
  catch(e){setError(e instanceof Error?e.message:'History unavailable. Refresh and try again.');}
  finally{setBusy(false);}
 }
 return <Card title={t("Historical records")} subtitle={t("Closed records remain available and do not consume active pilot capacity.")}>
  {!opened&&<Button variant="secondary" disabled={busy} onClick={()=>void load()}>{t("Browse full")+" "}{resource}{t("history (")}{count})</Button>}
  {error&&<Banner tone="error">{error}</Banner>}
  {opened&&<div className="mm-stack">
   <p className="mm-field-hint">{records.length}{t("of")+" "}{total}{t("historical records · read-only archive")}</p>
   {records.map(r=><article className="mm-item-panel" key={r.id}><strong>{r.name||r.action||(r.category?((r.quantity??r.qty??'')+' '+r.category):resource+' record')}</strong>{r.status&&<StatusBadge value={r.status}/>}<p className="mm-field-hint">{r.zone??''} {r.amountPkr!==undefined?('PKR '+r.amountPkr+' pledge — not payment'):''} {formatDate(r.createdAt||r.time)} · {r.id.slice(0,8)}</p></article>)}
   {cursor&&<Button variant="secondary" disabled={busy} onClick={()=>void load(true)}>{t("Load next page")}</Button>}
   <Button variant="secondary" disabled={busy} onClick={()=>void load()}>{t("Refresh history")}</Button>
  </div>}
 </Card>
}
