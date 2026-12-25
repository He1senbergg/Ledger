"""Hermes CLI: read latest cloud file, or update exactly one date with SHA protection."""
import argparse,subprocess,json,urllib.request,urllib.error,uuid,datetime,sys
p=argparse.ArgumentParser();p.add_argument('action',choices=['read','set']);p.add_argument('--date');p.add_argument('--start');p.add_argument('--end');p.add_argument('--type',choices=['auto','work','off']);p.add_argument('--break-minutes',type=int);p.add_argument('--overnight',choices=['yes','no']);p.add_argument('--note');p.add_argument('--expected-version',help='Required for updates; use NEW for a new date. Read first.');a=p.parse_args()
cred=subprocess.run(['git','credential','fill'],input='protocol=https\nhost=github.com\n\n',capture_output=True,text=True,check=True).stdout
token=dict(l.split('=',1) for l in cred.splitlines() if '=' in l)['password']
url='https://api.github.com/repos/He1senbergg/TimeLedger-Data/contents/workhours.json'
def request(body=None):
 req=urllib.request.Request(url,data=None if body is None else json.dumps(body).encode(),headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','Content-Type':'application/json','User-Agent':'WorkLedger-Agent'})
 try:
  with urllib.request.urlopen(req,timeout=30) as r:return json.load(r)
 except urllib.error.HTTPError as e:raise RuntimeError('GitHub '+str(e.code)+': read latest data again; do not overwrite a conflict') from None
import base64
f=request();db=json.loads(base64.b64decode(f['content']));assert db['schema']==1
if a.action=='read':print(json.dumps(db,ensure_ascii=False,indent=2));sys.exit()
if not a.date or not a.expected_version:p.error('set requires --date and --expected-version; read first')
datetime.date.fromisoformat(a.date)
old=db['days'].get(a.date)
if (old or {}).get('version','NEW')!=a.expected_version:raise RuntimeError('This date changed. Read latest and ask user to resolve the differing times.')
r=old.copy() if old else {'type':'auto','start':'','end':'','overnight':False,'breakMinutes':0,'note':''}
for key in ['start','end','type','note']:
 if getattr(a,key) is not None:r[key]=getattr(a,key)
if a.break_minutes is not None:r['breakMinutes']=a.break_minutes
if a.overnight is not None:r['overnight']=a.overnight=='yes'
for key in ['start','end']:
 if r[key]:datetime.datetime.strptime(r[key],'%H:%M')
if not 0<=r['breakMinutes']<=1440:raise ValueError('Invalid break')
if r['start'] and r['end']:
 def mins(t):h,m=map(int,t.split(':'));return h*60+m
 total=mins(r['end'])-mins(r['start'])+1440*r['overnight']-r['breakMinutes']
 if not 0<=total<=1440:raise ValueError('Invalid duration: confirm overnight or break minutes')
r.update(version=str(uuid.uuid4()),updatedAt=datetime.datetime.now(datetime.timezone.utc).isoformat());db['days'][a.date]=r
request({'message':'工时：Hermes 登记 '+a.date,'sha':f['sha'],'content':base64.b64encode((json.dumps(db,ensure_ascii=False,indent=2)+'\n').encode()).decode()})
print(json.dumps({'saved':a.date,'record':r},ensure_ascii=False))
local='/mnt/e/6_工时/WorkLedger-Data'
clean=subprocess.run(['git','-C',local,'status','--porcelain'],capture_output=True,text=True)
if clean.returncode==0 and not clean.stdout.strip():
 result=subprocess.run(['git','-C',local,'pull','--ff-only'],capture_output=True,text=True,timeout=60)
 print('local_sync='+('ok' if result.returncode==0 else 'failed; cloud saved, local needs refresh'))
else:print('local_sync=skipped; working tree is dirty, cloud saved')
