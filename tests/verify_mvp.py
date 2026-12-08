#!/usr/bin/env python3
"""BL-050 verify: runs app.js calc() through node and checks T01-T06 + static checks."""
import json, math, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
passed = failed = 0

def calc(params):
    code = "const a=require(%s);process.stdout.write(JSON.stringify(a.calc(%s)));" % (
        json.dumps(os.path.join(ROOT, "app.js")), json.dumps(params))
    out = subprocess.run(["node", "-e", code], capture_output=True, encoding="utf-8", check=True).stdout
    return json.loads(out)

def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1; print("PASS", name)
    else:
        failed += 1; print("FAIL", name, detail)

def route(r, rid):
    return next(x for x in r["routes"] if x["id"] == rid)

def has_alert(r, aid):
    return any(a["id"] == aid for a in r["alerts"])

# T01: 毎日 1day vs 2week, 5年, 診察3000円/年
base = dict(years=5, daysPerWeek=7, price1day=2200, boxes2week=8, price2week=2200,
            care2weekMonthly=700, examPerYear=2, examFee=1500)
r = calc(base)
check("T01 boxes1day=25 (ceil(365*2/30))", r["boxes1day"] == 25, r["boxes1day"])
check("T01 1day total", route(r, "1day")["total"] == (25 * 2200 + 3000) * 5, route(r, "1day"))
check("T01 2week total", route(r, "2week")["total"] == (8 * 2200 + 8400 + 3000) * 5, route(r, "2week"))
check("T01 diff 1day-2week", route(r, "1day")["total"] - route(r, "2week")["total"] == (55000 - 26000) * 5)
check("T01 cheapest identified", r["cheapest"]["total"] == min(x["total"] for x in r["routes"]))

# T02: 週2日 -> 1dayが2weekより安い & 逆転アラート
r = calc(dict(base, daysPerWeek=2))
check("T02 1day boxes=7", r["boxes1day"] == 7, r["boxes1day"])
check("T02 1day < 2week", route(r, "1day")["total"] < route(r, "2week")["total"])
check("T02 reversal alert T2", has_alert(r, "T2"))
check("T02 no reversal at daily", not has_alert(calc(base), "T2"))

# T03: 定額制 入会金 + 20日締め警告
r = calc(dict(base, subMonthly=6270, subEntry=3300, years=1))
check("T03 sub total includes entry fee", route(r, "sub")["total"] == 6270 * 12 + 3000 + 3300, route(r, "sub"))
t3 = next(a for a in r["alerts"] if a["id"] == "T3")
check("T03 alert mentions 20日締め & 来店", "20日" in t3["text"] and "来店" in t3["text"])

# T04: 課税所得330万 -> ICL控除 135,000、コンタクトは0
r = calc(dict(base, taxableIncomeMan=330, surgeryType="icl", surgeryPrice=550000))
check("T04 ICL relief 135000", r["medical"]["surgeryRelief"] == 135000, r["medical"])
check("T04 contact relief 0", r["medical"]["contactRelief"] == 0)
check("T04 surgery net 415000", route(r, "surgery")["total"] == 415000, route(r, "surgery"))
check("T04 breakeven finite", r["breakeven1day"] is not None and r["breakeven1day"] > 0)

# T05: 非課税学生 -> 控除0 + 警告
r = calc(dict(base, taxableIncomeMan=0))
check("T05 relief 0", r["medical"]["surgeryRelief"] == 0)
t4 = next(a for a in r["alerts"] if a["id"] == "T4")
check("T05 warn about parent/就職後", "親" in t4["text"] and t4["level"] == "warn")

# T06: 極端値・負数ガード
def sane(r):
    vals = []
    for x in r["routes"]:
        vals += [x["total"], x["annual"], x["perDay"]]
    return all(isinstance(v, (int, float)) and math.isfinite(v) and v >= 0 for v in vals)

zero = calc(dict(years=1, daysPerWeek=1, price1day=0, boxes2week=0, price2week=0, care2weekMonthly=0,
                 subMonthly=0, subEntry=0, examPerYear=0, examFee=0, surgeryPrice=0, taxableIncomeMan=0))
check("T06 all-zero sane", sane(zero), zero["routes"])
check("T06 all-zero breakeven null", zero["breakeven1day"] is None)
for y in (1, 10):
    check("T06 years=%d sane" % y, sane(calc(dict(base, years=y))))
neg = calc(dict(years=-5, daysPerWeek=-3, price1day=-100, boxes2week=-1, price2week="abc",
                care2weekMonthly=None, subMonthly=-1, examFee=-9, surgeryPrice=-1, taxableIncomeMan=-10))
check("T06 negative/garbage inputs sane", sane(neg), neg["routes"])
check("T06 years clamped", neg["params"]["years"] == 1 and neg["params"]["daysPerWeek"] == 1)
over = calc(dict(years=99, daysPerWeek=99))
check("T06 over-range clamped", over["params"]["years"] == 10 and over["params"]["daysPerWeek"] == 7)

# Edge: 店頭定価アラート
check("Edge T1 store price alert", has_alert(calc(dict(base, price1day=3500)), "T1"))
check("Edge no T1 at 2200", not has_alert(calc(base), "T1"))
check("Edge T5 always present", has_alert(calc(base), "T5"))
r = calc(dict(base, taxableIncomeMan=500, surgeryType="lasik", surgeryPrice=220000))
check("Edge lasik 500万 relief (220000-100000)*0.30", r["medical"]["surgeryRelief"] == 36000, r["medical"])

# Static checks
def read(p):
    with open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return f.read()
html, js = read("index.html"), read("app.js")
check("Static key bl050_contact_lens_v1", "bl050_contact_lens_v1" in js)
check("Static 参考目安（2026年12月時点）badge", "参考目安（2026年12月時点）" in html)
check("Static disclaimer 高度管理医療機器", "高度管理医療機器" in html and "税務助言" in html)
check("Static no external http(s) refs", "http://" not in html + js and "https://" not in html + js)
check("Static files exist", all(os.path.exists(os.path.join(ROOT, f)) for f in ("style.css", "app.js", "index.html")))

print("\n%d passed, %d failed" % (passed, failed))
sys.exit(0 if failed == 0 else 1)
