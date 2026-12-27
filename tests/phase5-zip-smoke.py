#!/usr/bin/env python3
"""Exercise a fresh local running ZIP, not the source launcher or CI fixture.
Uses only synthetic local account and ephemeral DB; never prints secrets.
"""
import hashlib,json,os,pathlib,re,signal,socket,sqlite3,subprocess,sys,tempfile,time,urllib.request,urllib.error,zipfile
archive=pathlib.Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix="madadmesh-zip-audit-") as tmp:
    d=pathlib.Path(tmp)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        z.extractall(d)
    app=next(p for p in d.iterdir() if p.is_dir() and (p/"run-local.mjs").exists())
    with socket.socket() as s:
        s.bind(("127.0.0.1",0)); port=s.getsockname()[1]
    origin=f"http://localhost:{port}"
    env={k:os.environ[k] for k in ("PATH","HOME","TMPDIR","SystemROOT","SystemRoot") if k in os.environ}
    env.update(MADADMESH_LOCAL_PORT=str(port),MADADMESH_LOCAL_DATA=str(d/"state"))
    child=subprocess.Popen(["node","run-local.mjs"],cwd=app,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    def req(path,payload=None,cookie=None):
        headers={"Accept":"text/html,application/json"}
        if payload is not None: headers.update({"Origin":origin,"Content-Type":"application/json"})
        if cookie: headers["Cookie"]=cookie
        data=json.dumps(payload).encode() if payload is not None else None
        r=urllib.request.Request(origin+path,data=data,headers=headers)
        try:
            with urllib.request.urlopen(r,timeout=5) as res: return res.status,res.read().decode(),res.headers
        except urllib.error.HTTPError as err: return err.code,err.read().decode(),err.headers
    try:
        for _ in range(100):
            assert child.poll() is None
            try: req("/api/release");break
            except OSError:time.sleep(.1)
        else: raise RuntimeError("Local launcher did not respond")
        st,body,_=req("/login")
        assert st==200 and 'id="root"' in body and "/assets/" in body
        print("PASS fresh ZIP direct /login serves packaged React")
        st,body,_=req("/api/release")
        assert st==200 and json.loads(body)==json.loads((app/"dist/release.json").read_text())
        print("PASS ZIP API release matches local packaged fingerprint")
        email="phase5-zip-audit@example.test"; password="Synthetic-Local-Audit-Only-123"
        st,_,_=req("/api/auth/register",{"email":email,"password":password,"consent":True})
        assert st==202, st
        st,body,headers=req("/api/auth/login",{"email":email,"password":password})
        assert st==200 and json.loads(body)["account"]["emailVerified"] is False, st
        cookie=headers["Set-Cookie"].split(";")[0]
        st,body,_=req("/__local/inbox")
        assert st==200
        token=re.search(r"/verify#token=([0-9a-f]+)",body).group(1)
        st,body,_=req("/api/auth/verify",{"token":token},cookie)
        assert st==200 and json.loads(body)["emailVerified"] is True,st
        st,body,headers=req("/api/auth/login",{"email":email,"password":password})
        assert st==200 and json.loads(body)["account"]["emailVerified"] is True,st
        cookie=headers["Set-Cookie"].split(";")[0]
        st,body,_=req("/api/auth/session",cookie=cookie)
        assert st==200 and json.loads(body)["authenticated"] is True
        print("PASS synthetic register → captured local verification → verified login → session")
        with sqlite3.connect(d/"state"/"local-network.sqlite") as db:
            assert db.execute("SELECT COUNT(*) FROM app_accounts WHERE email=?",(email,)).fetchone()[0]==1
        print("PASS isolated local SQLite contains synthetic account")
        for path in ("/app.js","/live-app.js","/engine.js","/intake-number-words.js"):
            assert req(path)[0]==404,path
        print("PASS ZIP rejects legacy scripts")
    finally:
        if child.poll() is None:os.killpg(child.pid,signal.SIGTERM)
        child.wait(timeout=10)
