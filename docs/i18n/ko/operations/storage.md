# 프로젝트 저장소

[전체 문서](../README.md) · [서버 운영](./operations.md)

## S3에 프로젝트 파일 저장하기

AWS S3, Cloudflare R2, Backblaze B2, MinIO, Garage, SeaweedFS 등 S3 호환 서비스는 모두 사용할 수 있습니다. `docker-compose.yml`와 같은 디렉터리의 `.env` 파일에서 `server` 서비스에 다음과 같이 설정하세요.

```sh
STORAGE=s3
S3_BUCKET=coltex
S3_ACCESS_KEY_ID=…
S3_SECRET_ACCESS_KEY=…
S3_REGION=us-east-1          # R2: auto
S3_ENDPOINT=https://…        # leave unset for AWS
S3_PREFIX=                   # optional folder inside the bucket
S3_PATH_STYLE=               # defaults to true when S3_ENDPOINT is set
```

서버는 시작할 때 버킷을 확인하며, 접근하지 못하면 시작을 중단합니다. 버킷은 미리 만들어 두어야 합니다.

컴파일러는 인터넷에 접근할 수 없으므로 빌드할 때마다 서버가 버킷에서 `DATA_DIR/projects` 디렉터리로 프로젝트의 최신 파일 중 변경된 파일만 복사합니다. S3 모드에서 이 디렉터리는 캐시이며 기록과 빌드 결과물은 로컬 디스크에 남습니다. 미러 파일 목록이 손상되면 서버는 기존 파일을 `DATA_DIR/projects/.invalid-<project>-*` 위치로 옮긴 뒤 버킷에서 다시 구성합니다. 정확한 경로는 서버 로그를 확인하세요. 이 디렉터리는 비공개로 유지하고 다시 구성한 프로젝트를 검증한 뒤 추가로 사용한 공간을 비우세요.

### 기존 인스턴스를 S3로 이전하기

1. `docker compose stop server` 명령으로 서버를 중지합니다.
2. 위의 S3 설정을 추가합니다.
3. `docker compose run --rm server node src/cli.ts copy-storage` 명령으로 프로젝트를 복사합니다. 이미 버킷에 있는 프로젝트는 건너뛰며 로컬 파일은 삭제하지 않습니다.
4. `docker compose up -d server` 명령으로 서버를 시작합니다.

## 저장이 중단된 경우

서버는 시작할 때 `DATA_DIR/pending-saves`에 남아 있는 저장 작업을 다시 실행합니다. 문서가 이미 삭제된 경우에는 해당 기록을 `orphan-*` 하위 디렉터리에 보존하고 위치를 로그에 남깁니다. 이 기록에는 비공개 소스 텍스트가 포함될 수 있습니다. 보존된 사본을 삭제하기 전에 문서 삭제 여부와 백업을 확인하세요. 다른 프로젝트를 가리키는 기록이 있으면 조사를 위해 복구를 중지합니다.

<!-- source-sha256: b78b689cef0f5bdba66aba08d596e3cb444b23b5006d69eb7a8955cd0342cb46 -->
