#!/usr/bin/env bash
# Commits data/lockout/ back to main (used by the lockout-snapshot workflow).
git config user.name "Innings snapshot"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
find data/lockout -name "*.tmp" -delete 2>/dev/null
git add -A data/lockout
if git diff --cached --quiet; then echo "Nothing new to save."; exit 0; fi
git commit -q -m "Lockout snapshot $(date -u +%Y-%m-%dT%H:%MZ)"
for i in 1 2 3 4 5; do
  git pull -q --rebase origin main && git push -q origin HEAD:main && exit 0
  sleep 6
done
exit 1
