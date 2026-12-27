import {useSyncExternalStore} from 'react';
type Locale='en'|'ur';
let locale:Locale='en';
let catalogue:Record<string,string>={};
let loading:Promise<Record<string,string>>|undefined;
const listeners=new Set<()=>void>();
function subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener)}}
const getLocale=()=>locale;
export function useLocale(){return useSyncExternalStore(subscribe,getLocale,getLocale)}
export function t<T>(text:T):T{
 return (locale==='ur'&&typeof text==='string'?(catalogue[text]??text):text) as T;
}
export const localeCode=()=>locale==='ur'?'ur-PK':'en-PK';
let changeGeneration=0;
export async function setLocale(language:Locale){
 const generation=++changeGeneration;
 if(language==='ur'&&!Object.keys(catalogue).length){
  loading??=import('./ur.json').then(m=>m.default).catch(error=>{loading=undefined;throw error});
  catalogue=await loading;
 }
 if(generation!==changeGeneration)return;
 locale=language;
 document.documentElement.lang=language;
 document.documentElement.dir=language==='ur'?'rtl':'ltr';
 try{localStorage.setItem('madadmesh.locale',language)}catch{/* preference only */}
 for(const listener of listeners)listener();
}
export function initializeLocale(){
 try{if(localStorage.getItem('madadmesh.locale')==='ur')return setLocale('ur');}catch{}
 document.documentElement.lang='en';document.documentElement.dir='ltr';return Promise.resolve();
}
export function LanguageSwitch(){
 const lang=useLocale();
 return <div className="mm-language-bar" role="group" aria-label="Language / زبان">
  <span>Language / زبان</span>
  <button type="button" lang="en" dir="ltr" aria-pressed={lang==='en'} onClick={()=>{void setLocale('en')}}>English</button>
  <button type="button" lang="ur" dir="rtl" aria-pressed={lang==='ur'} onClick={()=>{void setLocale('ur').catch(()=>window.alert('Urdu language could not load. Reconnect and retry.'))}}>اردو</button>
 </div>;
}
export function tm(key:string,values:unknown[]){
 return t(key).replace(/\{(\d+)\}/g,(_,i)=>{const value=String(values[Number(i)]);return locale==='ur'?'\u2068'+value+'\u2069':value});
}
