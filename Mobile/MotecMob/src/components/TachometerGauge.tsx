import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { COLORS } from '@/constants/theme';

interface TachometerGaugeProps {
  rpm: number;
  maxRpm?: number;
  redlineRpm?: number;
  size?: number;
}

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function describeArc(cx: number, cy: number, r: number, startRad: number, endRad: number): string {
  const start = polarToCartesian(cx, cy, r, startRad);
  const end = polarToCartesian(cx, cy, r, endRad);
  const diff = endRad - startRad;
  const largeArcFlag = diff > Math.PI ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export function TachometerGauge({
  rpm,
  maxRpm = 12000,
  redlineRpm = 9500,
  size = 270,
}: TachometerGaugeProps) {
  const width = 300;
  const height = 250;
  const cx = width / 2;
  const cy = height / 2 + 12;
  const radius = 104;

  const startAngle = Math.PI * 0.75; // 135 deg
  const endAngle = Math.PI * 2.25; // 405 deg
  const totalSpan = endAngle - startAngle;

  const clampedRpm = Math.max(0, Math.min(maxRpm, rpm));
  const currentRatio = clampedRpm / maxRpm;
  const currentAngle = startAngle + totalSpan * Math.max(0.005, currentRatio);
  const redlineAngle = startAngle + totalSpan * (redlineRpm / maxRpm);

  const bgPath = describeArc(cx, cy, radius, startAngle, endAngle);
  const redlinePath = describeArc(cx, cy, radius, redlineAngle, endAngle);
  const activePath = currentRatio > 0.01 ? describeArc(cx, cy, radius, startAngle, currentAngle) : '';

  const ticks = [];
  const stepCount = 12;
  for (let i = 0; i <= stepCount; i++) {
    const ratio = i / stepCount;
    const angle = startAngle + totalSpan * ratio;
    const isMajor = i % 2 === 0;
    const isRed = i * (maxRpm / stepCount) >= redlineRpm;
    const p1 = polarToCartesian(cx, cy, radius - (isMajor ? 20 : 12), angle);
    const p2 = polarToCartesian(cx, cy, radius - 8, angle);
    const labelPos = polarToCartesian(cx, cy, radius - 33, angle);

    ticks.push(
      <React.Fragment key={i}>
        <Line
          x1={p1.x}
          y1={p1.y}
          x2={p2.x}
          y2={p2.y}
          stroke={isRed ? COLORS.redCrit : 'rgba(255,255,255,0.4)'}
          strokeWidth={isMajor ? 2.5 : 1.2}
        />
        {isMajor && (
          <SvgText
            x={labelPos.x}
            y={labelPos.y + 4}
            fill={isRed ? COLORS.redCrit : COLORS.textMuted}
            fontSize={12}
            fontWeight="700"
            textAnchor="middle"
          >
            {i}
          </SvgText>
        )}
      </React.Fragment>
    );
  }

  return (
    <View style={styles.container}>
      <Svg width={size} height={(size * height) / width} viewBox={`0 0 ${width} ${height}`}>
        <Defs>
          <LinearGradient id="rpmGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor="#00f0ff" />
            <Stop offset="65%" stopColor="#00e676" />
            <Stop offset="100%" stopColor="#ff2a55" />
          </LinearGradient>
        </Defs>

        <Path
          d={bgPath}
          fill="none"
          stroke="rgba(255, 255, 255, 0.08)"
          strokeWidth={14}
          strokeLinecap="round"
        />
        <Path
          d={redlinePath}
          fill="none"
          stroke="rgba(255, 42, 85, 0.35)"
          strokeWidth={14}
          strokeLinecap="round"
        />
        {activePath ? (
          <Path
            d={activePath}
            fill="none"
            stroke="url(#rpmGrad)"
            strokeWidth={14}
            strokeLinecap="round"
          />
        ) : null}

        {ticks}

        <SvgText
          x={cx}
          y={cy - 2}
          fill="#ffffff"
          fontSize={30}
          fontWeight="800"
          textAnchor="middle"
        >
          {Math.round(clampedRpm).toLocaleString()}
        </SvgText>
        <SvgText
          x={cx}
          y={cy + 18}
          fill={COLORS.textDim}
          fontSize={11}
          fontWeight="700"
          textAnchor="middle"
        >
          RPM x 1000
        </SvgText>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
