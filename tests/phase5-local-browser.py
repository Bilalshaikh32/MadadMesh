"""Ordinary npm start, isolated real packaged Worker, actual Chromium login.
Not the HTTPS test-fixture entry point. No real email or production credentials.
"""
import asyncio,json,os,pathlib,re,signal,socket,subprocess,tempfile,time,urllib.request,urllib.error
from contextlib import contextmanager
from playwright.async_api import async_playwright,expect
ROOT=pathlib.Path(__file__).resolve().parents[1]
PASSWORD="Local-Evaluation-Only-2026!"
EMAIL="normal-launch@example.test"
@contextmanager
def launch(state,port):
    env={k:os.environ[k] for k in ("PATH","HOME","TMPDIR","SYSTEMROOT","SystemRoot") if k in os.environ}
    env.update(MADADMESH_LOCAL_PORT=str(port),MADADMESH_LOCAL_DATA=str(state))
    proc=subprocess.Popen(["npm","start"],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    base=f"http://localhost:{port}"
    try:
        for _ in range(200):
            assert proc.poll() is None,"normal launcher exited"
            try:
                with urllib.request.urlopen(base+"/api/release",timeout=1) as req: assert req.status==200
                break
            except OSError:time.sleep(.1)
        else:raise RuntimeError("normal launcher not ready")
        yield base
    finally:
        if proc.poll() is None:os.killpg(proc.pid,signal.SIGTERM)
        proc.wait(timeout=10)
def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1",0));return s.getsockname()[1]
async def verified_browser_session(page,context):
    # Use the browser's own secure-context cookie jar on localhost. The
    # separate Playwright API client need not apply Chromium's localhost
    # Secure-cookie exception, so comparing its session is not a browser test.
    await page.wait_for_url(re.compile(r"/portal(?:[/?]|$)"),wait_until="domcontentloaded")
    await page.wait_for_function("""async () => {
        const response=await fetch('/api/auth/session',{cache:'no-store'});
        const session=await response.json();
        return response.ok && session.authenticated === true &&
            session.account?.emailVerified === true;
    }""")
    session=await page.evaluate("async () => await (await fetch('/api/auth/session',{cache:'no-store'})).json()")
    assert session["authenticated"] is True and session["account"]["emailVerified"] is True
    assert session["account"]["id"]
    cookies=await context.cookies()
    cookie=next(c for c in cookies if c["name"]=="__Host-mm_session")
    assert cookie["secure"] and cookie["httpOnly"] and cookie["path"]=="/" and cookie["sameSite"]=="Strict"
    return session

async def main():
    with tempfile.TemporaryDirectory(prefix="madadmesh-normal-launch-") as state:
        port=free_port()
        async with async_playwright() as pw:
            path=os.environ.get("CHROMIUM_PATH")
            browser=await pw.chromium.launch(headless=True,args=["--no-sandbox"],**({"executable_path":path} if path else {}))
            try:
                with launch(state,port) as base:
                    ctx=await browser.new_context(viewport={"width":1280,"height":900})
                    page=await ctx.new_page()
                    release=await (await ctx.request.get(base+"/api/release")).json()
                    assert release==json.loads((ROOT/"dist/release.json").read_text())
                    await page.goto(base+"/")
                    footer=page.locator(".pub-footer-bottom")
                    await expect(footer).to_contain_text("v"+release["version"])
                    await page.get_by_role("button",name="اردو").click()
                    await expect(page.locator("html")).to_have_attribute("dir","rtl")
                    assert release["version"] in await footer.inner_text()
                    await page.get_by_role("button",name="English").click()
                    await page.goto(base+"/login?role=citizen&mode=register")
                    await page.locator("form input[type=email]").wait_for()
                    await page.reload()
                    await page.locator("form input[type=email]").fill(EMAIL)
                    await page.locator("form input[type=password]").nth(0).fill(PASSWORD)
                    await page.locator("form input[type=password]").nth(1).fill(PASSWORD)
                    await page.locator("form input[type=checkbox]").check()
                    await page.get_by_role("button",name="Create account",exact=True).click()
                    await expect(page.get_by_text(re.compile("If registration is available"))).to_be_visible()
                    await page.locator("form input[type=password]").fill(PASSWORD)
                    await page.locator("form").get_by_role("button",name="Sign in",exact=True).click()
                    await expect(page.get_by_role("heading",name="Verify your email address")).to_be_visible()
                    mailbox=await ctx.request.get(base+"/__local/inbox")
                    assert mailbox.status==200
                    token=re.search(r"/verify#token=([a-f0-9]{64})",await mailbox.text()).group(1)
                    await page.goto(base+"/verify#token="+token)
                    await page.get_by_role("button",name="Verify email",exact=True).click()
                    await expect(page.get_by_text("Email verified",exact=True)).to_be_visible()
                    await page.goto(base+"/login?role=citizen")
                    await page.locator("form input[type=email]").fill(EMAIL)
                    await page.locator("form input[type=password]").fill(PASSWORD)
                    await page.locator("form").get_by_role("button",name="Sign in",exact=True).click()
                    session=await verified_browser_session(page,ctx)
                    account_id=session["account"]["id"]
                    for forbidden in ("/app.js","/live-app.js","/engine.js","/intake-number-words.js","/.local-run/local-configuration.json"):
                        assert (await ctx.request.get(base+forbidden)).status==404
                    for origin in (None,"https://foreign.example"):
                        headers={"Origin":origin} if origin else {}
                        assert (await ctx.request.post(base+"/api/auth/login",data={},headers=headers)).status==403
                    assert (await ctx.request.get(base+"/",headers={"Host":"foreign.example"})).status==403
                    await ctx.close()
                    print("PASS: ordinary npm start React direct/reload, EN/Urdu version, browser verified signup and sign-in, deny legacy/origin/host.",flush=True)
                with launch(state,port) as base:
                    ctx=await browser.new_context()
                    page=await ctx.new_page()
                    await page.goto(base+"/login?role=citizen")
                    await page.locator("form input[type=email]").fill(EMAIL)
                    await page.locator("form input[type=password]").fill(PASSWORD)
                    await page.locator("form").get_by_role("button",name="Sign in",exact=True).click()
                    session=await verified_browser_session(page,ctx)
                    assert session["account"]["id"]==account_id and session["account"]["emailVerified"] is True
                    await ctx.close()
                    print("PASS: local SQLite account and original ID survive restart, no seed accounts.",flush=True)
            finally:await browser.close()
if __name__=="__main__":asyncio.run(main())
