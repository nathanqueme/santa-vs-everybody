#!/usr/bin/env bash
# Runs on Vercel, in dist: puts the page in out/ and tells it where the analytics script is.
# A project without analytics keeps the usual address.
set -euo pipefail
mkdir -p out
cp index.html card.jpg out/
P=$(node -p 'JSON.parse(process.env.VERCEL_OBSERVABILITY_CLIENT_CONFIG || "{}").analytics?.scriptSrc ?? "_vercel/insights/script.js"')
sed -i "s#/_vercel/insights/script.js#/$P#" out/index.html
grep -q "src=./$P" out/index.html
