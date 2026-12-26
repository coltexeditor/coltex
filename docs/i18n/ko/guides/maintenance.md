# 인스턴스 설치 및 유지 관리

[전체 문서](../README.md) · [서버 운영](../operations/operations.md) · [Build from source (EN)](../../../develop/building.md)

[README의 빠른 시작](../../../../readmes/ko.md#quick-start)에 나온 명령 하나로 설치할 수 있습니다. 언어와 TeX Live 에디션을 선택하면 최신 안정 릴리스를 `~/coltex` 디렉터리에 설치하고 브라우저에서 열 주소를 표시합니다. 현재 작업 트리에는 [최신 릴리스](https://github.com/coltexeditor/coltex/releases/latest)보다 새로운 기능이 있을 수 있습니다. 이 가이드에서는 설치할 때 선택하는 항목과 설치 후 인스턴스를 운영, 업데이트, 복구하는 방법을 다룹니다. 스토리지, 컴파일러 한도, 백업 및 복원은 [서버 운영](../operations/operations.md) 문서를 참고하세요.

## 설치 옵션

Docker, CPU 코어 2개 이상, 메모리 4 GB 이상을 갖춘 Linux 또는 macOS에서 실행하세요. 미리 빌드된 이미지는 x86-64와 ARM64를 지원하며 Linux에서는 설치 프로그램으로 Docker도 설치할 수 있습니다. 설치 시 언어와 TeX Live 에디션을 선택합니다.

| 에디션 | 다운로드 용량 | 설치 후 전체 크기 | 권장 여유 공간 |
| --- | --- | --- | --- |
| Standard(기본값) | 약 3 GB | 약 12 GB | 20 GB |
| Full | 약 8 GB | 약 23 GB | 35 GB |

두 에디션에는 같은 TeX 패키지가 포함됩니다. Standard에는 자주 쓰는 글꼴이 들어 있습니다. Full에는 다양한 굵기의 Noto CJK 글꼴과 AI 에이전트가 참고할 수 있는 패키지 소스 및 설명서가 추가됩니다. 나중에 `coltex edition full` 또는 `coltex edition standard` 명령으로 전환할 수 있습니다.

옵션은 `bash -s --` 뒤에 추가합니다. 예를 들어 스크립트에서 Standard 에디션과 영어를 선택하려면 다음과 같이 실행하세요.

```sh
curl -fsSL https://coltexeditor.github.io/install.sh | bash -s -- --edition standard --lang en
```

| 옵션 | 용도 |
| --- | --- |
| `--edition standard` 또는 `--edition full` | TeX Live 에디션 선택 |
| `--lang LANG` | 설치, CLI, 초기 설정에 사용할 언어를 선택합니다. 지원하는 코드는 `en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `es`, `fr`, `de`, `pt-BR`, `it`, `ru`, `tr`, `vi`, `id`입니다. |
| `--dir PATH` | 설치 디렉터리 선택 |
| `--port 3690` | 호스트 포트 설정 |
| `--domain tex.example.org` | Caddy를 통해 HTTPS를 활성화합니다. DNS가 서버를 가리키도록 설정하고 80, 443 포트를 허용하세요. |
| `--tailscale` | 로그인 링크나 QR 코드로 내 tailnet에 참여 |
| `--cloudflare-token TOKEN` | 기존 Cloudflare Tunnel을 사용합니다. 설치 후 대화형 설정을 하려면 `coltex cloudflare token` 명령을 실행하고 안내에 따라 토큰을 입력하세요. |
| `--cloudflare-quick` | 테스트용 임시 공개 URL 생성 |
| `--version TAG` | 릴리스 태그를 고정하거나 `main`으로 현재 공개 브랜치 사용 |
| `--images REGISTRY` | `ghcr`, `aliyun` 또는 ghcr.io 미러를 선택합니다. 새로 설치할 때는 보통 두 레지스트리 모두에 연결할 수 있는지 확인합니다. |
| `--build` | 로컬에서 이미지 빌드 |
| `--no-start` | 이미지를 내려받거나 서비스를 시작하지 않고 작업 트리와 설정 준비 |
| `--repo URL` | 포크 등 다른 저장소 사용 |

## 일상적인 관리 명령

설치 중 `~/.local/bin` 디렉터리에 `coltex` 링크를 만들어 어느 디렉터리에서나 실행할 수 있습니다. `coltex help` 명령은 설치할 때 `--lang` 옵션으로 선택한 언어로 모든 명령을 표시합니다.

| 명령 | 동작 |
| --- | --- |
| `coltex check` | 설정을 변경하거나 스택을 시작하지 않고 실제 적용된 설정, 데이터베이스 로그인, Valkey, 서버, 컴파일러 점검 |
| `coltex recover` | 중단된 업그레이드 복구 재개 |
| `coltex repair --dry-run` | 복구 내용을 적용하지 않고 미리 보기 |
| `coltex status` | 컨테이너 목록과 ColTex 응답 여부 및 주소 표시 |
| `coltex version` | 설치된 릴리스 또는 브랜치와 커밋 표시 |
| `coltex logs [service]` | 서버 또는 `postgres`, `valkey`, `compiler`의 로그를 실시간으로 확인 |
| `coltex stop` / `coltex start` | 인스턴스 중지 / `.env` 변경 사항을 적용해 다시 시작 |
| `coltex restart` | `.env` 변경 사항을 적용하지 않고 서버 컨테이너만 재시작 |
| `coltex set-port <PORT>` | `.env`의 호스트 포트를 변경하고 서버 컨테이너를 다시 생성한 후 새 주소 표시 |
| `coltex edition [standard \| full]` | TeX Live 에디션 확인 또는 전환 |
| `coltex help` | 모든 명령 표시 |

## 업데이트

`coltex update` 명령은 최신 릴리스를 체크아웃하고 변경된 이미지만 내려받으며 설정과 데이터를 유지합니다. 특정 릴리스는 `coltex update <VERSION>` 명령으로 지정하고 개발 브랜치를 추적하려면 `coltex update main` 명령을 사용합니다.

사전 점검 중에는 인스턴스를 계속 실행하세요. 업그레이드 전에 [검증된 백업](../operations/backups.md)을 준비하세요. 새로 체크아웃한 버전은 컨테이너를 교체하기 전에 기존 데이터베이스를 확인합니다. 점검에 실패하면 안내된 설정을 수정하고 같은 업데이트 명령을 다시 실행하세요. 이 시점에 작업 트리에는 이미 새 버전이 표시될 수 있습니다. 다운로드가 중단된 경우에도 다시 시도할 수 있습니다.

서버가 응답하고 PostgreSQL 쿼리와 Valkey 연결이 가능하며 컴파일 대기열에서 워커를 확인하면 업데이트가 끝납니다. 컨테이너가 변경된 뒤 시작에 실패하면 `coltex logs [service]` 출력을 살펴보고 `coltex check` 명령을 실행하세요. 적용할 마이그레이션이 있으면 CLI는 데이터베이스 사본에 적용합니다. 새 서비스 개시를 결정하기 전에는 복구 시 원래 환경으로 서비스를 재개하려고 시도합니다. 결정 후에는 새로 기록된 데이터를 보존하기 위해 업데이트를 끝까지 진행합니다. 중단되면 작업 트리, 데이터, 이미지를 그대로 두고 `coltex recover` 명령을 실행하세요. 수동으로 업그레이드하기 전에 [업그레이드 복구 및 이전 버전 수동 설치](../operations/operations.md#기존-설치-환경-업그레이드) 문서를 참고하세요.

## 원격 접속

ColTex의 **설정 → 네트워크**에서도 이 기능들을 사용할 수 있습니다.

| 명령 | 동작 |
| --- | --- |
| `coltex tailscale up` | 내 tailnet에 참여(로그인 링크와 QR 코드 표시) |
| `coltex tailscale status` / `down` / `off` | 상태 표시, tailnet 나가기 또는 Tailscale 끄기 |
| `coltex cloudflare quick` | 임시 공개 trycloudflare.com 주소 생성 |
| `coltex cloudflare token [TOKEN]` | 내 도메인으로 Cloudflare Tunnel 사용(토큰 입력 요청) |
| `coltex cloudflare status` / `off` | 터널 상태 표시 또는 터널 중지 |

## 계정 및 복구

| 명령 | 동작 |
| --- | --- |
| `coltex reset-password <email>` | 계정에 새 비밀번호 설정 |
| `coltex reset-2fa <email>` | 계정의 2단계 인증 끄기 |
| `coltex unlock <email \| address>` | 로그인 실패로 잠긴 계정 또는 주소의 잠금 해제 |
| `coltex system-admin <email>` | 다른 계정을 시스템 관리자로 지정 |
| `coltex cli <command…>` | `coltex cli restore <file>` 등 다른 서버 CLI 명령 실행 |

## 설정, 데이터 및 초기화

포트, `COLTEX_URL`, `TRUST_PROXY`, 컴파일러 한도 및 [서버 운영](../operations/operations.md) 문서의 다른 옵션은 `~/coltex/.env`에 저장되고 데이터와 프로젝트는 `~/coltex/data`에 저장됩니다. `.env` 파일을 수정한 뒤 `coltex start` 명령을 실행하면 새 설정으로 컨테이너가 다시 생성됩니다. `coltex restart` 명령만으로는 변경 사항이 적용되지 않습니다. 포트는 `coltex set-port <PORT>` 명령으로 변경하면 컨테이너 재생성까지 처리됩니다.

데이터를 삭제하는 작업을 하기 전에 [백업 및 복원 절차](../operations/backups.md)를 확인하세요. `coltex reset` 명령은 인스턴스 데이터(계정, 프로젝트, 데이터베이스)를 삭제하고 초기 설정으로 돌아갑니다. `coltex uninstall` 명령은 인스턴스와 데이터, 이미지, 설치 디렉터리를 제거하지만 Docker는 남겨 둡니다. 초기화 시 `.env` 파일은 유지됩니다. 어느 쪽도 외부 S3 객체나 WebDAV 백업을 삭제하지 않습니다. 두 명령 모두 실행 전에 확인을 위해 명령 이름을 입력해야 합니다.

## 문제 해결

- 설치 프로그램 다운로드에 실패하면 설치 명령을 다시 실행하세요. 컨테이너가 변경되기 전에 업그레이드 다운로드나 사전 점검에 실패하면 보고된 문제를 해결한 다음 같은 `coltex update` 명령을 다시 실행하세요.
- 변경이 시작된 뒤 배포가 중단되면 원래 설치 환경을 그대로 두세요. 진행 중인 복구가 끝날 때까지 기다리거나 `coltex recover` 명령을 실행한 다음 `coltex check` 명령을 실행하세요.
- 시작에 실패하면 `coltex check` 명령을 실행하고 `coltex repair --dry-run` 명령으로 복구 내용을 미리 확인하세요. 점검 결과 Valkey AOF 오류가 확인되면 `coltex repair valkey` 명령을 실행하기 전에 [복구 절차](../operations/operations.md#비정상-종료-후-valkey-복구)를 읽으세요.

설치에 실패하면 `~/coltex/install.log` 또는 지정한 설치 디렉터리의 로그를 확인하세요. 이미지 다운로드에 문제가 있다면 `--images ghcr` 또는 `--images aliyun` 옵션으로 다른 레지스트리를 시도하세요. 미러에 관한 자세한 내용은 [미리 빌드된 이미지](../../../develop/distribution.md#prebuilt-images) 문서를 참고하세요. 실행 중인 인스턴스라면 먼저 `coltex status` 및 `coltex logs [service]` 명령을 실행하고 [서버 운영](../operations/operations.md) 문서를 확인하세요.

<!-- source-sha256: ff53098a44c504474953ad722b8553e404a0bc851591c615411f94b73e89f814 -->
