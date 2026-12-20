# POKUSF · 출처와 라이선스

아래 파일은 각 프로젝트가 제공한 고지와 라이선스 원문이다. 외부 링크는 출처를 확인할 때만 필요하다.

| 구성 요소 | 사용 범위 | 포함한 원문 |
| --- | --- | --- |
| [Three.js](https://github.com/mrdoob/three.js) 0.186.1 | WebGL 렌더러와 장면, GLTFLoader, 스키닝, 재질 | [MIT](Three.LICENSE.txt) |
| [Babylon.js](https://github.com/BabylonJS/Babylon.js) 9.40.0 | @babylonjs/core의 벡터, 행렬과 쿼터니언 연산 | [Apache 2.0](BabylonJS.LICENSE.md) · [NOTICE](BabylonJS.NOTICE.md) |
| [Humanoit](https://github.com/azakhary/humanoit/blob/29ef3b4d429ff6211194d36fe369158e784d0e1c/LICENSES.md) | [각막](https://github.com/azakhary/humanoit/blob/29ef3b4d429ff6211194d36fe369158e784d0e1c/src/portrait/cornea.js)과 [모발](https://github.com/azakhary/humanoit/blob/29ef3b4d429ff6211194d36fe369158e784d0e1c/src/hair-studio/locks/optics.js) 광학 코드 일부를 Three.js용 셰이더로 수정 | [MIT](Humanoit.txt) |
| [MakeHuman Community · MPFB](https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/LICENSE.md#c-the-license-for-the-bundled-assets) | hm08 기본 메시, 리그 데이터, 형상과 표정 변형 데이터 | [CC0 1.0](MakeHuman.CC0.md) |
| [Pretendard](https://github.com/orioncactus/pretendard) 1.3.9 | 한글 UI | [SIL OFL 1.1](Pretendard.OFL.txt) |
| [Manrope](https://github.com/googlefonts/manrope) · Fontsource 5.3.2 | 영문 UI와 숫자 | [SIL OFL 1.1](Manrope.OFL.txt) |
| [Cormorant Garamond](https://github.com/CatharsisFonts/Cormorant) · Fontsource 5.3.1 | 영문 이탤릭 제목 | [SIL OFL 1.1](CormorantGaramond.OFL.txt) |
| [Vite](https://github.com/vitejs/vite) 8.4.4 | 브라우저 번들 생성과 모듈 로딩 코드 | [MIT와 관련 고지](Vite.LICENSE.md) |

Windows 실행본의 로컬 서버는 [Node.js v24.19.0](https://nodejs.org/dist/v24.19.0/) x64를 사용한다. [원본 고지](https://github.com/nodejs/node/blob/v24.19.0/LICENSE)는 실행본의 `runtime/LICENSE.txt`와 소스의 `tools/portable/Node.LICENSE.txt`에 있다.

인물 조형과 의상, 동작, 방 및 셰이더의 프로젝트별 제작 코드는 소스 압축 파일에서 확인할 수 있다. 창밖 원경과 실내 회화 세 장은 OpenAI 이미지 생성 도구로 제작했다. 소스의 `tools/room/README.md`에 각 이미지의 제작 기록과 프롬프트가 있다.

세린의 정면 조형과 색을 위한 작업 자료도 사용자의 참고 이미지를 바탕으로 OpenAI 내장 이미지 생성 도구로 만들었다. 피부 재질은 이 작업 자료의 일부 색조와 절차적으로 제작한 표면을 UV에 구웠다. 눈동자·눈꺼풀과 헤어는 몸과 함께 변형되는 3D 메시다. 원본 사진은 배포하지 않는다. 작업용 정면 자료 역시 로컬 제작 폴더에 보존한다.

발소리와 도시 환경음은 BigSoundBank의 Joseph SARDIN과 DavidGreck이 녹음했다. 음악은 Versilian Studios의 피아노 단음을 사용해 게임용으로 작곡했다. [녹음별 출처와 CC0 이용 조건](Sound.txt)에 원본 파일의 해시와 링크를 기록했다. 나머지 환경음과 옷감, 조작 효과음은 코드로 합성한다.
