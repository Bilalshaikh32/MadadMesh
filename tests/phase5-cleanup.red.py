#!/usr/bin/env python3
"""Standalone Phase 5 acceptance probes; no production state or network.
Run after building React and the Worker. Copies tracked source and dist to
disposable directories, with no environment secrets, before any mutations.
"""
import contextlib, json, os, pathlib, re, shutil, signal, socket, subprocess, tempfile, time, urllib.request, urllib.error

root = pathlib.Path(__file__).resolve().parents[1]
failures = []
def check(name, ok, evidence):
    print(f"{'PASS' if ok else 'FAIL'} {name}: {evidence}", flush=True)
    if not ok: failures.append(name)
def run(args, cwd, **kw):
    return subprocess.run(args, cwd=cwd, text=True, capture_output=True, **kw)
def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]
def request(url, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, headers={"Accept":"text/html,application/json", **({"Content-Type":"application/json","Origin":url.split("/api/")[0]} if data else {})})
    try:
        with urllib.request.urlopen(req,timeout=3) as response: return response.status,response.read().decode()
    except urllib.error.HTTPError as error: return error.code,error.read().decode()
@contextlib.contextmanager
def launch(args, cwd, p, state):
    env = {k: os.environ[k] for k in ("PATH","HOME","TMPDIR","SYSTEMROOT","SystemRoot") if k in os.environ}
    env.update(PORT=str(p), MADADMESH_LOCAL_PORT=str(p), MADADMESH_LOCAL_DATA=str(state), NODE_ENV="development", MADADMESH_VITE_BACKEND_PORT="5173")
    log = tempfile.TemporaryFile(mode="w+t")
    child = subprocess.Popen(args,cwd=cwd,env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
    try:
        base = f"http://localhost:{p}"
        for _ in range(600):
            if child.poll() is not None:
                log.seek(0)
                diagnostic="\n".join(line for line in log.read().splitlines() if "setup code:" not in line)
                raise RuntimeError(f"launcher exited: {child.returncode}\n{diagnostic[-4000:]}")
            try: request(base+"/"); break
            except (OSError,urllib.error.URLError): time.sleep(.1)
        else: raise RuntimeError("launcher not ready")
        yield base
    finally:
        if child.poll() is None: os.killpg(child.pid,signal.SIGTERM)
        child.wait(timeout=10)
        log.close()
def copy_source(target):
    target.mkdir()
    archive = subprocess.Popen(["git","archive","HEAD"],cwd=root,stdout=subprocess.PIPE)
    subprocess.run(["tar","-xf","-","-C",str(target)],stdin=archive.stdout,check=True)
    archive.stdout.close()
    assert archive.wait()==0
    shutil.copytree(root/"ui/dist",target/"ui/dist")
    shutil.copytree(root/"dist",target/"dist")
    if (root/"ui/node_modules").exists(): (target/"ui/node_modules").symlink_to(root/"ui/node_modules",target_is_directory=True)
    if (root/"node_modules").exists(): (target/"node_modules").symlink_to(root/"node_modules",target_is_directory=True)
with tempfile.TemporaryDirectory(prefix="madadmesh-phase5-red-") as td:
    tmp = pathlib.Path(td)
    source=tmp/"source"
    copy_source(source)
    expected=json.loads((source/"dist/release.json").read_text())
    for cmd in ("dev","start"):
        with launch(["npm","run",cmd],source,port(),tmp/("db-"+cmd)) as base:
            status,body=request(base+"/")
            check(cmd+" root uses React",status==200 and 'id="root"' in body and "/assets/" in body,f"HTTP {status}; legacy app.js={'src=\"app.js\"' in body}")
            st,html=request(base+"/login")
            check(cmd+" direct /login serves React",st==200 and 'id="root"' in html,f"HTTP {st}")
            st,release=request(base+"/api/release")
            try: exact=json.loads(release)==expected
            except ValueError: exact=False
            check(cmd+" release identity",st==200 and exact,f"HTTP {st}; matches packaged fingerprint={exact}")
            st,_=request(base+"/api/auth/register",{"email":f"{cmd}@example.test","password":"Synthetic-Local-Only-123","consent":True})
            check(cmd+" real registration API",st==202,f"HTTP {st}; expected verified signup acceptance (202)")
            st,_=request(base+"/app.js")
            check(cmd+" no public legacy simulation script",st==404,f"HTTP {st}")
    # The second-terminal path documented in ui/README uses Vite's fixed proxy.
    # Refuse to interfere with any server already occupying its upstream port.
    with socket.socket() as upstream:
        upstream.bind(("127.0.0.1",5173))
    with launch(["npm","run","dev"],source,5173,tmp/"db-vite-upstream"):
        vite_port=port()
        with launch(["npm","--prefix","ui","run","dev","--","--port",str(vite_port)],source,vite_port,tmp/"db-vite-unused") as base:
            st,html=request(base+"/login")
            check("Vite direct login HTML",st==200 and 'id="root"' in html,f"HTTP {st}")
            st,body=request(base+"/api/release")
            try: exact=json.loads(body)==expected
            except ValueError: exact=False
            check("Vite proxy reaches actual Worker release",st==200 and exact,f"HTTP {st}; matches packaged fingerprint={exact}")
            st,body=request(base+"/api/auth/session")
            try: ready=json.loads(body).get("ready") is True
            except ValueError: ready=False
            check("Vite proxy reaches ready account service",st==200 and ready,f"HTTP {st}; ready={ready}")
            st,_=request(base+"/api/auth/register",{"email":"vite@example.test","password":"Synthetic-Local-Only-123","consent":True})
            check("Vite same-origin real registration",st==202,f"HTTP {st}")
            for origin in ("https://foreign.example",None):
                headers={"Content-Type":"application/json"}
                if origin: headers["Origin"]=origin
                req=urllib.request.Request(base+"/api/auth/register",data=b'{}',headers=headers)
                try:
                    with urllib.request.urlopen(req,timeout=3) as response: status=response.status
                except urllib.error.HTTPError as error: status=error.code
                check("Vite rejects "+str(origin)+" Origin",status==403,f"HTTP {status}")

    # Refactor only a disposable fixture to legal multiline import syntax.
    code=(source/"worker-runtime.js").read_text()
    before="import {MAX_INTAKE_BYTES,MAX_RESTRICTED_INTAKE_BYTES,intakeStatus,validateIntakeRequest,resolveIntake} from './intake-service.js';"
    after="import {\n MAX_INTAKE_BYTES, MAX_RESTRICTED_INTAKE_BYTES,\n intakeStatus, validateIntakeRequest, resolveIntake\n} from './intake-service.js';"
    assert code.count(before)==1, "Fixture must be adjusted if import layout changes"
    (source/"worker-runtime.js").write_text(code.replace(before,after))
    legal=run(["node","--input-type=module","-e","await import('./worker-runtime.js')"],source)
    assert legal.returncode==0, legal.stderr
    build=run(["npm","run","build:worker"],source)
    # The old packager reports success but emitted import points to a path not packaged.
    emitted=run(["node","--input-type=module","-e","const {default:w}=await import('./dist/server/index.js');const r=await w.fetch(new Request('https://fixture.invalid/api/release'));if(r.status!==200)process.exit(1);"],source)
    error=next((x for x in emitted.stderr.splitlines() if "ERR_MODULE_NOT_FOUND" in x or "SyntaxError:" in x),emitted.stderr.splitlines()[0] if emitted.stderr else "")
    check("valid multiline import bundles and executes",build.returncode==0 and emitted.returncode==0,f"source import={legal.returncode}; build={build.returncode}; artifact execution={emitted.returncode}; {error}")
    # Candidate metadata: distinguish historical live release from development label.
    root_version=json.loads((root/"package.json").read_text())["version"]
    ui_version=json.loads((root/"ui/package.json").read_text())["version"]
    lock=json.loads((root/"ui/package-lock.json").read_text())
    current=re.search(r"\*\*Development candidate:\*\* v(\d+\.\d+\.\d+)",(root/"README.md").read_text()).group(1)
    changelog=re.findall(r"^## (\d+\.\d+\.\d+)",(root/"CHANGELOG.md").read_text(),re.M)[-1]
    check("candidate manifest/lock/README/changelog agree",len({root_version,ui_version,lock["version"],lock["packages"][""]["version"],current,changelog})==1,f"{root_version}, {ui_version}, {current}, {changelog}")
    for name in ("public/PublicSite.tsx","WorkspaceApp.tsx"):
        raw=(root/"ui/src"/name).read_text()
        footer=re.findall(r"MadadMesh v(\d+\.\d+\.\d+) ·",raw)
        check(name+" footer does not contradict candidate",not footer or all(v==root_version for v in footer),f"hardcoded footer={footer}; candidate={root_version}")
print(f"\n{len(failures)} failed: {', '.join(failures)}")
raise SystemExit(1 if failures else 0)
