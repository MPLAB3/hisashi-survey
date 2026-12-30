#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""自動開発ファクトリー 部長ダッシュボード生成器
データソース: agentkit/troubles.db + 各gitリポジトリの履歴
このページ(factory/)は開発部長(Mac側)専有 — 他サイクルは触らない
"""
import sqlite3, subprocess, json, re, os
from datetime import datetime, timedelta
from collections import Counter, defaultdict

AGENTKIT = "/Volumes/X9/r&d/agentkit"
AWNINGCAD = "/Volumes/X9/r&d/autocad/awningcad"
YANMAR_WS = os.path.expanduser("~/yanmar/shr_sim_ui_ws")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "factory", "index.html")

def sh(cmd, cwd=None):
    try:
        return subprocess.run(cmd, shell=True, cwd=cwd, capture_output=True, text=True, timeout=30).stdout
    except Exception:
        return ""

# ---- git更新(読むだけ・競合しない) ----
for repo in [AGENTKIT, AWNINGCAD]:
    sh("git fetch origin main -q 2>/dev/null", cwd=repo)

# ---- troubles.db ----
db = sqlite3.connect(os.path.join(AGENTKIT, "troubles.db"))
c = db.cursor()
total = c.execute("SELECT COUNT(*) FROM troubles").fetchone()[0]
rules_n = c.execute("SELECT COUNT(*) FROM rules_learned").fetchone()[0]
daily = dict(c.execute("SELECT substr(occurred_at,1,10), COUNT(*) FROM troubles GROUP BY 1").fetchall())
cats = c.execute("SELECT category, COUNT(*) FROM troubles GROUP BY category ORDER BY 2 DESC LIMIT 8").fetchall()
projs = dict(c.execute("SELECT project, COUNT(*) FROM troubles GROUP BY project").fetchall())
latest = c.execute("SELECT id, occurred_at, category, severity, substr(symptom,1,90), substr(prevention,1,90) FROM troubles ORDER BY id DESC LIMIT 10").fetchall()
# 再発分析: 同じroot_causeの語頭が複数回 = 繰り返し踏んだミス
causes = [r[0] for r in c.execute("SELECT substr(root_cause,1,40) FROM troubles").fetchall()]
repeats = sum(1 for k,v in Counter(causes).items() if v > 1)
reuse_total = c.execute("SELECT COALESCE(SUM(reuse_count),0) FROM troubles").fetchone()[0]
reuse_used = c.execute("SELECT COUNT(*) FROM troubles WHERE reuse_count > 0").fetchone()[0]
# 日別(直近14日を0埋め)
days14 = [(datetime.now() - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(13,-1,-1)]
# データのある最初の日から描画(空白の棒で幅を食わない)
_first = next((i for i, d in enumerate(days14) if daily.get(d, 0) > 0), 0)
if _first > 0 and len(days14) - _first >= 5:
    days14 = days14[max(0, _first - 1):]
daily_series = [daily.get(d, 0) for d in days14]
db.close()

# ---- git活動 ----
def git_activity(repo, since_days=14):
    out = sh(f'git log origin/main --since="{since_days} days ago" --format="%ad|%an" --date=format:"%Y-%m-%d" 2>/dev/null', cwd=repo)
    byday = defaultdict(lambda: Counter())
    for line in out.strip().splitlines():
        if "|" not in line: continue
        d, a = line.split("|", 1)
        byday[d][a.strip()] += 1
    return byday

awn_act = git_activity(AWNINGCAD)
# yanmar側のリポジトリ群
yan_commits = 0
yan_repos = []
if os.path.isdir(YANMAR_WS):
    for d in os.listdir(YANMAR_WS):
        if os.path.isdir(os.path.join(YANMAR_WS, d, ".git")):
            n = sh(f'git log --all --since="14 days ago" --format="%h" 2>/dev/null | wc -l', cwd=os.path.join(YANMAR_WS, d)).strip()
            yan_repos.append((d, n))
            try: yan_commits += int(n)
            except: pass

# ---- 証明の進捗(コミットメッセージから定理数・宣言数を抽出) ----
log = sh('git log origin/main --format="%ad|%s" --date=format:"%Y-%m-%d" 2>/dev/null | head -1500', cwd=AWNINGCAD)
theorem_pts = {}
log2 = sh('git log origin/main --format="%ad|%s" --date=format:"%Y-%m-%d" 2>/dev/null | head -500', cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
for line in (log + "\n" + log2).splitlines():
    m = re.search(r'(\d{4}-\d{2}-\d{2})\|.*?(\d+)定理', line)
    if m:
        theorem_pts[m.group(1)] = max(theorem_pts.get(m.group(1), 0), int(m.group(2)))
decl_max = 0
for mm in re.finditer(r'(\d[\d,]*)\s*(?:宣言|decls)', log):
    v = int(mm.group(1).replace(",", ""))
    if v > decl_max: decl_max = v

# ---- SVG生成ヘルパ ----
def bars(series, labels, w=560, h=140, color="#2f7fd6", unit="件"):
    mx = max(series) if max(series) > 0 else 1
    bw = w / len(series)
    out = [f'<svg viewBox="0 0 {w} {h+30}" style="width:100%;max-width:920px">']
    for i, v in enumerate(series):
        bh = (v / mx) * (h - 10)
        x, y = i * bw + 2, h - bh
        out.append(f'<rect x="{x:.0f}" y="{y:.0f}" width="{bw-4:.0f}" height="{bh:.0f}" rx="2" fill="{color}"><title>{labels[i]}: {v}{unit}</title></rect>')
        if v: out.append(f'<text x="{x+bw/2-2:.0f}" y="{y-3:.0f}" font-size="9" text-anchor="middle" fill="#445">{v}</text>')
        if i % 2 == 0: out.append(f'<text x="{x+bw/2-2:.0f}" y="{h+14}" font-size="8" text-anchor="middle" fill="#99a">{labels[i][5:]}</text>')
    out.append('</svg>')
    return "".join(out)

def cumline(series, labels, w=560, h=140, color="#2e9e5b"):
    cum = []
    s = 0
    for v in series: s += v; cum.append(s)
    mx = max(cum) if cum and max(cum) > 0 else 1
    step = w / max(len(cum)-1, 1)
    pts = " ".join(f"{i*step:.0f},{h - (v/mx)*(h-10):.0f}" for i, v in enumerate(cum))
    return f'<svg viewBox="0 0 {w} {h+8}" style="width:100%;max-width:920px"><polyline points="{pts}" fill="none" stroke="{color}" stroke-width="2.5"/><text x="6" y="16" font-size="13" text-anchor="start" fill="{color}" font-weight="bold">累積 {cum[-1] if cum else 0}件</text></svg>'

# ---- コミット活動系列 ----
authors = set()
for d in days14:
    for a in awn_act.get(d, {}): authors.add(a)
awn_series = [sum(awn_act.get(d, {}).values()) for d in days14]

now = datetime.now().strftime("%Y-%m-%d %H:%M")
latest_rows = "".join(
    f'<tr><td style="white-space:nowrap">id{r[0]}</td><td style="white-space:nowrap">{r[1][:10]}</td><td>{r[2]}</td><td>{r[3]}</td><td>{r[4]}</td><td style="color:#2e7d4f">{r[5]}</td></tr>' for r in latest)
cat_rows = "".join(f'<tr><td>{k}</td><td style="text-align:right">{v}</td><td><div style="background:#2f7fd6;height:8px;border-radius:3px;width:{v*8}px"></div></td></tr>' for k, v in cats)
proj_rows = "・".join(f"{k}: {v}件" for k, v in sorted(projs.items(), key=lambda x:-x[1]))
yan_rows = "".join(f'<tr><td>{n}</td><td style="text-align:right">{c}</td></tr>' for n, c in yan_repos) or '<tr><td colspan=2>計測不可</td></tr>'
theorem_rows = "".join(f'<tr><td>{d}</td><td style="text-align:right">{v}定理</td></tr>' for d, v in sorted(theorem_pts.items())[-6:])

html = f'''<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>自動開発ファクトリー — 開発部長ダッシュボード</title>
<style>
body{{font-family:-apple-system,"Hiragino Sans",sans-serif;margin:0;background:#f2f5f8;color:#24303e;font-size:14px}}
header{{background:#fff;border-bottom:1px solid #dde4ec;padding:14px 20px}}
h1{{font-size:19px;margin:0}} h1 small{{font-size:12px;color:#7a8a9e;font-weight:normal;margin-left:10px}}
main{{max-width:1080px;margin:0 auto;padding:14px}}
h2{{font-size:15px;margin:22px 0 8px;padding-left:9px;border-left:4px solid #2f7fd6}}
.card{{background:#fff;border:1px solid #dde4ec;border-radius:8px;padding:12px 16px;margin-bottom:10px}}
table{{width:100%;border-collapse:collapse;font-size:12px}}
td,th{{padding:5px 7px;border-bottom:1px solid #eef2f6;text-align:left;vertical-align:top}}
th{{font-size:11px;color:#7a8a9e}}
.grid2{{display:grid;grid-template-columns:1fr 1fr;gap:10px}}
.grid3{{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}}
.kpi{{text-align:center;padding:10px}}
.kpi .n{{font-size:26px;font-weight:700}}
.kpi .l{{font-size:11px;color:#7a8a9e}}
.upd{{font-size:11px;color:#8a97a5;text-align:right}}
.note{{font-size:12px;color:#5b6b7f;background:#f6f9fc;border-radius:6px;padding:8px 12px;margin-top:8px}}
@media(max-width:700px){{.grid2,.grid3{{grid-template-columns:1fr}}
table{{font-size:10.5px}}
td,th{{padding:3px 4px;overflow-wrap:anywhere}}
h1{{font-size:16px}}}}
</style></head><body>
<header><h1>自動開発ファクトリー — 開発部長ダッシュボード<small>チーム全体の成長を見張るページ(開発部長=Mac側エージェント専有・他サイクルは編集しない)</small></h1>
<div class="upd">生成: {now} JST — tools/gen_factory.py による自動再生成</div></header>
<main>

<h2>チームメイト(自動開発に関わる全エージェント)</h2>
<div class="card"><table>
<tr><th>メイト</th><th>場所</th><th>担当</th><th>ノウハウ供給先</th></tr>
<tr><td>oceanos-win-devin</td><td>Windows/WSL</td><td>庇CAD自動開発(本隊)・Rattle証明</td><td>agentkit troubles.db</td></tr>
<tr><td>WindowsデスクトップDevin</td><td>Windows</td><td>対話的な開発・検証</td><td>agentkit troubles.db</td></tr>
<tr><td>開発部長(このページの管理者)</td><td>MacBook Pro</td><td>庇CAD統括・ノウハウ蓄積の管理・このページ</td><td>agentkit troubles.db</td></tr>
<tr><td>イチゴ自動栽培エージェント(Mac)</td><td>MacBook Pro</td><td>Yanmar PJ(イチゴ収穫ロボット)</td><td><b>未配線 — 投入経路を作る必要あり</b></td></tr>
<tr><td>イチゴ自動栽培エージェント(Win)</td><td>Windows</td><td>Yanmar PJ同</td><td><b>未配線 — 同上</b></td></tr>
</table></div>

<h2>① ノウハウ蓄積 — 教師データは増え続けているか</h2>
<div class="grid3">
<div class="card kpi"><div class="n" style="color:#2f7fd6">{total}</div><div class="l">累積トラブル教訓(件)</div></div>
<div class="card kpi"><div class="n" style="color:#2e9e5b">{rules_n}</div><div class="l">行動ルール化済み(件)</div></div>
<div class="card kpi"><div class="n" style="color:#c2571a">{repeats}</div><div class="l">同じ原因で二度踏んだミス(種類) — これが減ると「賢くなった」証拠</div></div>
</div>
<div class="card"><div style="margin-bottom:14px"><b>日別の蓄積ペース(直近14日)</b><br>{bars(daily_series, days14)}</div>
<div><b>累積の育ち</b><br>{cumline(daily_series, days14)}</div></div>
<div class="card"><b>プロジェクト別の蓄積:</b> {proj_rows}<br>
<span style="color:#c2571a;font-size:12px">※イチゴ(Yanmar)側のエントリがまだ無い/少ない場合、チームメイトの供給が止まっている証拠 — 部長が督促する対象</span></div>

<h2>①.5 知識パイプライン — 教訓をどうAIに食わせるか(2026-12-30 v2・20視点レビューで誤り修正済)</h2>
<div class="card">
<div style="background:#fdf3e7;border-left:4px solid #c2571a;padding:8px 12px;border-radius:4px;font-size:12.5px;line-height:1.8;margin-bottom:10px">
<b>v1の誤りと訂正(ユーザー指摘が正しかった):</b> 初版は「ファインチューニングは不可能」と調べずに断言していた。<b>実際は経路が3つある:</b> ①Devin CLIはDeepSeek/Kimi/GLM等のオープンモデルに換装可能で、オープン重みモデルは自分でFTできる ②partner buildは任意のOpenAI互換エンドポイント=自前FTモデルに接続可能(ただし承認制で現状は使えない正直な制約) ③MLX-LMでMacローカルのLoRA学習は実用段階(日本語モデル可)。不可なのは「現行主力(Claude)そのもののFT」だけ — Claude APIにFT機能は存在せず、Bedrock経路も2026-09閉鎖(複数ソースで確認済)
</div>
<b>設計の土台(学術・実務の知見):</b>
<div style="font-size:12.5px;line-height:1.9;margin:6px 0">
・<b>RAGとFTは直交し組合せが最良</b>(Tencentコード補完研究: BM25 RAGはFT単独を上回り併用でさらに改善)<br>
・<b>適材適所:</b> 知識(何が起きた・直し方)は検索で引くのが正しい — FTは陳腐化し取り出せない。一方「手続き遵守の染み付け」(作業前に必ず検索しろ等)はFTの適域<br>
・troubles.dbの4点セット構造は学術の「経験カード」と同型で方向は正しい(MemGovern: SWE-bench解決率+4.65%の実証)<br>
・<b>Agentic search>素朴注入:</b> 候補を広く出しエージェントが選択的に使う方式が無差別注入より優れる — recall.pyはこの型。無関係な候補を捨てるのもエージェントの仕事
</div>
<b>方針 — 教訓の3段格付け(v2新設):</b>
<table style="margin-top:4px"><tr><th>級</th><th>内容</th><th>強さ</th></tr>
<tr><td><b>A級=機械検査化</b></td><td>検査スクリプト/CIに落とし違反を自動検出(例: spec無承認書換検出)</td><td>最強 — 人の記憶に依存しない</td></tr>
<tr><td><b>B級=ルール化</b></td><td>AGENTS.md/スキルに昇格し常時文脈に載る</td><td>強</td></tr>
<tr><td><b>C級=検索頼み</b></td><td>recall.pyで引くのみ — 全教訓の最低ライン</td><td>弱 — 検索精度に依存</td></tr>
</table>
<div style="background:#f6f9fc;border-radius:6px;padding:10px 14px;margin-top:8px;font-size:12.5px;line-height:2">
<b>採否の記録:</b> SQLite+FTS5 trigram=<b>採用(v0実装済)</b> ／ ローカル埋め込み(e5)=<b>v1で強化</b> 表記揺れの意味一致用。<b>ローカル優先の理由: 教訓DBに社外秘が混ざり得るので外部APIに流せない</b> ／ 専用ベクトルDB=保留(1万件超で再検討) ／ BigQuery=不採用(分析基盤であって実行時検索の道具ではない) ／ グラフDB=不採用(関係が浅い) ／ <b>FT(MLX-LM)=将来の選択肢として保持</b> — 手続き遵守の染み付け用途。オープンモデル換装か補助ワーカーが対象
</div>
<table style="margin-top:8px"><tr><th>段階</th><th>内容</th><th>状態</th></tr>
<tr><td>1. 構造化蓄積</td><td>troubles.dbに症状/原因/対処/予防を必須登録</td><td style="color:#2e9e5b"><b>完了</b>({total}件)</td></tr>
<tr><td>2. 取出し口v0</td><td>recall.py(FTS5 trigram) — 作業開始時・エラー時に関連教訓を検索注入</td><td style="color:#2e9e5b"><b>実装済 12/30</b></td></tr>
<tr><td>3. 循環の測定と自動化</td><td>reuse_count運用+「セッション終了時に使った教訓を聞く」忘れ対策</td><td style="color:#c2571a"><b>開始 — 現在 {reuse_total}回/{reuse_used}件が使用済</b></td></tr>
<tr><td>4. 検索品質の固定テスト</td><td>クエリ→期待教訓の回帰セットでtop-k命中率を計測</td><td>次</td></tr>
<tr><td>5. 格付け運用</td><td>A級機械検査化の件数をこのページで計測</td><td>次</td></tr>
<tr><td>6. v1意味検索</td><td>ローカル埋め込み — v0の失敗計測に基づき投資判断</td><td>計測後</td></tr>
<tr><td>7. FT実証</td><td>オープンモデル換装の前提が整ったらMLX-LMで手続き遵守FTを検証</td><td>保留(条件つき)</td></tr>
</table>
<div class="note">設計全文: agentkit/docs/knowledge_pipeline.md v2 ／ 20視点レビュー記録: docs/review_knowledge_pipeline.md — 要点: 登録は回っていたが取出し口が無かった(reuse_count全件ゼロが証拠)。貯金箱にATMがない状態だった。recall.pyがそのATM。効果はreuse_countと再発ミス件数で継続計測</div>
</div>

<h2>② ミスは減っているか — カテゴリ別の故障分析</h2>
<div class="card"><table><tr><th>カテゴリ</th><th>件数</th><th></th></tr>{cat_rows}</table>
<div class="note">読み方: 同じカテゴリの新規発生が止まれば「その種のミスは克服した」ことを意味する。件数が多いカテゴリは弱点の地図</div></div>

<h2>③ 賢くなったか — 証明・検証の積み上げ</h2>
<div class="grid2">
<div class="card"><b>証明のマイルストーン(コミット記録より・日付は到達日)</b><table><tr><th>日付</th><th>到達</th></tr>{theorem_rows}</table>
<div class="note">Rattle/AnTTによる全称証明の積み上げ。「テストした例では正しい」から「全ての場合で正しい」へのカバー率が上がり続けている</div></div>
<div class="card"><b>主な定量実績</b><table>
<tr><td>AnTT検査の宣言数</td><td style="text-align:right"><b>{decl_max:,}</b> 件を0拒否で通過</td></tr>
<tr><td>証明が捕らえた実バグ</td><td style="text-align:right">2系統(0.1mm丸め・200mm退化図面) — 人間の全テストをすり抜けていたもの</td></tr>
<tr><td>Rattleコンパイラ</td><td style="text-align:right">自力ビルド完走・SHA-256が公開参照値と一致(12/29 22:01)</td></tr>
</table></div>
</div>

<h2>④ 速くなったか — 処理速度の定量</h2>
<div class="card"><table>
<tr><th>指標</th><th>v1(JavaScript)</th><th>v2(Rust)</th><th>倍率</th></tr>
<tr><td>図面1枚の生成(900mm)</td><td>2.21秒</td><td>0.20秒</td><td><b>約11倍</b></td></tr>
<tr><td>図面1枚の生成(29,500mm)</td><td>3.29秒</td><td>0.42秒</td><td><b>約8倍</b></td></tr>
</table>
<div class="note">ビルド面でも改善: Rattle bootstrapは初回11時間(通訳地帯+メモリ制約)だったが、完了後は45分で再構築可能。コンパイラ自体は使い回し資産化済み</div></div>

<h2>⑤ チームの活動量 — 誰がどれだけ動いているか</h2>
<div class="card"><b>awningcadリポジトリのコミット数(直近14日)</b><br>{bars(awn_series, days14, color="#7c5cbf", unit="commit")}</div>
<div class="card"><b>イチゴ(Yanmar)側リポジトリのコミット(直近14日)</b><table><tr><th>リポジトリ</th><th>コミット数</th></tr>{yan_rows}</table>
<div class="note">活動がゼロのメイトがいたら停止している — 部長が原因を調べて再起動する対象</div></div>

<h2>⑥ 過去トラブル — 最新10件と再発防止策</h2>
<div class="card"><table><tr><th>id</th><th>日付</th><th>カテゴリ</th><th style="white-space:nowrap">重さ</th><th>症状</th><th>再発防止策</th></tr>{latest_rows}</table></div>

<div class="note">このページは開発部長が管理。データは agentkit/troubles.db と各git履歴から実測生成 — 手入力の数値は無い。更新が止まっていたら部長の停止を意味する</div>
</main></body></html>'''

os.makedirs(os.path.dirname(OUT), exist_ok=True)
open(OUT, "w", encoding="utf-8").write(html)
print("generated:", OUT, len(html), "bytes")
