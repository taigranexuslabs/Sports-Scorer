import React from 'react';
import { Path, Rect, Svg } from 'react-native-svg';

export function AppLogo({
  size = 40,
  monochrome = false,
}: {
  size?: number;
  monochrome?: boolean;
}) {
  const navy = monochrome ? '#FFFFFF' : '#0B1020';
  const white = monochrome ? '#0B1020' : '#F4F7FF';
  const blue = monochrome ? '#FFFFFF' : '#0867E8';
  const orange = monochrome ? '#FFFFFF' : '#FF6B2C';

  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Rect width="1024" height="1024" rx="224" fill={navy} />
      <Path
        d="M724 308C654 226 488 220 364 292C244 362 258 488 374 548C468 596 606 586 632 684C658 782 558 852 430 820C352 800 290 744 272 686"
        fill="none"
        stroke={blue}
        strokeWidth="128"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M688 282C732 334 748 382 748 430" fill="none" stroke={white} strokeWidth="28" strokeLinecap="round" />
      <Path d="M302 750C354 806 420 836 476 836" fill="none" stroke={orange} strokeWidth="28" strokeLinecap="round" />
    </Svg>
  );
}
