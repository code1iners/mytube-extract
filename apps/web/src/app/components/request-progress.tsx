/** 확인된 업로드·처리 진행률을 표시한다. 완료 화면에서는 사용하지 않는다. */
export function RequestProgress(props: {
  /** 실제 전송량 또는 서버가 제공한 진행률. null이면 수치를 만들지 않는다. */
  value: number | null;
  /** 추출 진행률 문구. 퍼센트와 같으면 낭독하지 않는다. 없으면 퍼센트를 쓰고 바뀔 때마다 알린다. */
  label?: string | null;
}) {
  if (props.value === null) return null;

  /** 진행률의 기본 문구. */
  const percentLabel = `${props.value}%`;
  /** 화면과 보조 기술에 함께 쓰는 문구. */
  const label = props.label ?? percentLabel;

  return (
    <div className="request-progress">
      <progress aria-label="진행률" aria-valuetext={label} max={100} value={props.value} />
      {/* 추출 퍼센트는 몇 초마다 바뀌므로 낭독하지 않고, 마무리 문구로 바뀔 때만 알린다. */}
      <p role="status" aria-atomic="true" aria-live={props.label === percentLabel ? 'off' : 'polite'}>{label}</p>
    </div>
  );
}
