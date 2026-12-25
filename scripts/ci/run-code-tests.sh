#!/usr/bin/env bash

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${repo_root}"

. "${repo_root}/scripts/ci/setup-node20.sh"

reports_root="${repo_root}/reports"
frontend_report_dir="${reports_root}/frontend"
frontend_workspace_report_dir="${repo_root}/frontend/reports"

rm -rf "${frontend_report_dir}" "${frontend_workspace_report_dir}"
mkdir -p "${frontend_report_dir}" "${frontend_workspace_report_dir}"

export CI=true

npm ci
npm run test:ci

go_status="skipped (go not installed on runner)"
if command -v go >/dev/null 2>&1; then
  for mod in pkg api realtime worker; do
    (cd "${repo_root}/${mod}" && go vet ./... && go test -cover ./...)
  done
  go_status="passed (pkg, api, realtime, worker)"
fi

rust_status="skipped (cargo not installed on runner)"
if command -v cargo >/dev/null 2>&1; then
  (cd "${repo_root}/codec-rust" && cargo test --locked)
  rust_status="passed (codec-rust)"
fi

if [[ -d "${repo_root}/frontend/coverage" ]]; then
  mkdir -p "${frontend_report_dir}/coverage"
  cp -R "${repo_root}/frontend/coverage/." "${frontend_report_dir}/coverage/"
fi

if [[ -f "${repo_root}/frontend/reports/frontend-junit.xml" ]]; then
  cp "${repo_root}/frontend/reports/frontend-junit.xml" "${frontend_report_dir}/junit.xml"
fi

cat <<EOF > "${reports_root}/code-level-tests-summary.txt"
Node: $(node -v)
NPM: $(npm -v)
Frontend JUnit: ${frontend_report_dir}/junit.xml
Go services: ${go_status}
Rust codec: ${rust_status}
EOF
