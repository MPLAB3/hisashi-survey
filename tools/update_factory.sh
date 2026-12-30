#!/bin/bash
# 部長ダッシュボード定期再生成 — データ実測→生成→変化があればpush
set -e
cd /tmp/hisashi-pages
git pull --rebase origin main -q 2>/dev/null || true
python3 tools/gen_factory.py
if ! git diff --quiet factory/index.html 2>/dev/null; then
  git add factory/index.html tools/gen_factory.py
  git commit -q -m "factory: auto-regenerate $(date '+%m-%d %H:%M')

Generated with [Devin](https://devin.ai)

Co-Authored-By: Devin <158243242+devin-ai-integration[bot]@users.noreply.github.com>" || exit 0
  for i in 1 2 3; do
    git fetch origin main -q
    if git rebase origin/main -q 2>/dev/null && git push origin main -q 2>/dev/null; then break; fi
    git rebase --abort 2>/dev/null; sleep 5
  done
fi
