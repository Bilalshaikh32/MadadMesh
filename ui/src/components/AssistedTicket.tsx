import {t,useLocale} from "../i18n/index";
import {useEffect,useState} from 'react';
import QRCode from 'qrcode';
import {assistedURL} from '../assistedLink';
import {Button} from './ui';
export default function AssistedTicket({network,reference,expires}:{network:string;reference:string;expires?:string}){
  useLocale();
 const [image,setImage]=useState<string|null>(null);
 useEffect(()=>{let active=true;setImage(null);void QRCode.toDataURL(assistedURL(network,reference),{errorCorrectionLevel:'M',margin:4,width:280,color:{dark:'#000000',light:'#ffffff'}}).then(url=>{if(active)setImage(url)}).catch(()=>{});return()=>{active=false}},[network,reference]);
 return <div className="mm-assisted-ticket">
  <div className="mm-ticket-print">
   <h2>{t("MadadMesh private assistance ticket")}</h2>
   <p>{t("Scan the QR using a trusted device, then check your request. This does not activate aid automatically.")}</p>
   {image?<img width={280} height={280} src={image} alt={t("Private assisted request QR code")}/>:<p role="status">{t("QR not ready. Manual lookup remains available.")}</p>}
   <p>{t("Network ID:")+" "}<code dir="ltr">{network}</code></p>
   <p>{t("Private reference:")+" "}<code dir="ltr">{reference}</code></p>
   {expires&&<p>{t("Expires:")+" "}{new Date(expires).toLocaleString()}</p>}
   <p>{t("Keep this ticket private. Anyone with the code can access this request. Use a trusted printer and clear the shared device afterward. The reference is not proof of identity.")}</p>
  </div>
  <Button variant="secondary" onClick={()=>window.print()}>{t("Print private QR ticket")}</Button>
 </div>;
}
