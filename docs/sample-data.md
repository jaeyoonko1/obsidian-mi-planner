# 가상 HBM 샘플 데이터

시안과 [샘플 볼트](../sample-vault/)에 등장하는 모든 제품·Plan·스텝·설비·담당자·레시피 ID는 가상이며 특정 회사의 자료가 아닙니다.

HBM4 표준과 TSV 형성, 웨이퍼 뒷면 가공, 적층 및 접합을 다룬 아래 공개 자료 4건을 참고해 공정 순서를 단순화했습니다. 각 Plan은 일부 공정만 보여 줍니다. 그룹 코드의 숫자 순서가 모든 제품에 공통으로 적용되는 제조 순서를 뜻하지는 않습니다.

## 제품별 Plan

| 제품 | Plan | 공정 그룹 순서 |
|---|---|---|
| DEMO-HBM12 | R12A | 100000 → 200000 → 300000 → 400000 → 500000 → 600000 → 900000 |
| DEMO-HBM12 | R12B | 100000 → 300000 → 400000 |
| DEMO-HBM16 | R16A | 320000 → 800000 |
| DEMO-3DTV | TV01 | 700000 |

## 그룹과 스텝 코드

같은 코드라도 Plan에 따라 설비와 레시피가 다를 수 있습니다. 예를 들어 DEMO-HBM12의 300010은 R12A에서 OP-12와 `RVL_04`를, R12B에서 OP-15와 `RVL_05`를 사용합니다.

| 그룹 코드 | 공정 그룹 | 스텝 코드와 이름 | Plan |
|---|---|---|---|
| 100000 | Via-middle TSV | 100010 2D INSP | R12A, R12B |
| 100000 | Via-middle TSV | 100020 Thickness | R12A |
| 200000 | Back Grinding | 200010 Edge INSP | R12A |
| 200000 | Back Grinding | 200020 Warp | R12A |
| 300000 | TSV Reveal CMP | 300010 2D INSP | R12A, R12B |
| 300000 | TSV Reveal CMP | 300020 Pad Height | R12A, R12B |
| 300000 | TSV Reveal CMP | 300030 Film Thickness | R12A |
| 320000 | Si Recess Etch | 320010 Reveal 2D | R16A |
| 320000 | Si Recess Etch | 320020 Cu Protrusion | R16A |
| 400000 | Post-CMP Clean | 400010 Surface INSP | R12A, R12B |
| 400000 | Post-CMP Clean | 400020 Particle INSP | R12A |
| 500000 | Backside Passivation | 500010 Film Thickness | R12A |
| 500000 | Backside Passivation | 500020 Pattern INSP | R12A |
| 600000 | Backside Microbump | 600010 Bump Height | R12A |
| 600000 | Backside Microbump | 600020 Bump 2D INSP | R12A |
| 600000 | Backside Microbump | 600030 Bump 3D | R12A |
| 700000 | Chip Stack (MR-MUF) | 700010 Overlay | TV01 |
| 800000 | Hybrid Bond | 800010 Void IR | R16A |
| 900000 | Final | 900010 Final Visual | R12A |

## 참고 자료

1. JEDEC, [JESD270-4 HBM4 표준 발표](https://www.businesswire.com/news/home/20250416843598/en) (2025년 4월)
2. Semiconductor Engineering, [TSV Complexity Leads To Manufacturing Bottleneck](https://semiengineering.com/tsv-complexity-leads-to-manufacturing-bottleneck/)
3. ECTC 2023, [8단 HBM용 MR-MUF 공정 연구](https://conferences.computer.org/ectc/pdfs/ECTC2023-1NkkviSxgDnmPjptC1ysqm/349800a878/349800a878.pdf)
4. A*STAR, [300 mm HBM 웨이퍼 뒷면의 하이브리드 접합 패드 연구](https://oar.a-star.edu.sg/storage/1/1rr0d63dqg/759800a614-dileep.pdf)
