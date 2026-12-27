"""Phase 4 acceptance tests against compiled Worker.
Use a fresh localhost fixture, never a production site.
Each independent check reports observed evidence; nonzero exit on regression.
"""
import asyncio, gzip, importlib.util, json, os, re, uuid, subprocess
from pathlib import Path
from playwright.async_api import async_playwright, expect

spec=importlib.util.spec_from_file_location("workflow",Path(__file__).with_name("browser-workflow-regression.py"))
wf=importlib.util.module_from_spec(spec); spec.loader.exec_module(wf); wf.API_ONLY=True
BASE=wf.BASE
failures=[]
def check(name,condition,evidence):
    print(("PASS" if condition else "FAIL")+": "+name+" — "+str(evidence),flush=True)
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
            initial_urls=list(requests)
            direction=await p.evaluate("({lang:document.documentElement.lang,dir:document.documentElement.dir})")
            toggle=p.get_by_role("button",name=re.compile("Urdu|اردو",re.I))
            check("Urdu language switch",await toggle.count()>0, direction)
            if await toggle.count():
                await toggle.first.click()
                await expect(p.locator('html')).to_have_attribute('lang','ur')
                check("Urdu RTL document",await p.evaluate("document.documentElement.lang==='ur' && document.documentElement.dir==='rtl'"),await p.evaluate("document.documentElement.outerHTML.slice(0,80)"))
                await expect(p.get_by_role("link",name="ضروری امداد کی درخواست")).to_be_visible()
                await p.reload();await expect(p.locator('html')).to_have_attribute('lang','ur')
                await p.get_by_role("button",name="English").click();await expect(p.get_by_role("link",name="Request essential aid")).to_be_visible()
            check("Mobile scene not loaded initially",not any("NetworkScene3D-" in u for u in requests),f"scene requested={any('NetworkScene3D-' in u for u in requests)}")
            check("Mobile homepage <= six 844px screen heights",height<=5064,f"{height}px / 844px = {height/844:.1f} screens")
            bundles=list((Path(__file__).parents[1]/"ui/dist/assets").glob("index-*.js"))
            size=max((i.stat().st_size for i in bundles),default=0)
            check("Initial entry JS <= 300 KiB uncompressed",0<size<=307200,f"{size} bytes; gzip {len(gzip.compress(bundles[0].read_bytes())) if bundles else 0} bytes")
            loaded={u.split('/')[-1] for u in initial_urls if '/assets/' in u and u.endswith('.js')}
            raw=sum((Path(__file__).parents[1]/"ui/dist/assets"/name).stat().st_size for name in loaded)
            check("Initial guest total JS <= 300 KiB raw",raw<=307200,f"{raw} bytes across {len(loaded)} chunks")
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
            version=(await wf.api(admin,"/api/release"))["version"]
            await expect(ap.locator(".mm-footer")).to_contain_text("v"+version)
            await ap.get_by_role("button",name="اردو").click()
            await expect(ap.locator("html")).to_have_attribute("dir","rtl")
            assert version in await ap.locator(".mm-footer").inner_text()
            await ap.get_by_role("button",name="English").click()
            await expect(ap.locator(".mm-footer")).to_contain_text("v"+version)
            print("PASS: private workspace footer in English and Urdu matches Worker release.",flush=True)

            await ap.get_by_role("button",name=re.compile(r"^Pilot controls(?: \d+)?$")).click()
            desk=ap.locator("section").filter(has=ap.get_by_role("heading",name="Assisted intake desk",exact=True))
            await desk.locator("select[name=hub]").select_option(hub)
            await desk.locator("select[name=category]").select_option("ration packs")
            await desk.locator("input[name=quantity]").fill("2")
            await desk.locator("input[name=reference]").fill("phase4-fixture-reference")
            await desk.get_by_role("button",name="Create pending intake").click()
            dialog=ap.get_by_role("dialog")
            await expect(dialog).to_be_visible()
            reference=await dialog.locator(".mm-secret-code").inner_text()
            assert re.fullmatch(r"[-a-f0-9]{72}",reference)
            await expect(dialog.get_by_role("button",name=re.compile("Print",re.I))).to_be_visible()
            await expect(dialog.locator("img")).to_be_visible()
            image=await dialog.locator("img").get_attribute("src")
            assert image.startswith("data:image/png;base64,")
            decoded=subprocess.run(["node",str(Path(__file__).with_name("decode-assisted-qr.mjs"))],input=image,text=True,capture_output=True,check=True).stdout
            assert decoded==BASE+"/assisted#network="+wid+"&reference="+reference
            await ap.emulate_media(media="print")
            await expect(dialog.locator(".mm-ticket-print")).to_be_visible()
            await expect(ap.locator("#root")).to_be_hidden()
            await ap.emulate_media(media="screen")
            check("Private assisted claim has printable QR",await dialog.get_by_role("button",name=re.compile("Print",re.I)).count()>0,"Print action count="+str(await dialog.get_by_role("button",name=re.compile("Print",re.I)).count()))
            # Proposed fragment format is not sent to the HTTP server.
            requests.clear()
            await p.goto(decoded)
            await p.locator("input[type=password]").wait_for()
            check("QR fragment hydrates and clears address",await p.locator("input[type=password]").input_value()==reference and await p.evaluate("location.hash")=="" and await p.locator("form input").first.input_value()==wid,"fragment remains="+str(bool(await p.evaluate("location.hash")))+", reference filled="+str(bool(await p.locator("input[type=password]").input_value())))
            check("Secret absent from actual HTTP request URLs",not any(reference in u.split("#")[0] for u in requests),"no reference in request path/query")
            await p.get_by_role("button",name="Check request").click()
            await expect(p.get_by_role("button",name="Activate my aid request")).to_be_visible()
            assert not (await snap(admin))["workspace"]["requests"], "QR lookup must not activate"
            await p.get_by_role("button",name="Clear private information").click()
            await expect(p.locator("input[type=password]")).to_have_value("")
            assert await p.evaluate("!JSON.stringify(localStorage).includes("+json.dumps(reference)+") && !JSON.stringify(sessionStorage).includes("+json.dumps(reference)+")")
            # Lost response, server actually commits, then client tries again.
            cp=await citizen.new_page();await cp.goto(BASE+"/portal")
            await cp.get_by_role("button",name=re.compile(r"^Aid requests(?: \d+)?$")).click()
            await cp.locator("select[name=category]").select_option("ration packs")
            await cp.locator("input[name=quantity]").fill("2")
            await cp.locator("form").filter(has=cp.get_by_role("button",name="Create aid request",exact=True)).locator("select[name=hubId]").select_option(hub)
            await cp.get_by_role("button",name="اردو").click()
            await expect(cp.locator("html")).to_have_attribute("dir","rtl")
            await expect(cp.get_by_role("button",name="امدادی درخواست بنائیں")).to_be_visible()
            await expect(cp.locator("input[name=quantity]")).to_have_value("2")
            await cp.get_by_role("button",name="English").click()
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
            await submit.click();await expect(cp.get_by_role("button",name="Check original action status")).to_be_visible()
            count1=len((await snap(citizen))["workspace"]["requests"])
            assert count1==1, count1
            # v1's stale revision blocks an immediate repeat, but normal refresh
            # refreshes the revision while preserving the unsuccessful form.
            if created["workspace"].get("apiVersion")!=2:
                async with cp.expect_response(lambda r: root+"?scope=participant" in r.url and r.request.method=="GET"):
                    await cp.get_by_role("button",name="Refresh workspace").click()
                await cp.wait_for_timeout(400)
            await submit.click();await expect(cp.locator("input[name=quantity]")).to_have_value("")
            count2=len((await snap(citizen))["workspace"]["requests"])
            assert len(sent)==2
            await expect(cp.get_by_role("button",name="Check original action status")).to_have_count(0)
            check("Lost response retry uses identical command body",sent[0]==sent[1],"same command ID="+str(sent[0]["commandId"]==sent[1]["commandId"]))
            check("Lost response retry creates only one real request",count2==count1,f"after first commit {count1}; after retry {count2}")
            command_id=sent[0]["commandId"]
            own=await wf.api(citizen,root+"/command-status/"+command_id)
            other=await wf.api(admin,root+"/command-status/"+command_id)
            assert own=={"outcome":"committed","secretNotReplayable":False}
            assert other=={"outcome":"unknown","secretNotReplayable":False}
            # An action whose first request never reached server remains retryable.
            await cp.unroute(path,lose_first)
            await cp.locator("select[name=category]").select_option("ration packs")
            await cp.locator("input[name=quantity]").fill("2")
            await cp.locator("form").filter(has=cp.get_by_role("button",name="Create aid request",exact=True)).locator("select[name=hubId]").select_option(hub)
            retry=[]
            async def never_reached(route):
                data=route.request.post_data_json
                if data.get("action")!="request.create":
                    await route.continue_();return
                retry.append(data)
                if len(retry)==1:await route.abort("failed")
                else:await route.continue_()
            await cp.route(path,never_reached)
            await submit.click();await expect(cp.get_by_role("button",name="Check original action status")).to_be_visible()
            assert len((await snap(citizen))["workspace"]["requests"])==1
            await submit.click();await expect(cp.locator("input[name=quantity]")).to_have_value("")
            assert retry[0]==retry[1] and len((await snap(citizen))["workspace"]["requests"])==2
            await cp.unroute(path,never_reached)
            # Lost committed response followed by a full reload. Marker-only
            # reconciliation must not transmit payloads or create a new request.
            await cp.locator("select[name=category]").select_option("ration packs")
            await cp.locator("input[name=quantity]").fill("2")
            await cp.locator("form").filter(has=cp.get_by_role("button",name="Create aid request",exact=True)).locator("select[name=hubId]").select_option(hub)
            async def last_lost(route):
                response=await route.fetch();assert response.status==200
                await route.abort("failed")
            await cp.route(path,last_lost)
            await submit.click();await expect(cp.get_by_role("button",name="Check original action status")).to_be_visible()
            assert len((await snap(citizen))["workspace"]["requests"])==3
            marker=await cp.evaluate("Object.entries(localStorage).find(([k])=>k.startsWith('madadmesh.pending-command.'))?.[1]")
            assert set(json.loads(marker))=={"id","workspaceId","memberId","action","preparedAt"}
            await cp.unroute(path,last_lost);await cp.reload()
            await cp.get_by_role("button",name="Check original action status").click()
            for _ in range(50):
                if not await cp.evaluate("Object.keys(localStorage).some(k=>k.startsWith('madadmesh.pending-command.'))"):break
                await cp.wait_for_timeout(100)
            assert not await cp.evaluate("Object.keys(localStorage).some(k=>k.startsWith('madadmesh.pending-command.'))")
            await expect(cp.get_by_role("button",name="Check original action status")).to_have_count(0)
            assert len((await snap(citizen))["workspace"]["requests"])==3
            print("PASS: non-committed retry, reload reconciliation, actor-scoped command receipt, marker-only storage, decoded QR and print isolation.",flush=True)
            # All six role landing panels are genuinely authorized by backend.
            # The normalized-mode run covers the same React components used in v1.
            if created["workspace"].get("apiVersion")==2:
                await ap.get_by_role("dialog").get_by_role("button",name="Done",exact=True).click()
                await ap.get_by_role("button",name="اردو").click()
                await expect(ap.locator("html")).to_have_attribute("dir","rtl")
                await ap.get_by_role("button",name=re.compile(r"^جائزہ$")).click()
                await expect(ap.get_by_text("رابطہ کار انتظامی مرکز",exact=True)).to_be_visible()
                await cp.get_by_role("button",name="اردو").click()
                await expect(cp.locator("html")).to_have_attribute("dir","rtl")
                await expect(cp.get_by_text("ذاتی امدادی ورک اسپیس",exact=True)).to_be_visible()
                for role,heading in [("provider","اسٹاک اور ریزرویشن ورک اسپیس"),("rider","ترسیلی مشن ورک اسپیس"),("sponsor","شفاف تعاون ورک اسپیس"),("observer","صرف مطالعہ شفافیت ورک اسپیس")]:
                    participant=await wf.signup(b,role)
                    entity=None
                    if role in ("provider","rider"):
                        entity=(await act(admin,role+".create",{"name":"Fixture "+role,"zone":"Lyari"}))["result"]["id"]
                    invite_payload={"role":role}
                    if entity:invite_payload["entityId"]=entity
                    code=(await act(admin,"member.invite",invite_payload))["result"]["inviteCode"]
                    await wf.api(participant,root+"/join",{"inviteCode":code})
                    panel=await participant.new_page();await panel.goto(BASE+"/portal")
                    await panel.get_by_role("button",name="اردو").click()
                    await expect(panel.locator("html")).to_have_attribute("dir","rtl")
                    await expect(panel.get_by_text(heading,exact=True)).to_be_visible()
                    assert (await panel.evaluate("document.documentElement.scrollWidth"))<=1280
                    await participant.close()
                print("PASS: authenticated Urdu RTL overview for all six roles.",flush=True)
        finally:await b.close()
    print(f"Failed checks: {len(failures)}",flush=True)
    raise SystemExit(bool(failures))
if __name__=="__main__":asyncio.run(main())
