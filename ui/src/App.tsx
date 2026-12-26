import {t,useLocale} from "./i18n/index";
import {lazy, Suspense, Component, type ReactNode} from 'react';
const PublicSite=lazy(()=>import('./public/PublicSite'));
const AuthPage=lazy(()=>import('./AuthPage'));
const Verification=lazy(()=>import('./AuthPage').then(m=>({default:m.EmailVerificationPage})));
const AssistedGuestPage=lazy(()=>import('./AssistedGuestPage'));
const WorkspaceApp=lazy(()=>import('./WorkspaceApp'));
class RouteBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?<main className="auth-centered"><div role="alert"><h1>{t("Page could not load")}</h1><p>{t("Reconnect and try again. Unconfirmed actions require review before retry.")}</p><button className="mm-btn mm-btn--primary" onClick={()=>location.reload()}>{t("Retry page")}</button></div></main>:this.props.children;}
}
export default function App(){
  useLocale();
 const route=location.pathname.replace(/\/$/,'')||'/';
 const component=route==='/login'?<AuthPage/>:route==='/verify'||route==='/reset'?<Verification reset={route==='/reset'}/>:route==='/assisted'?<AssistedGuestPage/>:route==='/admin'||route==='/portal'?<WorkspaceApp admin={route==='/admin'}/>:<PublicSite/>;
 return <RouteBoundary><Suspense fallback={<main role="status" style={{padding:'2rem',textAlign:'center'}}>{t("Loading…")}</main>}>{component}</Suspense></RouteBoundary>;
}
