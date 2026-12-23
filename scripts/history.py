"""Download time-aligned observations for the research replay. Keep raw series out of Pages."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path
import json
import httpx

ROOT=Path('public/data/research')
CACHE=Path('node_modules/.cache/prices')
TODAY=datetime.now(timezone(timedelta(hours=8))).date().isoformat()


def history(client, key):
    path=CACHE/(key+'.json')
    code, market=key.split('.')
    sym=market.lower()+code
    adjusted=market!='HK' and key not in ('000300.SH','399006.SZ','000015.SH')
    field='hfqday' if adjusted else 'day'
    prev=json.loads(path.read_text()) if path.exists() else {}
    if prev and max(prev)>=TODAY: return True
    result={}
    try:
        for i in range(0,6,2):
            year=int(TODAY[:4])-i
            start=f'{year-1}-01-01'
            end=min(f'{year}-12-31',TODAY)
            url=f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,{start},{end},640,{'hfq' if adjusted else ''}"
            response=client.get(url).raise_for_status().json()['data'].get(sym,{})
            for row in response.get(field,[]):
                if row[0]<=TODAY and float(row[5])>0:
                    result[row[0]]=float(row[2])
        if not result: return False
        path.write_text(json.dumps({**prev,**result}))
        return True
    except (httpx.HTTPError, KeyError, ValueError, TypeError, AttributeError):
        return False


if __name__=='__main__':
    CACHE.mkdir(exist_ok=True,parents=True)
    universe={s['code']+'.'+s['exch'] for s in json.loads(Path('public/data/global-snapshot.json').read_text(encoding='utf8'))['stocks']}
    universe.update(('000300.SH','HSI.HK','399006.SZ','000015.SH','510300.SH','510880.SH','159915.SZ'))
    for file in ROOT.glob('????-??/*.json'):
        data=json.loads(file.read_text(encoding='utf8'))
        universe.update(data['closing'])
        universe.update(e['id'] for e in data['events'] if e['event']=='enter')
    with httpx.Client(timeout=10) as client, ThreadPoolExecutor(4) as pool:
        ok=list(pool.map(lambda key:history(client,key),sorted(universe)))
    print(f'History available {sum(ok)}/{len(ok)}')
