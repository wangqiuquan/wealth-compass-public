"""Collect public cross-sectional inputs. Persist only reviewed events, not raw market dumps."""
import io
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path

import httpx
from openpyxl import load_workbook

TZ = timezone(timedelta(hours=8))
OUT = Path("node_modules/.cache/market.json")
HK_CONNECT_CACHE = Path("data/research-archive/hk-connect-ids.json")
GLOBAL_SNAPSHOT = Path("public/data/global-snapshot.json")
ZZ = "https://api.zizizaizai.com/v3"
DC = "https://datacenter-web.eastmoney.com/api/data/v1/get"
HK = "https://datacenter.eastmoney.com/securities/api/data/v1/get"
CONNECT = "https://www.szse.cn/api/report/ShowReport?SHOWTYPE=xlsx&CATALOGID=SGT_GGTBDQD"
EM_GGT_URLS = (
    "https://push2delay.eastmoney.com/api/qt/clist/get",
    "https://push2.eastmoney.com/api/qt/clist/get",
)
DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
}


def _get_retry(client, url, *, params=None, headers=None, attempts=3, timeout=None):
    """GET with short exponential backoff on transient httpx errors."""
    last_exc = None
    for i in range(max(1, attempts)):
        try:
            kwargs = {}
            if params is not None:
                kwargs["params"] = params
            if headers is not None:
                kwargs["headers"] = headers
            if timeout is not None:
                kwargs["timeout"] = timeout
            return client.get(url, **kwargs).raise_for_status()
        except httpx.HTTPError as exc:
            last_exc = exc
            if i + 1 < attempts:
                time.sleep(0.6 * (2 ** i))
    raise last_exc


def _write_hk_connect_cache(ids, day, source):
    """Atomically persist the latest valid HK Connect code list as a fallback cache."""
    HK_CONNECT_CACHE.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "updated_at": day,
        "source": source,
        "count": len(ids),
        "ids": sorted(set(ids)),
    }
    tmp = HK_CONNECT_CACHE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    tmp.replace(HK_CONNECT_CACHE)


def _load_hk_connect_cache():
    """Load persisted HK Connect code list if present and valid (>= 300 codes)."""
    if not HK_CONNECT_CACHE.exists():
        return [], None
    try:
        data = json.loads(HK_CONNECT_CACHE.read_text(encoding="utf8"))
        ids = sorted({
            str(x).strip().upper()
            for x in (data.get("ids") or [])
            if isinstance(x, str) and x.strip().upper().endswith(".HK")
        })
        if len(ids) >= 300:
            return ids, data.get("updated_at") or "unknown"
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    return [], None


def _fetch_hk_ids_eastmoney(client, base_url):
    """Fetch Southbound HK Connect list from Eastmoney clist with Connection: close."""
    ids = set()
    headers = {**DEFAULT_HEADERS, "Connection": "close"}
    for pn in range(1, 13):
        params = {
            "pn": pn,
            "pz": 100,
            "po": 1,
            "np": 1,
            "fltt": 2,
            "invt": 2,
            "fid": "f12",
            "fs": "b:DLMK0144,b:DLMK0146",
            "fields": "f12",
        }
        resp = _get_retry(client, base_url, params=params, headers=headers, attempts=2, timeout=12)
        diff = ((resp.json().get("data") or {}).get("diff") or [])
        for row in diff:
            code = str((row or {}).get("f12") or "").strip()
            if code.isdigit():
                ids.add(code.zfill(5) + ".HK")
        if len(diff) < 100:
            break
        time.sleep(0.08)
    return sorted(ids)


def _fetch_hk_ids_szse(client):
    """Fetch Southbound HK Connect Excel from SZSE (works reliably inside mainland China)."""
    resp = _get_retry(client, CONNECT, headers=DEFAULT_HEADERS, attempts=2, timeout=12)
    book = load_workbook(io.BytesIO(resp.content))
    return sorted({
        str(r[0]).zfill(5) + ".HK"
        for r in list(book.active.values)[1:]
        if r[0] and str(r[0]).isdigit()
    })


def _fetch_hk_ids_global_fallback():
    """Last-resort minimal HK list from global-snapshot.json so A-share scan keeps running."""
    ids = {"00700.HK"}
    if GLOBAL_SNAPSHOT.exists():
        try:
            snap = json.loads(GLOBAL_SNAPSHOT.read_text(encoding="utf8"))
            for s in snap.get("stocks") or []:
                if s.get("exch") == "HK" and str(s.get("code") or "").isdigit():
                    ids.add(str(s["code"]).zfill(5) + ".HK")
        except (OSError, ValueError, TypeError, AttributeError):
            pass
    return sorted(ids)


def fetch_hk_connect_ids(client, day):
    """Fetch HK Connect eligible stocks with multi-source fallback and persistent cache."""
    # Source 1: Eastmoney Southbound list (push2delay then push2)
    for url in EM_GGT_URLS:
        host = url.split("/")[2]
        try:
            ids = _fetch_hk_ids_eastmoney(client, url)
            if len(ids) >= 300:
                _write_hk_connect_cache(ids, day, f"eastmoney:{host}")
                return ids, f"eastmoney:{host}"
            print(f"HK Connect warning ({host}): incomplete list ({len(ids)})")
        except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError) as exc:
            print(f"HK Connect warning ({host}): {type(exc).__name__}: {exc}")

    # Source 2: SZSE official Excel (often resets TLS from overseas GitHub runners)
    try:
        ids = _fetch_hk_ids_szse(client)
        if len(ids) >= 300:
            _write_hk_connect_cache(ids, day, "szse")
            return ids, "szse"
        print(f"HK Connect warning (szse): incomplete list ({len(ids)})")
    except Exception as exc:
        print(f"HK Connect warning (szse): {type(exc).__name__}: {exc}")

    # Source 3: Committed repository cache
    cached_ids, cached_at = _load_hk_connect_cache()
    if len(cached_ids) >= 300:
        print(
            f"WARNING: Live HK Connect directory unavailable; "
            f"using cached list ({len(cached_ids)} stocks, updated {cached_at})."
        )
        return cached_ids, f"cache:{cached_at}"

    # Final degradation: minimal curated HK list so A-share scanning is never blocked
    minimal_ids = _fetch_hk_ids_global_fallback()
    print(
        f"WARNING: All HK Connect sources and cache unavailable; "
        f"degrading to {len(minimal_ids)} curated HK stocks."
    )
    return minimal_ids, "degraded_minimal"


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
        first = _get_retry(client, HK, params={**params, "pageNumber": 1}).json().get("result") or {}
        pages = min(first.get("pages", 0), 12)
        for n in range(1, pages + 1):
            res = first if n == 1 else (_get_retry(client, HK, params={**params, "pageNumber": n}).json().get("result") or {})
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
            first = _get_retry(client, DC, params={**params, "pageNumber": 1}).json().get("result") or {}
            for n in range(1, first.get("pages", 0) + 1):
                res = first if n == 1 else (_get_retry(client, DC, params={**params, "pageNumber": n}).json().get("result") or {})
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
            result=_get_retry(client, HK if hk else DC,params={**params,"pageNumber":n}).json()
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
            raw=_get_retry(client, "https://qt.gtimg.cn/q="+syms).content.decode("gb18030","replace")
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
    data=_get_retry(client, ZZ+"/market/kline/realtime",params={"ts_code":"6*.SH,0*.SZ,3*.SZ,9*.BJ","format":"compact"}).json()["data"]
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
        hkids, hk_source = fetch_hk_connect_ids(client, day)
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
    return dict(at=now.isoformat(timespec="seconds"),markets=count,rows=valid,anchors=anchors,ineligible=ineligible,zzFresh=zz_fresh,hkListSource=hk_source)


if __name__=="__main__":
    with httpx.Client(timeout=22,follow_redirects=True,headers=DEFAULT_HEADERS) as client:
        data=collect(client,datetime.now(TZ))
    print(data["markets"])
    OUT.parent.mkdir(exist_ok=True,parents=True)
    OUT.write_text(json.dumps(data,ensure_ascii=False),encoding="utf8")
