"""Isolated compiled-Worker browser workflow: real API, SQLite, fixture email.
Run tests/browser-worker-fixture.mjs after building the Worker. Only loopback.
"""
import asyncio
import json
import base64
import hashlib
import hmac
import struct
import time
import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from playwright.async_api import async_playwright, expect

BASE = os.environ.get("MADADMESH_UI_ORIGIN", "https://127.0.0.1:6287")
assert re.fullmatch(r"https://127\.0\.0\.1:\d+", BASE)
PASSWORD = "fixture-only-password-2026"
API_ONLY = os.environ.get("MADADMESH_API_ONLY") == "1"
def future():
    return (datetime.now(timezone.utc)+timedelta(days=1)).isoformat().replace("+00:00","Z")

async def api(ctx,path,body=None,status=200):
    response=await (ctx.request.get(BASE+path) if body is None else ctx.request.post(BASE+path,data=body,headers={"Origin":BASE}))
    assert response.status==status, (path,response.status,await response.text())
    return await response.json()

class ApiContext:
    def __init__(self, request): self.request=request
class ApiBrowser:
    def __init__(self, pw): self.pw=pw; self.contexts=[]
    async def new_context(self, **kwargs):
        context=await self.pw.request.new_context(ignore_https_errors=True)
        self.contexts.append(context)
        return ApiContext(context)
    async def close(self):
        for ctx in self.contexts: await ctx.dispose()

async def signup(browser,role):
    ctx=await browser.new_context(viewport={"width":1280,"height":900},ignore_https_errors=True)
    email=role+"@example.test"
    # The recipient exercises the real registration, sign-in and verification UI.
    # Other accounts are fixture setup through the same real authentication API.
    if not API_ONLY and role=="citizen":
        page=await ctx.new_page()
        await page.goto(BASE+"/login?role=citizen&mode=register")
        await page.locator("form input[type=email]").fill(email)
        await page.locator("form input[type=password]").nth(0).fill(PASSWORD)
        await page.locator("form input[type=password]").nth(1).fill(PASSWORD)
        await page.locator("form input[type=checkbox]").check()
        await page.get_by_role("button",name="Create account",exact=True).click()
        await expect(page.get_by_text(re.compile("If registration is available"))).to_be_visible()
        await page.locator("form input[type=password]").fill(PASSWORD)
        await page.locator("form").get_by_role("button",name="Sign in",exact=True).click()
        await expect(page.get_by_role("heading",name="Verify your email address")).to_be_visible()
    else:
        await api(ctx,"/api/auth/register",{"email":email,"password":PASSWORD,"consent":True},202)
        await api(ctx,"/api/auth/login",{"email":email,"password":PASSWORD})
    mail=await api(ctx,"/__fixture/mail")
    message=next(m for m in reversed(mail) if m["to"][0]["email"]==email)
    token=re.search(r"#token=([a-f0-9]{64})",message["textContent"]).group(1)
    if not API_ONLY and role=="citizen":
        await page.goto(BASE+"/verify#token="+token)
        await page.get_by_role("button",name="Verify email",exact=True).click()
        await expect(page.get_by_text("Email verified",exact=True)).to_be_visible()
        await page.close()
    else:
        await api(ctx,"/api/auth/verify",{"token":token})
    await api(ctx,"/api/auth/login",{"email":email,"password":PASSWORD})
    return ctx

def totp(secret):
    digest=hmac.new(base64.b32decode(secret),struct.pack(">Q",int(time.time())//30),hashlib.sha1).digest()
    offset=digest[-1]&15
    return "%06d" % ((int.from_bytes(digest[offset:offset+4],"big") & 0x7fffffff)%1000000)

async def mfa_enroll(ctx):
    if API_ONLY:
        info=await api(ctx,"/api/auth/mfa/start",{"password":PASSWORD})
        result=await api(ctx,"/api/auth/mfa/confirm",{"code":totp(info["secret"])})
        assert len(result["recoveryCodes"])==8
    else:
        page=await ctx.new_page()
        await page.goto(BASE+"/admin")
        await page.get_by_label("Current password").fill(PASSWORD)
        await page.get_by_role("button",name="Get setup key").click()
        field=page.get_by_label("Authenticator setup key")
        await expect(field).to_be_visible()
        await page.get_by_label("Authenticator code").fill(totp(await field.input_value()))
        await page.get_by_role("button",name="Confirm authenticator").click()
        await expect(page.get_by_role("heading",name="Save your recovery codes")).to_be_visible()
        await page.get_by_role("checkbox",name="I saved my recovery codes securely.").check()
        await page.get_by_role("button",name="Continue to workspace").click()
        await expect(page.get_by_role("button",name="Create coordinator workspace",exact=True)).to_be_visible()
        await page.close()

async def main():
    async with async_playwright() as pw:
        path=os.environ.get("CHROMIUM_PATH")
        browser=ApiBrowser(pw) if API_ONLY else await pw.chromium.launch(headless=True,args=["--no-sandbox"],**({"executable_path":path} if path else {}))
        try:
            admin=await signup(browser,"coordinator")
            await api(admin,"/api/network/workspaces",{"name":"Unauthorized","adminSetupCode":"fixture-admin-code"},403)
            await mfa_enroll(admin)
            p1=await signup(browser,"provider1")
            p2=await signup(browser,"provider2")
            rider=await signup(browser,"rider")
            citizen=await signup(browser,"citizen")
            created=await api(admin,"/api/network/workspaces",{"name":"Isolated aid workflow","adminSetupCode":"fixture-admin-code"},201)
            wid=created["workspace"]["id"]
            if os.environ.get("MADADMESH_V2_FIXTURE")=="1":assert created["workspace"]["apiVersion"]==2
            root="/api/network/workspaces/"+wid
            async def snapshot(ctx):return await api(ctx,root)
            async def act(ctx,name,payload={},status=200):
                snap=await snapshot(ctx)
                if snap["workspace"].get("apiVersion")==2:
                    w=snap["workspace"];ids={v for v in payload.values() if isinstance(v,str)}
                    if w["member"].get("entityId"):ids.add(w["member"]["entityId"])
                    if name=="stock.set":ids.add(json.dumps([payload.get("providerId"),payload.get("category")],separators=(",",":")))
                    versions={"config":w["configVersion"],**{k:v for k,v in w["versions"].items() if json.loads(k)[1] in ids}}
                    return await api(ctx,root.replace("/network/","/network/v2/")+"/actions",{"expectedVersions":versions,"commandId":str(uuid.uuid4()),"action":name,"payload":payload},status)
                return await api(ctx,root+"/actions",{"revision":snap["revision"],"commandId":str(uuid.uuid4()),"action":name,"payload":payload},status)
            async def join(ctx,role,entity=None):
                invite=(await act(admin,"member.invite",{"role":role,"entityId":entity}))["result"]["inviteCode"]
                await api(ctx,root+"/join",{"inviteCode":invite})
            async def provider(ctx,name,zone):
                pid=(await act(admin,"provider.create",{"name":name,"zone":zone}))["result"]["id"]
                await join(ctx,"provider",pid)
                await act(ctx,"pilot.provider.submit",{"providerId":pid,"organizationType":"charity","organizationName":name,"contactName":"Test contact","contactEmail":"fixture@example.test","evidenceReference":"fixture-evidence"})
                await act(admin,"pilot.provider.review",{"providerId":pid,"decision":"approved","evidenceReviewed":True,"expiresAt":future(),"reviewReference":"fixture-review"})
                await act(ctx,"stock.set",{"providerId":pid,"category":"ration packs","quantity":10,"quality":{"physicallyConfirmed":True,"safeQuantity":10,"condition":"intact","expiryAt":future(),"reference":"fixture-count","batchId":"fixture-batch","sourceReference":"fixture-source"}})
                return pid
            first=await provider(p1,"Fixture provider A","Lyari")
            second=await provider(p2,"Fixture provider B","Saddar")
            rid=(await act(admin,"rider.create",{"name":"Fixture rider","zone":"Lyari"}))["result"]["id"]
            await join(rider,"rider",rid)
            await join(citizen,"citizen")
            hub=(await act(admin,"pilot.hub.create",{"name":"Fixture community centre","zone":"Lyari","placeType":"community-centre"}))["result"]["id"]
            await act(admin,"pilot.hub.review",{"hubId":hub,"decision":"approved","publicAccessConfirmed":True,"reviewReference":"fixture-permission"})
            if os.environ.get("MADADMESH_RESTRICTED_AI_FIXTURE")=="1":
                synthetic="Lyari ration packs quantity 20 at 04:30"
                if API_ONLY:
                    local=await api(admin,"/api/intake",{"text":synthetic,"workspaceId":wid})
                    assert local["source"]=="local" and local["quantity"] is None
                    assert local["geminiPreview"]=="lyari ration packs quantity 20 at 04:30"
                    assert not await api(admin,"/__fixture/ai-calls")
                    payload={"text":synthetic,"workspaceId":wid,"mode":"gemini","approvedPreview":local["geminiPreview"],"previewToken":local["previewToken"],"externalConfirmed":True,"adultProfessionalConfirmed":True}
                    result=await api(admin,"/api/intake",payload)
                    assert result["source"]=="gemini" and result["quantity"]==20 and result["humanReviewRequired"]
                    citizen_result=await api(citizen,"/api/intake",payload)
                    assert citizen_result["source"]=="local" and citizen_result["quantity"] is None
                else:
                    ai=await admin.new_page()
                    await ai.goto(BASE+"/admin")
                    await ai.get_by_role("button",name=re.compile(r"^Aid requests(?: \d+)?$")).click()
                    await ai.get_by_label("Describe aid request").fill(synthetic)
                    await ai.get_by_role("button",name="Extract details").click()
                    await expect(ai.get_by_test_id("gemini-preview")).to_have_text("lyari ration packs quantity 20 at 04:30")
                    send_ai=ai.get_by_role("button",name="Send reviewed preview to Gemini")
                    await expect(send_ai).to_be_disabled()
                    assert not await api(admin,"/__fixture/ai-calls")
                    await ai.get_by_label(re.compile("I am an adult, authorized professional coordinator")).check()
                    await expect(send_ai).to_be_disabled()
                    await ai.get_by_label(re.compile("I reviewed the exact preview")).check()
                    await send_ai.click()
                    await expect(ai.get_by_text(re.compile("Restricted Gemini suggestion"))).to_be_visible()
                    fill=ai.get_by_role("button",name="Fill blank fields from suggestions")
                    await expect(fill).to_be_disabled()
                    await ai.get_by_label(re.compile("I personally checked these suggestions")).check()
                    await fill.click()
                    await expect(ai.locator("input[name=quantity]")).to_have_value("20")
                    await ai.get_by_label("Describe aid request").fill("Lyari mein bees ration packs chahiye")
                    await expect(ai.get_by_test_id("gemini-preview")).to_have_count(0)
                    await ai.get_by_role("button",name="Extract details").click()
                    await expect(ai.get_by_text(re.compile("Source: Local rules"))).to_be_visible()
                    await ai.close()
                    citizen_ai=await citizen.new_page()
                    await citizen_ai.goto(BASE+"/portal")
                    await citizen_ai.get_by_role("button",name=re.compile(r"^Aid requests(?: \d+)?$")).click()
                    await citizen_ai.get_by_label("Describe aid request").fill(synthetic)
                    await citizen_ai.get_by_role("button",name="Extract details").click()
                    await expect(citizen_ai.get_by_text(re.compile("Source: Local rules"))).to_be_visible()
                    await expect(citizen_ai.get_by_test_id("gemini-preview")).to_have_count(0)
                    await citizen_ai.close()
                assert await api(admin,"/__fixture/ai-calls")==["lyari ration packs quantity 20 at 04:30"]
                assert not (await snapshot(admin))["workspace"]["requests"],"AI must not create/approve a request"
                print("PASS: local default, explicit reviewed preview, adult coordinator consent, human field review, citizen restriction and no automatic submission.")
            if API_ONLY:
                request=(await act(citizen,"request.create",{"category":"ration packs","quantity":8,"hubId":hub,"zone":"Lyari"}))["result"]["id"]
                await act(citizen,"request.match",{"requestId":request},403)
                assert not (await snapshot(admin))["workspace"]["allocations"]
                await act(admin,"request.match",{"requestId":request})
            else:
                cp=await citizen.new_page()
                await cp.goto(BASE+"/portal")
                await cp.get_by_role("button",name=re.compile(r"^Aid requests(?: \d+)?$")).click()
                await cp.locator("select[name=category]").select_option("ration packs")
                await cp.locator("input[name=quantity]").fill("8")
                await cp.locator("select[name=hubId]").select_option(hub)
                await cp.get_by_role("button",name="Create aid request").click()
                await expect(cp.get_by_text("Aid request created",exact=True)).to_be_visible()
                request=(await snapshot(citizen))["workspace"]["requests"][0]["id"]
                await expect(cp.get_by_text("Pending coordinator approval",exact=True).first).to_be_visible()
                await expect(cp.get_by_role("button",name="Match available supply")).to_have_count(0)
                assert not (await snapshot(admin))["workspace"]["allocations"]
                ap=await admin.new_page()
                await ap.goto(BASE+"/admin")
                await ap.get_by_role("button",name=re.compile(r"^Aid requests(?: \d+)?$")).click()
                await ap.get_by_role("button",name="Approve and match supply").click()
                await expect(ap.get_by_text("Stock matching completed",exact=True)).to_be_visible()
            initial=(await snapshot(admin))["workspace"]["allocations"][0]
            assert initial["providerId"]==first
            if not API_ONLY:
                ap=await admin.new_page()
                await ap.goto(BASE+"/admin")
                await ap.get_by_role("button",name=re.compile(r"^Reservations(?: \d+)?$")).click()
                await expect(ap.get_by_text("Response policy",exact=True)).to_be_visible()
                await expect(ap.get_by_text(re.compile(r"\d+m \d+s remaining")).first).to_be_visible()
                await ap.get_by_role("spinbutton",name="Provider response (minutes)").fill("20")
                await ap.get_by_role("button",name="Save response windows").click()
                await expect(ap.get_by_text("Response windows saved")).to_be_visible()
            else: await act(admin,"sla.configure",{"providerMinutes":20,"riderMinutes":10})
            # Existing deadlines remain unchanged after policy edits.
            assert (await snapshot(admin))["workspace"]["allocations"][0]["respondBy"]==initial["respondBy"]
            response=await admin.request.post(BASE+"/__fixture/expire-reservations")
            assert response.status==204
            if not API_ONLY:
                await ap.reload()
                await ap.get_by_role("button",name=re.compile(r"^Reservations(?: \d+)?$")).click()
                await expect(ap.get_by_text("Response overdue",exact=True)).to_be_visible()
                await ap.get_by_role("button",name="Process overdue offers").click()
                await expect(ap.get_by_text("Overdue offers processed; check current reservations and missions")).to_be_visible()
            else: await act(admin,"sla.sweep")
            after=(await snapshot(admin))["workspace"]["allocations"]
            assert after[0]["status"]=="cancelled" and after[1]["providerId"]==second and after[1]["status"]=="reserved", (after,first,second)
            if not API_ONLY:
                pp=await p2.new_page()
                await pp.goto(BASE+"/portal")
                await pp.get_by_role("button",name=re.compile(r"^Reservations(?: \d+)?$")).click()
                await pp.get_by_role("button",name="Accept",exact=True).click()
                await expect(pp.get_by_text("Reservation decision saved")).to_be_visible()
            else: await act(p2,"allocation.decide",{"allocationId":after[1]["id"],"accept":True})
            mid=(await act(admin,"mission.dispatch",{"requestId":request,"riderId":rid,"deliveryFeePkr":100}))["result"]["id"]
            if not API_ONLY:
                rp=await rider.new_page()
                await rp.goto(BASE+"/portal")
                await rp.get_by_role("button",name=re.compile(r"^Missions(?: \d+)?$")).click()
                await expect(rp.get_by_text(re.compile(r"\d+m \d+s remaining")).first).to_be_visible()
                await rp.get_by_role("button",name="Accept mission").click()
                await expect(rp.get_by_text("Mission accepted",exact=True)).to_be_visible()
            else: await act(rider,"mission.accept",{"missionId":mid})
            await act(rider,"mission.pickup",{"missionId":mid},409)
            await act(p2,"tracking.providerConfirm",{"missionId":mid,"allocationId":after[1]["id"],"confirmed":True})
            if not API_ONLY:
                await rp.reload()
                await rp.get_by_role("button",name=re.compile(r"^Missions(?: \d+)?$")).click()
                await rp.get_by_role("button",name="Confirm aggregate pickup after provider handoffs").click()
                await expect(rp.get_by_text("Pickup recorded",exact=True)).to_be_visible()
            else: await act(rider,"mission.pickup",{"missionId":mid})
            receipt=(await act(citizen,"delivery.issueCode",{"missionId":mid}))["result"]["deliveryCode"]
            if API_ONLY:
                await act(rider,"delivery.verify",{"missionId":mid,"code":receipt})
            else:
                await rp.reload()
                await rp.get_by_role("button",name=re.compile(r"^Missions(?: \d+)?$")).click()
                await rp.get_by_label("Six-digit recipient code").fill(receipt)
                await rp.get_by_role("button",name="Verify receipt code").click()
                await expect(rp.get_by_text("Delivered",exact=True).first).to_be_visible()
            assert (await snapshot(citizen))["workspace"]["requests"][0]["delivered"]==8
            assert (await snapshot(admin))["workspace"]["requests"][0]["status"]=="delivered"
            print("PASS: verified-account signup, real API and database, controlled hub/provider approval, SLA policy and safe fallback, provider/rider acceptance, custody gate and receipt verification. Mode:", "API only" if API_ONLY else "browser")
        finally:
            await browser.close()
if __name__=="__main__":asyncio.run(main())
