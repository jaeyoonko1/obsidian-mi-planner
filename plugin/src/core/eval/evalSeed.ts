export const master = {
  "id": 1,
  "name": "기본 설비 평가",
  "is_master": 1,
  "stages": [
    {
      "key": "inspection_wait",
      "label": "검사대기",
      "color": "#8f9bb5",
      "warn_hours": null
    },
    {
      "key": "inspection_done",
      "label": "검사완료",
      "color": "#729eff",
      "warn_hours": null
    },
    {
      "key": "review_wait",
      "label": "리뷰대기",
      "color": "#8a5cff",
      "warn_hours": null
    },
    {
      "key": "classification_wait",
      "label": "리뷰완료&분류대기",
      "color": "#ffd15c",
      "warn_hours": null
    },
    {
      "key": "classification_done",
      "label": "분류완료",
      "color": "#2de6ff",
      "warn_hours": null
    },
    {
      "key": "closed",
      "label": "정리완료",
      "color": "#39e58c",
      "warn_hours": null
    }
  ],
  "fields": [
    {
      "key": "repeatability",
      "label": "반복도",
      "type": "okng"
    },
    {
      "key": "scan_time",
      "label": "스캔 시간 (분)",
      "type": "number"
    },
    {
      "key": "defect_count",
      "label": "디펙 모수",
      "type": "number"
    },
    {
      "key": "classified",
      "label": "분류 완료",
      "type": "check"
    },
    {
      "key": "issue",
      "label": "이슈",
      "type": "text"
    }
  ]
} as const;
