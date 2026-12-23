"""Collect public cross-sectional inputs. Persist only reviewed events, not raw market dumps."""
import io
import json
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path

import httpx
from openpyxl import load_workbook

TZ = timezone(timedelta(hours=8))
OUT = Path("node_modules/.cache/market.json")
ZZ = "https://api.zizizaizai.com/v3"
DC = "https://datacenter-web.eastmoney.com/api/data/v1/get"
HK = "https://datacenter.eastmoney.com/securities/api/data/v1/get"
CONNECT = "https://www.szse.cn/api/report/ShowReport?SHOWTYPE=xlsx&CATALOGID=SGT_GGTBDQD"


def number(x, div=1):
    try:
        n = float(x)/div
        return round(n, 6) if math.isfinite(n) else None
    except (ValueError,TypeError):
        return None


def statements(client, day, hk):
    # Latest available disclosure by security, including previous period during reporting season.
    out = {}
    periods = [f"{year}-{md}" for year in [int(day[:4]),int(day[:4])-1]
               for md in ("12-31","09-30","06-30","03-31") if f"{year}-{md}" < day]
    for period in periods[:3]:
        if hk and period[5:] not in ("06-30","12-31"):
            continue
        date_field = "REPORT_DATE" if hk else "REPORTDATE"
        cols = ("SECURITY_CODE,REPORT_DATE,OPERATE_INCOME_YOY,HOLDER_PROFIT_YOY,ROE_AVG,DEBT_ASSET_RATIO"
                if hk else "SECUCODE,REPORTDATE,WEIGHTAVG_ROE,YSTZ,SJLTZ,NOTICE_DATE,PUBLISHNAME,UPDATE_DATE")
        params = dict(reportName="RPT_HKF10_FN_MAININDICATOR" if hk else "RPT_LICO_FN_CPD",columns=cols,
                      filter=f"({date_field}='{period}')",pageSize=500,sortColumns="SECURITY_CODE" if hk else "SECUCODE",sortTypes=-1)
        def page(n):
            result=client.get(HK if hk else DC,params={**params,"pageNumber":n}).raise_for_status().json()
            if result.get("result") is None and result.get("code") not in (0,9201):
                raise ValueError(str(result)[:150])
            return result.get("result") or {}
        first=page(1)
        for n in range(1,first.get("pages",0)+1):
            for r in (first if n==1 else page(n))["data"]:
                key=r["SECURITY_CODE"]+".HK" if hk else r["SECUCODE"]
                if key in out or (not hk and str(r.get("NOTICE_DATE") or "9999")[:10]>day): continue
                out[key]=dict(reportDate=period,sector=r.get("PUBLISHNAME") or "港股通",
                    roe=number(r.get("ROE_AVG" if hk else "WEIGHTAVG_ROE"),100*int(period[5:7])/12),
                    sales=number(r.get("OPERATE_INCOME_YOY" if hk else "YSTZ"),100),
                    profit=number(r.get("HOLDER_PROFIT_YOY" if hk else "SJLTZ"),100),
                    debt=number(r.get("DEBT_ASSET_RATIO"),100))
        if len(out)>(1800 if hk else 5200): break
    return out


def qt(client, ids):
    out={}
    for i in range(0,len(ids),60):
        batch=ids[i:i+60]
        syms=','.join(s.split('.')[1].lower()+s.split('.')[0] for s in batch)
        try:
            raw=client.get("https://qt.gtimg.cn/q="+syms).raise_for_status().content.decode("gb18030","replace")
        except httpx.HTTPError:
            continue
        for line in raw.splitlines():
            p=line.split("~")
            if len(p)<48: continue
            key=p[2]+"."+p[0][2:4].upper()
            if key not in batch: continue
            stamp=''.join(c for c in p[30] if c.isdigit())
            out[key]=dict(id=key,name=p[1],price=number(p[3]),pe=number(p[39]),pb=number(p[46]),
                          change=number(p[32],100),stamp=stamp,volume=number(p[6]),
                          premium=number(p[77],100) if len(p)>78 and number(p[78]) and number(p[77]) is not None and abs((float(p[3])/float(p[78])-1)*100-float(p[77]))<0.02 else None)
    return out


def collect(client, now):
    day=now.date().isoformat()
    anchors=qt(client,["600519.SH","000001.SZ","920001.BJ","00700.HK","510300.SH","159915.SZ","510880.SH"])
    dates={k[-2:]:v["stamp"][:8] for k,v in anchors.items() if len(v["stamp"])>=8}
    data=client.get(ZZ+"/market/kline/realtime",params={"ts_code":"6*.SH,0*.SZ,3*.SZ,9*.BJ","format":"compact"}).raise_for_status().json()["data"]
    rows={}
    for vals in data["rows"]:
        r=dict(zip(data["columns"],vals))
        key=r["ts_code"]
        rows[key]=dict(id=key,name=r["name"],price=number(r["close"]),pe=number(r["ttm_pe_rate"]),
                        change=number(r["quote_rate"],100),volume=number(r["vol"]))
    if len(rows)<4000: raise ValueError("incomplete market feed")
    with ThreadPoolExecutor(max_workers=3) as ex:
        a=ex.submit(statements,client,day,False)
        h=ex.submit(statements,client,day,True)
        book=load_workbook(io.BytesIO(client.get(CONNECT).raise_for_status().content))
        hkids=[str(r[0]).zfill(5)+".HK" for r in list(book.active.values)[1:] if r[0] and str(r[0]).isdigit()]
        if len(hkids)<300: raise ValueError("incomplete HK directory")
        rows.update(qt(client,hkids))
        fin={**a.result(),**h.result()}
    # Recent reports also cover securities absent from the real-time list (e.g. suspended).
    missing=[k for k in fin if k.endswith((".SH",".SZ",".BJ")) and k not in rows]
    rows.update(qt(client,missing))
    universe=set(rows)|set(missing)|set(hkids)
    count={}
    valid=[]
    ineligible=[]
    for key in sorted(universe):
        market=key[-2:]
        item=rows.get(key)
        stats=count.setdefault(market,dict(total=0,screened=0,halted=0,missing=0,noQuote=0,noReport=0,noPe=0,nonPositive=0,asof=dates.get(market)))
        stats["total"]+=1
        reason=None
        if not item or not item["price"] or item.get("stamp",dates.get(market) or "")[:8]!=day.replace("-",""):
            reason="noQuote"
        elif item["volume"] is None:
            reason="noQuote"
        elif item["volume"]<=0:
            stats["halted"]+=1
            continue
        elif key not in fin or fin[key]["roe"] is None:
            reason="noReport"
        elif item["pe"] is None or item["pe"]==0:
            reason="noPe"
        elif item["pe"]<0:
            reason="nonPositive"
            ineligible.append({**item,**fin[key],"ineligible":True})
        if reason:
            stats["missing"]+=1
            stats[reason]+=1
        else:
            stats["screened"]+=1
            valid.append({**item,**fin[key]})
    return dict(at=now.isoformat(timespec="seconds"),markets=count,rows=valid,anchors=anchors,ineligible=ineligible)


if __name__=="__main__":
    with httpx.Client(timeout=22,follow_redirects=True) as client:
        data=collect(client,datetime.now(TZ))
    print(data["markets"])
    OUT.parent.mkdir(exist_ok=True,parents=True)
    OUT.write_text(json.dumps(data,ensure_ascii=False),encoding="utf8")
