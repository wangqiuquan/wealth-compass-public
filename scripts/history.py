"""Download time-aligned observations for the research replay. Keep raw series out of Pages."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from pathlib import Path
import json
import time
import httpx

PUB_ROOT = Path('public/data/research')
ARCHIVE_ROOT = Path('data/research-archive')
CACHE = Path('node_modules/.cache/prices')
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ)
TODAY = NOW.date().isoformat()
POST_CLOSE = NOW.strftime('%H:%M') >= '16:15'
INDICES = {'000300.SH', '399006.SZ', '000015.SH', 'HSI.HK'}
DEFAULT_HEADERS = {
    'User-Agent': (
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
        'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    ),
}


def _get_retry(client, url, attempts=2):
    last_exc = None
    for i in range(max(1, attempts)):
        try:
            return client.get(url).raise_for_status()
        except httpx.HTTPError as exc:
            last_exc = exc
            if i + 1 < attempts:
                time.sleep(0.5)
    raise last_exc


def is_cache_final(path, prev):
    if not prev or max(prev) < TODAY:
        return False
    # Never lock an intraday price as the final close before 16:15 BJT.
    try:
        mtime = datetime.fromtimestamp(path.stat().st_mtime, TZ)
        return mtime.date().isoformat() > TODAY or (
            mtime.date().isoformat() == TODAY and mtime.strftime('%H:%M') >= '16:15'
        )
    except OSError:
        return False


def history(client, key):
    path = CACHE / (key + '.json')
    code, market = key.split('.')
    sym = market.lower() + code
    is_index = key in INDICES
    is_hk = market == 'HK'
    adjusted = not is_index
    prev = json.loads(path.read_text(encoding='utf8')) if path.exists() else {}
    if is_cache_final(path, prev):
        return key, True, None
    result = {}
    try:
        for i in range(0, 6, 2):
            year = int(TODAY[:4]) - i
            start = f'{year - 1}-01-01'
            end = min(f'{year}-12-31', TODAY)
            if is_hk and not is_index:
                url = f"https://web.ifzq.gtimg.cn/appstock/app/hkfqkline/get?param={sym},day,{start},{end},640,hfq"
                response = _get_retry(client, url).json()['data'].get(sym, {})
                rows = response.get('hfqday') or response.get('qfqday') or response.get('day') or []
            else:
                fq = 'hfq' if adjusted else ''
                field = 'hfqday' if adjusted else 'day'
                url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={sym},day,{start},{end},640,{fq}"
                response = _get_retry(client, url).json()['data'].get(sym, {})
                rows = response.get(field) or []
            for row in rows:
                if row[0] > TODAY:
                    continue
                close = float(row[2])
                if close <= 0:
                    continue
                if not is_index and len(row) > 5 and float(row[5]) <= 0:
                    continue
                result[row[0]] = close
        if not result:
            return key, False, 'empty_series'
        # Drop stale intraday entry for TODAY if not yet post-close, only storing up to yesterday unless POST_CLOSE
        merged = {**prev, **result}
        if not POST_CLOSE and TODAY in merged and not is_cache_final(path, prev):
            pass  # keep for intraday preview; is_cache_final() ensures it will be refreshed post-close
        path.write_text(json.dumps(merged), encoding='utf8')
        return key, True, None
    except (httpx.HTTPError, KeyError, ValueError, TypeError, AttributeError) as exc:
        return key, False, f"{type(exc).__name__}: {exc}"


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True, parents=True)
    universe = {
        s['code'] + '.' + s['exch']
        for s in json.loads(Path('public/data/global-snapshot.json').read_text(encoding='utf8'))['stocks']
    }
    universe.update(('000300.SH', 'HSI.HK', '399006.SZ', '000015.SH', '510300.SH', '510880.SH', '159915.SZ'))
    for root in (PUB_ROOT, ARCHIVE_ROOT):
        if not root.exists():
            continue
        for file in root.glob('????-??/*.json'):
            data = json.loads(file.read_text(encoding='utf8'))
            universe.update(data.get('closing', {}))
            universe.update(e['id'] for e in data.get('events', []) if e.get('event') == 'enter')
    with httpx.Client(timeout=15, headers=DEFAULT_HEADERS) as client, ThreadPoolExecutor(4) as pool:
        results = list(pool.map(lambda key: history(client, key), sorted(universe)))
    ok_count = sum(1 for _, ok, _ in results if ok)
    failures = [{'id': k, 'error': err} for k, ok, err in results if not ok]
    print(f'History available {ok_count}/{len(results)} (post_close={POST_CLOSE})')
    if failures:
        fail_log = CACHE / '_failures.json'
        fail_log.write_text(json.dumps({'at': NOW.isoformat(), 'failures': failures}, ensure_ascii=False, indent=2), encoding='utf8')
        print(f'Failed ({len(failures)}):', [f['id'] for f in failures[:20]])
