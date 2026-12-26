# 네트워크, 주소 및 터널

[전체 문서](../README.md) · [서버 운영](./operations.md)

## 주소, 프록시 및 터널

페이지, API, 공동 편집 WebSocket, 알림 스트림을 모두 한 포트에서 제공합니다. LAN, Tailscale, Cloudflare Tunnel, 리버스 프록시 등 HTTP와 WebSocket을 전달할 수 있는 방식은 모두 사용할 수 있습니다.

- 로그인 시 서버에 접속한 주소(요청 자체의 스킴과 Host가 동일한 출처)로 보낸 요청을 허용합니다. `COLTEX_URL`, `TRUSTED_ORIGINS`(쉼표로 구분하며 다른 위치에서 제공하는 페이지에만 필요), 내장 Tailscale 및 Cloudflare Tunnel 주소도 허용합니다. 따라서 LAN, Tailscale, 도메인 주소는 따로 나열하지 않아도 됩니다.
- 각 주소에 맞는 초대 및 Git 링크가 제공됩니다(`GET /api/instance`). 설정된 경우의 `COLTEX_URL`, 내장 Tailscale이 ColTex를 제공하는 동안의 tailnet 주소, 연결 중인 Cloudflare Tunnel 주소, 현재 브라우저의 주소가 대상입니다. 개발용 작업 디렉터리에서는 Compose도 `.env` 파일을 읽으므로 이 파일에 `COLTEX_URL` 변수를 넣지 마세요.
- Caddy나 Nginx 뒤에서 사용한다면 `TRUST_PROXY` 값을 설정하세요(`uniquelocal`, `true`). 설정하지 않으면 모든 방문자에게 프록시의 IP가 적용되어 로그인 시도 횟수 제한을 공유하게 됩니다. 운영 환경의 better-auth는 IP당 10초에 3회까지 로그인을 시도할 수 있도록 제한합니다.
- 호스트 포트는 `COLTEX_PORT`로 지정합니다(기본값 3690, 개발 서버는 3000 사용). `coltex set-port <PORT>` 명령은 포트를 설정하고 서버 컨테이너를 다시 생성합니다. `coltex restart` 명령만 실행하면 기존 매핑이 유지됩니다.

`http://localhost:3690` 주소를 열어도 호스트에서만 접근할 수 있도록 제한되지는 않습니다. 기본적으로 Docker는 모든 호스트 인터페이스에 포트를 공개합니다. 루프백에 바인딩하려면 설치 디렉터리의 `.env` 파일에 `COLTEX_BIND=127.0.0.1` 설정을 추가하고 `coltex start` 명령을 실행하세요. 설치 프로그램에 `--domain` 옵션을 주면 이렇게 설정됩니다. 리버스 프록시와 터널을 통해서는 여전히 원격 접근이 가능합니다. 로컬 접근만 허용하려면 이 기능들도 끄세요.

**설정 → 네트워크**에서 내장 터널을 관리하고 실제 적용 중인 프록시 및 출처 설정을 확인할 수 있습니다. 프록시를 사용하면서 `TRUST_PROXY` 변수를 설정하지 않은 경우 경고가 표시됩니다. 환경 설정은 `.env`에서 변경하고 `coltex start` 명령으로 적용합니다. 두 터널 클라이언트의 버전은 [서버 Dockerfile](../../../../apps/server/Dockerfile)에서 고정합니다.

## Tailscale

서버 이미지에는 `tailscaled`가 포함됩니다. 설정 → 네트워크에서 켜면(`app_settings`의 `network` 키에 `tailscale: true` 설정) 서버가 이를 자식 프로세스로 실행합니다(`src/network/daemon.ts`). 서버와 같은 사용자로 사용자 공간 네트워킹을 사용하며 상태와 소켓을 `DATA_DIR/tailscale`에 두고 종료되면 다시 시작합니다. 서버는 LocalAPI(`src/network/tailscale.ts`)로 상태 확인, 로그인(`PATCH prefs`로 WantRunning 및 Hostname = `TS_HOSTNAME` 설정 후 `login-interactive`로 링크 받기), 로그아웃, `tailscale serve` 실행을 제어합니다. tailnet이 인증서를 발급하면 443 포트의 HTTPS를, 그렇지 않으면 80 포트의 HTTP를 사용해 `http://127.0.0.1:3690`로 요청을 전달합니다. tailscaled는 같은 사용자가 소켓으로 보낸 변경만 받아들이므로 서버와 같은 사용자로 실행해야 합니다(root로 실행하면 403을 반환). 추가 컨테이너, Linux 기능 권한(capability), Docker 소켓은 필요하지 않습니다.

Serve는 방문자의 tailnet 주소를 X-Forwarded-For에 넣어 루프백에서 전달합니다. 따라서 Fastify는 `TRUST_PROXY` 외에 루프백도 신뢰합니다. 이 주소에서 연결할 수 있는 것은 서버 컨테이너 안의 프로세스뿐입니다.

화면이 없는 서버에서는 `docker compose exec server node src/cli.ts tailscale up` 명령이 설정을 변경하고 서버에 신호를 보낸 뒤(`SIGUSR2`, PID는 `DATA_DIR/cache/server.pid`에 저장) 터미널에 로그인 링크와 QR 코드를 표시합니다. 로그인을 기다린 다음 서비스 제공을 시작합니다. `status`, `down`(tailnet 나가기), `off` 명령도 있습니다. 기기 키는 복원 시 실행 중인 기기와 충돌하므로 백업에 포함되지 않습니다. 복원 후 다시 로그인하세요. 컴파일러에는 `projects` 및 `outputs`만 마운트되므로 `DATA_DIR/tailscale`는 보이지 않습니다.

## Cloudflare Tunnel

이미지에는 `cloudflared`도 포함되며 관리자가 켜면 서버가 실행합니다(`src/network/cloudflare.ts`, tailscaled와 마찬가지로 `src/network/process.ts` 사용). 터널만 사용하므로 Cloudflare는 트래픽을 전달하고 로그인은 ColTex 계정으로 처리합니다(Access 미사용). `quick` 모드는 `cloudflared tunnel --url http://127.0.0.1:3690` 명령을 실행하며 시작할 때마다 trycloudflare.com 주소가 바뀝니다. `token` 모드는 `TUNNEL_TOKEN` 값을 환경 변수로 전달해 `cloudflared tunnel run` 명령을 실행합니다. argv로는 절대 전달하지 않습니다. 대시보드에서 호스트 이름이 `http://localhost:3690` 주소를 가리키도록 설정합니다. 토큰은 인스턴스 비밀 키로 암호화해 `app_settings`에 저장하고 클라이언트로 다시 보내지 않습니다. 상태 정보는 `CLOUDFLARED_METRICS`에 지정된 메트릭 서버(기본값 `127.0.0.1:20241`, `/ready` 및 `/quicktunnel` 사용)와 cloudflared가 로그에 남긴 설정(호스트 이름)에서 가져옵니다. cloudflared는 루프백에서 `X-Forwarded-For` 및 `X-Forwarded-Proto` 헤더를 붙여 전달하므로 루프백 신뢰 설정이 적용됩니다. CLI의 `cloudflare [status | quick | token [TOKEN] | off]` 명령은 인수, `$CF_TUNNEL_TOKEN` 또는 직접 입력으로 토큰을 받고 설정을 변경한 뒤 서버에 신호만 보냅니다. cloudflared는 서버에서만 실행됩니다.

`Supervised`는 프로세스를 하나만 유지합니다. 시작과 중지는 순서대로 처리하며 시작할 때마다 이전 실행을 종료하고 대기 중인 재시작을 취소합니다. 예약한 재시작은 해당 실행에만 적용됩니다. 프로세스가 스스로 종료되면 5초 뒤에 다시 시작하며 실패가 계속되면 대기 시간을 최대 5분까지 두 배씩 늘립니다. 2분간 실행되면 대기 시간이 초기화됩니다. 같은 설정으로 다시 요청해도 대기 시간은 유지됩니다. cloudflared의 빠른 터널이 요청 횟수 제한에 걸리면(429 / 오류 1015) 30초부터 최대 30분까지 기다립니다. 한 번 실행하는 동안 QUIC 연결 시도가 세 번 시간 초과되면(UDP 차단 또는 Clash의 198.18.0.0/15처럼 가상 IP를 쓰는 프록시 등) 서버에 `TUNNEL_TRANSPORT_PROTOCOL` 변수가 설정되어 있지 않은 한 `--protocol http2` 옵션으로 다시 시작해 서버 재시작 전까지 유지합니다. 알려진 오류(요청 횟수 제한, 에지에 연결 불가, 메트릭 포트 사용 중, 잘못된 토큰)는 설명과 함께 표시하고 그 외에는 cloudflared 로그 내용을 줄마다 한 번씩 그대로 표시합니다.

<!-- source-sha256: 60222708c430dc5353f0c4cf76393edc1de334ac63b3c9c4f57a0a1c929d15e9 -->
