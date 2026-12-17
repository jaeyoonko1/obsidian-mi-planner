---
mi_type: "note"
mi_id: "N-0001"
mi_order: 0
tags: ["mi"]
mi_step: "S-28JT97"
---
## 배경
DEMO-HBM12 R12A S-28JT97 2D INSP에서 외곽 검출 건수가 설비마다 다르다는 문의(정TD).
- 대상: OP-12(설비 A) · OP-15(설비 B), 동일 시편 W03 (합성)
- 조건: DF 경사 · 임계값 28 · 픽셀 0.8µm
## 결과
- ==외곽 5mm 링에서 설비 B 검출 +38%==, 중심부는 차이 없음
  - 오검출 후보: 밝기 균일 영역 · <span style="color:#e5484d">Pad 가장자리 반사</span>
![[MI/첨부/w03-edge-compare.png|480]]

```mi-excel-table
{
  "version": 1,
  "id": "t1",
  "columns": [
    "c1",
    "c2",
    "c3",
    "c4"
  ],
  "rows": [
    {
      "id": "r1",
      "cells": [
        {
          "displayText": "영역",
          "value": {
            "type": "text",
            "raw": "영역"
          }
        },
        {
          "displayText": "설비 A",
          "value": {
            "type": "text",
            "raw": "설비 A"
          }
        },
        {
          "displayText": "설비 B",
          "value": {
            "type": "text",
            "raw": "설비 B"
          }
        },
        {
          "displayText": "차이",
          "value": {
            "type": "text",
            "raw": "차이"
          }
        }
      ]
    },
    {
      "id": "r2",
      "cells": [
        {
          "displayText": "중심 (0~40mm)",
          "value": {
            "type": "text",
            "raw": "중심 (0~40mm)"
          }
        },
        {
          "displayText": "212",
          "value": {
            "type": "number",
            "raw": "212"
          }
        },
        {
          "displayText": "219",
          "value": {
            "type": "number",
            "raw": "219"
          }
        },
        {
          "displayText": "+3%",
          "value": {
            "type": "text",
            "raw": "+3%"
          }
        }
      ]
    },
    {
      "id": "r3",
      "cells": [
        {
          "displayText": "중간 (40~95mm)",
          "value": {
            "type": "text",
            "raw": "중간 (40~95mm)"
          }
        },
        {
          "displayText": "184",
          "value": {
            "type": "number",
            "raw": "184"
          }
        },
        {
          "displayText": "197",
          "value": {
            "type": "number",
            "raw": "197"
          }
        },
        {
          "displayText": "+7%",
          "value": {
            "type": "text",
            "raw": "+7%"
          }
        }
      ]
    },
    {
      "id": "r4",
      "cells": [
        {
          "displayText": "외곽 5mm 링",
          "value": {
            "type": "text",
            "raw": "외곽 5mm 링"
          }
        },
        {
          "displayText": "96",
          "value": {
            "type": "number",
            "raw": "96"
          }
        },
        {
          "displayText": "132",
          "value": {
            "type": "number",
            "raw": "132"
          }
        },
        {
          "displayText": "+38%",
          "value": {
            "type": "text",
            "raw": "+38%"
          }
        }
      ]
    }
  ]
}
```

## 다음
- [*] 외곽 오검출 원인 분류 [[T-0510]]
- [ ] 임계값 28→35 검증 [[T-0511]]
- 관련 이슈 [[T-0509]] · 요청 원문은 메일(링크만)
