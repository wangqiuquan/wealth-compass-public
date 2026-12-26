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


def hk_profiles(client):
    """Fetch HK industry classification and fiscal year-end day from Eastmoney."""
    out = {}
    params = dict(
        reportName="RPT_HKF10_INFO_ORGPROFILE",
        columns="SECURITY_CODE,BELONG_INDUSTRY,INDUSTRY_TYPE,YEAR_SETTLE_DAY",
        pageSize=500,
        sortColumns="SECURITY_CODE",
        sortTypes=1,
    )
    try:
        first = client.get(HK, params={**params, "pageNumber": 1}).raise_for_status().json().get("result") or {}
        pages = min(first.get("pages", 0), 12)
        for n in range(1, pages + 1):
            res = first if n == 1 else (client.get(HK, params={**params, "pageNumber": n}).raise_for_status().json().get("result") or {})
            for r in res.get("data") or []:
                code = str(r.get("SECURITY_CODE") or "").zfill(5)
                if not code or code == "00000":
                    continue
                ind = r.get("BELONG_INDUSTRY") or r.get("INDUSTRY_TYPE") or ""
                out[code + ".HK"] = dict(
                    sector=ind.strip() if isinstance(ind, str) and ind.strip() else "港股通",
                    fy_end=str(r.get("YEAR_SETTLE_DAY") or "")[:10],
                )
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        print(f"HK profile fetch warning: {exc}")
    return out


def hk_roe_mult(period, row, fy_end=""):
    """Compute annualization factor for HK stocks respecting non-calendar fiscal years."""
    start = str(row.get("START_DATE") or "")[:10]
    end = str(row.get("REPORT_DATE") or period)[:10]
    if len(start) == 10 and len(end) == 10:
        try:
            d0 = datetime.fromisoformat(start)
            d1 = datetime.fromisoformat(end)
            months = round((d1 - d0).days / 30.4375)
            if 2 <= months <= 13:
                return 12.0 / months
        except ValueError:
            pass
    fy = str(row.get("FISCAL_YEAR") or fy_end or "").strip()
    if len(fy) >= 5 and fy[-5:-3].isdigit():
        fy_m = int(fy[-5:-3])
        rep_m = int(period[5:7])
        elapsed = ((rep_m - fy_m + 12) % 12) or 12
        return 12.0 / elapsed
    return 12.0 / int(period[5:7])


def ashare_debt_ratios(client, day, periods):
    """Fetch A-share debt-to-asset ratios from Eastmoney balance sheet summary."""
    out = {}
    for period in periods[:3]:
        params = dict(
            reportName="RPT_DMSK_FN_BALANCE",
            columns="SECUCODE,REPORT_DATE,TOTAL_ASSETS,TOTAL_LIABILITIES,NOTICE_DATE",
            filter=f"(REPORT_DATE='{period}')",
            pageSize=500,
            sortColumns="SECUCODE",
            sortTypes=-1,
        )
        try:
            first = client.get(DC, params={**params, "pageNumber": 1}).raise_for_status().json().get("result") or {}
            for n in range(1, first.get("pages", 0) + 1):
                res = first if n == 1 else (client.get(DC, params={**params, "pageNumber": n}).raise_for_status().json().get("result") or {})
                for r in res.get("data") or []:
                    key = r.get("SECUCODE")
                    if not key or key in out:
                        continue
                    if str(r.get("NOTICE_DATE") or "9999")[:10] > day:
                        continue
                    assets = number(r.get("TOTAL_ASSETS"))
                    liabs = number(r.get("TOTAL_LIABILITIES"))
                    if assets and assets > 0 and liabs is not None and liabs >= 0:
                        out[key] = round(liabs / assets, 6)
        except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
            print(f"A-share balance sheet warning ({period}): {exc}")
        if len(out) > 5200:
            break
    return out


def statements(client, day, hk, hk_meta=None):
    # Latest available disclosure by security, including previous period during reporting season.
    out = {}
    periods = [f"{year}-{md}" for year in [int(day[:4]),int(day[:4])-1]
               for md in ("12-31","09-30","06-30","03-31") if f"{year}-{md}" < day]
    debt_map = {} if hk else ashare_debt_ratios(client, day, periods)
    hk_meta = hk_meta or {}
    for period in periods[:4 if hk else 3]:
        date_field = "REPORT_DATE" if hk else "REPORTDATE"
        cols = ("SECURITY_CODE,REPORT_DATE,START_DATE,FISCAL_YEAR,REPORT_TYPE,OPERATE_INCOME_YOY,HOLDER_PROFIT_YOY,ROE_AVG,ROE_YEARLY,DEBT_ASSET_RATIO"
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
                if hk:
                    meta = hk_meta.get(key, {})
                    roe_yearly = number(r.get("ROE_YEARLY"), 100)
                    roe_avg = number(r.get("ROE_AVG"), 100)
                    if roe_yearly is not None:
                        roe = roe_yearly
                    elif roe_avg is not None:
                        roe = round(roe_avg * hk_roe_mult(period, r, meta.get("fy_end", "")), 6)
                    else:
                        roe = None
                    sector = meta.get("sector") or "港股通"
                    debt = number(r.get("DEBT_ASSET_RATIO"), 100)
                else:
                    sector = r.get("PUBLISHNAME") or "A股"
                    roe = number(r.get("WEIGHTAVG_ROE"), 100 * int(period[5:7]) / 12)
                    debt = debt_map.get(key)
                out[key]=dict(reportDate=period,sector=sector,
                    roe=roe,
                    sales=number(r.get("OPERATE_INCOME_YOY" if hk else "YSTZ"),100),
                    profit=number(r.get("HOLDER_PROFIT_YOY" if hk else "SJLTZ"),100),
                    debt=debt)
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
            price=number(p[3])
            nav=number(p[78]) if len(p)>78 else None
            prem_pct=number(p[77]) if len(p)>77 else None
            premium = (
                round(prem_pct/100, 6)
                if price is not None and nav is not None and nav > 0 and prem_pct is not None
                and abs((price/nav - 1)*100 - prem_pct) < 0.02
                else None
            )
            out[key]=dict(id=key,name=p[1],price=price,pe=number(p[39]),pb=number(p[46]),
                          change=number(p[32],100),stamp=stamp,volume=number(p[6]),
                          premium=premium)
    return out


def verify_zz_freshness(rows, anchors, day):
    """Compare ZZ realtime quotes against Tencent anchors because ZZ omits timestamps."""
    today = day.replace("-", "")
    checked = 0
    matched = 0
    for sym in ("600519.SH", "000001.SZ", "920001.BJ"):
        a = anchors.get(sym)
        z = rows.get(sym)
        if not a or not z or not a.get("price") or not z.get("price"):
            continue
        if str(a.get("stamp") or "")[:8] != today:
            continue
        checked += 1
        px_ok = abs(z["price"] / a["price"] - 1) <= 0.02
        chg_ok = (a.get("change") is None or z.get("change") is None
                  or abs(z["change"] - a["change"]) <= 0.015)
        if px_ok and chg_ok:
            matched += 1
    if checked == 0:
        return True
    return matched >= max(1, (checked + 1) // 2)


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
    zz_fresh = verify_zz_freshness(rows, anchors, day)
    if not zz_fresh:
        print("WARNING: ZZ realtime feed appears stale vs Tencent anchors; excluding ZZ rows for today.")
        for key in list(rows):
            rows[key]["stamp"] = ""
    with ThreadPoolExecutor(max_workers=4) as ex:
        hk_meta_f = ex.submit(hk_profiles, client)
        a=ex.submit(statements,client,day,False)
        book=load_workbook(io.BytesIO(client.get(CONNECT).raise_for_status().content))
        hkids=[str(r[0]).zfill(5)+".HK" for r in list(book.active.values)[1:] if r[0] and str(r[0]).isdigit()]
        if len(hkids)<300: raise ValueError("incomplete HK directory")
        rows.update(qt(client,hkids))
        hk_meta = hk_meta_f.result()
        h=statements(client,day,True,hk_meta)
        fin={**a.result(),**h}
    # Recent reports also cover securities absent from the real-time list (e.g. suspended).
    missing=[k for k in fin if k.endswith((".SH",".SZ",".BJ")) and k not in rows]
    rows.update(qt(client,missing))
    # Note: ZZ compact realtime does not provide MA20; momentum style in research.ts abstains when trend is null.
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
        stamp_day = item.get("stamp", dates.get(market) or "")[:8] if item else ""
        if not item or not item["price"] or stamp_day != day.replace("-",""):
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
    return dict(at=now.isoformat(timespec="seconds"),markets=count,rows=valid,anchors=anchors,ineligible=ineligible,zzFresh=zz_fresh)


if __name__=="__main__":
    with httpx.Client(timeout=22,follow_redirects=True) as client:
        data=collect(client,datetime.now(TZ))
    print(data["markets"])
    OUT.parent.mkdir(exist_ok=True,parents=True)
    OUT.write_text(json.dumps(data,ensure_ascii=False),encoding="utf8")
