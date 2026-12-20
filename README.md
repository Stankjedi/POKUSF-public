# POKUSF · 세린

Three.js로 제작하는 실시간 캐릭터 스튜디오다. 의상 여덟 벌과 머리 여덟 종류를 교체하고, 실내를 걸으며 자세와 소재를 살펴볼 수 있다. 한 벌의 143관절 뼈대에 보행과 발 디딤, 표정과 시선, 모발과 원단의 움직임을 연결한다.

<p align="center">
  <a href="docs/renders/POKUSF-Face.png"><img src="docs/renders/POKUSF-Face.png" width="48%" alt="세린의 얼굴 클로즈업"></a>
  <a href="docs/renders/POKUSF-Body.png"><img src="docs/renders/POKUSF-Body.png" width="48%" alt="세린의 전신 정면 모습"></a>
</p>

<p align="center">Three.js 실시간 렌더링 · 이미지를 누르면 원본 크기로 볼 수 있습니다.</p>

## 실행

Node.js 24와 그래픽 가속을 켠 WebGL 2 브라우저가 필요하다. 의존성 설치 후 다음 순서로 개발 서버를 시작한다.

```sh
npm ci
npm run dev
```

[스튜디오](http://127.0.0.1:5173/)에서 시작한다. [코튼과 맨발 기준 자세](http://127.0.0.1:5173/three.html?inspect=Cotton)와 [긴 생머리](http://127.0.0.1:5173/?hair=straight)를 주소로 바로 열 수도 있다. 실제 서버 주소는 시작 시 터미널에서 확인한다.

```sh
npm run build
npm start
```

빌드 후 Windows에서는 `Play.cmd`로 실행할 수도 있다. 기본 주소는 [로컬 실행본](http://127.0.0.1:4173/)이다. 서버를 종료하려면 터미널에서 Ctrl+C를 누른다.

## 조작

| 조작 | 기능 |
| --- | --- |
| WASD · Shift · Space | 이동 · 달리기 · 회피 |
| 드래그 · 휠 · Shift와 드래그 | 회전 · 확대 · 높이 |
| F · V · C | 얼굴 · 전신 · 등 뒤 |
| B · T | 기준 자세 · 정면·측면·후면 비교 화면 |
| M · P | 동작 선택 · 일시정지 |
| G · Esc | 풋워크 코스 시작 · 종료 |
| H · / | 메뉴 표시 전환 · 설정 |

기준 자세에서는 모션과 시선 추적이 멈춘다. 체형이나 의상 정렬은 이 자세에서 확인하고, 움직이는 모습은 직접 조작이나 모션 메뉴에서 확인한다.

## 구성

- `src/three/main.ts`에서 장면과 캐릭터, 입력 및 렌더링을 구성한다.
- `src/movement.ts`, `src/ground.ts`와 `src/dynamics.ts`에서 동작, 발 접지, 보조 움직임을 계산한다. 수학 연산 일부에 Babylon.js의 벡터와 행렬 모듈을 사용한다.
- `public/models`에 실행용 모델이 있다. Serin.glb는 개발 서버 실행 또는 빌드 전에 model-parts에서 자동으로 복원한다. 원본 제작 프로그램 없이도 실행과 빌드가 가능하다.
- [제3자 저작물 출처와 라이선스](public/credits/README.md)를 확인할 수 있다.

## 라이선스

POKUSF 자체 코드와 에셋에는 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)가 적용됩니다. Anthropic 및 라이선스에서 정의한 제외 대상에는 사용 권한을 부여하지 않습니다. 그 외 이용자는 고지 유지 등 라이선스 조건에 따라 상업적 이용, 수정 및 재배포가 가능합니다.

[제3자 저작물](public/credits/README.md)에는 각 저작물의 기존 라이선스가 적용됩니다.
