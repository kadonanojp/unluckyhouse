#!/usr/bin/env python3
"""
臺灣凶宅搜查檔案｜每週一全國新聞路段自動爬蟲與地理編碼腳本
零外部套件依賴（僅使用 Python 3 標準函式庫），可直接搭配 GitHub Actions 每週一自動執行。

用法：
  python3 automation/weekly_news_crawler.py            # 抓取最新新聞並合併至 data/weekly_cases.json
  python3 automation/weekly_news_crawler.py --dry-run  # 僅測試解析不寫檔
"""

import argparse
import datetime
import hashlib
import json
import pathlib
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

BASE_DIR = pathlib.Path(__file__).resolve().parent.parent
DATA_FILE = BASE_DIR / "data" / "weekly_cases.json"

RSS_QUERIES = [
    "台灣 (住宅 OR 公寓 OR 大樓 OR 民宅) (火警 OR 大火 OR 縱火 OR 惡火) when:14d",
    "台灣 (社區 OR 住宅 OR 套房) (命案 OR 陳屍 OR 墜樓 OR 凶宅判決) when:14d",
]

COUNTY_ALIASES = [
    ("臺北市", "臺北市"), ("台北市", "臺北市"), ("北市", "臺北市"), ("台北", "臺北市"),
    ("新北市", "新北市"), ("新北", "新北市"),
    ("桃園市", "桃園市"), ("桃園", "桃園市"),
    ("臺中市", "臺中市"), ("台中市", "臺中市"), ("中市", "臺中市"), ("台中", "臺中市"),
    ("臺南市", "臺南市"), ("台南市", "臺南市"), ("南市", "臺南市"), ("台南", "臺南市"),
    ("高雄市", "高雄市"), ("高市", "高雄市"), ("高雄", "高雄市"),
    ("基隆市", "基隆市"), ("基隆", "基隆市"),
    ("新竹市", "新竹市"), ("新竹縣", "新竹縣"), ("新竹", "新竹市"),
    ("苗栗縣", "苗栗縣"), ("苗栗", "苗栗縣"),
    ("彰化縣", "彰化縣"), ("彰化", "彰化縣"),
    ("南投縣", "南投縣"), ("南投", "南投縣"),
    ("雲林縣", "雲林縣"), ("雲林", "雲林縣"),
    ("嘉義市", "嘉義市"), ("嘉義縣", "嘉義縣"), ("嘉義", "嘉義市"),
    ("屏東縣", "屏東縣"), ("屏東", "屏東縣"),
    ("宜蘭縣", "宜蘭縣"), ("宜蘭", "宜蘭縣"),
    ("花蓮縣", "花蓮縣"), ("花蓮", "花蓮縣"),
    ("臺東縣", "臺東縣"), ("台東", "臺東縣"),
]

DIST_RE = re.compile(
    r"(?:彰化市|員林市|斗六市|竹北市|頭份市|苗栗市|南投市|太保市|朴子市|屏東市|宜蘭市|花蓮市|臺東市|台東市|馬公市|[\u4e00-\u9fa5]{1,2}[區鄉鎮])"
)
STREET_RE = re.compile(
    r"([^\s區鄉鎮市縣，。、「」『』（）()／/:：]{2,6}(?:大道|路|街)(?:[一二三四五六七八九十\d]+段)?(?:[\d一二三四五六七八九十]+巷)?)"
)


def parse_taiwan_street(title: str) -> dict:
    county = ""
    rest = title
    for alias, canonical in COUNTY_ALIASES:
        if alias in title:
            county = canonical
            rest = title.replace(alias, " ", 1)
            break

    dm = DIST_RE.search(rest)
    district = dm.group(0) if dm else ""
    if district:
        rest = rest.replace(district, " ", 1)

    sm = STREET_RE.search(rest)
    street = sm.group(1) if sm else ""

    category = "新聞路段警戒"
    severity = 3
    if re.search(r"火警|大火|縱火|惡火|起火|爆炸", title):
        category = "重大火災"
        severity = 4 if re.search(r"死|亡|喪命|罹難|OHCA", title) else 3
    elif re.search(r"命案|陳屍|殺|雙亡|屍", title):
        category = "命案／陳屍"
        severity = 4
    elif re.search(r"墜樓|墜落", title):
        category = "墜樓／其他"
        severity = 3
    elif re.search(r"判決|判賠|求償", title):
        category = "民事凶宅求償"
        severity = 3

    return {
        "county": county,
        "district": district,
        "street": street,
        "category": category,
        "severity": severity,
    }


def geocode_nominatim(county: str, district: str, street: str):
    q = " ".join(p for p in (county, district, street) if p)
    if not q:
        return None
    url = (
        "https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&q="
        + urllib.parse.quote(q)
    )
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "TaiwanUnluckyHouseRadar/1.0 (MondayWeeklyCrawler)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data:
                return float(data[0]["lat"]), float(data[0]["lon"])
    except Exception:
        return None
    return None


def fetch_rss_items(query: str) -> list:
    url = (
        "https://news.google.com/rss/search?q="
        + urllib.parse.quote(query)
        + "&hl=zh-TW&gl=TW&ceid=TW:zh-Hant"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        xml_bytes = resp.read()
    root = ET.fromstring(xml_bytes)
    items = []
    for node in root.findall("./channel/item"):
        raw_title = (node.findtext("title") or "").strip()
        title = re.sub(r"\s+-\s+[^-]+$", "", raw_title).strip()
        link = (node.findtext("link") or "").strip()
        pub_raw = (node.findtext("pubDate") or "").strip()
        source = (node.findtext("source") or "Google 新聞").strip()
        try:
            dt = parsedate_to_datetime(pub_raw)
            date_str = dt.strftime("%Y-%m-%d")
        except Exception:
            date_str = datetime.date.today().isoformat()
        items.append({"title": title, "link": link, "date": date_str, "source": source})
    return items


def main():
    parser = argparse.ArgumentParser(description="每週一自動更新台灣新聞路段警戒資料庫")
    parser.add_argument("--dry-run", action="store_true", help="僅列印解析結果，不寫入檔案")
    parser.add_argument("--max-new", type=int, default=25, help="每次最多新增筆數")
    args = parser.parse_args()

    payload = {"updatedAt": "", "schedule": "Every Monday 09:00 Asia/Taipei (UTC+8)", "cases": []}
    if DATA_FILE.exists():
        payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))

    existing_cases = payload.get("cases", [])
    existing_titles = {c.get("title", "").strip() for c in existing_cases}

    added = []
    for query in RSS_QUERIES:
        try:
            items = fetch_rss_items(query)
        except Exception as exc:
            print(f"[WARN] RSS 抓取失敗 ({query}): {exc}")
            continue

        for item in items:
            if len(added) >= args.max_new:
                break
            title = item["title"]
            if not title or title in existing_titles:
                continue

            parsed = parse_taiwan_street(title)
            if not parsed["county"] or (not parsed["district"] and not parsed["street"]):
                continue

            coords = geocode_nominatim(parsed["county"], parsed["district"], parsed["street"])
            time.sleep(1.1)  # OpenStreetMap Nominatim polite rate limit
            if not coords:
                continue

            loc_label = f"{parsed['county']}{parsed['district']}{parsed['street']}"
            cid = "auto-" + hashlib.md5(title.encode("utf-8")).hexdigest()[:10]
            record = {
                "id": cid,
                "region": "TW",
                "date": item["date"],
                "county": parsed["county"],
                "district": parsed["district"],
                "street": parsed["street"],
                "location": loc_label,
                "category": parsed["category"],
                "title": title,
                "summary": f"每週一自動同步自 {item['source']}。僅標示新聞報導之【{loc_label}】警戒路段，非指特定門牌。",
                "source": f"{item['source']} (每週自動同步)",
                "url": item["link"],
                "lat": round(coords[0], 6),
                "lng": round(coords[1], 6),
                "severity": parsed["severity"],
                "zoneType": "street",
                "alertRadius": 380 if parsed["street"] else 600,
            }
            added.append(record)
            existing_titles.add(title)
            print(f"[NEW] {record['date']} | {loc_label} | {title}")

    if args.dry_run:
        print(f"Dry run 完成，共解析到 {len(added)} 筆可加入的新聞路段警戒。")
        return

    payload["updatedAt"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload["cases"] = added + existing_cases
    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"✅ 已更新 {DATA_FILE}：新增 {len(added)} 筆，總計 {len(payload['cases'])} 筆。")


if __name__ == "__main__":
    main()
