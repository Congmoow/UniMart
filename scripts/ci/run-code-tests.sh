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
Go services: covered by the go-api-tests / go-realtime-tests / go-worker-tests jobs
EOF
