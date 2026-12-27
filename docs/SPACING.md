# 길이 표시가 없는 숫자 타브의 박자 추정

벡터 PDF에서 4/4로 판정한 마디에 일반 타격이 3~11번 있고 길이 단서가 전혀 없을 때만 적용해요. 숫자와 숫자 사이가 같아도 원래 길이는 다를 수 있어요. **확인 표시를 유지**하고 원본과 대조할 수 있게 했어요. 사진, 소수 프렛, 다른 박자표, 쉼표, 빗금, 꾸밈음, 불확실한 마름모 음표는 이 모델로 처리하지 않아요. 박자표가 없는 파일에서 앱이 4/4로 잘못 가정한 경우에도 오류가 날 수 있어요.

- 타브 바로 위에 여덟 칸의 박자 숫자와 &가 모두 있고 타격이 해당 칸에 정렬되면 그 칸으로 길이를 추정해요. 별도의 규칙이에요.
- 숫자의 좌우 간격과 마디 끝 여백에서 상대 크기, 주변 간격과의 차이 등 15개 값을 구해요. 파일명, 곡명, 프렛 값은 모델에 넣지 않아요.
- 신경망 두 개는 각각 32개, 24개의 유닛을 둔 두 은닉층을 사용해요. 타격이 4개 이하면 규칙적인 리듬을 추가 학습한 모델을 써요. 나머지에는 기본 모델을 써요. 16분음표 단위로 1, 2, 3, 4, 6, 8, 12칸 중 하나를 고르며, 동적 계획법으로 마디 안에서 합계 16칸인 조합의 점수 합을 최대화해요. 박자가 확인된 음을 이 방식으로 수정하지 않아요.
- 스트로크 기호는 선 끝에 화살촉이 있고 바로 오른쪽에 화음이 있는지 검사해요. 보통 마디선과 구별하기 위한 별도 처리예요.
- 모델은 앱과 함께 내려받아 기기에서 실행해요. 가져온 PDF로 앱이 자동 재학습하거나 서버로 전송하지 않아요.

## 평가

비교 기준은 `ce72a2e`예요. 시험용 320개 리듬은 학습용과 개발용 어디에도 없어요. 하나의 리듬열에 해당하는 모든 악보를 같은 집합에 넣었어요. 같은 320마디를 두 방식으로 출력했으므로 서로 다른 640개로 합산하지 않아요. PDF를 열어 줄, 정수 프렛, 타격별 길이, 박자표가 전부 일치해야 한 마디 성공이에요. 시작점과 길이는 마디 안의 타격 순번으로 대조했어요.

| PDF | 이전 일치 | 새 일치 | 새로 맞음 | 새로 틀림 | 개별 길이 일치 | 시작점 일치 |
|---|---:|---:|---:|---:|---:|---:|
| 가상 시험, ReportLab | 116/320 | 259/320 | 150 | 7 | 65.7% → 93.3% | 62.8% → 91.1% |
| 같은 시험, LilyPond | 88/320 | 292/320 | 208 | 4 | 65.2% → 96.8% | 60.7% → 96.4% |
| 모델 선택용, ReportLab | 68/160 | 142/160 | 81 | 7 | 731 → 1,021 / 1,062 | 712 → 1,009 / 1,062 |

각 시험 PDF에서 2,170개 타격을 대조했고 이전과 이후 모두 줄·프렛은 320마디가 맞았어요. ReportLab은 학습과 같은 생성기이고 [LilyPond](https://lilypond.org/download.html)는 학습에 쓰지 않은 별도 조판기예요. 시험용 타격은 한 번에 한 줄이며 쉼표와 여러 성부가 없어요. 별도 96마디 대조군은 화살표 48개와 일반 화음 48개로 만들었어요. 잘못 추가된 빈 마디가 47개에서 0개가 됐어요.

[무료 예제 모음](https://lilypond.org/doc/v2.26/Documentation/snippets.pdf) 중 기존에 검토한 PDF 12개를 브라우저에서 다시 비교했어요. 45구간 중 33 → 36개가 일치했어요. 길이와 박자표 등 비교 기준이 불완전한 5구간은 성공에 포함하지 않았어요. 모델만 추가하면 34개, 박자 숫자 해석만 추가하면 35개였어요. 무료 예제의 배치와 판독 오류는 개발 중에 확인했으므로 독립 시험으로 해석할 수 없어요. 개인 PDF 5개의 기존 검증 57마디와 Verovio 94마디는 전후 모두 통과했고, 지원하지 않는 스캔 시험 12마디는 전후 모두 실패했어요. 악보바다 출처가 확인된 시험 표본은 없어요.

## 재현 방법

Python 3.12, NumPy 2.5.4, scikit-learn 1.9.1, threadpoolctl, ReportLab 5.1.0과 Node.js를 사용했어요. 두 번째 조판 결과를 얻으려면 LilyPond 2.26.0 실행 파일 경로를 지정해요. 생략할 경우 아래에서 lily 항목도 제외하세요. 아래 명령은 저장소 최상위 폴더의 PowerShell에서 실행해요. 비교용 원본 코드는 이전 버전을 별도 폴더에 풀어서 읽어요.

```powershell
python tools/spacing_data.py ../spacing-run --lilypond (Get-Command lilypond).Source
node tools/spacing_extract.js ../spacing-run
python tools/train_spacing.py ../spacing-run --output ../spacing-run/weights.js
git diff --no-index --ignore-space-at-eol js/spacing-model.js ../spacing-run/weights.js
git archive --format=zip --output=../spacing-run/base.zip ce72a2e js
Expand-Archive ../spacing-run/base.zip ../spacing-run/base
$env:TAB_ENGINE_ROOT = (Resolve-Path ../spacing-run/base).Path
$env:SPACING_RESULTS = '../spacing-run/before.json'
node tools/bench-spacing.js ../spacing-run dev test lily strokes
Remove-Item Env:TAB_ENGINE_ROOT
$env:SPACING_RESULTS = '../spacing-run/after.json'
node tools/bench-spacing.js ../spacing-run dev test lily strokes
Remove-Item Env:SPACING_RESULTS
node --test tests/*.test.js
node tools/regress.js
```

합성 악보의 줄 간격, 글자 크기 비율, 선 굵기, 첫 음 여백은 기존 PDF를 측정해 반올림한 값을 사용했어요. 리듬 순서와 줄·프렛은 새로 생성했어요. 학습용 16,000마디에는 3,366종 리듬열과 101,130개 타격이 있어요. PDF를 다시 읽어 프렛 배열이 일치해야만 학습해요. 기본 모델은 그중 12,000마디 75,007개 타격으로 학습했어요. 추가 모델은 전체 학습용을 사용했어요. 학습 결과 파일은 두 모델을 합쳐 약 26KB예요. 개인 PDF와 정답 파일은 저장소에 포함하지 않아요.
