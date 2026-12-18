// Dot-matrix digits for one big number per card. The SVG is hidden; the number is read as text.
const DIGITS: Record<string, string> = {
  '0': '01110 10001 10011 10101 11001 10001 01110', '1': '00100 01100 00100 00100 00100 00100 01110',
  '2': '01110 10001 00001 00010 00100 01000 11111', '3': '11110 00001 00001 01110 00001 00001 11110',
  '4': '00010 00110 01010 10010 11111 00010 00010', '5': '11111 10000 11110 00001 00001 10001 01110',
  '6': '00110 01000 10000 11110 10001 10001 01110', '7': '11111 00001 00010 00100 01000 01000 01000',
  '8': '01110 10001 10001 01110 10001 10001 01110', '9': '01110 10001 10001 01111 00001 00010 01100',
};

export function DotDigits({ value, height = 44, className }: { value: number; height?: number; className?: string }) {
  const chars = String(Math.max(0, Math.round(value))).split('');
  const w = chars.length * 6 - 1;
  return <span className={className}>
    <svg className="ws-dots-svg" aria-hidden height={height} width={(height * w) / 7} viewBox={`0 0 ${w} 7`}>
      {chars.flatMap((d, i) => DIGITS[d].split(' ').flatMap((row, y) => [...row].map((b, x) =>
        b === '1' ? <circle key={`${i}-${x}-${y}`} cx={i * 6 + x + 0.5} cy={y + 0.5} r={0.4} /> : null)))}
    </svg>
    <span className="sr-only">{value}</span>
  </span>;
}
