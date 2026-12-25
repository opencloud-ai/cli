# Repository guidance for coding agents

## Distribution mirror notice

- This repository (`opencloud-ai/cli`) is an **automated public distribution
  mirror** of `cli/opencloud/` in `opencloud-ai/platform`.
- Do not make standalone feature commits directly here: make changes in
  `opencloud-ai/platform` under `cli/opencloud/` and publish through the
  platform release mirror workflow (`npm run cli:mirror`).
- Tagged releases (`vX.Y.Z`) run standalone Linux, macOS, and Alpine
  (`system-zlib`) verification and publish `opencloud-cli-X.Y.Z.tgz` and
  `checksums.txt` as GitHub Release assets.
