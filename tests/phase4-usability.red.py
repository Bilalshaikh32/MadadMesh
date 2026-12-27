"""Phase 4 acceptance tests, deliberately RED on approved Phase 3 candidate.
Use a fresh localhost fixture, never a production site.
Each independent check reports observed evidence; nonzero exit records gaps.
"""
import asyncio, gzip, importlib.util, json, os, re, uuid
from pathlib import Path
from playwright.async_api import async_playwright, expect

spec=importlib.util.spec_from_file_location("workflow",Path(__file__).with_name("browser-workflow-regression.py"))
wf=importlib.util.module_from_spec(spec); spec.loader.exec_module(wf); wf.API_ONLY=True
BASE=wf.BASE
failures=[]
def check(name,condition,evidence):
    print(("PASS" if condition else "RED")+": "+name+" — "+str(evidence),flush=True)
    if not condition: failures.append(name)
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(headless=True,args=["--no-sandbox"],**({"executable_path":os.environ["CHROMIUM_PATH"]} if os.environ.get("CHROMIUM_PATH") else {}))
        try:
            guest=await b.new_context(viewport={"width":390,"height":844},ignore_https_errors=True,is_mobile=True,has_touch=True)
            p=await guest.new_page()
            requests=[]
            p.on("request",lambda r:requests.append(r.url))
            await p.goto(BASE+"/"); await p.locator("h1").wait_for(); await p.wait_for_timeout(1800)
            height=await p.evaluate("document.documentElement.scrollHeight")
            direction=await p.evaluate("({lang:document.documentElement.lang,dir:document.documentElement.dir})")
            toggle=p.get_by_role("button",name=re.compile("Urdu|اردو",re.I))
            check("Urdu language switch",await toggle.count()>0, direction)
            if await toggle.count():
                await toggle.first.click()
                check("Urdu RTL document",await p.evaluate("document.documentElement.lang==='ur' && document.documentElement.dir==='rtl'"),await p.evaluate("document.documentElement.outerHTML.slice(0,80)"))
            check("Mobile scene not loaded initially",not any("NetworkScene3D-" in u for u in requests),f"scene requested={any('NetworkScene3D-' in u for u in requests)}")
            check("Mobile homepage <= six 844px screen heights",height<=5064,f"{height}px / 844px = {height/844:.1f} screens")
            bundles=list((Path(__file__).parents[1]/"ui/dist/assets").glob("index-*.js"))
            size=max((i.stat().st_size for i in bundles),default=0)
            check("Initial entry JS <= 300 KiB uncompressed",0<size<=307200,f"{size} bytes; gzip {len(gzip.compress(bundles[0].read_bytes())) if bundles else 0} bytes")
            admin=await wf.signup(b,"coordinator"); await wf.mfa_enroll(admin)
            citizen=await wf.signup(b,"citizen")
            created=await wf.api(admin,"/api/network/workspaces",{"name":"Phase 4 isolated usability fixture","adminSetupCode":"fixture-admin-code"},201)
            wid=created["workspace"]["id"]; root="/api/network/workspaces/"+wid
            async def snap(ctx):return await wf.api(ctx,root)
            async def act(ctx,name,payload={}):
                s=await snap(ctx); w=s["workspace"]
                if w.get("apiVersion")==2:
                    ids={v for v in payload.values() if isinstance(v,str)}
                    if w["member"].get("entityId"):ids.add(w["member"]["entityId"])
                    return await wf.api(ctx,root.replace("/network/","/network/v2/")+"/actions",{"commandId":str(uuid.uuid4()),"action":name,"payload":payload,"expectedVersions":{"config":w["configVersion"],**{k:v for k,v in w["versions"].items() if json.loads(k)[1] in ids}}})
                return await wf.api(ctx,root+"/actions",{"revision":s["revision"],"commandId":str(uuid.uuid4()),"action":name,"payload":payload})
            await act(admin,"pilot.enable")
            hub=(await act(admin,"pilot.hub.create",{"name":"Fixture public hub","zone":"Lyari","placeType":"community-centre"}))["result"]["id"]
            await act(admin,"pilot.hub.review",{"hubId":hub,"decision":"approved","publicAccessConfirmed":True,"reviewReference":"fixture-approval"})
            invitation=(await act(admin,"member.invite",{"role":"citizen"}))["result"]["inviteCode"]
            await wf.api(citizen,root+"/join",{"inviteCode":invitation})
            # QR issuance via actual authorized coordinator UI.
            ap=await admin.new_page();await ap.goto(BASE+"/admin")
            await ap.get_by_role("button",name=re.compile(r"^Pilot controls(?: \d+)?$")).click()
            desk=ap.locator("section").filter(has=ap.get_by_role("heading",name="Assisted intake desk",exact=True))
            await desk.locator("select[name=hub]").select_option(hub)
            await desk.locator("select[name=category]").select_option("ration packs")
            await desk.locator("input[name=quantity]").fill("2")
            await desk.locator("input[name=reference]").fill("phase4-fixture-reference")
            await desk.get_by_role("button",name="Create pending intake").click()
            dialog=ap.get_by_role("dialog")
            await expect(dialog).to_be_visible()
            reference=await dialog.locator("code").inner_text()
            assert re.fullmatch(r"[-a-f0-9]{72}",reference)
            check("Private assisted claim has printable QR",await dialog.get_by_role("button",name=re.compile("Print",re.I)).count()>0,"Print action count="+str(await dialog.get_by_role("button",name=re.compile("Print",re.I)).count()))
            # Proposed fragment format is not sent to the HTTP server.
            requests.clear()
            await p.goto(BASE+"/assisted#network="+wid+"&reference="+reference)
            await p.locator("input[type=password]").wait_for()
            check("QR fragment hydrates and clears address",await p.locator("input[type=password]").input_value()==reference and await p.evaluate("location.hash")=="" and await p.locator("form input").first.input_value()==wid,"fragment remains="+str(bool(await p.evaluate("location.hash")))+", reference filled="+str(bool(await p.locator("input[type=password]").input_value())))
            check("Secret absent from actual HTTP request URLs",not any(reference in u.split("#")[0] for u in requests),"no reference in request path/query")
            # Lost response, server actually commits, then client tries again.
            cp=await citizen.new_page();await cp.goto(BASE+"/portal")
            await cp.get_by_role("button",name=re.compile(r"^Aid requests(?: \d+)?$")).click()
            await cp.locator("select[name=category]").select_option("ration packs")
            await cp.locator("input[name=quantity]").fill("2")
            await cp.locator("select[name=hubId]").select_option(hub)
            path=re.compile(r"/api/network/(?:v2/)?workspaces/[^/]+/actions$")
            sent=[]
            async def lose_first(route):
                data=route.request.post_data_json
                if data.get("action")!="request.create":
                    await route.continue_();return
                sent.append(data)
                if len(sent)==1:
                    response=await route.fetch()
                    assert response.status==200
                    await route.abort("failed")
                else: await route.continue_()
            await cp.route(path,lose_first)
            submit=cp.get_by_role("button",name="Create aid request",exact=True)
            await submit.click();await expect(submit).to_be_enabled()
            count1=len((await snap(citizen))["workspace"]["requests"])
            assert count1==1, count1
            # v1's stale revision blocks an immediate repeat, but normal refresh
            # refreshes the revision while preserving the unsuccessful form.
            if created["workspace"].get("apiVersion")!=2:
                async with cp.expect_response(lambda r: root+"?scope=participant" in r.url and r.request.method=="GET"):
                    await cp.get_by_role("button",name="Refresh workspace").click()
                await cp.wait_for_timeout(400)
            await submit.click();await expect(submit).to_be_enabled()
            count2=len((await snap(citizen))["workspace"]["requests"])
            assert len(sent)==2
            check("Lost response retry uses identical command body",sent[0]==sent[1],"same command ID="+str(sent[0]["commandId"]==sent[1]["commandId"]))
            check("Lost response retry creates only one real request",count2==count1,f"after first commit {count1}; after retry {count2}")
        finally:await b.close()
    print(f"Reproduced failing checks: {len(failures)}",flush=True)
    raise SystemExit(bool(failures))
if __name__=="__main__":asyncio.run(main())
